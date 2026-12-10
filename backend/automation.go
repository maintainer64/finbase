package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
)

type transactionRuleCondition struct {
	ConditionType string `json:"condition_type"`
	Operator      string `json:"operator"`
	Value         any    `json:"value"`
}

type transactionRuleValueRef struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	Name string `json:"name"`
}

type transactionRuleAction struct {
	ActionType string                  `json:"action_type"`
	Value      any                     `json:"value"`
	ValueRef   transactionRuleValueRef `json:"value_ref"`
}

const (
	transferCategoryName  = "Переводы"
	transferCategoryColor = "#64748b"
	transferCategoryIcon  = "arrow-right-left"
)

func registerAutomation(app *pocketbase.PocketBase) {
	// Владелец счёта определяется аутентифицированной PocketBase-сессией.
	// Клиенту не нужно разбирать JWT или передавать пустой relation вручную.
	app.OnRecordCreateRequest("accounts").BindFunc(func(e *core.RecordRequestEvent) error {
		if e.Record.GetString("owner") == "" && e.Auth != nil && e.Auth.Collection().Name == "users" {
			e.Record.Set("owner", e.Auth.Id)
		}
		return e.Next()
	})

	// Остаток и дата последней операции вычисляются по проводкам счёта.
	app.OnRecordCreate("accounts").BindFunc(func(e *core.RecordEvent) error {
		e.Record.Set("balance", 0)
		e.Record.Set("last_transaction_at", "")
		return e.Next()
	})
	app.OnRecordUpdate("accounts").BindFunc(func(e *core.RecordEvent) error {
		summary, err := calculateAccountSummary(e.App, e.Record.Id)
		if err != nil {
			return fmt.Errorf("calculate account summary: %w", err)
		}
		e.Record.Set("balance", summary.Balance)
		e.Record.Set("last_transaction_at", summary.LastTransactionAt)
		return e.Next()
	})

	app.OnRecordCreate("transactions").BindFunc(func(e *core.RecordEvent) error {
		if err := normalizeOriginalMoney(e.Record); err != nil {
			return err
		}
		if _, err := applyFirstMatchingRule(e.App, e.Record); err != nil {
			return fmt.Errorf("apply transaction rule: %w", err)
		}
		return e.Next()
	})
	app.OnRecordUpdate("transactions").BindFunc(func(e *core.RecordEvent) error {
		if err := normalizeOriginalMoney(e.Record); err != nil {
			return err
		}
		if _, err := applyFirstMatchingRule(e.App, e.Record); err != nil {
			return fmt.Errorf("apply transaction rule: %w", err)
		}
		// Original() reflects the last load, which can predate several saves.
		var previousAccount string
		err := e.App.DB().NewQuery("SELECT account FROM transactions WHERE id = {:id}").
			Bind(dbx.Params{"id": e.Record.Id}).Row(&previousAccount)
		if err != nil {
			return fmt.Errorf("read previous transaction account: %w", err)
		}
		if err := e.Next(); err != nil {
			return err
		}
		if previousAccount != e.Record.GetString("account") {
			if err := recalculateAccountBalance(e.App, previousAccount); err != nil {
				log.Printf("Finbase summary recalculation failed for previous account %s: %v", previousAccount, err)
			}
		}
		return nil
	})

	afterTransactionChange := func(e *core.RecordEvent) error {
		accountID := e.Record.GetString("account")
		if accountID != "" {
			if err := recalculateAccountBalance(e.App, accountID); err != nil {
				log.Printf("Finbase balance recalculation failed for %s: %v", accountID, err)
			}
		}
		if e.Type != core.ModelEventTypeDelete {
			if err := detectTransfer(e.App, e.Record, transferWindow()); err != nil {
				log.Printf("Finbase transfer detection failed for %s: %v", e.Record.Id, err)
			}
		}
		return e.Next()
	}
	app.OnRecordAfterCreateSuccess("transactions").BindFunc(afterTransactionChange)
	app.OnRecordAfterUpdateSuccess("transactions").BindFunc(afterTransactionChange)
	app.OnRecordAfterDeleteSuccess("transactions").BindFunc(afterTransactionChange)

	applyRuleToHistory := func(e *core.RecordEvent) error {
		if e.Record.GetBool("active") {
			if err := applyRuleToExistingTransactions(e.App, e.Record); err != nil {
				log.Printf("Finbase historical rule application failed for %s: %v", e.Record.Id, err)
			}
		}
		return e.Next()
	}
	app.OnRecordAfterCreateSuccess("transaction_rules").BindFunc(applyRuleToHistory)
	app.OnRecordAfterUpdateSuccess("transaction_rules").BindFunc(applyRuleToHistory)

	// Пара, ее уникальность и системная категория подтвержденного перевода
	// сохраняются одной транзакцией БД.
	saveTransfer := func(e *core.RecordEvent) error {
		apply := func() error {
			if err := validateTransferPair(e.App, e.Record); err != nil {
				return fmt.Errorf("validate transfer pair: %w", err)
			}
			if e.Record.GetString("status") == "accepted" {
				if err := categorizeAcceptedTransfer(e.App, e.Record); err != nil {
					return fmt.Errorf("categorize accepted transfer: %w", err)
				}
			}
			return e.Next()
		}
		if e.App.IsTransactional() {
			return apply()
		}
		originalApp := e.App
		return originalApp.RunInTransaction(func(txApp core.App) error {
			e.App = txApp
			defer func() { e.App = originalApp }()
			return apply()
		})
	}
	app.OnRecordCreate("transfers").BindFunc(saveTransfer)
	app.OnRecordUpdate("transfers").BindFunc(saveTransfer)

	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		// Заодно доводим до нового инварианта переводы, подтверждённые до
		// появления системной категории.
		if err := categorizeExistingAcceptedTransfers(e.App); err != nil {
			return fmt.Errorf("categorize existing Finbase transfers: %w", err)
		}
		if err := configureReporting(e.App); err != nil {
			return fmt.Errorf("configure Finbase reporting: %w", err)
		}
		if err := recalculateAllAccountBalances(e.App); err != nil {
			return fmt.Errorf("recalculate Finbase balances: %w", err)
		}
		if err := detectExistingCurrencyTransfers(e.App, transferWindow()); err != nil {
			return fmt.Errorf("detect Finbase currency transfers: %w", err)
		}
		return e.Next()
	})
}

