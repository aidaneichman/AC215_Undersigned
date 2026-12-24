import { describe, expect, test } from "vitest";

import { tile } from "./rules-tile.js";

const SIGNED_IN = { me: { email: "a@b.com" } };
const RULE = { href: "/rule/FOO/overview", docket: "EPA-HQ-OW-2024-0001", agency: "EPA", title: "Foo Rule", proposed_on: "2024-01-15" };

/** The card parsed as a page, so tests read text and attributes the way a browser would. */
const card = (r, w = SIGNED_IN) => new DOMParser().parseFromString(tile({ ...RULE, ...r }, w), "text/html").body;

describe("tile on /rules", () => {
  test("a ready rule shows its record and opens the rule", () => {
    const el = card({ status: "ready", final: "Oct 2024", verdicts: { adopted: 10, declined: 2 }, asks: 1200, changed: 40 });
    expect(el.textContent).toContain("Final Oct 2024");
    expect(el.textContent).toContain("1,200 asks");
    expect(el.textContent).toContain("40 changed the rule text");
    expect(el.querySelector(".acts a").getAttribute("href")).toBe("/rule/FOO/overview");
    expect(el.querySelector("[data-req]")).toBeNull();
  });

  test("a requested rule can be joined, or tracked by someone who already asked", () => {
    const request = { state: "collect", label: "Collecting comments", n: 1, mine: false };
    const el = card({ status: "requested", request });
    expect(el.textContent).toContain("1 person asked");
    expect(el.querySelector("[data-req]").dataset.req).toBe(RULE.docket);
    expect(el.querySelector("[data-req]").textContent).toBe("Add my request");

    const mine = card({ status: "requested", request: { ...request, n: 2, mine: true } });
    expect(mine.textContent).toContain("2 people asked");
    expect(mine.querySelector("[data-req]")).toBeNull();
    expect(mine.querySelector(".acts a").getAttribute("href")).toBe(`/requests?d=${RULE.docket}`);
  });

  test("a rule not built yet shows its abstract and the days left to comment", () => {
    const el = card({ status: "summary", stage: "open", days_left: 0, comments_close: "2024-03-01", abstract: "Limits lead." });
    expect(el.querySelector(".abs").textContent).toBe("Limits lead.");
    expect(el.textContent).toContain("0 days left to comment");
    expect(el.querySelector("[data-req]").textContent).toBe("Request this rule");
    expect(card({ status: "summary" }).querySelector(".abs").textContent).toContain("No abstract");
  });

  test("a rule listed from DOCKET says so, with the status and buttons of any rule not built yet", () => {
    const el = card({ status: "summary", stage: "final", final_on: "2020-08-13", source: "docket" });
    expect(el.querySelector(".abs").textContent).toBe("No abstract yet. This rule was listed from the DOCKET dataset.");
    expect(el.textContent).toContain("Final");
    expect(el.querySelector("[data-req]").textContent).toBe("Request this rule");
    expect(card({ status: "summary", source: "federal_register" }).querySelector(".abs").textContent).toBe("No abstract in the Federal Register entry.");
  });

  test("signed out, the request button asks for a sign-in", () => {
    expect(card({ status: "summary" }, null).querySelector("[data-req]").textContent).toBe("Sign in to request");
  });

  test("text from the API cannot add markup", () => {
    const bad = `"><img src=x onerror=alert(1)>`;
    const el = card({ status: "summary", title: bad, agency: bad, docket: bad, href: bad, abstract: bad });
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("h3").textContent).toBe(bad);
    expect(el.querySelector("[data-req]").dataset.req).toBe(bad);
    const asked = card({ status: "requested", request: { state: "collect", label: bad, n: 1 } });
    expect(asked.querySelector("img")).toBeNull();
  });
});
