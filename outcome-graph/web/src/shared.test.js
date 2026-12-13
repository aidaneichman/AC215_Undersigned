import { describe, expect, test } from "vitest";

import { esc } from "./shared.js";

describe("esc", () => {
  test("escapes HTML metacharacters", () => {
    expect(esc(`a&b<c>d"e`)).toBe("a&amp;b&lt;c&gt;d&quot;e");
  });

  test("coerces null and undefined to empty strings", () => {
    expect(esc(null)).toBe("");
    expect(esc(undefined)).toBe("");
  });
});