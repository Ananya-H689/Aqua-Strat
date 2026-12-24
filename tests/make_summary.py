"""Collects every suite's results into logs/ALL_TEST_RESULTS.csv and prints the totals."""
import json, csv, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import aq_paths
rows = []
for suite, f in [("Baseline", "baseline_results.json"), ("Final data", "final_data_results.json"), ("Final app", "final_app_results.json"), ("Acceptance", "acceptance_results.json")]:
    p = os.path.join(aq_paths.LOGS, f)
    if not os.path.exists(p): print(f"  {suite:<11} not run"); continue
    R = json.load(open(p, encoding="utf-8")); ok = sum(r["status"] == "PASS" for r in R)
    print(f"  {suite:<11} {ok:>3} / {len(R):<3} PASS"); rows += [[suite, r["id"], r["name"], r["expected"], r["actual"], r["status"], r["seconds"]] for r in R]
with open(os.path.join(aq_paths.LOGS, "ALL_TEST_RESULTS.csv"), "w", newline="", encoding="utf-8-sig") as fh:
    w = csv.writer(fh); w.writerow(["Suite", "ID", "Test case", "Expected", "Actual (measured)", "Status", "Seconds"]); w.writerows(rows)
ok = sum(r[5] == "PASS" for r in rows); print(f"\n  TOTAL       {ok:>3} / {len(rows):<3} PASS")
for r in rows:
    if r[5] != "PASS": print(f"  FAILED: {r[1]} {r[2]}")
