package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const checkpointFields = "id, account, day, created, currency, balance, bank_balance"
const checkpointColumns = checkpointFields + ", reporting_offset, operations"

type balanceCheckpoint struct {
	ID         int64    `db:"id" json:"id"`
	Account    string   `db:"account" json:"account"`
	Day        string   `db:"day" json:"day"`
	Created    string   `db:"created" json:"created"`
	Currency   string   `db:"currency" json:"currency"`
	Balance    float64  `db:"balance" json:"balance"`
	Bank       *float64 `db:"bank_balance" json:"bankBalance"`
	Offset     string   `db:"reporting_offset" json:"-"`
	Operations string   `db:"operations" json:"-"`
}

type checkpointOperation struct {
	ID       string  `db:"id" json:"id"`
	Day      string  `db:"day" json:"day"`
	Amount   float64 `db:"amount" json:"amount"`
	Currency string  `db:"currency" json:"currency"`
	Note     string  `db:"note" json:"note"`
}

type checkpointChange struct {
	Before *checkpointOperation `json:"before,omitempty"`
	After  *checkpointOperation `json:"after,omitempty"`
}

type checkpointComparison struct {
	Checkpoint     balanceCheckpoint  `json:"checkpoint"`
	CurrentBalance float64            `json:"currentBalance"`
	Currency       string             `json:"currency"`
	Changes        []checkpointChange `json:"changes"`
}

func registerReconciliationRoutes(app *pocketbase.PocketBase) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.GET("/api/finbase/balance-checkpoints", listBalanceCheckpoints).Bind(apis.RequireAuth("users"))
		e.Router.POST("/api/finbase/balance-checkpoints", createBalanceCheckpoint).Bind(apis.RequireAuth("users"))
		e.Router.GET("/api/finbase/balance-checkpoints/{id}", compareBalanceCheckpoint).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func listBalanceCheckpoints(e *core.RequestEvent) error {
	accountID := e.Request.URL.Query().Get("account")
	if accountID == "" {
		return e.BadRequestError("Укажите счёт", nil)
	}
	checkpoints := make([]balanceCheckpoint, 0)
	err := e.App.DB().NewQuery("SELECT " + checkpointFields + ` FROM finbase_balance_checkpoints
		WHERE account = {:account} ORDER BY day DESC, id DESC`).Bind(dbx.Params{"account": accountID}).All(&checkpoints)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, checkpoints)
}

func createBalanceCheckpoint(e *core.RequestEvent) error {
	var input struct {
		Account string   `json:"account"`
		Day     string   `json:"day"`
		Bank    *float64 `json:"bankBalance"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Некорректные данные сверки", err)
	}
	date, err := time.Parse(time.DateOnly, input.Day)
	if err != nil || date.Year() == 0 || date.Format(time.DateOnly) != input.Day {
		return e.BadRequestError("Укажите дату сверки", nil)
	}
	if input.Bank != nil && (math.IsInf(*input.Bank, 0) || math.IsNaN(*input.Bank)) {
		return e.BadRequestError("Укажите остаток по выписке числом", nil)
	}
	offset := reportingTimezoneOffset()
	// INSERT ... SELECT фиксирует остаток и строки из одного состояния БД.
	var checkpoint balanceCheckpoint
	err = e.App.NonconcurrentDB().NewQuery(`INSERT INTO finbase_balance_checkpoints
		(account, day, reporting_offset, created, created_by, currency, balance, bank_balance, operations)
		SELECT a.id, {:day}, {:offset}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), {:user}, a.currency,
			coalesce(sum(t.amount), 0), {:bank},
			json_group_array(json_object('id', t.id, 'day', date(t.date, {:offset}), 'amount', t.amount,
				'currency', t.currency, 'note', t.note) ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL)
		FROM accounts a LEFT JOIN transactions t ON t.account = a.id AND date(t.date, {:offset}) <= {:day}
		WHERE a.id = {:account} AND {:day} <= date('now', {:offset}) GROUP BY a.id
		RETURNING ` + checkpointFields).Bind(dbx.Params{
		"account": input.Account, "day": input.Day, "offset": offset, "user": e.Auth.Id, "bank": input.Bank,
	}).One(&checkpoint)
	if errors.Is(err, sql.ErrNoRows) {
		return e.BadRequestError("Выберите существующий счёт и дату не позже сегодняшней", nil)
	}
	if err != nil {
		return err
	}
	return e.JSON(http.StatusCreated, checkpoint)
}

func compareBalanceCheckpoint(e *core.RequestEvent) error {
	id, err := strconv.ParseInt(e.Request.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return e.NotFoundError("Сверка не найдена", nil)
	}
	var comparison checkpointComparison
	err = e.App.DB().NewQuery("SELECT " + checkpointColumns + " FROM finbase_balance_checkpoints WHERE id = {:id}").
		Bind(dbx.Params{"id": id}).One(&comparison.Checkpoint)
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("Сверка не найдена", nil)
	}
	if err != nil {
		return err
	}
	saved := comparison.Checkpoint
	var before []checkpointOperation
	if err := json.Unmarshal([]byte(saved.Operations), &before); err != nil {
		return err
	}

	var current []checkpointOperation
	err = e.App.DB().NewQuery(`SELECT id, date(date, {:offset}) AS day, amount, currency, note FROM transactions
		WHERE account = {:account} AND date(date, {:offset}) <= {:day} ORDER BY id`).
		Bind(dbx.Params{"account": saved.Account, "offset": saved.Offset, "day": saved.Day}).All(&current)
	if err != nil {
		return err
	}
	comparison.Currency = saved.Currency
	account, err := e.App.FindRecordById("accounts", saved.Account)
	if err == nil {
		comparison.Currency = account.GetString("currency")
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	for _, operation := range current {
		comparison.CurrentBalance += operation.Amount
	}
	comparison.Changes = compareCheckpointOperations(before, current)
	return e.JSON(http.StatusOK, comparison)
}

func compareCheckpointOperations(before, current []checkpointOperation) []checkpointChange {
	previous := make(map[string]*checkpointOperation, len(before))
	for i := range before {
		previous[before[i].ID] = &before[i]
	}
	changes := make([]checkpointChange, 0)
	for i := range current {
		op := &current[i]
		old := previous[op.ID]
		if old == nil || old.Day != op.Day || old.Amount != op.Amount || old.Currency != op.Currency {
			changes = append(changes, checkpointChange{Before: old, After: op})
		}
		delete(previous, op.ID)
	}
	for i := range before {
		if old := previous[before[i].ID]; old != nil {
			changes = append(changes, checkpointChange{Before: old})
		}
	}
	return changes
}
