package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		_, err := app.DB().NewQuery(`CREATE TABLE exchange_rates (
			currency TEXT NOT NULL,
			day TEXT NOT NULL,
			effective_day TEXT NOT NULL CHECK (effective_day <= day),
			rubles REAL NOT NULL CHECK (rubles > 0),
			source TEXT NOT NULL,
			PRIMARY KEY (currency, day)
		) WITHOUT ROWID`).Execute()
		return err
	}, func(app core.App) error {
		_, err := app.DB().NewQuery("DROP TABLE exchange_rates").Execute()
		return err
	})
}