func validateTransferPair(app core.App, transfer *core.Record) error {
	inflowID := transfer.GetString("inflow_transaction")
	outflowID := transfer.GetString("outflow_transaction")
	if inflowID == "" || outflowID == "" || inflowID == outflowID {
		return errors.New("перевод должен ссылаться на две разные операции")
	}

	inflow, err := app.FindRecordById("transactions", inflowID)
	if err != nil {
		return fmt.Errorf("операция поступления не найдена: %w", err)
	}
	outflow, err := app.FindRecordById("transactions", outflowID)
	if err != nil {
		return fmt.Errorf("операция расхода не найдена: %w", err)
	}
	inflowAmount := inflow.GetFloat("amount")
	outflowAmount := outflow.GetFloat("amount")
	if inflowAmount <= 0 || outflowAmount >= 0 {
		return errors.New("перевод должен содержать одно поступление и один расход")
	}
	if inflow.GetString("currency") == outflow.GetString("currency") && math.Abs(inflowAmount+outflowAmount) > 0.000001 {
		return errors.New("суммы поступления и расхода перевода в одной валюте должны совпадать")
	}
	if inflow.GetString("account") == outflow.GetString("account") {
		return errors.New("перевод должен связывать разные счета")
	}

	if transfer.GetString("status") != "rejected" {
		var duplicates int
		err := app.DB().NewQuery(`SELECT count(*) FROM transfers
			WHERE id != {:current} AND status != 'rejected'
				AND (inflow_transaction = {:inflow} OR outflow_transaction = {:inflow}
					OR inflow_transaction = {:outflow} OR outflow_transaction = {:outflow})`).
			Bind(dbx.Params{"current": transfer.Id, "inflow": inflowID, "outflow": outflowID}).
			Row(&duplicates)
		if err != nil {
			return err
		}
		if duplicates > 0 {
			return errors.New("одна из операций уже используется в другом активном переводе")
		}
	}
	return nil
}

func ensureTransferCategory(app core.App) (*core.Record, error) {
	category, err := app.FindFirstRecordByData("categories", "name", transferCategoryName)
	if err == nil {
		return category, nil
	}
	collection, collectionErr := app.FindCollectionByNameOrId("categories")
	if collectionErr != nil {
		return nil, collectionErr
	}
	category = core.NewRecord(collection)
	category.Set("name", transferCategoryName)
	category.Set("color", transferCategoryColor)
	category.Set("lucide_icon", transferCategoryIcon)
	if saveErr := app.Save(category); saveErr != nil {
		// Другой параллельный запрос мог создать уникальную категорию первым.
		if existing, findErr := app.FindFirstRecordByData("categories", "name", transferCategoryName); findErr == nil {
			return existing, nil
		}
		return nil, saveErr
	}
	return category, nil
}

