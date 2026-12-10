package migrations

import (
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Структурированная пометка из CSV выписок СтатусБанка до появления колонок.
var statusbankOriginalAmount = regexp.MustCompile(`(?:^| · )Исходная сумма ([-−+]?\d+(?:[,.]\d+)?) ([A-Z]{3})(?: · |$)`)

func init() {
	m.Register(func(app core.App) error {
		transactions, err := app.FindCollectionByNameOrId("transactions")
		if err != nil {
			return err
		}
		transactions.Fields.Add(
			&core.NumberField{Name: "original_amount"},
			&core.TextField{Name: "original_currency", Max: 3, Pattern: "^[A-Z]{3}$"},
		)
		if err := app.Save(transactions); err != nil {
			return err
		}

		records, err := app.FindRecordsByFilter("transactions", "account.provider_code = 'statusbank' && original_currency = ''", "", 0, 0)
		if err != nil {
			return err
		}
		for _, record := range records {
			match := statusbankOriginalAmount.FindStringSubmatch(record.GetString("note"))
			if len(match) == 0 || !strings.HasPrefix(record.GetString("external_id"), "statusbank_") {
				continue
			}
			value := strings.NewReplacer("−", "-", ",", ".").Replace(match[1])
			amount, err := strconv.ParseFloat(value, 64)
			if err != nil || amount == 0 {
				continue
			}
			_, err = app.DB().NewQuery(`UPDATE transactions
				SET original_amount = {:amount}, original_currency = {:currency}
				WHERE id = {:id}`).Bind(dbx.Params{
				"amount": math.Copysign(math.Abs(amount), record.GetFloat("amount")), "currency": match[2], "id": record.Id,
			}).Execute()
			if err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		transactions, err := app.FindCollectionByNameOrId("transactions")
		if err != nil {
			return err
		}
		transactions.Fields.RemoveByName("original_amount")
		transactions.Fields.RemoveByName("original_currency")
		return app.Save(transactions)
	})
}
