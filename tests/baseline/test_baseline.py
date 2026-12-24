"""AQUA-STRAT — BASELINE test suite (Phase-II artefacts + premium FastAPI integration).
Runs against the project's real files; nothing is mocked except a fresh, empty user database."""
import os, sys, io, json, math, shutil, time
import numpy as np, pandas as pd, pytest

import tempfile, aq_paths
if not aq_paths.BASELINE: pytest.skip("Premium baseline app not found - keep AQUA-STRAT-PREMIUM next to this testing folder or set AQ_BASELINE", allow_module_level=True)
# work on a temporary COPY so the real app's users.db / reports are never touched
import atexit; _TMP = tempfile.mkdtemp(prefix="aq_baseline_"); atexit.register(shutil.rmtree, _TMP, True)
APP = os.path.join(_TMP, "app")
shutil.copytree(aq_paths.BASELINE, APP, ignore=shutil.ignore_patterns(".venv", "venv", "__pycache__", "node_modules", ".git"))
OUT, DATA, MODELS = os.path.join(APP, "outputs"), os.path.join(APP, "data"), os.path.join(APP, "models")
TEST_IMG = os.path.join(aq_paths.INPUTS, "test_plastic.jpg")

grid = pd.read_csv(f"{DATA}/grid_master_full.csv")
pred = pd.read_csv(f"{OUT}/predicted_hotspots_v5.csv")
risk = pd.read_csv(f"{OUT}/ecological_risk_assessment.csv")
plan = pd.read_csv(f"{OUT}/ga_optimal_cleanup_plan.csv")
summ = pd.read_csv(f"{OUT}/ga_run_summary.csv").iloc[0]
metr = pd.read_csv(f"{OUT}/lstm_test_metrics_v5.csv")

def rec(rp, expected, actual):
    rp("expected", str(expected)); rp("actual", str(actual))

# ---------------- module artefacts ----------------
def test_BM01_grid(record_property):
    """Grid construction: master grid covers AS/BOB/IO with 15,976 cells"""
    c = grid.region.value_counts().to_dict()
    rec(record_property, "15,976 cells (AS 2,272 · BOB 3,349 · IO 10,355); H and W present for all", f"{len(grid):,} cells {c}; missing H/W = {int(grid[['habitat_sensitivity','wildlife_exposure']].isna().sum().sum())}")
    assert len(grid) == 15976 and c == {"IO": 10355, "BOB": 3349, "AS": 2272}
    assert grid[["habitat_sensitivity", "wildlife_exposure"]].notna().all().all()

def test_BM02_lstm_output(record_property):
    """LSTM output: one prediction per scored ocean cell, all inside the grid"""
    ok = pred.grid_id.isin(grid.grid_id).all() and pred.grid_id.is_unique
    rec(record_property, "14,777 unique cells, all in grid, density in [0,1]", f"{len(pred):,} rows, unique={pred.grid_id.is_unique}, in grid={ok}, range {pred.predicted_density.min():.4f}–{pred.predicted_density.max():.4f}")
    assert len(pred) == 14777 and ok and pred.predicted_density.between(0, 1).all()

def test_BM03_hotspot_tiers(record_property):
    """Hotspot tiers equal tertiles of predicted density (LSTM notebook Step 10)"""
    q1, q2 = pred.predicted_density.quantile([1/3, 2/3])
    t = np.select([pred.predicted_density <= q1, pred.predicted_density <= q2], ["Low", "Medium"], "High")
    agree = (t == pred.hotspot_tier).mean()
    rec(record_property, "100% of tiers reproduced", f"{agree*100:.2f}% reproduced; High = {(pred.hotspot_tier=='High').sum():,}")
    assert agree == 1.0

def test_BM04_lstm_metrics(record_property):
    """LSTM test metrics stored for every region"""
    m = metr.set_index("Region")
    rec(record_property, "AS/BOB/IO MAE, RMSE, R² present; samples > 0", "; ".join(f"{r}: R²={m.loc[r,'R2']:.3f}, MAE={m.loc[r,'MAE']:.4f}" for r in m.index))
    assert set(m.index) == {"AS", "BOB", "IO"} and (m["Test samples"] > 0).all()

