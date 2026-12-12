"""What the load test requests. Read-only pages and API calls that need no database and call no
model: no sign-in, no Iris or coach, nothing that posts. tests/test_loadtest.py checks this list."""

DOCKETS = ["EPA-HQ-OW-2022-0801", "EPA-HQ-OW-2022-0114", "EPA-HQ-OW-2017-0300"]
QUERIES = ["lead", "service line", "PFAS", "monitoring", "small systems", "cost", "utility"]

# (weight, name, path template). {docket} and {q} are filled in per request.
REQUESTS = [
    (6, "/api/search", "/api/search?q={q}&docket={docket}"),
    (2, "/api/graph", "/api/graph?docket={docket}"),
    (2, "/api/stakeholders", "/api/stakeholders?docket={docket}"),
    (1, "/api/dockets", "/api/dockets"),
    (1, "/api/health", "/api/health"),
    (1, "/", "/"),
    (1, "/rule/PFAS", "/rule/PFAS"),
]
