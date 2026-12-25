// Test the unpacked store ZIP in a disposable Chrome for Testing profile.
// No actual source logins. Only the optional local demo server can receive traffic.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

const [directory, screenshots, server] = process.argv.slice(2);
assert(directory && screenshots, "Provide the unpacked ZIP directory and screenshot destination");
if (server) assert.match(server, /^http:\/\/127\.0\.0\.1:\d+$/);
const extension = path.resolve(directory);
const button = (page, name) => page.getByRole("button", {name, exact: true});
const permissions = page => page.evaluate(async () => {
    const grants = await chrome.permissions.getAll();
    grants.permissions.sort();
    return grants;
});

async function screenshot(page, name) {
    await page.mouse.move(1, 1);
    await page.waitForTimeout(950);
    const png = await page.screenshot({path: path.join(screenshots, name + ".png")});
    assert.equal(png.readUInt32BE(16), 1280);
    assert.equal(png.readUInt32BE(20), 800);
    assert.equal(png[25], 2, "Expected opaque RGB screenshots");
}

async function download(page, name) {
    const [file] = await Promise.all([page.waitForEvent("download"), button(page, name).click()]);
    return JSON.parse(await fs.readFile(await file.path(), "utf8"));
}

async function run() {
    await fs.mkdir(screenshots, {recursive: true});
    const context = await chromium.launchPersistentContext("", {
        channel: "chromium", headless: true, colorScheme: "light", viewport: {width: 1280, height: 800},
        args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension, "--disable-background-networking"],
    });
    context.setDefaultTimeout(8500);
    const failures = [];
    let localRequests = 0;
    context.on("page", page => {
        page.on("pageerror", error => failures.push(error.name));
        page.on("console", msg => {
            if (msg.type() === "error") failures.push("console error on " + page.url().split("?")[0]);
        });
    });
    await context.route(/^https?:/, route => {
        const target = new URL(route.request().url());
        if (server && target.origin === server) {
            localRequests++;
            return route.continue();
        }
        failures.push("unexpected request to " + target.origin);
        return route.abort();
    });
    try {
        const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
        const url = worker.url().replace("/service-worker.js", "/index.html");
        assert.match(url, /^chrome-extension:\/\/[a-p]{32}\/index\.html$/);
        const page = await context.newPage();
        await page.goto(url);
        await button(page, "Демоотчёт без входа").waitFor();
        const granted = await permissions(page);
        assert.deepEqual(granted.origins, []);
        assert.deepEqual(granted.permissions, ["declarativeNetRequestWithHostAccess", "storage"]);
        await page.waitForFunction(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length === 4);
        const rules = await page.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
        for (const rule of rules) {
            assert.deepEqual(rule.condition.initiatorDomains, [new URL(url).hostname]);
            assert.deepEqual(rule.condition.resourceTypes, ["xmlhttprequest"]);
            assert.equal(rule.condition.requestDomains.length, 1);
            assert.equal(rule.condition.requestMethods.length, 1);
            assert.equal(rule.action.type, "modifyHeaders");
            assert.deepEqual(rule.action.requestHeaders.map(header => header.header.toLowerCase()), ["origin"]);
        }
        console.log("Installed in Chrome", context.browser().version(), "with no source access");
        const [demo] = await Promise.all([context.waitForEvent("page"), button(page, "Демоотчёт без входа").click()]);
        await button(demo, "Влияние курса").waitFor();
        await demo.getByText("Демо · вымышленные данные").waitFor();
        await screenshot(demo, "01-balances");
        await demo.emulateMedia({colorScheme: "dark"});
        await button(demo, "Кварталы").click();
        await button(demo, "Влияние курса").click();
        await screenshot(demo, "02-currency");
        await demo.emulateMedia({colorScheme: "light"});
        await demo.getByText("Доходы и расходы · RUB").evaluate(el => el.scrollIntoView({block: "start"}));
        await demo.evaluate(() => window.scrollBy(0, -110));
        await screenshot(demo, "03-categories");
        await button(demo, "Выйти из демо").click();
        await button(demo, "Демоотчёт без входа").waitFor();
        await demo.close();
        assert.equal(localRequests, 0);
        assert.deepEqual(failures, []);
        console.log("Offline demo and three store screenshots passed");

        await page.evaluate(() => {
            for (const key of ["finbase-token", "pocketbase_auth", "pending-sync-request", "finbase-auth-name"]) {
                localStorage.setItem(key, '"obsolete"');
            }
        });
        await page.reload();
        await page.locator("#finbase-url").fill("http://example.invalid");
        await page.getByRole("alert").filter({hasText: "HTTPS"}).waitFor();
        assert(await button(page, "Сохранить сервер").isDisabled());
        assert(!await page.evaluate(() => JSON.stringify(localStorage).includes("obsolete")));
        await page.locator("#finbase-url").fill(server || "https://example.invalid");
        await button(page, "Сохранить сервер").click();
        await page.locator("summary").click();
        const manual = page.locator("#finbase-token");
        assert.equal(await manual.getAttribute("type"), "password");
        let token = "synthetic-session";
        if (server) {
            const response = await fetch(server + "/api/collections/users/auth-with-password", {
                method: "POST", headers: {"Content-Type":"application/json"}, redirect: "error",
                body: JSON.stringify({identity: "user1@demo.invalid", password: "finbase-demo-password"}),
            });
            assert.equal(response.status, 200);
            token = (await response.json()).token;
        }
        await manual.fill(token);
        await button(page, "Применить токен").click();
        assert.equal(await manual.inputValue(), "");
        await page.waitForFunction(async () => !!(await chrome.storage.session.get("finbase-session"))["finbase-session"]?.token);
        assert(!await page.evaluate(t => JSON.stringify(localStorage).includes(t), token));
        await button(page, "Далее").click();
        await button(page, "Пропустить").click();
        await button(page, "Завершить настройку").click();
        await button(page, "Яндекс-Банк").click();
        await button(page, "Разрешить и загрузить счета").waitFor();
        assert.equal(localRequests, 0);
        assert.deepEqual(failures, []);
        // The native permission dialog is outside Playwright's page. Exercise
        // both application branches without granting the profile access to a site.
        await page.evaluate(() => {
            chrome.permissions.request = async request => {
                window.requested = request;
                return false;
            };
        });
        await button(page, "Разрешить и загрузить счета").click();
        await page.getByText(/Вы не дали доступ/).waitFor();
        assert.deepEqual(await page.evaluate(() => window.requested), {
            origins: ["https://bank.yandex.ru/*", "https://ourcdn-ext.prod.yb.yandex.net/*"], permissions: ["cookies"],
        });
        assert.deepEqual(await permissions(page), granted);
        assert.deepEqual(failures, []);
        await page.goto(url + "#/shops");
        await button(page, "Яндекс Лавка").click();
        await page.evaluate(() => {
            chrome.permissions.request = async () => true;
            chrome.permissions.contains = async () => true;
            chrome.permissions.remove = async () => true;
            window.fetch = async url => {
                if (url.origin !== "https://lavka.yandex.ru") throw new Error("Unexpected source");
                return Response.json({data: {isEnd: true, orders: [{
                    deliveryInfo: {status: "closed", closedAt: "2025-01-03", address: "private-location"},
                    positions: [{id: "hidden", title: "Молоко", count: 2, price: 55}],
                }]}});
            };
        });
        await button(page, "Разрешить экспорт покупок").click();
        const rows = await download(page, "Скачать покупки в JSON");
        assert.deepEqual(rows, [{name: "Молоко", date: "2025-01-03", quantity: 2, price_per_quantity: 110, import_from: "LavkaYandex"}]);
        await button(page, "Отозвать доступ к источнику").click();
        await button(page, "Разрешить экспорт покупок").waitFor();
        assert.equal(localRequests, 0);
        await page.reload(); // Restore native APIs.
        await page.goto(url + "#/settings");
        await button(page, "Импорт | Экспорт настроек").click();
        const settings = await download(page, "Сохранить настройки в JSON");
        assert("appearance-theme" in settings);
        assert(!Object.keys(settings).some(k => k.startsWith("finbase-")));
        assert(!JSON.stringify(settings).includes(token));
        assert.deepEqual(await permissions(page), granted);
        console.log("Migration, simulated permission responses and sanitized exports passed");

        if (server) {
            await page.goto(url + "#/statistics");
            await button(page, "Одна валюта").waitFor();
            await page.waitForTimeout(1000);
            assert(localRequests > 2);
            assert(!await page.evaluate(() => /finbase-token|pocketbase_auth|finbase-auth-name/.test(JSON.stringify(localStorage))));
            console.log("Local PocketBase session refresh and report requests passed");
            // A synthetic bank deliberately returns more than the selection.
            // Use a real sync window and a real disposable Finbase database.
            const writes = [];
            context.on("request", req => {
                if (req.url().startsWith(server + "/api/collections/") && req.method() === "POST" &&
                    req.url().endsWith("/records")) writes.push(req.postDataJSON());
            });
            await context.addInitScript(() => {
                if (!/^#\/(banks|sync)\b/.test(location.hash)) return;
                const nativeFetch = window.fetch.bind(window);
                chrome.permissions.request = async () => true;
                chrome.permissions.contains = async () => true;
                Object.defineProperty(chrome, "cookies", {value: {get: async () => ({value: "dummy-cookie"})}});
                window.fetch = (target, init) => {
                    if (target.hostname !== "www.tbank.ru") return nativeFetch(target, init);
                    const accounts = ["demo-one", "demo-two"];
                    if (target.pathname.endsWith("accounts_light_ib")) {
                        return Promise.resolve(Response.json({payload: accounts.map(id => ({
                            id, accountType: "Current", name: id, currency: {name: "RUB"},
                        }))}));
                    }
                    return Promise.resolve(Response.json({payload: accounts.map(account => ({
                        id: "demo-op-" + account, account, status: "OK", description: "Фрукты", cardNumber: "private-card",
                        accountAmount: {value: 79, currency: {name:"RUB"}}, operationTime: {milliseconds: Date.now()},
                    }))}));
                };
            });
            await page.goto(url + "#/banks");
            await page.reload();
            await button(page, "Т-Банк").click();
            await button(page, "Разрешить и загрузить счета").click();
            const checks = page.getByRole("checkbox");
            await checks.nth(1).uncheck();
            await checks.first().uncheck();
            const sync = button(page, "Синхронизировать в Finbase");
            assert(await sync.isDisabled());
            await checks.first().check();
            assert(!page.url().includes("demo-one"));
            const [popup] = await Promise.all([context.waitForEvent("page"), sync.click()]);
            await popup.getByText("Синхронизация завершена", {exact:true}).waitFor();
            assert(!popup.url().includes("demo-one"));
            assert.equal(writes.length, 2);
            const sent = JSON.stringify(writes);
            assert(sent.includes("demo-one") && !/demo-two|private-card|dummy-cookie/.test(sent));
            await popup.reload();
            await popup.getByText(/Срок запроса истёк/).waitFor();
            await popup.close();
            console.log("Synthetic bank to local PocketBase, selected account and single-use sync request passed");
        }
        await page.goto(url + "#/settings");
        await button(page, "Finbase и авторизация").click();
        await button(page, "Выйти").click();
        await page.waitForFunction(async () => !(await chrome.storage.session.get("finbase-session"))["finbase-session"]);
        await page.locator("summary").click();
        await manual.fill("temporary");
        await button(page, "Применить токен").click();
        await button(page, "Выйти").waitFor();
        await page.locator("#finbase-url").fill("https://other.example.invalid");
        await button(page, "Сменить сервер и выйти").click();
        await page.reload();
        await button(page, "Finbase и авторизация").click();
        await button(page, "Войти через Authelia / OIDC").waitFor();
        assert(!await page.evaluate(async () => (await chrome.storage.session.get("finbase-session"))["finbase-session"]));
        assert.deepEqual(failures, []);
        console.log("Logout, server isolation, network and console checks passed");
    } finally {
        await context.close();
    }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