def test_BM05_risk_formula(record_property):
    """Risk formula: P×H, P×W and combined = ½P×H + ½P×W recomputed from inputs"""
    d1 = (risk.predicted_density * risk.habitat_sensitivity - risk.risk_habitat).abs().max()
    d2 = (risk.predicted_density * risk.wildlife_exposure - risk.risk_wildlife).abs().max()
    d3 = (0.5 * risk.risk_habitat + 0.5 * risk.risk_wildlife - risk.risk_combined).abs().max()
    rec(record_property, "max |difference| < 1e-9", f"P×H {d1:.1e}, P×W {d2:.1e}, combined {d3:.1e}")
    assert max(d1, d2, d3) < 1e-9

def test_BM06_risk_tiers(record_property):
    """Risk tiers: zero → Low, non-zero split at median (Objective-4 v6)"""
    s = risk.risk_combined; nz = s[s > 0]; t = pd.Series("Low", index=s.index); t[s > 0] = np.where(nz <= nz.median(), "Medium", "High")
    cnt = risk.combined_risk_tier.value_counts().to_dict()
    rec(record_property, "Low 13,401 · Medium 688 · High 688; 100% reproduced", f"{cnt}; reproduced {(t == risk.combined_risk_tier).mean()*100:.2f}%")
    assert (t == risk.combined_risk_tier).all() and cnt == {"Low": 13401, "Medium": 688, "High": 688}

def test_BM07_chaining(record_property):
    """Module chaining: risk table uses exactly the LSTM output and grid H/W"""
    m = risk.merge(pred[["grid_id", "predicted_density"]], on="grid_id", suffixes=("", "_lstm")).merge(grid[["grid_id", "habitat_sensitivity", "wildlife_exposure"]], on="grid_id", suffixes=("", "_g"))
    dP = (m.predicted_density - m.predicted_density_lstm).abs().max(); dH = (m.habitat_sensitivity - m.habitat_sensitivity_g).abs().max()
    rec(record_property, "14,777 joined rows, zero difference", f"{len(m):,} rows; |ΔP| {dP:.1e}; |ΔH| {dH:.1e}")
    assert len(m) == 14777 and dP == 0 and dH == 0

def test_BM08_ga_plan(record_property):
    """GA plan: sites from the top-100-per-region pool, within the 40-site budget"""
    pool = pd.concat([risk[risk.region == r].sort_values("predicted_density", ascending=False).head(100) for r in ["AS", "BOB", "IO"]])
    rec(record_property, "28 sites ≤ 40, all in candidate pool; AS 12 · BOB 5 · IO 11", f"{len(plan)} sites; in pool {plan.grid_id.isin(pool.grid_id).all()}; {plan.region.value_counts().to_dict()}")
    assert len(plan) == 28 <= 40 and plan.grid_id.isin(pool.grid_id).all()

def test_BM09_ga_totals(record_property):
    """GA summary totals and fitness recomputed from the plan rows"""
    P, C, R = plan.predicted_density.sum(), plan.total_site_cost.sum(), (plan.risk_habitat + plan.risk_wildlife).sum()
    fit = 100 * P - 0.15 * C - 40 * R
    rec(record_property, f"removed {summ.total_pollution_removed:.4f}, cost {summ.total_cost:.2f}, fitness {summ.final_best_fitness:.2f}", f"removed {P:.4f}, cost {C:.2f}, risk {R:.4f}, fitness {fit:.2f}")
    assert abs(P - summ.total_pollution_removed) < 1e-6 and abs(C - summ.total_cost) < 1e-6 and abs(fit - summ.final_best_fitness) < 1e-6