func categorizeAcceptedTransfer(app core.App, transfer *core.Record) error {
	if transfer.GetString("status") != "accepted" {
		return nil
	}
	category, err := ensureTransferCategory(app)
	if err != nil {
		return err
	}
	ids := []string{transfer.GetString("inflow_transaction"), transfer.GetString("outflow_transaction")}
	if ids[0] == "" || ids[1] == "" || ids[0] == ids[1] {
		return errors.New("accepted transfer must reference two different transactions")
	}
	for _, id := range ids {
		transaction, findErr := app.FindRecordById("transactions", id)
		if findErr != nil {
			return findErr
		}
		if transaction.GetString("category") == category.Id {
			continue
		}
		transaction.Set("category", category.Id)
		if saveErr := app.Save(transaction); saveErr != nil {
			return saveErr
		}
	}
	return nil
}

func categorizeExistingAcceptedTransfers(app core.App) error {
	transfers, err := app.FindRecordsByFilter("transfers", "status = 'accepted'", "created", 0, 0)
	if err != nil {
		return err
	}
	for _, transfer := range transfers {
		if err := categorizeAcceptedTransfer(app, transfer); err != nil {
			return fmt.Errorf("transfer %s: %w", transfer.Id, err)
		}
	}
	return nil
}

func transferWindow() time.Duration {
	value := strings.TrimSpace(os.Getenv("FINBASE_TRANSFER_WINDOW_MINUTES"))
	if value == "" {
		return 30 * time.Minute
	}
	minutes, err := strconv.Atoi(value)
	if err != nil || minutes < 1 || minutes > 1440 {
		log.Printf("Invalid FINBASE_TRANSFER_WINDOW_MINUTES=%q; using 30", value)
		return 30 * time.Minute
	}
	return time.Duration(minutes) * time.Minute
}

func recalculateAccountBalance(app core.App, accountID string) error {
	account, err := app.FindRecordById("accounts", accountID)
	if err != nil {
		return err
	}
	summary, err := calculateAccountSummary(app, accountID)
	if err != nil {
		return err
	}
	if account.GetFloat("balance") == summary.Balance && account.GetString("last_transaction_at") == summary.LastTransactionAt {
		return nil
	}
	// The account update hook fills both fields from the ledger.
	return app.Save(account)
}

type accountSummary struct {
	Balance           float64 `db:"balance"`
	LastTransactionAt string  `db:"last_transaction_at"`
}

func calculateAccountSummary(app core.App, accountID string) (accountSummary, error) {
	var summary accountSummary
	err := app.DB().NewQuery(`SELECT coalesce(sum(amount), 0) AS balance,
		coalesce(max(date), '') AS last_transaction_at FROM transactions WHERE account = {:account}`).
		Bind(dbx.Params{"account": accountID}).One(&summary)
	return summary, err
}

func recalculateAllAccountBalances(app core.App) error {
	accounts, err := app.FindAllRecords("accounts")
	if err != nil {
		return err
	}
	for _, account := range accounts {
		if err := recalculateAccountBalance(app, account.Id); err != nil {
			return err
		}
	}
	return nil
}

func recordJSON(record *core.Record, field string, target any) error {
	data, err := json.Marshal(record.GetRaw(field))
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}

func normalizedString(value any) string {
	return strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
}

func compareText(actual, operator, expected string) bool {
	actual = normalizedString(actual)
	expected = normalizedString(expected)
	switch strings.ToLower(strings.TrimSpace(operator)) {
	case "like", "contains", "~":
		return strings.Contains(actual, expected)
	case "not_like", "not contains", "!~":
		return !strings.Contains(actual, expected)
	case "=", "==", "equals":
		return actual == expected
	case "!=", "not_equals":
		return actual != expected
	case "starts_with":
		return strings.HasPrefix(actual, expected)
	case "ends_with":
		return strings.HasSuffix(actual, expected)
	default:
		return false
	}
}

func compareNumber(actual float64, operator string, expected any) bool {
	wanted, err := strconv.ParseFloat(fmt.Sprint(expected), 64)
	if err != nil {
		return false
	}
	switch strings.TrimSpace(operator) {
	case "=", "==":
		return actual == wanted
	case "!=":
		return actual != wanted
	case ">":
		return actual > wanted
	case ">=":
		return actual >= wanted
	case "<":
		return actual < wanted
	case "<=":
		return actual <= wanted
	default:
		return false
	}
}

