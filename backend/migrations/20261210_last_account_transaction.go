package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		accounts, err := app.FindCollectionByNameOrId("accounts")
		if err != nil {
			return err
		}
		accounts.Fields.Add(&core.DateField{Name: "last_transaction_at"})
		if err := app.Save(accounts); err != nil {
			return err
		}
		_, err = app.DB().NewQuery(`UPDATE accounts SET last_transaction_at = coalesce(
			(SELECT max(date) FROM transactions WHERE account = accounts.id), '')`).Execute()
		return err
	}, func(app core.App) error {
		accounts, err := app.FindCollectionByNameOrId("accounts")
		if err != nil {
			return err
		}
		accounts.Fields.RemoveByName("last_transaction_at")
		return app.Save(accounts)
	})
}
