import pandas as pd

import catalog
from conftest import WATER, tables


def test_water_first_then_comments_and_only_dockets_with_both_rules():
    c = catalog.build(tables()["dockets"])
    assert c.docket_id.tolist() == [WATER, "FAA-2099-0004", "FAA-2099-0002"]  # the notice is out
    assert c.epa_water.tolist() == [True, False, False]
    assert c.comments.tolist() == [4, 9, 1]
    assert (c.proposed_on[0], c.final_on[0]) == ("2098-11-01", "2099-06-01")
    assert set(c.response_document) == {"unknown"}


def test_main_writes_the_file(cache, tmp_path, capsys):
    out = tmp_path / "catalog.parquet"
    args = ["--dockets", str(cache / "dockets" / "part.parquet"), "--out", str(out)]
    assert catalog.main(args) == 0
    assert list(pd.read_parquet(out).columns) == catalog.COLUMNS
    assert "EPA Office of Water: 1 rules, 1 with comments" in capsys.readouterr().out
    assert catalog.main(["--dockets", str(tmp_path / "none")]) == 1
