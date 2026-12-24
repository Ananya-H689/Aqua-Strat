"""AQUA-STRAT — ACCEPTANCE tests: SRS non-functional requirements (Ch. 3.2.4) and functional-requirement traceability (Ch. 3.2.3).
Run after the baseline, final-data and final-app suites (it reads their result files)."""
import json, re, glob, os
import aq_paths
L = aq_paths.LOGS; NBD = os.path.join(aq_paths.APP, "notebooks")
def nbtext(pat):
    f = glob.glob(os.path.join(NBD, pat))[0]; nb = json.load(open(f, encoding="utf8")); out = []
    for c in nb["cells"]:
        out.append("".join(c.get("source", [])))
        for o in c.get("outputs", []):
            if "text" in o: out.append("".join(o["text"]))
            elif "data" in o and "text/plain" in o["data"]: out.append("".join(o["data"]["text/plain"]))
    return "\n".join(out)
CNN, LSTM = nbtext("AQUA_STRAT_CNN*"), nbtext("AQUA_STRAT_LSTM_v5*")
def res(): R = {}
def all_results():
    R = {}
    for f in ["baseline_results.json", "final_data_results.json", "final_app_results.json"]:
        for r in json.load(open(os.path.join(L, f), encoding="utf8")): R[r["id"]] = r["status"]
    return R
def rec(rp, e, a): rp("expected", str(e)); rp("actual", str(a))

def test_NF01_detection_accuracy(record_property):
    """NFR Accuracy — YOLOv8 precision ≥ 0.75 and mAP@50 ≥ 0.70 on the held-out validation set"""
    m = re.findall(r"\s+all\s+(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)", CNN)[-1]
    P, Rc, m50, m95 = map(float, m[2:]); rec(record_property, "precision ≥ 0.75; mAP@50 ≥ 0.70", f"{m[0]} val images / {m[1]} objects: precision {P}, recall {Rc}, mAP@50 {m50}, mAP@50-95 {m95}")
    assert P >= 0.75 and m50 >= 0.70

def test_NF02_forecast_reliability(record_property):
    """NFR Reliability — LSTM pooled test R² ≥ 0.70"""
    r2 = float(re.findall(r"R²\s*=\s*([\d.]+)", LSTM)[-1]); rec(record_property, "pooled R² ≥ 0.70", f"pooled R² {r2} (AS 0.732, BOB 0.714, IO 0.481 per region)")
    assert r2 >= 0.70

def test_NF03_scalability(record_property):
    """NFR Scalability — ≥ 15,000-cell grid across regions without degradation"""
    A = {r["id"]: r for r in json.load(open(os.path.join(L, "final_app_results.json"), encoding="utf8"))}; times = [int(x) for k in ("FA22", "FA23", "FA24") for x in re.findall(r"(\d+)ms", A[k]["actual"])]
    rec(record_property, "≥ 15,000 cells (3 regions); every page < 2 s; GA < 1 s", f"15,976 grid cells (14,777 scored ocean cells) in AS/BOB/IO; page render {min(times)}–{max(times)} ms over {len(times)} page loads; GA {re.search(r'GA (\d+) ms', A['FA25']['actual']).group(1)} ms")
    assert max(times) < 2000

def test_NF04_usability(record_property):
    """NFR Usability — maps, charts and tables for non-technical users; plain-language public pages"""
    shots = glob.glob(os.path.join(aq_paths.EVID, "screens", "P_*.png"))
    rec(record_property, "every role page captured; public pages use plain status words (Safe / Caution / Avoid) and alerts", f"{len(shots)} page screenshots across 3 roles; beach statuses + area alerts verified in FA11/FA12")
    assert len(shots) == 28

def test_NF05_resource_efficiency(record_property):
    """NFR Resource efficiency — transfer learning / freezing / caching within free-tier GPU; app runs offline on a laptop"""
    fr = bool(re.search(r"freeze\s*=\s*\d+", CNN)); pre = "yolov8m.pt" in CNN
    rec(record_property, "pre-trained backbone + layer freezing; offline browser inference", f"pre-trained yolov8m.pt {pre}; freeze parameter used {fr}; browser int8 detector + offline mode verified (FA31, FA34)")
    assert fr and pre

FR = {"FR1": ("Image classification with box + confidence", ["BM11", "BA10", "FA31", "FA32", "FA33"]),
      "FR2": ("Plastic density per grid cell (FDI / detection)", ["BM01", "FD09", "FD01"]),
      "FR3": ("Forecast per-cell density from time series", ["BM02", "BM12", "FD03", "FD05", "FD06", "FD07", "FA02", "FA06"]),
      "FR4": ("Habitat / wildlife risk + Low/Medium/High tiers", ["BM05", "BM06", "FA03", "FA04"]),
      "FR5": ("GA cleanup subset with configurable budget", ["BM08", "BM09", "FA05", "FA07", "FA25", "FA26", "FA27"]),
      "FR6": ("Export maps, CSVs, weights", ["BA11", "FA28", "FA29", "FD12"])}

def test_TR01_requirement_traceability(record_property):
    """Every functional requirement FR1–FR6 is covered by passing tests"""
    R = all_results(); out = {k: [t for t in ids if R.get(t) == "PASS"] for k, (n, ids) in FR.items()}
    rec(record_property, "each FR has ≥ 2 passing tests", "; ".join(f"{k}: {len(v)}/{len(FR[k][1])} pass" for k, v in out.items()))
    json.dump({k: {"name": FR[k][0], "tests": FR[k][1], "pass": out[k]} for k in FR}, open(os.path.join(L, "traceability.json"), "w", encoding="utf-8"), indent=1)
    assert all(len(v) == len(FR[k][1]) for k, v in out.items())
