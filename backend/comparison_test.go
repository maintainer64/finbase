package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type bulletinTransport func(*http.Request) (*http.Response, error)

func (f bulletinTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fixtureCBR(serve func(*http.Request) string) cbrClient {
	return cbrClient{"https://example.invalid/", &http.Client{Transport: bulletinTransport(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(serve(r)))}, nil
	})}}
}

func TestCBRHistory(t *testing.T) {
	const xml = `<?xml version="1.0" encoding="windows-1251"?>
	<ValCurs ID="R1" DateRange1="01.12.2024" DateRange2="10.01.2025">
	<Record Date="29.12.2024"><Nominal>100</Nominal><Value>290,15</Value></Record>
	<Record Date="10.01.2025"><Nominal>100</Nominal><Value>300,0</Value></Record></ValCurs>`
	body := xml
	client := fixtureCBR(func(r *http.Request) string {
		if r.URL.Query().Get("date_req1") != "01/12/2024" || r.URL.Query().Get("VAL_NM_RQ") != "R1" {
			t.Fatalf("wrong range: %s", r.URL)
		}
		return body
	})
	from := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	load := func() (map[string]quote, error) {
		return client.history(context.Background(), "R1", from, from.AddDate(0, 0, 9))
	}
	values, err := load()
	if err != nil || len(values) != 10 || math.Abs(values["2025-01-09"].Rubles-2.9015) > 1e-9 ||
		values["2025-01-09"].EffectiveDay != "2024-12-29" || values["2025-01-10"].Rubles != 3 {
		t.Fatalf("incorrect holiday rates: %v %v", values, err)
	}
	for _, bad := range []string{"<html/>", strings.Replace(xml, "290,15", "NaN", 1), strings.Replace(xml, "29.12.2024", "02.01.2025", 1), strings.Replace(xml, "R1", "R2", 1)} {
		body = bad
		if _, err := load(); err == nil {
			t.Error("accepted invalid or incomplete history")
		}
	}
}

func TestComparisonRevaluationAndTransfers(t *testing.T) {
	t.Setenv("FINBASE_TIMEZONE_OFFSET", "+05:00")
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	save := func(name string, values map[string]any) *core.Record {
		t.Helper()
		c, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatal(err)
		}
		r := core.NewRecord(c)
		for key, value := range values {
			r.Set(key, value)
		}
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	user := save("users", map[string]any{"email": "demo@example.invalid", "password": "test-comparison-password"})
	account := func(code string) string {
		return save("accounts", map[string]any{"owner": user.Id, "name": code, "currency": code, "type": "checking", "provider_code": "manual", "external_id": code}).Id
	}
	usd, rub := account("USD"), account("RUB")
	add := func(id, day string, amount float64) string {
		return save("transactions", map[string]any{"account": usd, "currency": "USD", "amount": amount, "date": day, "external_id": id}).Id
	}
	add("opening", "2023-12-31 18:59:59.000Z", 100)
	add("purchase", "2024-02-29 19:01:00.000Z", -5)
	add("income", "2024-03-01 01:15:00.000Z", 10)
	out := add("transfer", "2024-03-01 00:00:00.000Z", -3)
	in := save("transactions", map[string]any{"account": rub, "currency": "RUB", "amount": 240, "date": "2024-03-01 00:00:00.000Z", "external_id": "other"}).Id
	save("transfers", map[string]any{"inflow_transaction": in, "outflow_transaction": out, "status": "accepted"})
	calls := 0
	client := fixtureCBR(func(r *http.Request) string {
		calls++
		if r.URL.Path == "/XML_daily.asp" {
			return `<ValCurs><Valute ID="usd"><CharCode>USD</CharCode></Valute></ValCurs>`
		}
		var records strings.Builder
		for date := time.Date(2023, 12, 31, 0, 0, 0, 0, time.UTC); date.Year() <= 2024; date = date.AddDate(0, 0, 14) {
			value := 80
			if date.Year() == 2023 {
				value = 90
			} else if date.Month() == 1 {
				value = 95
			}
			fmt.Fprintf(&records, `<Record Date="%s"><Nominal>1</Nominal><Value>%d</Value></Record>`, date.Format(cbrDate), value)
		}
		return `<ValCurs ID="usd" DateRange1="30.11.2023" DateRange2="31.12.2024">` + records.String() + "</ValCurs>"
	})
	store := &rateStore{app: app, client: client, enabled: true}
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	router.GET("/api/finbase/comparison", store.comparison).Bind(apis.RequireAuth("users"))
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	token, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}
	load := func(ids, currency, auth string, status int) yearComparison {
		t.Helper()
		req := httptest.NewRequest("GET", "/api/finbase/comparison?year=2024&accounts="+ids+"&currency="+currency, nil)
		req.Header.Set("Authorization", auth)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		if response.Code != status {
			t.Fatalf("unexpected response %d: %s", response.Code, response.Body.String())
		}
		var report yearComparison
		if status == 200 {
			if err := json.Unmarshal(response.Body.Bytes(), &report); err != nil {
				t.Fatal(err)
			}
			if len(report.Months) != 12 {
				t.Fatalf("missing months: %+v", report)
			}
		}
		return report
	}
	load(usd, "RUB", "", 401)
	auth := "Bearer " + token
	native := load(usd, "USD", auth, 200)
	if calls != 0 || native.Months[2].Closing != 102 {
		t.Fatalf("unexpected native report: %+v", native)
	}
	report := load(usd, "RUB", auth, 200)
	if report.Months[0] != (comparisonMonth{Day: "2024-01-31", Opening: 9000, Closing: 9500, Revaluation: 500}) ||
		report.Months[1].Revaluation != -1500 || report.Months[1].Closing != 8000 ||
		report.Months[2].Closing != 8160 || report.Months[2].Movement != 160 || report.Months[2].Transfers != -240 ||
		len(report.Splits) != 2 || report.Splits[0].Delta != -400 || report.Splits[1].Delta != 800 {
		t.Fatalf("wrong holdings or cash flow: %+v", report)
	}
	store.enabled = false
	all := load(usd+","+rub, "RUB", auth, 200)
	if calls != 2 || all.Months[2].Transfers != 0 || all.Months[2].Closing != 8400 || len(all.Splits) != 2 {
		t.Fatalf("cache or transfer mismatch: %+v", all)
	}
	load(usd, "EUR", auth, 400)
	if _, err := app.DB().NewQuery(`INSERT INTO exchange_rates SELECT 'BYN', day, effective_day, 20, 'cbr' FROM exchange_rates WHERE currency='USD'`).Execute(); err != nil {
		t.Fatal(err)
	}
	cross := load(usd, "BYN", auth, 200)
	if cross.Months[0].Closing != 475 || cross.Months[2].Movement != 8 {
		t.Fatalf("cross rate: %+v", cross)
	}
}
