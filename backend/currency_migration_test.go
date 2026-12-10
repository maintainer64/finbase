package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

func TestExistingStatusbankCurrencyEntries(t *testing.T) {
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	var migrationsBeforeCurrency core.MigrationsList
	for _, migration := range core.AppMigrations.Items() {
		if migration.File >= "20261207_transaction_original_amount.go" {
			break
		}
		migrationsBeforeCurrency.Add(migration)
	}
	if _, err := core.NewMigrationsRunner(app, migrationsBeforeCurrency).Up(); err != nil {
		t.Fatal(err)
	}
	findCollection := func(name string) *core.Collection {
		t.Helper()
		record, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatal(err)
		}
		return record
	}
	save := func(record *core.Record) {
		t.Helper()
		if err := app.Save(record); err != nil {
			t.Fatal(err)
		}
	}
	user := core.NewRecord(findCollection("users"))
	user.SetEmail("statusbank-migration@example.com")
	user.SetPassword("statusbank-migration-password")
	save(user)
	addAccount := func(currency string) *core.Record {
		record := core.NewRecord(findCollection("accounts"))
		record.Set("name", "СтатусБанк "+currency)
		record.Set("type", "checking")
		record.Set("owner", user.Id)
		record.Set("provider_code", "statusbank")
		record.Set("external_id", "statusbank_test_"+currency)
		record.Set("currency", currency)
		save(record)
		return record
	}
	addTransaction := func(account *core.Record, date, id, note string, amount float64) *core.Record {
		record := core.NewRecord(findCollection("transactions"))
		record.Set("account", account.Id)
		record.Set("currency", account.GetString("currency"))
		record.Set("external_id", "statusbank_test_"+id)
		record.Set("date", date)
		record.Set("amount", amount)
		record.Set("note", note)
		save(record)
		return record
	}
	byn, usd := addAccount("BYN"), addAccount("USD")
	date := "2026-08-29 12:03:34.000Z"
	outflow := addTransaction(byn, date, "out", "Перевод · Исходная сумма −25,00 USD · Отражено 31.08.2026", -79.65)
	inflow := addTransaction(usd, date, "in", "Перевод · Исходная сумма 25,00 USD · Отражено 31.08.2026", 25)
	if err := app.RunAppMigrations(); err != nil {
		t.Fatal(err)
	}
	out, err := app.FindRecordById("transactions", outflow.Id)
	if err != nil {
		t.Fatal(err)
	}
	if out.GetFloat("amount") != -79.65 || out.GetFloat("original_amount") != -25 || out.GetString("original_currency") != "USD" {
		t.Fatalf("unexpected migrated transaction: %v", out)
	}
	account, err := app.FindRecordById("accounts", byn.Id)
	if err != nil {
		t.Fatal(err)
	}
	if got := account.GetString("last_transaction_at"); got != date {
		t.Fatalf("existing account last transaction: got %q, want %q", got, date)
	}
	registerAutomation(app)
	if err := detectExistingCurrencyTransfers(app, transferWindow()); err != nil {
		t.Fatal(err)
	}
	if err := detectExistingCurrencyTransfers(app, transferWindow()); err != nil {
		t.Fatal(err)
	}
	pairs, err := app.FindRecordsByFilter("transfers",
		"inflow_transaction.account.currency = 'USD' && outflow_transaction.account.currency = 'BYN'", "", 0, 0, nil)
	if err != nil || len(pairs) != 1 || pairs[0].GetString("inflow_transaction") != inflow.Id ||
		pairs[0].GetString("outflow_transaction") != outflow.Id {
		t.Fatalf("expected a single currency transfer, got %v (%v)", pairs, err)
	}

	addTransaction(byn, "2026-09-01 12:03:34.000Z", "byn-first", "Покупка", -1)
	addTransaction(byn, "2026-09-02 12:03:34.000Z", "byn-second", "Покупка", -2)
	addTransaction(usd, "2026-09-03 12:03:34.000Z", "usd-first", "Покупка", -100)
	token, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	api, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	api.GET("/api/finbase/operation-groups", listScopedOperationGroups).Bind(apis.RequireAuth("users"))
	mux, err := api.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, "/api/finbase/operation-groups?page=1&perPage=10&accounts="+byn.Id, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("scoped groups HTTP %d: %s", response.Code, response.Body.String())
	}
	var data struct {
		Items []scopedOperationGroup `json:"items"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &data); err != nil {
		t.Fatal(err)
	}
	if len(data.Items) != 1 || data.Items[0].Name != "Покупка" ||
		data.Items[0].TransactionsCount != 2 || data.Items[0].Total != -3 {
		t.Fatalf("scoped groups included another account: %s", response.Body.String())
	}
}
