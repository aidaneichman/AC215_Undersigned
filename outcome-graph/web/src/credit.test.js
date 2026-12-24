import { describe, expect, test } from "vitest";

import { docketCredit } from "./credit.js";

describe("docketCredit", () => {
  test("credits DOCKET, with links to the dataset and the paper", () => {
    const el = new DOMParser().parseFromString(docketCredit({ docket_letters: 3 }), "text/html").body;
    expect(el.textContent).toBe("Comment text from DOCKET (Stanford et al., CC BY 4.0)");
    expect([...el.querySelectorAll("a")].map((a) => a.getAttribute("href")))
      .toEqual(["https://huggingface.co/datasets/docket-dataset-bench/docket-bench", "https://arxiv.org/abs/2611.17914"]);
  });

  test("says nothing for a rule with no letters from DOCKET", () => {
    for (const r of [undefined, null, {}, { docket_letters: 0 }]) expect(docketCredit(r)).toBe("");
  });
});
