import { describe, expect, test } from "vitest";

import { requestButtonLabel, slotsFull, slotsNote } from "./ui.js";

describe("requestButtonLabel", () => {
  test("keeps the label when someone is signed in", () => {
    expect(requestButtonLabel({ me: { email: "a@b.com" } }, "Request this rule")).toBe("Request this rule");
  });

  test("sends signed-out users through sign-in first", () => {
    expect(requestButtonLabel(null, "Request this rule")).toBe("Sign in to request");
    expect(requestButtonLabel({}, "Add my request")).toBe("Sign in to request");
  });
});

describe("slotsNote", () => {
  test("is empty when signed out or counts are missing", () => {
    expect(slotsNote(null)).toBe("");
    expect(slotsNote({})).toBe("");
    expect(slotsNote({ me: { email: "a@b.com" } })).toBe("");
  });

  test("shows how many requests are left", () => {
    const html = slotsNote({ me: { email: "a@b.com" }, requests: { max: 3, open: 1 } });
    expect(html).toContain("2 of 3 requests left");
  });

  test("warns when no slots remain", () => {
    const html = slotsNote({ me: { email: "a@b.com" }, requests: { max: 3, open: 3 } });
    expect(html).toContain("No requests left");
    expect(html).toContain("sf-slots-warn");
  });
});

describe("slotsFull", () => {
  test("is false when signed out or slots remain", () => {
    expect(slotsFull(null)).toBe(false);
    expect(slotsFull({ me: { email: "a@b.com" }, requests: { max: 3, open: 2 } })).toBe(false);
  });
});