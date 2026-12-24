import json, time, os, sys, pytest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import aq_paths

RESULTS = []

@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    rep = outcome.get_result()
    if rep.when == "call" or (rep.when == "setup" and rep.failed):
        doc = (item.function.__doc__ or "").strip().split("\n")
        props = dict(item.user_properties)
        RESULTS.append({
            "id": item.name.split("_")[1].upper() if "_" in item.name else item.name,
            "name": doc[0] if doc else item.name,
            "expected": props.get("expected", ""),
            "actual": props.get("actual", ""),
            "status": "PASS" if rep.passed else ("FAIL" if rep.failed else "SKIP"),
            "seconds": round(rep.duration, 3),
            "error": str(rep.longrepr)[-600:] if rep.failed else "",
        })

def pytest_sessionfinish(session, exitstatus):
    if not RESULTS: return
    name = os.path.splitext(os.path.basename(str(session.config.args[0] if session.config.args else "results")))[0].replace("test_", "")
    out = os.environ.get("AQ_RESULTS") or os.path.join(aq_paths.LOGS, f"{name}_results.json")
    json.dump(RESULTS, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