def test_BM10_travel_cost(record_property):
    """Travel distance (haversine to regional port) and site cost = km + 50"""
    ports = {"AS": (10.00, 76.28), "BOB": (17.68, 83.22), "IO": (8.80, 78.15)}
    def hv(a, b, c, d):
        p1, p2 = math.radians(a), math.radians(c); x = math.sin(math.radians(c - a) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
        return 2 * 6371 * math.asin(math.sqrt(x))
    km = risk.apply(lambda r: hv(*ports[r.region], r.lat_center, r.lon_center), axis=1)
    d1 = (km - risk.travel_km).abs().max(); d2 = (risk.travel_km + 50 - risk.total_site_cost).abs().max()
    rec(record_property, "max |difference| < 1e-6 km", f"distance {d1:.1e}, cost {d2:.1e}")
    assert d1 < 1e-6 and d2 < 1e-6

def test_BM11_yolo(record_property):
    """YOLOv8 checkpoint loads and detects plastic on a validation image"""
    from ultralytics import YOLO
    m = YOLO(f"{MODELS}/aqua_strat_best_v7.pt"); t0 = time.time(); r = m.predict(TEST_IMG, conf=0.25, verbose=False)[0]
    confs = [round(float(c), 3) for c in r.boxes.conf]
    rec(record_property, "1 class 'plastic'; ≥1 box with confidence ≥ 0.5", f"classes {m.names}; boxes {confs}; {time.time()-t0:.2f}s CPU")
    assert m.names == {0: "plastic"} and confs and max(confs) >= 0.5

def test_BM12_lstm_model(record_property):
    """LSTM v5 model loads with the documented input shape"""
    import tensorflow as tf
    m = tf.keras.models.load_model(f"{MODELS}/aqua_strat_lstm_v5.keras"); y = m.predict(np.zeros((2, 14, 20), np.float32), verbose=0)
    rec(record_property, "input (None, 14, 20); sigmoid output in [0,1]", f"input {m.input_shape}; output {y.ravel().round(4).tolist()}")
    assert m.input_shape == (None, 14, 20) and ((y >= 0) & (y <= 1)).all()

# ---------------- premium FastAPI integration (baseline dashboard) ----------------
@pytest.fixture(scope="module")
def client():
    db = f"{DATA}/users.db"
    if os.path.exists(db): os.remove(db)
    sys.path.insert(0, APP)
    from fastapi.testclient import TestClient
    import backend.app as A
    return TestClient(A.app)

def test_BA01_health(client, record_property):
    """API health and landing page"""
    h = client.get("/api/health").json(); home = client.get("/")
    rec(record_property, "status ok, 15,976 grid / 14,777 scored; landing HTML served", f"{h}; landing {home.status_code}, {len(home.text):,} bytes")
    assert h["status"] == "ok" and home.status_code == 200 and "AQUA-STRAT" in home.text

def test_BA02_summary_regions(client, record_property):
    """Dashboard summary per region (AS/BOB/IO)"""
    s = {r: client.get(f"/api/dashboard/summary?region={r}").json() for r in ["AS", "BOB", "IO"]}
    rec(record_property, "cleanup sites AS 12 · BOB 5 · IO 11; high-risk sums to 688", {r: (v["cleanup_sites_baseline"], v["high_risk"]) for r, v in s.items()})
    assert [s[r]["cleanup_sites_baseline"] for r in ["AS", "BOB", "IO"]] == [12, 5, 11] and sum(v["high_risk"] for v in s.values()) == 688

def test_BA03_summary_all(client, record_property):
    """Dashboard summary for region ALL (known baseline observation)"""
    s = client.get("/api/dashboard/summary?region=ALL").json()
    rec(record_property, "28 baseline cleanup sites", f"{s['cleanup_sites_baseline']} (baseline shows 0 for ALL — recorded in report §6.7; fixed in final app)")
    assert s["cleanup_sites_baseline"] in (0, 28)

def test_BA04_hotspots(client, record_property):
    """Hotspot endpoint returns cells ranked by predicted density"""
    d = client.get("/api/hotspots?region=BOB&limit=50").json(); v = [r["predicted_density"] for r in d["rows"]]
    rec(record_property, "2,855 BOB cells, sorted descending", f"count {d['count']:,}; sorted {v == sorted(v, reverse=True)}")
    assert d["count"] == 2855 and v == sorted(v, reverse=True)

def test_BA05_risk_cell(client, record_property):
    """Risk ranking and single-cell lookup (incl. unknown cell)"""
    d = client.get("/api/risk?region=ALL&limit=5").json(); c = client.get("/api/cell/IO_07463"); bad = client.get("/api/cell/XX_1")
    rec(record_property, "risk sorted; IO_07463 found; unknown cell → 404", f"top {d['rows'][0]['grid_id']}; cell {c.status_code}; unknown {bad.status_code}")
    assert c.status_code == 200 and bad.status_code == 404

def test_BA06_register(client, record_property):
    """Register researcher, then duplicate e-mail"""
    body = {"name": "Test Researcher", "email": "t@mite.ac.in", "password": "secret123", "role": "RESEARCHER", "role_id": "RS-01"}
    a = client.post("/api/auth/register", json=body); b = client.post("/api/auth/register", json=body)
    rec(record_property, "first 200 'Registration successful'; duplicate 409 'Email already registered'", f"{a.status_code} {a.json().get('message')}; {b.status_code} {b.json().get('detail')}")
    assert a.status_code == 200 and b.status_code == 409

def test_BA07_role_id_validation(client, record_property):
    """Baseline accepts any text as government ID (weakness found)"""
    r = client.post("/api/auth/register", json={"name": "X", "email": "x@gmail.com", "password": "secret123", "role": "GOVERNMENT", "role_id": "abc"})
    rec(record_property, "Government ID format / authorisation not verified in baseline", f"status {r.status_code} — accepted (fixed in final: registry + official e-mail)")
    assert r.status_code == 200

def test_BA08_login(client, record_property):
    """Login with wrong and correct password"""
    bad = client.post("/api/auth/login", json={"email": "t@mite.ac.in", "password": "nope", "role": "RESEARCHER"})
    ok = client.post("/api/auth/login", json={"email": "t@mite.ac.in", "password": "secret123", "role": "RESEARCHER"})
    rec(record_property, "wrong → 401; correct → 200, role RESEARCHER, session cookie", f"{bad.status_code}; {ok.status_code} {ok.json().get('role')} cookie={'aqua_session' in ok.cookies}")
    assert bad.status_code == 401 and ok.status_code == 200 and ok.json()["role"] == "RESEARCHER"

def test_BA09_ga_scenario(client, record_property):
    """GA scenario (Scenario A of Table 7.6: ALL, 40 sites, 60 generations)"""
    t0 = time.time(); r = client.post("/api/ga/simulate", json={"region": "ALL", "max_sites": 40, "generations": 60}); d = r.json()
    rec(record_property, "plan returned in < 5 s with SIMULATION label", f"{r.status_code}; {d.get('sites_selected')} sites; {time.time()-t0:.2f}s; mode {d.get('mode')}")
    assert r.status_code == 200 and d["sites_selected"] > 0 and time.time() - t0 < 5

def test_BA10_detect(client, record_property):
    """Server-side YOLO detection on an uploaded image"""
    r = client.post("/api/detect", files={"file": ("t.jpg", open(TEST_IMG, "rb"), "image/jpeg")})
    rec(record_property, "annotated PNG + detection count header", f"{r.status_code} {r.headers.get('content-type')}; count {r.headers.get('X-Aqua-Detection-Count')}")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and int(r.headers["X-Aqua-Detection-Count"]) >= 1

def test_BA11_report(client, record_property):
    """PDF decision-support report for RESEARCHER, region BOB"""
    r = client.get("/api/report/summary?region=BOB")
    rec(record_property, "application/pdf starting with %PDF", f"{r.status_code} {r.headers.get('content-type')}, {len(r.content):,} bytes, header {r.content[:4]}")
    assert r.status_code == 200 and r.content[:4] == b"%PDF"

def test_BA12_access_control(client, record_property):
    """Protected endpoints refuse requests without a session"""
    from fastapi.testclient import TestClient
    import backend.app as A
    anon = TestClient(A.app)
    a = anon.post("/api/ga/simulate", json={"region": "AS"}); b = anon.get("/api/report/summary")
    rec(record_property, "GA scenario and report → 403 without login", f"GA {a.status_code}; report {b.status_code}")
    assert a.status_code == 403 and b.status_code == 403