func ruleMatches(app core.App, rule, transaction *core.Record) (bool, error) {
	if !rule.GetBool("active") || rule.GetString("resource_type") != "transaction" {
		return false, nil
	}
	effectiveDate := rule.GetDateTime("effective_date")
	if !effectiveDate.IsZero() && transaction.GetDateTime("date").Before(effectiveDate) {
		return false, nil
	}
	var conditions []transactionRuleCondition
	if err := recordJSON(rule, "conditions", &conditions); err != nil {
		return false, err
	}
	if len(conditions) == 0 {
		return false, nil
	}
	for _, condition := range conditions {
		conditionType := strings.ToLower(strings.TrimSpace(condition.ConditionType))
		expected := fmt.Sprint(condition.Value)
		matched := false
		switch conditionType {
		case "transaction_name", "name", "note":
			matched = compareText(transaction.GetString("note"), condition.Operator, expected)
		case "transaction_type", "type":
			actual := "expense"
			if transaction.GetFloat("amount") >= 0 {
				actual = "income"
			}
			matched = compareText(actual, condition.Operator, expected)
		case "amount", "transaction_amount":
			matched = compareNumber(math.Abs(transaction.GetFloat("amount")), condition.Operator, condition.Value)
		case "account":
			actual := transaction.GetString("account")
			if account, err := app.FindRecordById("accounts", actual); err == nil {
				matched = compareText(actual, condition.Operator, expected) || compareText(account.GetString("name"), condition.Operator, expected)
			} else {
				matched = compareText(actual, condition.Operator, expected)
			}
		default:
			matched = false
		}
		if !matched {
			return false, nil
		}
	}
	return true, nil
}

func resolveCategory(app core.App, action transactionRuleAction) (*core.Record, error) {
	if action.ValueRef.ID != "" {
		category, err := app.FindRecordById("categories", action.ValueRef.ID)
		if err == nil {
			return category, nil
		}
	}
	name := strings.TrimSpace(fmt.Sprint(action.Value))
	if action.ValueRef.Name != "" {
		name = action.ValueRef.Name
	}
	if name == "" {
		return nil, errors.New("category action has no value")
	}
	return app.FindFirstRecordByData("categories", "name", name)
}

func applyRuleActions(app core.App, rule, transaction *core.Record) (bool, error) {
	var actions []transactionRuleAction
	if err := recordJSON(rule, "actions", &actions); err != nil {
		return false, err
	}
	changed := false
	for _, action := range actions {
		switch strings.ToLower(strings.TrimSpace(action.ActionType)) {
		case "set_transaction_category", "set_category":
			category, err := resolveCategory(app, action)
			if err != nil {
				return false, err
			}
			transaction.Set("category", category.Id)
			changed = true
		}
	}
	return changed, nil
}

func applyFirstMatchingRule(app core.App, transaction *core.Record) (bool, error) {
	if transaction.GetString("category") != "" || transactionHasAcceptedTransfer(app, transaction.Id) {
		return false, nil
	}
	rules, err := app.FindRecordsByFilter("transaction_rules", "active = true && resource_type = 'transaction'", "name", 0, 0)
	if err != nil {
		return false, err
	}
	for _, rule := range rules {
		matches, err := ruleMatches(app, rule, transaction)
		if err != nil {
			return false, err
		}
		if !matches {
			continue
		}
		changed, err := applyRuleActions(app, rule, transaction)
		if err != nil {
			return false, err
		}
		if changed {
			return true, nil
		}
	}
	return false, nil
}

func applyRuleToExistingTransactions(app core.App, rule *core.Record) error {
	transactions, err := app.FindRecordsByFilter("transactions", "category = ''", "date", 0, 0)
	if err != nil {
		return err
	}
	for _, transaction := range transactions {
		if transactionHasAcceptedTransfer(app, transaction.Id) {
			continue
		}
		matches, err := ruleMatches(app, rule, transaction)
		if err != nil {
			return err
		}
		if !matches {
			continue
		}
		changed, err := applyRuleActions(app, rule, transaction)
		if err != nil {
			return err
		}
		if changed {
			if err := app.Save(transaction); err != nil {
				return err
			}
		}
	}
	return nil
}

func transactionHasAcceptedTransfer(app core.App, transactionID string) bool {
	if transactionID == "" {
		return false
	}
	_, err := app.FindFirstRecordByFilter(
		"transfers",
		"status = 'accepted' && (inflow_transaction = {:id} || outflow_transaction = {:id})",
		dbx.Params{"id": transactionID},
	)
	return err == nil
}

func transactionHasActiveTransfer(app core.App, transactionID string) bool {
	_, err := app.FindFirstRecordByFilter(
		"transfers",
		"status != 'rejected' && (inflow_transaction = {:id} || outflow_transaction = {:id})",
		dbx.Params{"id": transactionID},
	)
	return err == nil
}

