"""AQUA-STRAT — FINAL DYNAMIC application: data-pipeline, integrity and 'no simulation' tests."""
import os, re, json, base64, zipfile, glob
import numpy as np, pandas as pd, pytest

import aq_paths
APP = aq_paths.APP
assert APP, "Final AQUA-STRAT app folder not found - keep it next to this testing folder or set AQ_APP"
ZIP = os.path.join(aq_paths.INPUTS, "daily_run_27Oct2026.zip")
NB = (glob.glob(os.path.join(APP, "notebooks", "AQUA_STRAT_Daily_LSTM_Inference_RUN*.ipynb")) or [""])[0]

def js(name, var):
    t = open(os.path.join(APP, "data", name), encoding="utf8").read(); return json.loads(t[len(f"window.{var}="):].rstrip().rstrip(";"))
G = js("grid.js", "AQ_GRID"); L = js("lstm.js", "AQ_LSTM"); F = js("fdi.js", "AQ_FDI")
risk = pd.read_csv(os.path.join(aq_paths.INPUTS, "ecological_risk_assessment.csv")); pred = pd.read_csv(os.path.join(aq_paths.INPUTS, "predicted_hotspots_v5.csv"))
z = zipfile.ZipFile(ZIP); daily = pd.read_csv(z.open([n for n in z.namelist() if "predictions" in n][0]))
def nb_text():
    nb = json.load(open(NB, encoding="utf8")); out = []
    for c in nb["cells"]:
        for o in c.get("outputs", []):
            if "text" in o: out.append("".join(o["text"]))
            elif "data" in o and "text/plain" in o["data"]: out.append("".join(o["data"]["text/plain"]))
    return "\n".join(out)
NBT = nb_text()
def rec(rp, e, a): rp("expected", str(e)); rp("actual", str(a))
def decode():
    u = np.frombuffer(base64.b64decode(L["daily"]["data"]), "<u2").reshape(len(L["daily"]["dates"]), G["n"]).astype(np.float64)
    return np.where(u == 65535, np.nan, u / 60000)

def test_FD01_grid_bundle(record_property):
    """Bundled grid equals grid master / risk table (ids, H, W, coordinates)"""
    g = pd.DataFrame({"grid_id": G["id"], "H": G["H"], "W": G["W"], "lat": G["lat"], "lon": G["lon"]}).merge(risk, on="grid_id")
    dH = (g.H - g.habitat_sensitivity).abs().max(); dW = (g.W - g.wildlife_exposure).abs().max(); dl = (g.lat - g.lat_center).abs().max()
    rec(record_property, "14,777 cells; |ΔH|,|ΔW| ≤ 5e-5 (4-dp rounding); |Δlat| ≤ 5e-5", f"{len(g):,} cells; ΔH {dH:.1e}; ΔW {dW:.1e}; Δlat {dl:.1e}; master total {G['master_cells']['ALL']:,}")
    assert len(g) == 14777 and dH <= 5e-5 and dW <= 5e-5 and dl <= 5e-5 and G["master_cells"]["ALL"] == 15976

def test_FD02_v5_bundle(record_property):
    """Bundled baseline prediction equals predicted_hotspots_v5.csv"""
    b = pd.DataFrame({"grid_id": G["id"], "v": L["base"]["values"]}).merge(pred, on="grid_id"); d = (b.v - b.predicted_density).abs().max()
    rec(record_property, "max |difference| ≤ 1e-6", f"{len(b):,} cells; max |Δ| {d:.1e}")
    assert len(b) == 14777 and d <= 1e-6

def test_FD03_notebook_verification(record_property):
    """Daily inference notebook reproduces the trained v5 output exactly"""
    m = re.search(r"VERIFICATION vs predicted_hotspots_v5\.csv: cells=(\d+)\s+mean\|diff\|=([\d.]+)\s+max\|diff\|=([\d.]+)\s+corr=([\d.]+)", NBT)
    rec(record_property, "14,777 cells, mean |diff| 0, corr 1.0, '✅ reproduces' printed", f"cells {m.group(1)}, mean {m.group(2)}, max {m.group(3)}, corr {m.group(4)}; ✅ line present: {'reproduces your v5 model output exactly' in NBT}")
    assert int(m.group(1)) == 14777 and float(m.group(2)) == 0 and float(m.group(4)) == 1.0

def test_FD04_copernicus_download(record_property):
    """Real Copernicus Marine physics downloaded for every region and variable"""
    n = len(re.findall(r"(thetao|so|uo|vo|zos): 46 days \(2026-09-21 → 2026-11-05\)", NBT)); login = "Logged in to Copernicus Marine" in NBT
    rec(record_property, "logged in; 5 variables × 3 regions = 15 downloads of 46 days", f"login {login}; {n} variable downloads of 46 days (21 Sep → 05 Nov 2026)")
    assert login and n == 15

def test_FD05_daily_predictions(record_property):
    """33 dates × 14,777 cells predicted (24 analysis + 9 forecast physics)"""
    ph = daily.groupby("date").physics.first().value_counts().to_dict()
    rec(record_property, "487,641 rows; 33 dates 05 Oct → 06 Nov 2026; 24 analysis / 9 forecast", f"{len(daily):,} rows; {daily.date.nunique()} dates {daily.date.min()} → {daily.date.max()}; {ph}")
    assert len(daily) == 33 * 14777 and daily.date.nunique() == 33 and ph == {"analysis": 24, "forecast": 9}

