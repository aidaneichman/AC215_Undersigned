# Oversight, the application

Screenshots of the running app on 2 Dec 2026, signed out, from the hosted copy (Cloud Run service `outcome-graph`, `storefront` branch). The same pages run locally at `http://localhost:8080`. The calls are what the browser sent while each page loaded. All of them answered 200.

| File | Page | API calls behind it |
|---|---|---|
| `home.png` | `/` | `GET /api/catalog`, `GET /api/rule/LCRI/ring` (one per ready rule) |
| `search.png` | `/rules?q=lead` | `GET /api/catalog?q=lead&sort=relevance`, `GET /api/catalog/federal-register?q=lead&sort=relevance` |
| `rule-overview.png` | `/rule/LCRI/overview` | `GET /api/rule/LCRI`, `/ring`, `/sections`, `/campaigns` |
| `sections.png` | `/rule/LCRI/sections` | `GET /api/rule/LCRI/sections`, `GET /api/rule/LCRI/passages?ref=PART 141/§ 141.84&offset=0` |
| `asks-table.png` | `/rules/LCRI` | `GET /api/grid/LCRI` |
| `ask.png` | `/ask/LCRI-2.1-4` | `GET /api/asks/LCRI-2.1-4` |
| `map.png` | `/rule/LCRI` | `GET /api/graph?docket=EPA-HQ-OW-2022-0801` |
| `iris.png` | `/rule/LCRI`, after asking Iris a question | `POST /api/ask`, streamed |
