# Finbase в Chrome Web Store

Публикуйте ZIP с префиксом `finbase-chrome-web-store-`. В нём `manifest.json` находится в корне. Картинки и текст для карточки загружаются отдельно. Обычный архив GitHub для ручной установки устроен иначе.

## Карточка на русском языке

**Название** — Finbase

**Краткое описание из манифеста**

Импорт операций и анализ личных финансов на вашем сервере Finbase. Экспорт покупок и демоотчёт доступны без сервера.

**Описание для магазина**

Finbase помогает вести личный бюджет на собственном сервере. Откройте демоотчёт без входа и посмотрите, как менялись остатки по месяцам, какие категории выросли за год и сколько добавило или убавило изменение курса. В демо используются вымышленные данные.

Для работы со своими счетами нужен сервер Finbase на базе PocketBase и личный доступ к нему. Укажите адрес в настройках и войдите через настроенный на сервере OIDC или примените личный токен. Для удалённого сервера нужен HTTPS. После перезапуска браузера потребуется войти снова.

Войдите на сайт своего банка в том же профиле Chrome. В Finbase выберите источник, разрешите загрузку счетов и проверьте, какие счета отмечены. По кнопке синхронизации расширение отправит выбранные записи на указанный сервер. Пользователи общей базы могут видеть записи друг друга. Доступ к каждому источнику можно отозвать.

Поддерживаются Т-Банк, Сбер и Яндекс Банк. Можно импортировать операции из CSV, присваивать категории и метки, сверять остатки, находить переводы между счетами и сравнивать доходы и расходы. В отдельном отчёте изменение остатков разделено на движение денег и влияние курса.

Покупки в Яндекс Лавке и Жизньмарте можно скачать для учёта расходов в локальный файл JSON без подключения к Finbase. Адреса доставки в файл не попадают.

Finbase — независимый проект. Банки и магазины не являются издателями расширения. Работа импорта зависит от доступности сайтов, действующего входа и формата ответов соответствующих сервисов.

## Privacy practices

**Single purpose**

Help users maintain their personal budget by importing and reviewing their own financial records, including exporting purchases for expense tracking.

**Permission justifications**

| Permission | Text for the reviewer |
| --- | --- |
| `storage` | Keep the Finbase login and single-use sync handoff in trusted Chrome session memory across the popup, tabs and sync window. No credentials are put in settings exports or Chrome Sync. |
| `declarativeNetRequestWithHostAccess` | Set the Origin request header required by selected source APIs. Four rules apply only to requests initiated by this extension, constrained by destination, HTTPS API path and method. They do not intercept browsing, change responses, redirect traffic or apply to other pages. Chrome also requires the optional host grant. |
| `cookies` (optional) | For a user-selected source only, read the T-Bank session ID or LifeMart authorization value to make authenticated requests to that service, or derive a stable Yandex account ID from the login. No source cookie is sent to Finbase. |
| Optional host access | User-initiated imports only. www.tbank.ru provides accounts and operations. Sber uses online.sberbank.ru and varying subdomains for account discovery and history. bank.yandex.ru provides accounts and transactions. ourcdn-ext.prod.yb.yandex.net supplies static text containing request IDs. lavka.yandex.ru provides orders. lifemart.ru provides the session for api.lifemart.ru order requests. Only the selected source is requested. The user's Finbase server uses standard CORS with no host grant. |

**Remote code** — No. The package includes all executable logic. Yandex Bank integration downloads site resources including JavaScript files as text and extracts allowlisted GraphQL operation names and hexadecimal identifiers. It never runs those files, imports remote modules or builds code from their content. See [the reader](../frontend/src/shared/providers/sources/yandex-bank-queries.ts) and [Google’s remote-code guidance](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code).

**Data disclosures** — Use the current [Privacy practices form](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq). Disclose the following data handled by the extension, including optional flows.