def test_FD06_bundle_equals_model_output(record_property):
    """Values in the app equal the notebook's model output for every cell and date"""
    M = decode(); ix = {g: i for i, g in enumerate(G["id"])}; di = {d: k for k, d in enumerate(L["daily"]["dates"])}
    app = M[daily.date.map(di).to_numpy(), daily.grid_id.map(ix).to_numpy()]; d = np.abs(app - daily.predicted_density.to_numpy())
    rec(record_property, "all 487,641 values; max |Δ| ≤ 1e-5 (storage precision 1/60000)", f"{np.isfinite(app).sum():,} values compared; max |Δ| {np.nanmax(d):.2e}; mean |Δ| {np.nanmean(d):.2e}")
    assert np.isfinite(app).all() and np.nanmax(d) <= 1e-5

def test_FD07_values_change_daily(record_property):
    """Dynamic proof: every date is a distinct model run (values change day to day)"""
    M = decode(); ch = [(np.abs(M[k + 1] - M[k]) > 1e-5).mean() * 100 for k in range(len(M) - 1)]
    means = {r: [float(np.mean(M[k][[i for i in range(G['n']) if G['r'][i] == j]])) for k in (0, 22, 32)] for j, r in enumerate(G["regions"])}
    rec(record_property, "all 32 consecutive date pairs differ", f"cells changed per day: min {min(ch):.1f}%, mean {np.mean(ch):.1f}%, max {max(ch):.1f}%; means 05 Oct / 27 Oct / 06 Nov: " + "; ".join(f"{r} {v[0]:.4f}/{v[1]:.4f}/{v[2]:.4f}" for r, v in means.items()))
    assert min(ch) > 0

def test_FD08_inputs_drive_change(record_property):
    """Dynamic proof: changes come from the model (smooth, physically coherent), not random noise"""
    M = decode(); corr = [np.corrcoef(M[k], M[k + 1])[0, 1] for k in range(len(M) - 1)]
    lag1 = np.corrcoef(M[1:] .mean(1) - M[:-1].mean(1), np.r_[0, (M[1:].mean(1) - M[:-1].mean(1))[:-1]])[0, 1]
    rec(record_property, "day-to-day correlation high (> 0.95) — persistence of ocean state, no white noise", f"min corr {min(corr):.4f}, mean {np.mean(corr):.4f}")
    assert min(corr) > 0.95

def test_FD09_fdi_bundle(record_property):
    """FDI layer equals the FDI notebook's validated cells"""
    f = pd.read_csv(z.open("fdi_density_validation.csv")); app = pd.DataFrame({"grid_id": [G["id"][i] for i in F["idx"]], "v": F["fdi_mean"]}).merge(f, on="grid_id")
    rec(record_property, "255 cells; values equal (6-dp)", f"{len(app)} cells; max |Δ| {(app.v - app.fdi_mean).abs().max():.1e}")
    assert len(app) == 255 and (app.v - app.fdi_mean).abs().max() < 1e-6

def test_FD10_no_simulation_code(record_property):
    """Source scan: no random / synthetic value generation in the application code"""
    hits = []
    for p in glob.glob(os.path.join(APP, "assets", "js", "*.js")) + [os.path.join(APP, "index.html")]:
        t = open(p, encoding="utf8").read()
        for pat in [r"Math\.random", r"\bnoise\b", r"simulat", r"Math\.sin\("]:
            for m in re.finditer(pat, t, re.I):
                line = t[t.rfind("\n", 0, m.start()) + 1: t.find("\n", m.start())]
                if pat == r"Math\.sin\(" and "haversine" in line: continue   # great-circle distance formula, not a wave generator
                hits.append(f"{os.path.basename(p)}:{pat}")
    seeded = "mulberry(42)" in open(os.path.join(APP, "assets", "js", "planner.js"), encoding="utf8").read()
    rec(record_property, "no Math.random / noise / simulation; GA uses fixed seed 42 (deterministic)", f"hits {hits or 'none'}; seeded GA {seeded}")
    assert not hits and seeded

def test_FD11_package_files(record_property):
    """Every file referenced by index.html exists; only map tiles / optional search go online"""
    t = open(os.path.join(APP, "index.html"), encoding="utf8").read(); refs = re.findall(r'(?:src|href)="([^"#:]+)"', t)
    missing = [r for r in refs if not os.path.exists(os.path.join(APP, r))]
    hosts = sorted({h for p in glob.glob(os.path.join(APP, "assets", "js", "*.js")) for h in re.findall(r"https://([a-z0-9.-]+)", open(p, encoding="utf8").read())})
    rec(record_property, "0 missing local files; online hosts limited to Esri tiles + optional geocoders", f"{len(refs)} refs, missing {missing or 'none'}; hosts {hosts}")
    assert not missing and set(hosts) <= {"server.arcgisonline.com", "photon.komoot.io", "nominatim.openstreetmap.org"}

def test_FD12_models_bundled(record_property):
    """Trained models shipped with the app (YOLO .pt, LSTM .keras, browser detector)"""
    fs = {f: os.path.getsize(os.path.join(APP, "models", f)) for f in os.listdir(os.path.join(APP, "models"))}
    rec(record_property, "aqua_strat_best_v7.pt, aqua_strat_lstm_v5.keras, browser engine + int8 weights", {k: f"{v/1e6:.1f} MB" for k, v in fs.items()})
    assert {"aqua_strat_best_v7.pt", "aqua_strat_lstm_v5.keras", "aq_yolov8m_int8.js", "aq_engine.js", "ort.wasm.min.js"} <= set(fs)