func transferPairExists(app core.App, inflowID, outflowID string) bool {
	_, err := app.FindFirstRecordByFilter(
		"transfers",
		"inflow_transaction = {:inflow} && outflow_transaction = {:outflow}",
		dbx.Params{"inflow": inflowID, "outflow": outflowID},
	)
	return err == nil
}

func normalizeOriginalMoney(record *core.Record) error {
	currency := strings.ToUpper(strings.TrimSpace(record.GetString("original_currency")))
	original := record.GetFloat("original_amount")
	amount := record.GetFloat("amount")
	if currency == "" && original != 0 {
		return errors.New("укажите валюту исходной суммы")
	}
	if currency != "" && original == 0 && amount != 0 {
		return errors.New("укажите исходную сумму")
	}
	record.Set("original_currency", currency)
	record.Set("original_amount", math.Copysign(math.Abs(original), amount))
	return nil
}

func detectExistingCurrencyTransfers(app core.App, window time.Duration) error {
	// В том числе проводки из старых выписок, восстановленные миграцией.
	records, err := app.FindRecordsByFilter("transactions",
		"category = '' && original_currency != '' && original_currency != currency", "date, id", 0, 0)
	if err != nil {
		return err
	}
	for _, record := range records {
		if err := detectTransfer(app, record, window); err != nil {
			return err
		}
	}
	return nil
}

func detectTransfer(app core.App, transaction *core.Record, window time.Duration) error {
	amount := transaction.GetFloat("amount")
	currency := transaction.GetString("currency")
	date := transaction.GetDateTime("date")
	if amount == 0 || date.IsZero() || transaction.GetString("category") != "" || transactionHasActiveTransfer(app, transaction.Id) {
		return nil
	}
	account, err := app.FindRecordById("accounts", transaction.GetString("account"))
	if err != nil {
		return err
	}
	// Для конвертации сравниваем две суммы в общей валюте. Сам по себе курс,
	// рассчитанный из двух произвольных строк, не подтверждает перевод.
	matches := "(currency = {:currency} && amount = {:opposite})"
	params := dbx.Params{
		"id": transaction.Id, "account": account.Id, "currency": currency, "opposite": -amount,
		"from": date.Time().Add(-window), "to": date.Time().Add(window),
	}
	if owner := account.GetString("owner"); owner != "" {
		params["owner"] = owner
		fx := "(original_currency = {:currency} && original_amount = {:opposite})"
		if originalCurrency := transaction.GetString("original_currency"); originalCurrency != "" && originalCurrency != currency {
			params["originalCurrency"] = originalCurrency
			params["originalOpposite"] = -transaction.GetFloat("original_amount")
			fx += " || (currency = {:originalCurrency} && amount = {:originalOpposite})"
		}
		matches += " || (currency != {:currency} && account.owner = {:owner} && (" + fx + "))"
	}
	candidates, err := app.FindRecordsByFilter(
		"transactions",
		"id != {:id} && category = '' && account != {:account} && date >= {:from} && date <= {:to} && ("+matches+")",
		"date, id", 0, 0, params,
	)
	if err != nil {
		return err
	}
	var inflow, outflow *core.Record
	for _, candidate := range candidates {
		potentialIn, potentialOut := transaction, candidate
		if amount < 0 {
			potentialIn, potentialOut = candidate, transaction
		}
		if candidate.GetFloat("amount")*amount >= 0 ||
			transactionHasActiveTransfer(app, candidate.Id) || transferPairExists(app, potentialIn.Id, potentialOut.Id) {
			continue
		}
		if inflow != nil {
			return nil
		}
		inflow, outflow = potentialIn, potentialOut
	}
	if inflow == nil {
		return nil
	}
	transfers, err := app.FindCollectionByNameOrId("transfers")
	if err != nil {
		return err
	}
	record := core.NewRecord(transfers)
	record.Set("inflow_transaction", inflow.Id)
	record.Set("outflow_transaction", outflow.Id)
	record.Set("status", "pending")
	difference := inflow.GetDateTime("date").Time().Sub(outflow.GetDateTime("date").Time()).Abs().Round(time.Minute)
	reason := "одинаковая сумма"
	if inflow.GetString("currency") != outflow.GetString("currency") {
		reason = "конвертация валюты"
	}
	record.Set("notes", fmt.Sprintf("Автоопределение: %s, разница %s", reason, difference))
	if err := app.Save(record); err != nil && !transferPairExists(app, inflow.Id, outflow.Id) {
		return err
	}
	return nil
}
