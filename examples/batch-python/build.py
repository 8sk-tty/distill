"""Aggregated CSV + saved insight text -> a Distill document, with the standard library only.

python3 build.py [--csv <file>] [--insight <file>] [--claims <file>] [--out <file>]

Writes the same document as ../batch-node/build.mjs (change both together) and validates it with
`node ../batch-node/validate.mjs <file>`, whose exit code it passes on. The --out file of an
earlier run is removed first, so a failed run leaves no document.
"""

import argparse
import csv
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NODE_SAMPLE = HERE.parent / "batch-node"
REGIONS = [("east", "東日本"), ("west", "西日本"), ("north", "北日本")]
HEADER = ["month"] + [key for key, _ in REGIONS]
YEN = {"style": "currency", "maximumFractionDigits": 0}
# A month is written as its first day.
MONTH = re.compile(r"[0-9]{4}-(0[1-9]|1[0-2])-01")
CLAIM_KEYS = ["text", "month", "field", "value", "tolerance"]


def cell(where, key, text):
    """Checked here: validation does not compare the cells of a dataset with its column types."""
    if key == "month":
        if not MONTH.fullmatch(text):
            raise ValueError(f"{where}: month is not YYYY-MM-01")
        return text
    if text == "":
        return None
    if not re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", text):
        raise ValueError(f"{where}: {key} is not a number")
    return float(text) if "." in text else int(text)


def read_csv(file):
    """No value of this sample contains a comma, and there are no quotes."""
    # utf-8-sig drops the byte order mark that spreadsheet programs write.
    with open(file, encoding="utf-8-sig", newline="") as stream:
        lines = list(csv.reader(stream, quoting=csv.QUOTE_NONE))
    if not lines or lines[0] != HEADER:
        raise ValueError(f"{file}: expected {','.join(HEADER)}")
    rows = []
    last = ""
    for number, values in enumerate(lines[1:], start=2):
        if not values:
            continue
        if len(values) != len(HEADER):
            raise ValueError(f"{file}: line {number} has {len(values)} values, not {len(HEADER)}")
        where = f"{file}: line {number}"
        row = {key: cell(where, key, value) for key, value in zip(HEADER, values)}
        if row["month"] <= last:
            raise ValueError(f"{where}: month is not after the one above")
        last = row["month"]
        rows.append(row)
    return rows


def read_json(file):
    try:
        return json.loads(Path(file).read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ValueError(f"{file}: {error}") from error


def read_claims(file):
    """The claims as the insight block takes them; a mistyped key must not be dropped silently."""
    claims = read_json(file)
    if not isinstance(claims, list):
        raise ValueError(f"{file}: expected a list of claims")
    result = []
    for number, claim in enumerate(claims, start=1):
        where = f"{file}: claim {number}"
        if not isinstance(claim, dict):
            raise ValueError(f"{where} is not an object")
        unknown = next((key for key in claim if key not in CLAIM_KEYS), None)
        if unknown is not None:
            raise ValueError(f'{where} has an unknown key "{unknown}"')
        missing = next((key for key in ["month", "field", "value"] if key not in claim), None)
        if missing is not None:
            raise ValueError(f'{where} lacks "{missing}"')
        rest = {key: value for key, value in claim.items() if key != "month"}
        result.append({**rest, "dataset": "sales", "where": {"month": claim["month"]}})
    return result


def month_number(date):
    """Counts months, so that the month before is one less."""
    return int(date[:4]) * 12 + int(date[5:7])


def total(row):
    """The sales of all regions in one month; None when a region has no number."""
    result = 0
    for key, _ in REGIONS:
        value = row.get(key)
        if not isinstance(value, (int, float)):
            return None
        # Added one by one like the Node sample: sum() rounds floats differently.
        result += value
    return result


def build_document(rows, insight, claims):
    current = total(rows[-1]) if rows else None
    # Only the calendar month before is compared with: a month may be missing.
    adjacent = len(rows) > 1 and (
        month_number(rows[-1]["month"]) - month_number(rows[-2]["month"]) == 1
    )
    previous = total(rows[-2]) if adjacent else None
    item = {"label": "今月の売上", "value": current, "format": YEN}
    if current is not None and previous is not None and previous > 0:
        item["comparisons"] = [
            {
                "label": "前月比",
                "value": (current - previous) / previous,
                "kind": "relative",
                "format": {"style": "percent", "maximumFractionDigits": 1},
            }
        ]
    return {
        "version": "1",
        "minRenderer": "0.6.0",
        "meta": {
            "title": "地域別の売上",
            "locale": "ja-JP",
            "currency": "JPY",
            "timezone": "Asia/Tokyo",
        },
        "datasets": {
            "sales": {
                "type": "inline",
                "columns": [{"key": "month", "label": "月", "type": "date"}]
                + [
                    {"key": key, "label": label, "type": "number", "format": YEN}
                    for key, label in REGIONS
                ],
                "rows": rows,
            }
        },
        "root": {
            "id": "root",
            "type": "grid",
            "children": [
                {"id": "total", "type": "kpi_grid", "props": {"items": [item]}},
                {
                    "id": "insight",
                    "type": "insight",
                    # The text is what an LLM wrote; the claims are the numbers it states,
                    # checked against the data.
                    "props": {
                        **insight,
                        "reviewStatus": "ai",
                        "claims": claims,
                    },
                },
                {
                    "id": "chart",
                    "type": "chart",
                    "title": "地域別の売上の推移",
                    "dataset": "sales",
                    "props": {
                        "chartType": "bar",
                        "x": "month",
                        "series": [{"field": key} for key, _ in REGIONS],
                        "stacked": True,
                    },
                },
                {"id": "table", "type": "table", "title": "明細", "dataset": "sales", "props": {}},
            ],
        },
    }


def validate(file):
    command = ["node", str(NODE_SAMPLE / "validate.mjs"), str(file)]
    # Only its "OK <draft>" line is dropped; the diagnostics go to stderr.
    return subprocess.run(command, stdout=subprocess.DEVNULL).returncode


def main():
    parser = argparse.ArgumentParser(description="Build a Distill document from a CSV file.")
    parser.add_argument("--csv", default=NODE_SAMPLE / "data/sales.csv")
    parser.add_argument("--insight", default=NODE_SAMPLE / "data/insight.json")
    parser.add_argument("--claims", default=NODE_SAMPLE / "data/claims.json")
    parser.add_argument("--out", default=HERE / "out/document.json", type=Path)
    args = parser.parse_args()

    args.out.unlink(missing_ok=True)
    document = build_document(read_csv(args.csv), read_json(args.insight), read_claims(args.claims))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # Written beside the target and renamed only when valid, so that the next step of a batch
    # cannot pick up an invalid document.
    draft = args.out.with_name(args.out.name + ".tmp")
    try:
        text = json.dumps(document, ensure_ascii=False, indent=2) + "\n"
        draft.write_text(text, encoding="utf-8")
        code = validate(draft)
        if code == 0:
            os.replace(draft, args.out)
            print(f"OK {args.out}")
    finally:
        draft.unlink(missing_ok=True)
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except FileNotFoundError as error:
        hint = " (Node.js is needed)" if error.filename == "node" else ""
        sys.exit(f"{error.filename}: not found{hint}")
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"{type(error).__name__}: {error}")
