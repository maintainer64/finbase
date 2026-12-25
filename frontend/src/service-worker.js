// Replace pre-1.9 rules on update. Only Finbase's own API requests may match.
// Chrome also requires the user to have granted the relevant optional host.
const sources = [
    ["online.sberbank.ru", "https://online.sberbank.ru", "post",
        String.raw`^https://([a-z0-9-]+\.)*online\.sberbank\.ru/([^?#]*/)?(main-screen/rest/v2/m1/web/section/meta|uoh-bh/v1/operations/list)$`],
    ["bank.yandex.ru", "https://bank.yandex.ru", "post",
        String.raw`^https://bank\.yandex\.ru/(web-[\w-]+-bff/api/)?graphql\?operationId=[a-f0-9]{64}$`],
    ["lavka.yandex.ru", "https://lavka.yandex.ru", "get",
        String.raw`^https://lavka\.yandex\.ru/api/v1/orders/v1/history/list\?`],
    ["api.lifemart.ru", "https://lifemart.ru", "get",
        String.raw`^https://api\.lifemart\.ru/api/orders/list\?`],
];

chrome.runtime.onInstalled.addListener(() => {
    const addRules = sources.map(([domain, origin, method, regexFilter], index) => ({
        id: index + 1,
        priority: 1,
        action: {
            type: "modifyHeaders",
            requestHeaders: [{header: "origin", operation: "set", value: origin}],
        },
        condition: {
            initiatorDomains: [chrome.runtime.id],
            requestDomains: [domain],
            resourceTypes: ["xmlhttprequest"],
            requestMethods: [method],
            regexFilter,
        },
    }));
    void chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [1, 2, 3, 4],
        addRules,
    });
});
