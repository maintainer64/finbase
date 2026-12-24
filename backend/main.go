package main

import (
	"log"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/osutils"

	_ "github.com/maintainer64/finbase/backend/migrations"
)

func main() {
	app := pocketbase.New()
	registerOIDC(app)
	registerSessionGuard(app)
	registerAutomation(app)
	registerOperationGroupRoutes(app)
	registerReconciliationRoutes(app)
	registerDemoCommand(app)
	registerDemoEnv(app)
	registerComparison(app)

	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		Automigrate: osutils.IsProbablyGoRun(),
	})

	if err := startFinbase(app); err != nil {
		log.Fatal(err)
	}
}
