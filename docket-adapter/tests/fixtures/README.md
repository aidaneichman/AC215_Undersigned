Made by hand for the tests. No row here is from DOCKET, Regulations.gov or a real person.

- `bulk.csv`: the older bulk file's shape. `{NUL}` stands for a NUL byte; conftest.py puts the byte
  in and gzips it.
- `release.json`: the full release's tables, table name to rows. conftest.py writes them as parquet.
