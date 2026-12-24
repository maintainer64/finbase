package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type comparisonPosting struct {
	Account  string  `db:"account"`
	Currency string  `db:"currency"`
	Day      string  `db:"day"`
	Category string  `db:"category"`
	Tags     string  `db:"tags"`
	Transfer bool    `db:"transfer"`
	Amount   float64 `db:"amount"`
}

type comparisonMonth struct {
	Day         string  `json:"day"`
	Opening     float64 `json:"opening"`
	Closing     float64 `json:"closing"`
	Movement    float64 `json:"movement"`
	Transfers   float64 `json:"transfers"`
	Revaluation float64 `json:"revaluation"`
}

type comparisonSplit struct {
	ID       string   `json:"id"`
	Account  string   `json:"account"`
	Day      string   `json:"day"`
	Category string   `json:"category"`
	Tags     []string `json:"tags"`
	Delta    float64  `json:"delta"`
}

type yearComparison struct {
	Months []comparisonMonth `json:"months"`
	Splits []comparisonSplit `json:"splits"`
}

func (s *rateStore) comparison(e *core.RequestEvent) error {
	q := e.Request.URL.Query()
	ids := q.Get("accounts")
	target := strings.ToUpper(strings.TrimSpace(q.Get("currency")))
	year, err := strconv.Atoi(q.Get("year"))
	today := reportingToday()
	if err != nil || year < 1900 || year > today.Year() || !currencyCode.MatchString(target) || ids == "" || len(ids) > 16000 {
		return e.BadRequestError("Проверьте год, валюту и счета для сравнения", nil)
	}
	start := time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(1, 0, -1)
	if end.After(today) {
		end = today
	}
	accounts, err := json.Marshal(strings.Split(ids, ","))
	if err != nil {
		return err
	}
	// Keep the opening position even for accounts with no postings this year.
	// Group by sign so refunds cannot erase expenses on the same day.
	var postings []comparisonPosting
	err = e.App.DB().NewQuery(`WITH ledger AS (
		SELECT t.id, t.account, upper(trim(t.currency)) currency, t.amount, t.category, t.tags,
			date(t.date, {:offset}) day
		FROM transactions t JOIN accounts a ON a.id = t.account
		WHERE coalesce(a.excluded_report_at, '') = ''
			AND t.account IN (SELECT value FROM json_each({:accounts}))
			AND date(t.date, {:offset}) <= {:end} AND t.amount <> 0
	)
	SELECT '' account, currency, '' day, '' category, '[]' tags, 0 transfer, sum(amount) amount
	FROM ledger WHERE day < {:start} GROUP BY currency HAVING abs(sum(amount)) > 0.0000001
	UNION ALL
	SELECT t.account, t.currency, t.day, t.category, t.tags,
		(coalesce(c.name, '') = {:transfer} OR EXISTS (
			SELECT 1 FROM transfers tr WHERE tr.status = 'accepted'
			AND (tr.inflow_transaction = t.id OR tr.outflow_transaction = t.id)
		)) transfer, sum(t.amount) amount
	FROM ledger t LEFT JOIN categories c ON c.id = t.category
	WHERE t.day >= {:start}
	GROUP BY t.account, t.currency, t.day, t.category, t.tags, transfer, t.amount > 0
	ORDER BY day, account, category, tags, amount`).Bind(dbx.Params{
		"accounts": string(accounts), "offset": reportingTimezoneOffset(), "transfer": transferCategoryName,
		"start": start.Format(time.DateOnly), "end": end.Format(time.DateOnly),
	}).All(&postings)
	if err != nil {
		return err
	}
	report, err := s.valueYear(e.Request.Context(), postings, start, end, target)
	if err != nil {
		e.App.Logger().Warn("Comparison unavailable", "error", err)
		return e.BadRequestError(err.Error(), nil)
	}
	return e.JSON(http.StatusOK, report)
}

func (s *rateStore) valueYear(ctx context.Context, postings []comparisonPosting, start, end time.Time, target string) (*yearComparison, error) {
	openingDay := start.AddDate(0, 0, -1).Format(time.DateOnly)
	balances := make(map[string]float64)
	first := make(map[string]string)
	report := &yearComparison{Months: []comparisonMonth{}, Splits: []comparisonSplit{}}
	for _, p := range postings {
		day := p.Day
		if day == "" {
			day = openingDay
			balances[p.Currency] += p.Amount
		}
		if p.Currency != target {
			for _, code := range []string{p.Currency, target} {
				if code != "RUB" && (first[code] == "" || first[code] > day) {
					first[code] = day
				}
			}
		}
	}
	rates := make(map[string]map[string]float64)
	for code, day := range first {
		from, err := time.Parse(time.DateOnly, day)
		if err != nil || !currencyCode.MatchString(code) {
			return nil, fmt.Errorf("Некорректная дата или валюта операции")
		}
		values, err := s.rates(ctx, code, from, end)
		if err != nil {
			s.app.Logger().Warn("FX lookup failed", "currency", code, "error", err)
			return nil, fmt.Errorf("Нет курса ЦБ для %s за %d год. Проверьте доступность курсов на сервере и повторите загрузку.", code, start.Year())
		}
		rates[code] = values
	}
	rubles := func(code, day string) float64 {
		if code == "RUB" {
			return 1
		}
		return rates[code][day]
	}
	convert := func(amount float64, code, day string) float64 {
		if code == target || amount == 0 {
			return amount
		}
		return amount * rubles(code, day) / rubles(target, day)
	}
	value := func(day string) float64 {
		var total float64
		for code, amount := range balances {
			total += convert(amount, code, day)
		}
		return total
	}
	// Changes in market value are independent of category and transfer filters.
	// A transfer affects holdings but is never income or expense.
	opening := value(openingDay)
	index := 0
	for cursor := start; !cursor.After(end); cursor = cursor.AddDate(0, 1, 0) {
		last := cursor.AddDate(0, 1, -1)
		if last.After(end) {
			last = end
		}
		month := comparisonMonth{Day: last.Format(time.DateOnly), Opening: opening}
		for index < len(postings) && postings[index].Day <= month.Day {
			p := postings[index]
			index++
			if p.Day == "" {
				continue
			}
			balances[p.Currency] += p.Amount
			delta := convert(p.Amount, p.Currency, p.Day)
			month.Movement += delta
			if p.Transfer {
				month.Transfers += delta
				continue
			}
			var tags []string
			if p.Tags != "" {
				if err := json.Unmarshal([]byte(p.Tags), &tags); err != nil {
					return nil, fmt.Errorf("Не удалось прочитать теги операций")
				}
			}
			if tags == nil {
				tags = []string{}
			}
			report.Splits = append(report.Splits, comparisonSplit{
				ID: p.Day + "-" + strconv.Itoa(index), Account: p.Account, Day: p.Day, Category: p.Category, Tags: tags, Delta: delta,
			})
		}
		month.Closing = value(month.Day)
		month.Revaluation = month.Closing - month.Opening - month.Movement
		if math.Abs(month.Revaluation) < 1e-8 {
			month.Revaluation = 0
		}
		report.Months = append(report.Months, month)
		opening = month.Closing
	}
	return report, nil
}
