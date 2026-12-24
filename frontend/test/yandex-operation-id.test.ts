import {describe, expect, it} from "vitest";
import {isYandexServiceOnlyOperation} from "@/shared/providers/sources/yandex-operation-id";

const feedId = (...types: string[]) =>
    `FV::false::${Buffer.from(JSON.stringify(types.map(type => ({type})))).toString("base64url")}`;

describe("Yandex Bank operation IDs", () => {
    it.each([
        "FEED_VIEW::UNQ_OHIO::::::::::false::::V4::[]::false",
        feedId("OHIO_LINKED_TXNS"),
    ])("recognizes service-only entries in both feed formats", (id) => {
        expect(isYandexServiceOnlyOperation(id)).toBe(true);
    });

    it.each([
        "FEED_VIEW::LINKED_TRUST_PURCHASE_TOKEN::::::123",
        "FEED_VIEW::UNQ_YABANK::::::123",
        feedId("DEPOT", "OHIO_LINKED_TXNS"),
        feedId("DEPOT"),
        feedId("BNPL"),
    ])("keeps bank postings, including card payments in Yandex services", (id) => {
        expect(isYandexServiceOnlyOperation(id)).toBe(false);
    });

    it.each([undefined, "FV::false::invalid!", feedId(), feedId("NEW_SOURCE")])(
        "keeps records with unknown or invalid IDs",
        (id) => expect(isYandexServiceOnlyOperation(id)).toBe(false),
    );
});
