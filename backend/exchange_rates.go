package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

var currencyCode = regexp.MustCompile(`^[A-Z]{3}$`)

type rateStore struct {
	app      core.App
	client   cbrClient
	enabled  bool
	mu       sync.Mutex
	ids      map[string]string
	loadedAt time.Time
}

func registerComparison(app *pocketbase.PocketBase) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		store := &rateStore{
			app:     e.App,
			client:  cbrClient{"https://www.cbr.ru/scripts/", &http.Client{Timeout: 15 * time.Second}},
			enabled: true,
		}
		if raw := strings.TrimSpace(os.Getenv("FINBASE_FX_ENABLED")); raw != "" {
			enabled, err := strconv.ParseBool(raw)
			if err != nil {
				return fmt.Errorf("FINBASE_FX_ENABLED: %w", err)
			}
			store.enabled = enabled
		}
		e.Router.GET("/api/finbase/comparison", store.comparison).Bind(apis.RequireAuth("users"))
		if store.enabled {
			schedule := strings.TrimSpace(os.Getenv("FINBASE_FX_CRON"))
			if schedule == "" {
				schedule = "0 */6 * * *"
			}
			if err := e.App.Cron().Add("finbase_exchange_rates", schedule, store.refresh); err != nil {
				return fmt.Errorf("FINBASE_FX_CRON: %w", err)
			}
			go store.refresh()
		}
		return e.Next()
	})
}

func reportingToday() time.Time {
	offset := reportingTimezoneOffset()
	hours, _ := strconv.Atoi(offset[1:3])
	minutes, _ := strconv.Atoi(offset[4:])
	shift := time.Duration(hours*60+minutes) * time.Minute
	if offset[0] == '-' {
		shift = -shift
	}
	return time.Now().UTC().Add(shift).Truncate(24 * time.Hour)
}

// Each run rechecks the earliest posting to pick up backdated imports.
// Newest years go first so a failed historical download cannot block today's rates.
func (s *rateStore) refresh() {
	var rows []struct {
		Code  string `db:"code"`
		First string `db:"first_day"`
	}
	err := s.app.DB().NewQuery(`SELECT upper(trim(a.currency)) AS code,
		date(min(t.date), {:offset}) AS first_day
		FROM accounts a JOIN transactions t ON a.id = t.account
		WHERE coalesce(a.excluded_report_at, '') = ''
		GROUP BY upper(trim(a.currency))`).Bind(dbx.Params{"offset": reportingTimezoneOffset()}).All(&rows)
	if err != nil {
		s.app.Logger().Error("FX account lookup failed", "error", err)
		return
	}
	today := reportingToday()
	first := today
	codes := make(map[string]bool)
	for _, row := range rows {
		if day, err := time.Parse(time.DateOnly, row.First); err == nil && day.Before(first) {
			first = day
		}
		codes[row.Code] = true
	}
	for _, code := range strings.Split(os.Getenv("FINBASE_FX_CURRENCIES"), ",") {
		codes[strings.ToUpper(strings.TrimSpace(code))] = true
	}
	for code := range codes {
		if !currencyCode.MatchString(code) || code == "RUB" {
			continue
		}
		for end := today; !end.Before(first); {
			start := time.Date(end.Year(), 1, 1, 0, 0, 0, 0, time.UTC)
			if start.Before(first) {
				start = first
			}
			if _, err := s.rates(context.Background(), code, start, end); err != nil {
				s.app.Logger().Warn("FX history update failed", "currency", code, "year", end.Year(), "error", err)
				break
			}
			end = start.AddDate(0, 0, -1)
		}
	}
}

func (s *rateStore) cached(code string, from, to time.Time) (map[string]float64, error) {
	var rows []struct {
		Day    string  `db:"day"`
		Rubles float64 `db:"rubles"`
	}
	err := s.app.DB().NewQuery(`SELECT day, rubles FROM exchange_rates
		WHERE currency = {:code} AND day BETWEEN {:from} AND {:to}`).
		Bind(dbx.Params{"code": code, "from": from.Format(time.DateOnly), "to": to.Format(time.DateOnly)}).All(&rows)
	values := make(map[string]float64, len(rows))
	for _, row := range rows {
		values[row.Day] = row.Rubles
	}
	return values, err
}

// Serialise cache misses from concurrent reports and the cron job. Never hold
// a database transaction during a network request.
func (s *rateStore) rates(ctx context.Context, code string, from, to time.Time) (map[string]float64, error) {
	values, err := s.cached(code, from, to)
	days := int(to.Sub(from)/(24*time.Hour)) + 1
	if err != nil || len(values) == days {
		return values, err
	}
	if !s.enabled {
		return nil, fmt.Errorf("FX download disabled")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	values, err = s.cached(code, from, to)
	if err != nil || len(values) == days {
		return values, err
	}
	for values[from.Format(time.DateOnly)] > 0 {
		from = from.AddDate(0, 0, 1)
	}
	for values[to.Format(time.DateOnly)] > 0 {
		to = to.AddDate(0, 0, -1)
	}
	if s.ids == nil || time.Since(s.loadedAt) >= 24*time.Hour {
		ids, err := s.client.codes(ctx)
		if err != nil {
			return nil, err
		}
		s.ids, s.loadedAt = ids, time.Now()
	}
	id := s.ids[code]
	if id == "" {
		return nil, fmt.Errorf("CBR does not quote %s", code)
	}
	quotes, err := s.client.history(ctx, id, from, to)
	if err != nil {
		return nil, err
	}
	err = s.app.RunInTransaction(func(tx core.App) error {
		for day, q := range quotes {
			if _, err := tx.DB().NewQuery(`INSERT INTO exchange_rates(currency,day,effective_day,rubles,source)
				VALUES ({:code}, {:day}, {:effective}, {:value}, 'cbr') ON CONFLICT(currency,day) DO NOTHING`).
				Bind(dbx.Params{"code": code, "day": day, "effective": q.EffectiveDay, "value": q.Rubles}).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for day, q := range quotes {
		if _, exists := values[day]; !exists {
			values[day] = q.Rubles
		}
	}
	return values, nil
}
