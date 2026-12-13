import { describe, expect, test } from "vitest";

import { tile } from "./catalog-tile.js";

describe("tile", () => {
  test("renders a ready rule with escaped title and link", () => {
    const html = tile({
      status: "ready",
      href: "/rule/LCRI/overview",
      agency: "EPA",
      title: `Lead & Copper <Rule>`,
      final: "Oct 2024",
      verdicts: { adopted: 10, declined: 2 },
      asks: 100,
      changed: 40,
    });
    expect(html).toContain('href="/rule/LCRI/overview"');
    expect(html).toContain("Lead &amp; Copper &lt;Rule&gt;");
    expect(html).toContain("100");
    expect(html).toContain("changed the rule text");
  });

  test("escapes summary text on rules not built yet", () => {
    const html = tile({
      status: "summary",
      href: "/rule/FOO/overview",
      agency: "EPA",
      title: "Safe Rule",
      proposed_on: "2024-01-15",
      abstract: `<script>alert(1)</script>`,
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});