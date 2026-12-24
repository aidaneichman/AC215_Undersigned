// The credit line on pages that show a rule's letters when some of their text came from the DOCKET dataset.
// The API sets `docket_letters` on such a rule; for every other rule this is an empty string.
export function docketCredit(rule, cls = "sf-muted") {
  if (!rule?.docket_letters) return "";
  const a = (href, text) => `<a href="${href}" target="_blank" rel="noopener" style="color:inherit">${text}</a>`;
  return `<p class="${cls}" data-credit="docket" style="font-size:12px;margin:12px 0 0">Comment text from ${a("https://huggingface.co/datasets/docket-dataset-bench/docket-bench", "DOCKET")} (${a("https://arxiv.org/abs/2611.17914", "Stanford et al.")}, CC BY 4.0)</p>`;
}
