"""Publish the NHS antibiotic prescribing pipeline's latest results for the site.

    python scripts/nhs_site_data.py window
        Prints start=YYYYMM and end=YYYYMM for the latest 24 months NHSBSA has published.

    python scripts/nhs_site_data.py export PIPELINE_DIR
        Reads the pipeline's DuckDB database (built for exactly those 24 months) and writes
        data/nhs-latest.json (the headline figure) and data/nhs-practices.json (the lookup).
"""
import json
import re
import sys
from pathlib import Path

import duckdb
import pandas as pd
import requests

MONTHS = 24
THRESHOLD = 1.5  # must match analysis/persistent_outliers.sql in the pipeline
PACKAGE = "https://opendata.nhsbsa.net/api/3/action/package_show?id=english-prescribing-dataset-epd-with-snomed-code"
OUT_DIR = Path(__file__).resolve().parents[1] / "data"


def latest_month() -> str:
    response = requests.get(PACKAGE, timeout=60)
    response.raise_for_status()
    names = [r["name"] for r in response.json()["result"]["resources"]]
    months = [m.group(1) for n in names if (m := re.fullmatch(r"EPD_SNOMED_(\d{6})", n))]
    if not months:
        raise RuntimeError("NHSBSA lists no EPD_SNOMED months")
    return max(months)


def window(end: str) -> list[str]:
    periods = pd.period_range(end=pd.Period(end, "M"), periods=MONTHS, freq="M")
    return [p.strftime("%Y%m") for p in periods]


def read_scores(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    scores = con.execute("SELECT month, PRACTICE_CODE AS code, ratio FROM scores").df()
    if scores.duplicated(["month", "code"]).any():
        raise RuntimeError("A practice has more than one score in a month")
    months = sorted(scores["month"].unique())
    if months != window(months[-1]):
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
    return re.sub(r"[a-z]+(?:'[a-z]+)?", lambda m: m.group(0).capitalize(), name.strip().lower())


def practice_rows(scores: pd.DataFrame, names: pd.DataFrame) -> list[list]:
    ratios = scores.pivot(index="code", columns="month", values="ratio").reindex(columns=sorted(scores["month"].unique()))
    complete = ratios.dropna()
    rank = complete.mean(axis=1).rank(ascending=False, method="min").astype(int)
    rows = []
    for code, values in ratios.iterrows():
        rows.append([
            code,
            readable(names.at[code, "name"]),
            names.at[code, "icb"].strip(),
            [None if pd.isna(v) else round(float(v), 2) for v in values],
            int(rank[code]) if code in rank.index else None,
        ])
    return sorted(rows, key=lambda r: r[1])


def label(month: str) -> str:
    return f"{month[:4]}-{month[4:]}"


def export(pipeline: Path) -> None:
    with duckdb.connect(str(pipeline / "data" / "nhs.duckdb"), read_only=True) as con:
        scores = read_scores(con)
        names = read_names(con)
        outliers = count_outliers(con, pipeline)
    months = sorted(scores["month"].unique())
    rows = practice_rows(scores, names)
    ranked = sum(1 for r in rows if r[4] is not None)
    latest = {"start": label(months[0]), "end": label(months[-1]), "threshold": THRESHOLD,
              "outliers": outliers, "ranked": ranked}
    OUT_DIR.mkdir(exist_ok=True)
    (OUT_DIR / "nhs-latest.json").write_text(json.dumps(latest, indent=2) + "\n")
    (OUT_DIR / "nhs-practices.json").write_text(json.dumps(
        {**latest, "months": [label(m) for m in months], "practices": rows},
        separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{latest['start']} to {latest['end']}: {outliers} persistent outliers, "
          f"{ranked} practices with all {MONTHS} months, {len(rows)} practices in total")


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "window":
        months = window(latest_month())
        print(f"start={months[0]}\nend={months[-1]}")
    elif command == "export":
        export(Path(sys.argv[2]))
    else:
        raise SystemExit(f"Unknown command {command}")
