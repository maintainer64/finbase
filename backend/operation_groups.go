package main

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

type scopedOperationGroup struct {
	ID                string  `db:"id" json:"id"`
	Key               string  `db:"group_key" json:"group_key"`
	Name              string  `db:"name" json:"name"`
	TransactionType   string  `db:"transaction_type" json:"transaction_type"`
	TransactionsCount int     `db:"transactions_count" json:"transactions_count"`
	Total             float64 `db:"total" json:"total"`
	FirstDate         string  `db:"first_date" json:"first_date"`
	LastDate          string  `db:"last_date" json:"last_date"`
}

func registerOperationGroupRoutes(app *pocketbase.PocketBase) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.Router.GET("/api/finbase/operation-groups", listScopedOperationGroups).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func listScopedOperationGroups(e *core.RequestEvent) error {
	query := e.Request.URL.Query()
	rawAccounts := query.Get("accounts")
	if rawAccounts == "" || len(rawAccounts) > 16000 {
		return e.BadRequestError("Укажите счета для группировки операций", nil)
	}
	accountIDs, err := json.Marshal(strings.Split(rawAccounts, ","))
	if err != nil {
		return err
	}
	page, _ := strconv.Atoi(query.Get("page"))
	perPage, _ := strconv.Atoi(query.Get("perPage"))
	if page < 1 || page > 1_000_000 || perPage < 1 || perPage > 100 {
		return e.BadRequestError("Некорректная страница списка операций", nil)
	}

	const accountCondition = " AND t.account IN (SELECT value FROM json_each({:accounts}))"
	groupQuery := operationGroupsSQL(accountCondition)
	var total int
	err = e.App.DB().NewQuery("SELECT count(*) FROM (" + groupQuery + ")").
		Bind(dbx.Params{"accounts": string(accountIDs)}).Row(&total)
	if err != nil {
		return err
	}
	items := make([]scopedOperationGroup, 0)
	err = e.App.DB().NewQuery("SELECT * FROM (" + groupQuery + `) ORDER BY transactions_count DESC, group_key
		LIMIT {:limit} OFFSET {:offset}`).Bind(dbx.Params{
		"accounts": string(accountIDs), "limit": perPage, "offset": (page - 1) * perPage,
	}).All(&items)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{
		"page": page, "perPage": perPage, "totalItems": total,
		"totalPages": (total + perPage - 1) / perPage, "items": items,
	})
}
