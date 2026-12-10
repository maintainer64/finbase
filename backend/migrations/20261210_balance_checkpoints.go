package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		if _, err := app.DB().NewQuery(`CREATE TABLE finbase_balance_checkpoints (
			id INTEGER PRIMARY KEY,
			account TEXT NOT NULL,
			day TEXT NOT NULL,
			reporting_offset TEXT NOT NULL,
			created TEXT NOT NULL,
			created_by TEXT NOT NULL,
			currency TEXT NOT NULL,
			balance REAL NOT NULL,
			bank_balance REAL,
			operations TEXT NOT NULL
		)`).Execute(); err != nil {
			return err
		}
		_, err := app.DB().NewQuery(`CREATE INDEX idx_finbase_checkpoints_account
			ON finbase_balance_checkpoints (account, day DESC, id DESC)`).Execute()
		return err
	}, func(app core.App) error {
		_, err := app.DB().NewQuery("DROP TABLE finbase_balance_checkpoints").Execute()
		return err
	})
}
