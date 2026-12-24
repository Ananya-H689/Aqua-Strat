"""Finds every folder the tests need — no paths to edit.
Final app  : env AQ_APP, else a folder near this package that contains index.html + data/lstm.js
Baseline   : env AQ_BASELINE, else a folder near this package that contains backend/app.py + outputs/ (optional)"""
import os
ROOT = os.path.dirname(os.path.abspath(__file__))
INPUTS, LOGS, EVID = (os.path.join(ROOT, d) for d in ("inputs", "logs", "evidence"))
SKIP = {"node_modules", ".venv", "venv", "__pycache__", ".git", "logs", "evidence", "inputs"}

def _find(env, markers):
    v = (os.environ.get(env) or "").strip().strip('"')
    if v and all(os.path.exists(os.path.join(v, m)) for m in markers): return os.path.abspath(v)
    for base in (ROOT, os.path.dirname(ROOT), os.path.dirname(os.path.dirname(ROOT))):
        q = [(base, 0)]                                   # breadth-first, same order as aq_paths.js
        while q:
            d, k = q.pop(0)
            if all(os.path.exists(os.path.join(d, m)) for m in markers): return d
            if k >= 4: continue
            try: subs = sorted(e.name for e in os.scandir(d) if e.is_dir())
            except OSError: subs = []
            q += [(os.path.join(d, s), k + 1) for s in subs if s not in SKIP and not s.startswith(".")]
    return None

APP = _find("AQ_APP", ["index.html", os.path.join("data", "lstm.js"), os.path.join("assets", "js", "planner.js")])
BASELINE = _find("AQ_BASELINE", [os.path.join("backend", "app.py"), os.path.join("outputs", "predicted_hotspots_v5.csv")])

if __name__ == "__main__":
    print("Final app :", APP or "NOT FOUND - put the AQUA-STRAT app folder next to this testing folder")
    print("Baseline  :", BASELINE or "not found (optional)")
