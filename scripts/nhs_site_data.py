"""Write the GP practice lookup's data from the NHS antibiotic prescribing pipeline.

    python scripts/nhs_site_data.py PIPELINE_DIR

Reads PIPELINE_DIR/data/nhs.duckdb (24 months, built by the pipeline's backfill and
transform.build) and writes data/nhs-practices.json for projects/nhs-antibiotic-prescribing.html.
"""
import json
import re
import sys
from pathlib import Path

import duckdb
import pandas as pd

MONTHS = 24
THRESHOLD = 1.5  # must match analysis/persistent_outliers.sql in the pipeline
OUT = Path(__file__).resolve().parents[1] / "data" / "nhs-practices.json"


def read_scores(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    scores = con.execute("SELECT month, PRACTICE_CODE AS code, ratio FROM scores").df()
    if scores.duplicated(["month", "code"]).any():
        raise RuntimeError("A practice has more than one score in a month")
    months = sorted(scores["month"].unique())
    expected = [p.strftime("%Y%m") for p in pd.period_range(end=pd.Period(months[-1], "M"), periods=MONTHS, freq="M")]
    if months != expected:
        raise RuntimeError(f"Expected {MONTHS} consecutive months, found {months}")
    return scores


def read_names(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    # The latest name and ICB for each practice: names and ICB boundaries change over the window.
    return con.execute("""
        SELECT PRACTICE_CODE AS code,
               arg_max(PRACTICE_NAME, month) AS name,
               arg_max(ICB_NAME, month) AS icb
        FROM raw.epd_antibiotics
        GROUP BY PRACTICE_CODE
    """).df().set_index("code")


def count_outliers(con: duckdb.DuckDBPyConnection, pipeline: Path) -> int:
    sql = (pipeline / "analysis" / "persistent_outliers.sql").read_text()
    return len(con.execute(sql).fetchall())


def readable(name: str) -> str:
    # NHSBSA names are upper case: "ST JOHN'S (BURTON) SURGERY" -> "St John's (Burton) Surgery"
    words = re.sub(r"[a-z]+(?:'[a-z]+)?", lambda m: m.group(0).capitalize(), name.strip().lower())
    return re.sub(r"\bNhs\b", "NHS", words)


def practice_rows(scores: pd.DataFrame, names: pd.DataFrame) -> list[list]:
    ratios = scores.pivot(index="code", columns="month", values="ratio").reindex(columns=sorted(scores["month"].unique()))
    rank = ratios.dropna().mean(axis=1).rank(ascending=False, method="min").astype(int)
    rows = [[
        code,
        readable(names.at[code, "name"]),
        readable(names.at[code, "icb"]),
        [None if pd.isna(v) else round(float(v), 2) for v in values],
        int(rank[code]) if code in rank.index else None,
        # Above the threshold, judged on the unrounded ratio: a rounded 1.50 can be either side of it.
        "".join("1" if v > THRESHOLD else "0" for v in values.fillna(0)),
    ] for code, values in ratios.iterrows()]
    return sorted(rows, key=lambda r: r[1])


def label(month: str) -> str:
    return f"{month[:4]}-{month[4:]}"


def export(pipeline: Path) -> None:
    with duckdb.connect(str(pipeline / "data" / "nhs.duckdb"), read_only=True) as con:
        scores = read_scores(con)
        names = read_names(con)
        outliers = count_outliers(con, pipeline)
    rows = practice_rows(scores, names)
    ranked = sum(1 for r in rows if r[4] is not None)
    months = [label(m) for m in sorted(scores["month"].unique())]
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps({"months": months, "threshold": THRESHOLD, "outliers": outliers,
                               "ranked": ranked, "practices": rows},
                              separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{months[0]} to {months[-1]}: {outliers} persistent outliers, {ranked} practices with all "
          f"{MONTHS} months, {len(rows)} practices in total. Wrote {OUT}")


if __name__ == "__main__":
    export(Path(sys.argv[1]))
