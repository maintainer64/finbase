# Finbase on the Chrome Web Store

## Store listing

**Name** — Finbase

**Short description** — Sync accounts and transactions and manage your personal finances.

**Description**

Finbase helps you manage your personal and household budget. Import accounts and transactions from Sber, T-Bank, and Yandex Bank into your own PocketBase-backed Finbase instance. View spending, income, and balances in one tab.

- Filter transactions by account, date range, category, and tag.
- Set up categorization rules for recurring purchases.
- Review matched transfers between your accounts.
- Reconcile balances as of a selected date and view reports by period.

Finbase requires access to a running Finbase instance. Enter the server address in the extension settings, sign in to your bank's website, and start syncing. Imported data is stored on the Finbase server you selected.

**Single purpose for the Privacy tab**

Sync accounts and transactions with the selected Finbase server for personal finance tracking and reporting.

## Data and permissions for the Privacy tab

| Permission | Justification |
|---|---|
| `activeTab` | When the user opens Finbase, the extension uses the active tab URL to identify a supported bank or store and show the relevant import controls. The URL is used locally for source detection. |
| `cookies` | Finbase uses the existing browser session with the selected bank or store to authenticate a user-initiated import. The source's authentication cookies and session identifiers are used for requests to that source. |
| `declarativeNetRequest` | Finbase sets the Origin header on requests matching supported bank and store domains so their web APIs can return account, transaction, or order data during an import. |
| Host permissions | Bank and store hosts are needed to read account records, transactions, and order history when an import is started. HTTPS access also covers source resources such as the Yandex Bank CDN and Finbase servers on domains chosen by users. Loopback access supports a Finbase server running on the same device. |

**Data usage checkboxes**

- **Personally identifiable information** — name, sign-in details, and delivery addresses when present in order history.
- **Financial and payment information** — account and transaction records, balances, amounts, and currencies.
- **Authentication information** — session cookies and identifiers for selected sources, plus the Finbase access token.
- **Location** — delivery addresses returned by a store during an order-history export.
- **Web history** — the active tab URL is read locally to identify a supported source. Finbase does not maintain a browsing log.
- **Website content** — data read from selected bank and store sites, including order history.

The privacy policy is in [privacy.md](privacy.md). Host it at a publicly accessible HTTPS URL and enter that URL in the listing. Update the Privacy disclosures whenever the extension's data practices change. [Chrome Web Store user data policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)

## First release by direct link

1. Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) with a developer account that has two-step verification enabled.
2. Create an item and upload `finbase-chrome-web-store-vX.Y.Z.zip`. The standard `finbase-extension-vX.Y.Z.zip` keeps the layout used for local installation. The Web Store ZIP has `manifest.json` at its root. [Prepare your extension package](https://developer.chrome.com/docs/webstore/prepare)
3. Fill out the Store listing and Privacy tabs. Upload the [128×128 icon](../frontend/public/icons/icon-128.png) and screenshots of the interface with demo data at 1280×800 or 640×400. In the reviewer instructions, describe how to start Finbase with the demo database in the README. If sign-in is required, you can provide access to a separate demo instance. [Store listing guidelines](https://developer.chrome.com/docs/webstore/best-listing)
4. Under Distribution, select **Unlisted** and submit the extension for review. Once approved, share the link from the dashboard. Anyone with the link can open the listing and install the extension. [Visibility options](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

For the reviewer notes, explain that Yandex Bank sync reads files from the bank's website as text to extract GraphQL request identifiers. The ZIP includes the extension's executable code. Before submitting, test installing the extension in a clean Chrome profile, signing in, syncing, and opening it again after restarting the browser. [Review preparation tips on Habr (in Russian)](https://habr.com/ru/companies/kts/articles/1050500/) · [Google's remotely hosted code requirements](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code)

If you installed Finbase using **Load unpacked** and the Chrome Web Store assigns a different extension ID, use Settings to connect the Web Store installation to the same server. Browser settings are tied to the extension ID.

To build the ZIP locally, run these commands from the repository root. For an existing release, use its Git tag.

```bash
(cd frontend && pnpm install --frozen-lockfile && pnpm build)
tag="v$(jq -r .version frontend/public/manifest.json)"
bash scripts/build-chrome-web-store.sh "$tag" frontend/build release-assets
```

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
