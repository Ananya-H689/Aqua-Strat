"""Runs the AQUA-STRAT tests with one command:  python tests/run_tests.py

The website data changes every morning, but the expected values belong to the 27-28 Oct 2026 model run.
So this script copies the current app to a temporary folder, puts the saved October data in the copy,
and tests that copy. The real app and its data are never changed.

Runs 56 tests: final data (12), final app in Chrome (38), acceptance (6).
The 24 baseline tests need the earlier FastAPI app, which is not in this repository;
their recorded results are in logs/baseline_results.json."""
import json, os, shutil, subprocess, sys, tempfile

TESTS = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(TESTS)
INPUTS, LOGS = os.path.join(TESTS, "inputs"), os.path.join(TESTS, "logs")


def main():
    if not os.path.isdir(os.path.join(TESTS, "node_modules")):
        subprocess.run([shutil.which("npm") or "npm", "ci", "--no-audit", "--no-fund"], cwd=TESTS, check=True)
    suites = ("final_data", "final_app", "acceptance")
    for s in suites:                                   # old results must never count for this run
        f = os.path.join(LOGS, f"{s}_results.json")
        if os.path.exists(f):
            os.remove(f)
    with tempfile.TemporaryDirectory(prefix="aquastrat_test_") as tmp:
        app = os.path.join(tmp, "app")
        shutil.copytree(REPO, app, ignore=shutil.ignore_patterns(".git", ".github", "tests", "node_modules", "__pycache__"))
        shutil.copy(os.path.join(INPUTS, "lstm_28Oct2026.js"), os.path.join(app, "data", "lstm.js"))
        shutil.copy(os.path.join(INPUTS, "AQUA_STRAT_Daily_LSTM_Inference_RUN_27Oct2026.ipynb"), os.path.join(app, "notebooks"))
        env = dict(os.environ, AQ_APP=app, PYTHONDONTWRITEBYTECODE="1")
        pytest = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider"]
        for cmd in (pytest + ["final/test_final_data.py"], ["node", "final/test_final_app.js"], pytest + ["final/test_acceptance.py"]):
            subprocess.run(cmd, cwd=TESTS, env=env)
    subprocess.run([sys.executable, "make_summary.py"], cwd=TESTS)
    results = []
    for s in suites:
        f = os.path.join(LOGS, f"{s}_results.json")
        results += json.load(open(f, encoding="utf-8")) if os.path.exists(f) else []
    passed = sum(r["status"] == "PASS" for r in results)
    print(f"\n  This run: {passed} / 56 passed (the 24 baseline results are recorded, not re-run)")
    return 0 if passed == 56 and len(results) == 56 else 1


if __name__ == "__main__":
    sys.exit(main())
