# Finbase demo for Chrome Web Store review

Finbase runs as a Chrome extension connected to a self-hosted PocketBase server. The steps below run a demo on your own computer with generated accounts, balances, and transactions. They use a local demo account, so a bank account is required only to test live imports.

## Start the demo server

With Git and Go 1.26.2 or newer, run these commands in a terminal. Leave the server running while you test.

```bash
git clone --branch chrome-web-store-review --single-branch https://github.com/maintainer64/finbase.git finbase-review
cd finbase-review/backend
FINBASE_DEMO=true go run . serve --http=127.0.0.1:8080 --dir=./review-data
```

Wait for the message that the demo data is ready. In a second terminal, sign in to the local demo account and copy the `token` value from the JSON response.

```bash
curl -fsS http://127.0.0.1:8080/api/collections/users/auth-with-password \
  -H 'Content-Type: application/json' \
  --data '{"identity":"user1@demo.invalid","password":"finbase-demo-password"}'
```

## Open the extension

1. Open the Finbase extension. On the first setup screen, enter `http://127.0.0.1:8080` in **Адрес PocketBase** (PocketBase address). You can also find this field in **Настройки** (Settings).
2. Expand **Ручной токен для диагностики** (Manual token for diagnostics) and paste the local demo token into the **PocketBase JWT** field. Click **Далее** (Next) to finish setup.
3. Click **Finbase** in the top left to open the full interface. Open **Обзор** (Overview) to see accounts, balances, income, and spending. Open **Данные** (Data) to inspect sample transactions and try account and category filters.
4. To check the import entry point, open **Банки** (Banks). Finbase offers import controls when a supported bank is open. Live imports run when you start them in an authenticated session on the selected source.

The demo credentials belong to the generated local database. Stop the server with Ctrl+C when you finish.