- **Personally identifiable information** includes the display name, email, user and account identifiers, optional label and counterparties.
- **Financial and payment information** includes bank, transaction, balance and purchase records.
- **Authentication information** includes source session identifiers, the Finbase access token and optional OIDC sign-in.
- **Personal communications** can include the message attached to a bank transfer in its payment description.
- **Location** can occur in a store response as a delivery address. The extension does not retain the address or export it.
- **Website content** includes the selected source's account or order information and bank page metadata.

Finbase does not access browsing history, track user activity or request health information. Check the dashboard's definitions and certify Limited Use, no sale, no unrelated use and no creditworthiness or lending use only if accurate for the published service.

**Privacy policy URL** — [https://github.com/maintainer64/finbase/blob/main/docs/privacy.md](https://github.com/maintainer64/finbase/blob/main/docs/privacy.md)

**Support** — [Finbase issues](https://github.com/maintainer64/finbase/issues). Do not request or post private records or login details in public issues.

## Test instructions for Google

Open Finbase and select “Демоотчёт без входа” on the first screen. No account, server or site permissions are needed for the offline demo. In the new tab select “Кварталы” and “Влияние курса”, switch periods and scroll down to the income and expense charts. Choose “Выйти из демо” to exit.

To inspect the source flow, skip the first two setup steps with “Пропустить”, then select “Завершить настройку”. Select “Банки” and a source. The disclosure identifies data used and the destination. Choose “Разрешить и загрузить счета” and deny the Chrome prompt to verify that access is optional. A successful bank import requires the user's own active session at that bank and a user-configured Finbase server. Store exports are local. No developer, customer or bank credentials are bundled.

Finbase is self-hosted. For a separate test server, use the local demo instructions below. Open “Настройки” → “Finbase и авторизация”, enter the local URL, click “Сохранить сервер”, expand “Ручной токен для диагностики” and paste a temporary demo user token, then click “Применить токен”. Click Finbase in the header to open the full app. Review “Обзор” and “Данные”. “Выйти” clears the extension login. No bank access is needed for the demo database.

## Проверка в отдельной локальной базе

Из корня проекта выполните команды в отдельном терминале. Используйте только временную базу на этом компьютере. Не открывайте её в интернет.

```bash
cd backend
demo_dir="$(mktemp -d)"
go run . demo --dir="$demo_dir" --days=385
go run . serve --dir="$demo_dir" --http=127.0.0.1:8090
```

Адрес сервера — `http://127.0.0.1:8090`. Во втором терминале можно получить временный токен вымышленного пользователя. Используйте результат только в локальной установке. Остановите сервер после проверки.

```bash
curl -fsS http://127.0.0.1:8090/api/collections/users/auth-with-password \
  -H 'Content-Type: application/json' \
  -d '{"identity":"user1@demo.invalid","password":"finbase-demo-password"}' | jq -r .token
```

## Сборка и проверка перед загрузкой

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm audit
pnpm exec tsc --noEmit
pnpm lint
pnpm test
pnpm build
tag="v$(node -p "require('./package.json').version")"
out=../release-assets
bash ../scripts/build-chrome-web-store.sh "$tag" build "$out"
unpacked="$(mktemp -d)"
unzip -q "$out/finbase-chrome-web-store-$tag.zip" -d "$unpacked"
pnpm exec playwright install chromium --no-shell
node scripts/test-store.cjs "$unpacked" "$out/screenshots"
```

Если запущен указанный выше локальный стенд, добавьте третьим аргументом `http://127.0.0.1:8090` к команде `node scripts/test-store.cjs`. Это дополнительно проверит реальную сессию PocketBase и запишет вымышленные операции в тестовую базу. Запускайте с новой базой. Доступ к источникам и ответы банка и магазина имитируются. Проверки ZIP и браузера также запускаются в CI. Скрипт `node scripts/store-art.cjs "$out"` отдельно перерисовывает значки в исходниках и две промокартинки. После его запуска пересоберите архив.

## Первая публикация

1. Проверьте [регистрацию разработчика](https://developer.chrome.com/docs/webstore/register), двухэтапную аутентификацию, подтверждённый контакт и сведения издателя. В [панели разработчика](https://chrome.google.com/webstore/devconsole) создайте новый объект и загрузите проверенный ZIP. Для существующего объекта используйте его карточку и увеличенную версию.
2. Заполните описание, язык интерфейса (русский), подходящую категорию и контакты. Загрузите значок 128×128 и снимки 1280×800 с вымышленными данными. Дополнительно доступны промокартинки 440×280 и 1400×560. См. [требования к изображениям](https://developer.chrome.com/docs/webstore/images).
3. Заполните Privacy practices и [Test instructions](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions). Проверьте, что ссылка на политику открывается без входа. Если модератору нужен доступ к размещённой базе, предоставьте в защищённом поле панели отдельную учётную запись только с вымышленными данными. Не раскрывайте доступ к личным счетам.
4. Для доступности в поиске выберите **Public** в [Distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution) и укажите территории. Перед отправкой проверьте работу разрешений, входа и импорта в своём профиле. Отправьте на [проверку Google](https://developer.chrome.com/docs/webstore/review-process) из аккаунта издателя. Решение принимает Google.

После установки из магазина ID расширения может отличаться от ID локальной сборки. Подключите ту же базу в новой установке. Не запускайте одновременный импорт из двух установок.

## Automatic updates from GitHub

The [Release workflow](../.github/workflows/release.yml) builds a Web Store ZIP for stable `vX.Y.Z` tags. After the GitHub release succeeds, a separate job submits the same ZIP to the Chrome Web Store for review. Google publishes the update after approval. The installation link stays the same, and Chrome automatically updates copies installed from the store. [Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api)

Set up the connection once after publishing the first release manually.

1. Enable the Chrome Web Store API in Google Cloud, create a service account, and add its email address under **Account** in the Developer Dashboard. Find the publisher ID under **Publisher → Settings** and the extension ID on the **Package** tab. [Set up a service account](https://developer.chrome.com/docs/webstore/service-accounts)
2. Set up Google Workload Identity Federation for GitHub Actions through the service account. Map `google.subject=assertion.sub` and `attribute.repository_id=assertion.repository_id`. Restrict the provider to the numeric repository ID and the release workflow file using the condition below. Grant the repository's `principalSet` the `roles/iam.workloadIdentityUser` role on the service account. GitHub uses a short-lived token without storing a service account key in the repository. [Set up GitHub OIDC](https://github.com/google-github-actions/auth#setting-up-workload-identity-federation)
3. In the repository, open **Settings → Secrets and variables → Actions → Variables** and add the variables below. Set `CWS_PUBLISH_ENABLED` after checking the other values.

```text
assertion.repository_id == 'REPOSITORY_ID' &&
(
  assertion.workflow_ref.startsWith('maintainer64/finbase/.github/workflows/release.yml@refs/tags/v') ||
  assertion.workflow_ref == 'maintainer64/finbase/.github/workflows/release.yml@refs/heads/main'
)
```

Replace `REPOSITORY_ID` with the number returned by `gh api repos/maintainer64/finbase --jq .id`. The condition for `main` lets you manually rerun a release for an existing tag.

| Variable | Value |
|---|---|
| `CWS_PUBLISHER_ID` | Publisher ID from the Developer Dashboard |
| `CWS_EXTENSION_ID` | 32-character extension ID |
| `CWS_WORKLOAD_IDENTITY_PROVIDER` | Full provider name, such as `projects/NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER` |
| `CWS_SERVICE_ACCOUNT` | Email address of the linked Google Cloud service account |
| `CWS_PUBLISH_ENABLED` | `true` |

To publish a new release, bump the version in `frontend/package.json` and `frontend/public/manifest.json`, then push the matching Git tag. If the previous update is still under review, wait for that review to finish and rerun the **Publish to Chrome Web Store** job. You can check the review status in the Developer Dashboard.
