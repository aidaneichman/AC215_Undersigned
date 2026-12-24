Made by hand for the tests. No row here is from DOCKET, Regulations.gov or a real person.

- `bulk.csv`: the older bulk file's shape. `{NUL}` stands for a NUL byte; conftest.py puts the byte
  in and gzips it.
- `release.json`: the full release's tables, table name to rows. conftest.py writes them as parquet.
- `attachments.json`: one attachment of each kind, for the choice of the main one.
- `people.txt`: names that must not survive masking, one per line, as `merge.py --must-not-survive`
  reads them.
