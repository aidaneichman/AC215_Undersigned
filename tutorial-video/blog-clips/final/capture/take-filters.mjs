// Zooming, filters, the list, search and switching rules.
import { openTake, openRule, SITE, W, H } from "./lib.mjs";
const T = await openTake("filters");
const { page } = T;
await openRule(T);
await T.mark("zoom", { graph: "#graph" });
await T.toNode("ask:5.2.1:0", .9);
await T.wheel(-120, 5); await T.hold(.9);
await T.drag(-150, -120, 1.1); await T.hold(.4);
await T.moveTo("#reset-view", .6); await T.mark("reset", { b: "#reset-view" }); await T.click(); await T.hold(.9);
// filters
await T.mark("legend", { legend: "#legend", keys: "#legend .lg-row", all: "#f-all" });
await T.moveTo('#legend .key[data-v="adopted"]', .7); await T.click(); await T.hold(1.1);
await T.mark("fAdopted", { b: '#legend .key[data-v="adopted"]', count: "#f-count" });
await T.moveTo('#legend .key[data-v="declined"]', .5); await T.click(); await T.hold(1.1);
await T.mark("fDeclined", { b: '#legend .key[data-v="declined"]', count: "#f-count" });
await T.moveTo('#legend .key[data-v="declined"]', .1); await T.click(); await T.hold(.3);
await T.moveTo("#f-changed", .5); await T.click(); await T.hold(1.2);
await T.mark("fChanged", { b: "#f-changed", count: "#f-count" });
await T.moveTo("#f-changed", .1); await T.click();
await T.moveTo("#f-group .dd-btn", .5); await T.click(); await T.hold(.7);
await T.mark("group", { menu: "#f-group .dd-menu", btn: "#f-group .dd-btn" });
await T.moveTo('#f-group .dd-opt[data-v="utility"]', .6); await T.hold(.3); await T.click(); await T.hold(1);
await T.mark("groupOn", { count: "#f-count", list: ".lg-list" });
await T.moveTo(".lg-list", .5); await T.click({ settle: 900 }); await T.hold(.3); await T.settle(400);
await T.mark("list", { panel: "#panel", title: "#inspect .ins-title", head: "#inspect .list-head", tools: "#inspect .list-tools", first: "#inspect .li" });
await T.hold(1.8);
await T.moveTo("#inspect .li", .5); await T.scrollIn("#inspect", 900, 2.2); await T.hold(.3);
await page.evaluate(() => { document.querySelector("#inspect").scrollTop = 0; });
await T.moveTo("#l-clear", .6); await T.click(); await T.hold(.6);
// search
await T.moveTo("#search", .7); await T.click(); await T.type("hazard", 3); await T.settle(400); await T.hold(1);
await T.mark("search", { box: "#searchbox", results: "#results" });
await T.hold(1);
await T.moveTo("#results .res", .5); await T.hold(.3); await T.click({ settle: 900 }); await T.hold(.3); await T.settle(400);
await T.mark("searched", { title: "#inspect .ins-title", panel: "#panel" });
await T.hold(2);
await T.moveTo("#rules a:last-child", .8); await T.mark("rules", { nav: "#rules" }); await T.hold(1.3);
await T.done();
