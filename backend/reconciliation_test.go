package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

func TestBalanceCheckpointTracksBackdatedChanges(t *testing.T) {
	t.Setenv("FINBASE_TIMEZONE_OFFSET", "+05:00")
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	registerAutomation(app)
	newRecord := func(collection string) *core.Record {
		t.Helper()
		schema, err := app.FindCollectionByNameOrId(collection)
		if err != nil {
			t.Fatal(err)
		}
		return core.NewRecord(schema)
	}
	save := func(record *core.Record) {
		t.Helper()
		if err := app.Save(record); err != nil {
			t.Fatal(err)
		}
	}
	user := newRecord("users")
	user.SetEmail("reconciliation@example.com")
	user.SetPassword("reconciliation-test-password")
	save(user)
	account := newRecord("accounts")
	account.Set("name", "Тестовый счёт")
	account.Set("owner", user.Id)
	account.Set("type", "checking")
	account.Set("currency", "RUB")
	account.Set("provider_code", "manual")
	account.Set("external_id", "manual_reconciliation")
	save(account)
	addOperation := func(id, date string, amount float64) *core.Record {
		t.Helper()
		operation := newRecord("transactions")
		operation.Set("account", account.Id)
		operation.Set("external_id", "manual_reconciliation_"+id)
		operation.Set("date", date)
		operation.Set("amount", amount)
		operation.Set("currency", "RUB")
		operation.Set("note", id)
		save(operation)
		return operation
	}
	addOperation("opening", "2026-07-31 05:00:00.000Z", 1000)
	deleted := addOperation("deleted", "2026-08-13 05:00:00.000Z", -100)
	changed := addOperation("changed", "2026-08-31 18:59:59.000Z", -25)
	addOperation("later", "2026-08-31 19:00:00.000Z", -10)

	token, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	const base = "/api/finbase/balance-checkpoints"
	router.POST(base, createBalanceCheckpoint).Bind(apis.RequireAuth("users"))
	router.GET(base, listBalanceCheckpoints).Bind(apis.RequireAuth("users"))
	router.GET(base+"/{id}", compareBalanceCheckpoint).Bind(apis.RequireAuth("users"))
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, path, body, auth string, status int, result any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", auth)
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		if response.Code != status {
			t.Fatalf("expected HTTP %d, got %d: %s", status, response.Code, response.Body.String())
		}
		if result != nil {
			if err := json.Unmarshal(response.Body.Bytes(), result); err != nil {
				t.Fatal(err)
			}
		}
	}
	auth := "Bearer " + token
	payload := `{"account":"` + account.Id + `","day":"2026-08-31","bankBalance":875}`
	request(http.MethodPost, base, payload, "", http.StatusUnauthorized, nil)
	var first balanceCheckpoint
	request(http.MethodPost, base, payload, auth, http.StatusCreated, &first)
	if first.Balance != 875 || first.Bank == nil || *first.Bank != 875 {
		t.Fatalf("wrong initial checkpoint: %+v", first)
	}
	if err := app.Delete(deleted); err != nil {
		t.Fatal(err)
	}
	changed.Set("amount", -40)
	changed.Set("date", "2026-08-27 05:00:00.000Z")
	save(changed)
	addOperation("backdated", "2026-08-01 05:00:00.000Z", -85)
	addOperation("future", "2026-09-01 05:00:00.000Z", 500)

	var second balanceCheckpoint
	request(http.MethodPost, base, `{"account":"`+account.Id+`","day":"2026-08-31"}`, auth, http.StatusCreated, &second)
	if first.ID == second.ID || second.Bank != nil {
		t.Fatalf("wrong second checkpoint: %+v", second)
	}
	var items []balanceCheckpoint
	request(http.MethodGet, base+"?account="+account.Id, "", auth, http.StatusOK, &items)
	if len(items) != 2 || items[0].ID != second.ID || items[1].Balance != 875 {
		t.Fatalf("wrong checkpoint history: %+v", items)
	}

	t.Setenv("FINBASE_TIMEZONE_OFFSET", "+00:00")
	var comparison checkpointComparison
	request(http.MethodGet, base+"/"+strconv.FormatInt(first.ID, 10), "", auth, http.StatusOK, &comparison)
	// Compensating updates leave the balance unchanged, but all three changes remain visible.
	if comparison.CurrentBalance != 875 || len(comparison.Changes) != 3 {
		t.Fatalf("wrong comparison: %+v", comparison)
	}
	kinds := map[string]bool{}
	for _, change := range comparison.Changes {
		switch {
		case change.Before == nil:
			kinds[change.After.Note] = change.After.Amount == -85
		case change.After == nil:
			kinds[change.Before.Note] = change.Before.Amount == -100
		default:
			kinds[change.Before.Note] = change.Before.Day == "2026-08-31" && change.After.Day == "2026-08-27" && change.After.Amount == -40
		}
	}
	if !kinds["deleted"] || !kinds["changed"] || !kinds["backdated"] {
		t.Fatalf("wrong changes: %+v", kinds)
	}

	assertLatest := func(accountID, want string) {
		t.Helper()
		record, err := app.FindRecordById("accounts", accountID)
		if err != nil {
			t.Fatal(err)
		}
		if got := record.GetString("last_transaction_at"); got != want {
			t.Fatalf("account %s last transaction: got %q, want %q", accountID, got, want)
		}
	}
	other := newRecord("accounts")
	other.Set("name", "Второй счёт")
	other.Set("type", "checking")
	other.Set("currency", "RUB")
	other.Set("owner", user.Id)
	save(other)
	assertLatest(other.Id, "")
	last := addOperation("latest", "2026-09-02 05:00:00.000Z", -1)
	assertLatest(account.Id, "2026-09-02 05:00:00.000Z")
	last.Set("date", "2026-09-03 05:00:00.000Z")
	save(last)
	assertLatest(account.Id, "2026-09-03 05:00:00.000Z")
	last.Set("account", other.Id)
	save(last)
	assertLatest(account.Id, "2026-09-01 05:00:00.000Z")
	assertLatest(other.Id, "2026-09-03 05:00:00.000Z")
	if err := app.Delete(last); err != nil {
		t.Fatal(err)
	}
	assertLatest(other.Id, "")
}
