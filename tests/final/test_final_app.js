/* AQUA-STRAT — FINAL DYNAMIC application: functional / system tests (Playwright + Chromium, file:// exactly as the user opens it).
   Run:  node test_final_app.js   → writes logs/final_app_results.json and evidence/screens/*.png */
const fs = require('fs');
const path = require('path'), { pathToFileURL } = require('url'), AQ = require('../aq_paths.js');
if (!AQ.APP) { console.error('Final AQUA-STRAT app folder not found - keep it next to this testing folder or set AQ_APP'); process.exit(1) }
const ROOT = AQ.ROOT, APPDIR = AQ.APP, U = pathToFileURL(path.join(APPDIR, 'index.html')).href, SHOT = path.join(ROOT, 'evidence', 'screens') + path.sep, IN = n => path.join(AQ.INPUTS, n);
fs.mkdirSync(SHOT, { recursive: true }); fs.mkdirSync(AQ.LOGS, { recursive: true }); console.log('Testing app at: ' + APPDIR);
const R = []; const log = s => { console.log(s); fs.appendFileSync(path.join(AQ.LOGS, 'final_app_run.log'), s + '\n') };
fs.writeFileSync(path.join(AQ.LOGS, 'final_app_run.log'), '');
let PAGE = null; const banner = async (txt) => { if (!AQ.SHOW || !PAGE) return; try { await PAGE.evaluate(t => { let d = document.getElementById('__aqtest'); if (!d) { d = document.createElement('div'); d.id = '__aqtest'; d.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;background:#0B2545;color:#fff;font:600 15px Segoe UI,Arial;padding:10px 14px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.35);pointer-events:none;max-width:70vw'; document.body.appendChild(d) } d.textContent = t }, txt) } catch (e) { } };
async function T(id, name, expected, fn) {
  await banner(`🧪 TESTING ${id}: ${name}`);
  const t = Date.now(); let r;
  try { r = await fn(); r.status = r.pass ? 'PASS' : 'FAIL'; } catch (e) { r = { actual: '', status: 'FAIL', error: String(e).slice(0, 500) } }
  R.push({ id, name, expected, actual: String(r.actual), status: r.status, seconds: (Date.now() - t) / 1000, error: r.error || '' });
  await banner(`${r.status === 'PASS' ? '✅' : '❌'} ${id} ${r.status}: ${name}`);
  if (AQ.SHOW) await new Promise(z => setTimeout(z, 600));
  log(`${r.status} ${id} ${name} | ${String(r.actual).slice(0, 260)}${r.error ? ' | ' + r.error : ''}`);
}
function csv(path) { const L = fs.readFileSync(path, 'utf8').trim().split(/\r?\n/); return L.slice(1).map(l => l.split(',')) }

(async () => {
  const b = await AQ.launchBrowser(); const ctx = await b.newContext({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); PAGE = p; const errs = []; p.on('pageerror', e => errs.push('PAGEERR [' + (R.length ? R[R.length - 1].id + '+' : '') + '] ' + e.message + ' @' + (e.stack || '').split('\n').slice(1, 3).join(' '))); p.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 200)) });
  const login = async (role, mail, id, pw) => { await home(); await p.click(role === 'GOVERNMENT' ? '#btnGovernment' : '#btnResearcher'); await p.type('#loginEmail', mail); await p.type('#loginId', id); await p.type('#loginPassword', pw); await p.keyboard.press('Enter'); await p.waitForTimeout(700) };
  const home = async () => { await p.evaluate(() => { sessionStorage.clear() }).catch(() => { }); await p.goto(U); await p.waitForSelector('#btnPublic', { state: 'visible' }) };
  const asGov = () => login('GOVERNMENT', 'officer.fisheries@karnataka.gov.in', 'GOV-KA-FIS-1001', 'Aqua@2026');
  const asRes = () => login('RESEARCHER', 'researcher@mite.ac.in', '0000-0002-1825-0097', 'Aqua@2026');

  /* ---------------- 1. Launch & data loading ---------------- */
  await T('FA01', 'App opens by double-click (file://) with no server', 'landing visible < 3 s; data badge shows the real daily run; 0 errors', async () => {
    const t = Date.now(); await p.goto(U); await p.waitForSelector('#btnPublic'); const ms = Date.now() - t; await p.screenshot({ path: SHOT + 'F01_landing.png' });
    const badge = await p.textContent('#landingData'); return { actual: `${ms} ms; badge "${badge.trim().slice(0, 120)}"; errors ${errs.length}`, pass: ms < 3000 && /Copernicus|daily|Oct/i.test(badge) && !errs.length }
  });
  await T('FA02', 'Daily LSTM run decoded in the browser', '33 dates (05 Oct → 06 Nov 2026), 14,777 cells, default date = today (or nearest run date)', async () => {
    const o = await p.evaluate(() => ({ n: DATA.dates.length, f: DATA.dates[0].key, l: DATA.dates[DATA.dates.length - 1].key, cells: G.id.length, def: defaultDate(), src: DATA.src, ph: DATA.dates.reduce((a, d) => (a[d.physics] = (a[d.physics] || 0) + 1, a), {}) }));
    return { actual: JSON.stringify(o), pass: o.n === 33 && o.cells === 14777 && o.f === '2026-10-05' && o.l === '2026-11-06' && o.def === (() => { const t = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10); return t < o.f ? o.f : t > o.l ? o.l : t })() }
  });

  /* ---------------- 2. Formula parity with the notebooks ---------------- */
  await T('FA03', 'Hotspot tiers in app = LSTM notebook tiers (v5 output)', 'all cells identical except exact ties at the tertile cut-off caused by 6-dp storage (|P − cut| ≤ 1e-6)', async () => {
    const app = await p.evaluate(() => { const D = day('v5'); return G.id.map((g, i) => [g, TIER[D.tier[i]]]) }); const m = new Map(app);
    const rows = csv(IN('predicted_hotspots_v5.csv')); const cuts = [0.10564454, 0.10618891]; let same = 0, tie = 0, other = 0;
    rows.forEach(r => { if (m.get(r[0]) === r[5]) same++; else if (Math.min(...cuts.map(c => Math.abs(+r[4] - c))) <= 1e-6) tie++; else other++ });
    return { actual: `${same}/${rows.length} identical (${(same / rows.length * 100).toFixed(2)}%); ${tie} cells within 1e-6 of a tertile cut-off (6-dp rounding ties); other differences ${other}`, pass: other === 0 && rows.length === 14777 }
  });
  await T('FA04', 'Ecological risk in app = Objective-4 notebook (P×H, P×W, combined tier)', 'max |Δrisk| ≤ 5e-5 (H, W stored at 4 dp); 14,777 combined tiers identical (13,401 / 688 / 688)', async () => {
    const app = await p.evaluate(() => { const D = day('v5'); return G.id.map((g, i) => [g, D.rh[i], D.rw[i], D.rc[i], ['Low', 'Medium', 'High'][D.rtier[i]]]) }); const m = new Map(app.map(a => [a[0], a]));
    const rows = csv(IN('ecological_risk_assessment.csv')); let d = 0, same = 0; const cnt = {};
    rows.forEach(r => { const a = m.get(r[0]); d = Math.max(d, Math.abs(a[1] - +r[8]), Math.abs(a[2] - +r[9]), Math.abs(a[3] - +r[10])); if (a[4] === r[13]) same++; cnt[a[4]] = (cnt[a[4]] || 0) + 1 });
    return { actual: `max |Δ| ${d.toExponential(1)}; tiers identical ${same}/${rows.length}; ${JSON.stringify(cnt)}`, pass: d <= 5e-5 && same === rows.length }
  });
  await T('FA05', 'GA in notebook mode reproduces Objective-4 plan (v5 output)', 'similar size to the notebook (28 sites; AS 12 / IO 11 / BOB 5); same fitness scale (−1603)', async () => {
    const o = await p.evaluate(() => { const x = runPlan(day('v5'), { ports: 'notebook' }); return { s: x.sel.length, reg: x.sel.reduce((a, s) => (a[s.region] = (a[s.region] || 0) + 1, a), {}), rem: x.tot.removed, cost: x.tot.cost, dist: x.tot.dist, fit: x.fitness, ms: x.ms } });
    return { actual: `${o.s} sites ${JSON.stringify(o.reg)}; removed ${o.rem.toFixed(3)} (nb 7.851); cost ${o.cost.toFixed(0)} (nb 14289); risk ${o.dist.toFixed(3)} (nb 6.132); fitness ${o.fit.toFixed(1)} (nb −1603.5); ${o.ms} ms`, pass: Math.abs(o.s - 28) <= 5 && Math.abs(o.fit - -1603.5) / 1603.5 < 0.15 }
  });

  /* ---------------- 3. Dynamic behaviour (real, not simulated) ---------------- */
  await p.click('#btnPublic'); await p.waitForTimeout(600);
  await T('FA06', 'Changing the date changes every output (real model dates)', 'overview figures differ for 05 Oct, 27 Oct, 06 Nov', async () => {
    const out = []; for (const d of ['2026-10-05', '2026-10-27', '2026-11-06']) { await p.selectOption('#dateSel', d); await p.waitForTimeout(500); out.push(await p.evaluate(() => { const D = APP.D(); let s = 0; for (const v of D.P) s += v; return { d: APP.date, mean: +(s / D.P.length).toFixed(5), hi: D.tier.filter(t => t === 2).length, rhi: D.rtier.filter(t => t === 2).length, top: G.id[hotspotList(D, 'ALL', 1, 0)[0]?.i ?? 0] } })) }
    await p.screenshot({ path: SHOT + 'F06_overview_06Nov.png' }); await p.selectOption('#dateSel', '2026-10-27'); await p.waitForTimeout(400);
    return { actual: out.map(o => `${o.d}: mean ${o.mean}, high-risk ${o.rhi}`).join('; '), pass: new Set(out.map(o => o.mean)).size === 3 }
  });
  await T('FA07', 'Deterministic: same date + same settings → identical plan', 'two runs give identical site list; a different date gives a different plan', async () => {
    const o = await p.evaluate(() => { const a = runPlan(day('2026-10-27'), {}), b2 = runPlan(day('2026-10-27'), {}), c = runPlan(day('2026-11-06'), {}); const k = x => x.sel.map(s => s.i).sort().join(','); return { same: k(a) === k(b2) && a.fitness === b2.fitness, diff: k(a) !== k(c), n: [a.sel.length, c.sel.length], f: [a.fitness, c.fitness] } });
    return { actual: `repeat identical ${o.same}; 27 Oct vs 06 Nov differ ${o.diff}; sites ${o.n}; fitness ${o.f.map(f => f.toFixed(1))}`, pass: o.same && o.diff }
  });
  await T('FA08', 'No play/animation slider — dates are discrete model outputs', 'date selector lists dated runs with physics source (analysis / forecast); no autoplay control', async () => {
    const o = await p.evaluate(() => ({ opts: [...document.querySelectorAll('#dateSel option')].slice(0, 3).map(o => o.textContent), play: !!document.querySelector('[id*=play],[class*=play]') }));
    return { actual: `options e.g. ${JSON.stringify(o.opts)}; play control ${o.play}`, pass: !o.play }
  });

  /* ---------------- 4. Area search ---------------- */
  const S = [['Udupi', /Udupi/i], ['Bhimavaram', /Bhimavaram/i], ['vizag rk beach', /R\.?\s?K\.?|Ramakrishna/i], ['Mangalore', /Mangal/i], ['kovalam beach', /Kovalam/i], ['AS_00120', /AS_00120/], ['12.9,74.8', /12\.900/], ['qwxzzv', null]];
  await T('FA09', 'Area search — towns, beaches, aliases, grid IDs, coordinates, nonsense', 'every valid query returns the right place; nonsense returns nothing', async () => {
    const out = await p.evaluate(qs => qs.map(q => { const r = localSearch(q, 5); return [q, r.length ? r[0].name + (r[0].sub ? ' (' + r[0].sub + ')' : '') : '—'] }), S.map(s => s[0]));
    const ok = out.every((o, k) => S[k][1] ? S[k][1].test(o[1]) : o[1] === '—'); return { actual: out.map(o => o[0] + ' → ' + o[1]).join('; '), pass: ok }
  });
  await T('FA10', 'Area search UI — typing, suggestions, Enter selects, area summary', 'suggestions appear while typing; Enter sets area with cells inside radius', async () => {
    await p.click('#nav-area'); await p.waitForTimeout(300); await p.fill('#aq', ''); await p.type('#aq', 'Udupi', { delay: 25 }); await p.waitForTimeout(300);
    const sug = (await p.textContent('.suggest')).slice(0, 80); await p.keyboard.press('Enter'); await p.waitForTimeout(1300); await p.screenshot({ path: SHOT + 'F10_area_udupi.png' });
    const a = await p.evaluate(() => APP.area && { n: APP.area.name, c: APP.area.cells.length, km: APP.area.km }); return { actual: `suggest "${sug}"; area ${JSON.stringify(a)}`, pass: !!a && /Udupi/i.test(a.n) && a.c > 0 }
  });

  /* ---------------- 5. Public: beach safety & alerts follow the chosen area ---------------- */
  await T('FA11', 'Beach Safety follows the selected area', 'beach list changes with area; statuses are mixed (not all "Avoid")', async () => {
    await p.click('#nav-beach'); await p.waitForTimeout(700); const u = await p.$$eval('tbody tr', r => r.map(x => x.innerText.split('\t')[0]).slice(0, 4)); await p.screenshot({ path: SHOT + 'F11_beach_udupi.png' });
    const mix = await p.evaluate(() => { const D = APP.D(), c = {}; for (const pl of PLACES.filter(x => x.kind === 'beach')) { const cells = cellsWithin(pl.lat, pl.lon, 30); if (!cells.length) continue; const l = coastLevel(D, cells); c[STATUS[l.tier]] = (c[STATUS[l.tier]] || 0) + 1 } return c });
    await p.evaluate(() => { setArea(localSearch('vizag rk beach', 1)[0], 50) }); await p.click('#nav-overview'); await p.click('#nav-beach'); await p.waitForTimeout(700);
    const v = await p.$$eval('tbody tr', r => r.map(x => x.innerText.split('\t')[0]).slice(0, 4)); await p.screenshot({ path: SHOT + 'F11_beach_vizag.png' });
    return { actual: `Udupi: ${u.join(', ')} | Vizag: ${v.join(', ')} | all 54 beaches on 27 Oct: ${JSON.stringify(mix)}`, pass: u.join() !== v.join() && Object.keys(mix).length >= 2 }
  });
  await T('FA12', 'Alerts follow the selected area', 'alert text names the area; Udupi and Vizag alerts differ', async () => {
    const o = await p.evaluate(() => { const r = []; for (const q of ['Udupi', 'vizag rk beach']) { setArea(localSearch(q, 1)[0], 30); r.push(alertsFor(APP.area, APP.D()).map(a => a[1].replace(/<[^>]+>/g, ''))) } return r });
    await p.click('#nav-overview'); await p.click('#nav-alerts'); await p.waitForTimeout(500); await p.screenshot({ path: SHOT + 'F12_alerts.png' });
    return { actual: `Udupi: ${o[0].join(' / ')} || Vizag: ${o[1].join(' / ')}`, pass: o[0].join() !== o[1].join() && /Udupi/i.test(o[0].join()) }
  });

  /* ---------------- 6. Sighting validation ---------------- */
  const V = [
    ['valid report', { q: 'Malpe beach', desc: 'Many plastic bottles and a torn fishing net washed up near the high tide line', consent: true }, 'none'],
    ['no location', { desc: 'Many plastic bottles washed up on the shore today', consent: true }, 'loc'],
    ['inland (Bengaluru)', { q: '12.97,77.59', desc: 'Many plastic bottles washed up on the shore today', consent: true }, 'loc'],
    ['gibberish text', { q: 'Malpe beach', desc: 'sdjhb kjasd qwpoe zxmnv', consent: true }, 'desc'],
    ['abusive text', { q: 'Malpe beach', desc: 'amrutha is mad and stupid idiot', consent: true }, 'desc'],
    ['blames a person', { q: 'Malpe beach', desc: 'Amrutha Saligrama threw plastic bottle and did so much pollution', consent: true }, 'desc'],
    ['no debris words', { q: 'Malpe beach', desc: 'The weather was very nice and sunny today', consent: true }, 'desc'],
    ['future date', { q: 'Malpe beach', when: '2030-01-01T10:00', desc: 'Many plastic bottles washed up on the shore today', consent: true }, 'when'],
    ['older than 30 days', { q: 'Malpe beach', when: '2026-08-01T10:00', desc: 'Many plastic bottles washed up on the shore today', consent: true }, 'when'],
    ['bad contact', { q: 'Malpe beach', contact: '12345', desc: 'Many plastic bottles washed up on the shore today', consent: true }, 'contact'],
    ['no consent', { q: 'Malpe beach', desc: 'Many plastic bottles washed up on the shore today', consent: false }, 'consent']];
  await T('FA13', 'Sighting report validation (11 cases)', 'valid accepted; each invalid case rejected with the right field', async () => {
    const out = await p.evaluate(V => { localStorage.removeItem('aq_sightings_v2'); return V.map(([n, f, exp]) => { const e = validateSighting({ place: f.q ? localSearch(f.q, 1)[0] : null, when: f.when || new Date(Date.now() - 36e5).toISOString(), desc: f.desc, cat: 'Mixed plastic debris', contact: f.contact || '', consent: f.consent }); const k = Object.keys(e); return [n, exp, k.join('+') || 'none', (Object.values(e)[0] || '').slice(0, 60)] }) }, V);
    return { actual: out.map(o => `${o[0]}: ${o[2]}${o[3] ? ' ("' + o[3] + '")' : ''}`).join('; '), pass: out.every(o => o[1] === 'none' ? o[2] === 'none' : o[2].split('+').includes(o[1])) }
  });
  await T('FA14', 'Sighting submit end-to-end + duplicate block', 'valid report saved with grid cell; same report again within 2 h rejected', async () => {
    await p.click('#nav-sighting'); await p.waitForTimeout(400); await p.type('#sLoc', 'vizag rk beach', { delay: 15 }); await p.waitForTimeout(300); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    await p.fill('#sDesc', 'Lots of plastic bottles and a torn fishing net washed up near the high tide line'); await p.check('#sOk'); await p.click('#sSend'); await p.waitForTimeout(500);
    const saved = await p.evaluate(() => LS.get('aq_sightings_v2', []).map(x => x.place + ' | cell ' + x.cell + ' | ' + x.status)); await p.screenshot({ path: SHOT + 'F14_sighting.png' });
    await p.click('#nav-sighting'); await p.waitForTimeout(300); await p.type('#sLoc', 'vizag rk beach', { delay: 15 }); await p.waitForTimeout(300); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.fill('#sDesc', 'Lots of plastic bottles and a torn fishing net washed up near the high tide line'); await p.check('#sOk'); await p.click('#sSend'); await p.waitForTimeout(300);
    const dup = await p.textContent('#e_form'); return { actual: `saved ${JSON.stringify(saved)}; 2nd attempt: "${dup}"`, pass: saved.length === 1 && /already submitted/i.test(dup) }
  });

  /* ---------------- 7. Authentication & ID verification ---------------- */
  await T('FA15', 'Government registration — ID format, registry, official e-mail', 'only registry ID + .gov.in/.nic.in e-mail accepted', async () => {
    const C = [['abc', 'x@karnataka.gov.in'], ['GOV-XX-FIS-1001', 'x@karnataka.gov.in'], ['GOV-KA-FIS-9999', 'x@karnataka.gov.in'], ['GOV-KA-FIS-1002', 'ananya@gmail.com'], ['GOV-KA-FIS-1002', 'ananya@karnataka.gov.in'], ['GOV-KA-FIS-1001', 'other@karnataka.gov.in']];
    const out = await p.evaluate(C => { localStorage.removeItem('aq_users_v2'); return C.map(([id, m]) => { const r = AUTH.register('GOVERNMENT', 'Ananya Hebbar', m, id, 'Test@1234', 'Test@1234'); return [id, m, r[0], r[1].slice(0, 60)] }) }, C);
    const exp = [false, false, false, false, true, false]; return { actual: out.map(o => `${o[0]} / ${o[1]} → ${o[2] ? 'ACCEPT' : 'REJECT'} (${o[3]})`).join('; '), pass: out.every((o, k) => o[2] === exp[k]) }
  });
  await T('FA16', 'Researcher registration — ORCID checksum / VTU USN, academic e-mail', 'valid ORCID & USN accepted; bad checksum, bad format, gmail rejected', async () => {
    const C = [['0000-0002-1825-0098', 'a1@mite.ac.in'], ['0000-0001-5109-3700', 'a2@mite.ac.in'], ['4mt22cs001', 'a3@mite.ac.in'], ['MITE123', 'a4@mite.ac.in'], ['4MT22CS002', 'a5@gmail.com'], ['4MT22CS002', 'a5@iisc.ac.in']];
    const out = await p.evaluate(C => C.map(([id, m]) => { const r = AUTH.register('RESEARCHER', 'Test User', m, id, 'Test@1234', 'Test@1234'); return [id, m, r[0], r[1].slice(0, 60)] }), C);
    const exp = [false, true, true, false, false, true]; return { actual: out.map(o => `${o[0]} / ${o[1]} → ${o[2] ? 'ACCEPT' : 'REJECT'} (${o[3]})`).join('; '), pass: out.every((o, k) => o[2] === exp[k]) }
  });
  await T('FA17', 'Password policy, confirmation, duplicate e-mail / ID', 'weak, mismatched and duplicate registrations rejected', async () => {
    const out = await p.evaluate(() => [AUTH.register('RESEARCHER', 'Test User', 'b1@mite.ac.in', '4MT22CS010', 'password', 'password'), AUTH.register('RESEARCHER', 'Test User', 'b1@mite.ac.in', '4MT22CS010', 'Test@1234', 'Test@9999'), AUTH.register('RESEARCHER', 'Test User', 'a3@mite.ac.in', '4MT22CS011', 'Test@1234', 'Test@1234'), AUTH.register('RESEARCHER', 'Test User', 'b2@mite.ac.in', '4MT22CS001', 'Test@1234', 'Test@1234'), AUTH.register('RESEARCHER', '12', 'b3@mite.ac.in', '4MT22CS012', 'Test@1234', 'Test@1234')].map(r => (r[0] ? 'ACCEPT' : 'REJECT') + ' (' + r[1].slice(0, 50) + ')'));
    return { actual: ['weak pw', 'mismatch', 'dup e-mail', 'dup ID', 'bad name'].map((n, k) => n + ': ' + out[k]).join('; '), pass: out.every(o => o.startsWith('REJECT')) }
  });
  await T('FA18', 'Login checks + passwords stored only as SHA-256 hashes', 'wrong pw / wrong ID / wrong role rejected; correct login accepted; no plain password in storage', async () => {
    const o = await p.evaluate(() => { localStorage.removeItem('aq_lock'); const r = [AUTH.login('RESEARCHER', 'a2@mite.ac.in', '0000-0001-5109-3700', 'Wrong@123'), AUTH.login('RESEARCHER', 'a2@mite.ac.in', '4MT22CS001', 'Test@1234'), AUTH.login('GOVERNMENT', 'a2@mite.ac.in', '0000-0001-5109-3700', 'Test@1234'), AUTH.login('RESEARCHER', 'a2@mite.ac.in', '0000-0001-5109-3700', 'Test@1234')]; return { r: r.map(x => x[0]), plain: localStorage.getItem('aq_users_v2').includes('Test@1234'), sha: sha256('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' } });
    return { actual: `wrong pw ${o.r[0]}, wrong ID ${o.r[1]}, wrong role ${o.r[2]}, correct ${o.r[3]}; plain pw stored ${o.plain}; SHA-256 test vector ${o.sha}`, pass: JSON.stringify(o.r) === '[false,false,false,true]' && !o.plain && o.sha }
  });
  await T('FA19', 'Lockout after 5 failed logins (60 s)', '6th attempt blocked even with the right password', async () => {
    const o = await p.evaluate(() => { localStorage.removeItem('aq_lock'); for (let k = 0; k < 5; k++)AUTH.login('RESEARCHER', 'a2@mite.ac.in', '0000-0001-5109-3700', 'Bad@1234'); const r = AUTH.login('RESEARCHER', 'a2@mite.ac.in', '0000-0001-5109-3700', 'Test@1234'); localStorage.removeItem('aq_lock'); return r });
    return { actual: `${o[0]} — "${o[1]}"`, pass: !o[0] && /Too many attempts/.test(o[1]) }
  });
  await T('FA20', 'Typing works in login fields (keyboard, not paste)', 'typed text equals field value; login succeeds via Enter', async () => {
    await home(); await p.click('#btnGovernment'); await p.type('#loginEmail', 'officer.fisheries@karnataka.gov.in', { delay: 20 }); await p.type('#loginId', 'gov-ka-fis-1001', { delay: 20 }); await p.type('#loginPassword', 'Aqua@2026', { delay: 20 });
    const v = await p.evaluate(() => [loginEmail.value, loginId.value, loginPassword.value.length]); await p.screenshot({ path: SHOT + 'F20_login_typed.png' }); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    const role = await p.textContent('#rolePill'); return { actual: `fields ${JSON.stringify(v)}; role "${role}"`, pass: v[0] === 'officer.fisheries@karnataka.gov.in' && v[2] === 9 && /GOVERNMENT/.test(role) }
  });

  /* ---------------- 8. Role-based access ---------------- */
  await T('FA21', 'Role menus (Public 7 / Researcher 9 / Government 12)', 'Researcher has no Cleanup Planner; Government has every page incl. planner', async () => {
    const n = await p.evaluate(() => NAVS); const ok = n.PUBLIC.length === 7 && n.RESEARCHER.length === 9 && n.GOVERNMENT.length === 12 && !n.RESEARCHER.includes('ga') && n.GOVERNMENT.includes('ga') && n.RESEARCHER.every(x => n.GOVERNMENT.includes(x)) && !n.PUBLIC.includes('detector') && !n.PUBLIC.includes('data');
    return { actual: Object.entries(n).map(([k, v]) => `${k} (${v.length}): ${v.join(', ')}`).join(' | '), pass: ok }
  });

  /* ---------------- 9. Every page of every role renders (screenshots, timing, errors) ---------------- */
  const pageRun = async (role, tag) => { const pages = await p.evaluate(r => NAVS[r], role), out = []; for (const pg of pages) { const t = Date.now(); await p.click('#nav-' + pg); await p.waitForTimeout(450); const ms = Date.now() - t; const txt = await p.textContent('#content'); await p.screenshot({ path: `${SHOT}P_${tag}_${pg}.png` }); out.push({ pg, ms, ok: txt.trim().length > 50, planner: !!(await p.$('#pRun')) }) } return out };
  for (const [id, role, tag, fn] of [['FA22', 'GOVERNMENT', 'gov', asGov], ['FA23', 'RESEARCHER', 'res', asRes], ['FA24', 'PUBLIC', 'pub', async () => { await home(); await p.click('#btnPublic'); await p.waitForTimeout(500) }]]) {
    await T(id, `All ${role.toLowerCase()} pages render`, 'each page renders content; < 2 s per page; 0 script errors' + (role === 'RESEARCHER' ? '; no planner controls anywhere' : ''), async () => {
      if (fn) await fn(); const e0 = errs.length; const o = await pageRun(role, tag); const bad = o.filter(x => !x.ok || x.ms > 2000); const pl = o.filter(x => x.planner).map(x => x.pg);
      return { actual: o.map(x => `${x.pg} ${x.ms}ms`).join(', ') + `; errors ${errs.length - e0}; planner controls on: ${pl.join(',') || 'none'}`, pass: !bad.length && errs.length === e0 && (role !== 'RESEARCHER' || !pl.length) && (role !== 'GOVERNMENT' || pl.includes('ga')) }
    });
  }

  /* ---------------- 10. Government cleanup planner ---------------- */
  await asGov();
  await T('FA25', 'Cleanup planner — valid vessel routes', 'every selected site in exactly one trip; ≤ 4 stops per trip; ≤ 4 vessels; routed km < direct km', async () => {
    await p.click('#nav-ga'); await p.waitForTimeout(1200); await p.screenshot({ path: SHOT + 'F25_planner_ALL.png' });
    const o = await p.evaluate(() => { const x = APP.plan(); const ids = x.trips.flatMap(t => t.stops.map(s => s.i)); return { sites: x.sel.length, trips: x.trips.length, uniq: new Set(ids).size === ids.length && ids.length === x.sel.length, max: Math.max(...x.trips.map(t => t.stops.length)), ves: new Set(x.trips.map(t => t.v)).size, rk: x.routedKm, dk: x.directKm, days: x.days, ms: x.ms, arrows: document.querySelectorAll('.aq-arrow,.arrow-icon,[class*=arrow]').length } });
    return { actual: `${o.sites} sites, ${o.trips} trips, each site once ${o.uniq}, max stops ${o.max}, vessels ${o.ves}, routed ${o.rk.toFixed(0)} km vs direct ${o.dk.toFixed(0)} km (${(100 - o.rk / o.dk * 100).toFixed(0)}% saved), ${o.days.toFixed(1)} days, GA ${o.ms} ms, arrow markers ${o.arrows}`, pass: o.uniq && o.max <= 4 && o.ves <= 4 && o.rk <= o.dk && o.arrows > 0 }
  });
  await T('FA26', 'Planner per region and per date (fixes baseline "ALL = 0 sites")', 'ALL, AS, BOB, IO all give > 0 sites on 27 Oct and 06 Nov', async () => {
    const o = await p.evaluate(() => { const r = {}; for (const d of ['2026-10-27', '2026-11-06']) for (const s of ['ALL', 'AS', 'BOB', 'IO']) r[d.slice(5) + ' ' + s] = runPlan(day(d), Object.assign({}, PLAN_DEFAULT, { scope: s })).sel.length; return r });
    await p.selectOption('#region', 'AS'); await p.waitForTimeout(1000); await p.screenshot({ path: SHOT + 'F26_planner_AS.png' }); await p.selectOption('#region', 'ALL');
    return { actual: JSON.stringify(o), pass: Object.values(o).every(v => v > 0) }
  });
  await T('FA27', 'Planner settings change the plan (budget, weights)', 'max sites 20 → ≤ ~20 sites; higher risk weight lowers disturbance', async () => {
    const o = await p.evaluate(() => { const D = day('2026-10-27'), a = runPlan(D, {}), b2 = runPlan(D, { maxSites: 20 }), c = runPlan(D, { wR: 200 }); return [a.sel.length, b2.sel.length, a.tot.dist, c.tot.dist] });
    return { actual: `default ${o[0]} sites; maxSites 20 → ${o[1]}; disturbance ${o[2].toFixed(3)} → ${o[3].toFixed(3)} with wR 200`, pass: o[1] < o[0] && o[3] <= o[2] }
  });

  /* ---------------- 11. Exports, reports, daily update ---------------- */
  await T('FA28', 'CSV exports download with the selected date/region', 'grid (14,777 rows), hotspots (500), plan, sightings files', async () => {
    await p.click('#nav-data'); await p.waitForTimeout(400); const out = [];
    for (const k of ['grid', 'hot', 'plan', 'sight']) { const [d] = await Promise.all([p.waitForEvent('download'), p.click(`button[data-x=${k}]`)]); const f = path.join(AQ.EVID, d.suggestedFilename()); await d.saveAs(f); out.push(`${d.suggestedFilename()} ${fs.readFileSync(f, 'utf8').trim().split('\n').length - 1} rows`) }
    return { actual: out.join('; '), pass: /grid_ALL_2026-\d\d-\d\d\.csv 14777/.test(out[0]) && /500 rows/.test(out[1]) }
  });
  await T('FA29', 'Printable PDF report', 'report contains date, region stats, hotspots, risk, plan, sources', async () => {
    const h = await p.evaluate(() => reportHTML()); const keys = ['AQUA-STRAT', '27', 'Hotspot', 'risk', 'Copernicus'].filter(k => new RegExp(k, 'i').test(h));
    const pg = await ctx.newPage(); await pg.setContent(h); await pg.pdf({ path: path.join(AQ.EVID, 'AQUA-STRAT_report_sample.pdf') }); await pg.close();
    return { actual: `${h.length} chars; contains ${keys.join(', ')}; sample PDF saved`, pass: keys.length === 5 }
  });
  await T('FA30', 'Loading a new daily notebook run (upload zip) switches the app', 'Data page accepts the notebook zip; 33 dates loaded; source = uploaded', async () => {
    await p.click('#nav-data'); await p.waitForTimeout(300); await p.setInputFiles('#up', IN('daily_run_27Oct2026.zip')); await p.waitForFunction(() => DATA.src === 'uploaded', null, { timeout: 60000 }).catch(() => { });
    const o = await p.evaluate(() => ({ n: DATA.dates.length, src: DATA.src, msg: (document.querySelector('#upmsg') || {}).textContent })); await p.screenshot({ path: SHOT + 'F30_upload.png' });
    await p.evaluate(() => localStorage.removeItem('aq_daily_upload'));
    return { actual: `${o.n} dates; src ${o.src}; "${(o.msg || '').slice(0, 100)}"`, pass: o.n === 33 && o.src === 'uploaded' }
  });

  /* ---------------- 12. AI detector in the browser ---------------- */
  await T('FA31', 'YOLOv8 detector runs offline in the browser — plastic image', 'plastic detected; confidence ≈ PyTorch result (0.83)', async () => {
    await asRes(); await p.click('#nav-detector'); await p.waitForTimeout(300); const t = Date.now(); await p.setInputFiles('#img', IN('test_plastic.jpg'));
    await p.waitForFunction(() => /detected/i.test((document.querySelector('#dres h3') || {}).textContent || ''), null, { timeout: 180000 }); const ms = Date.now() - t;
    const s = await p.textContent('#dres'); await p.screenshot({ path: SHOT + 'F31_detector_plastic.png' }); const top = (s.match(/Top confidence\s*(\d+)%/) || [])[1];
    return { actual: `${s.match(/(Plastic detected|No plastic detected)/)[0]}; top ${top}% (PyTorch 83%); first run incl. model load ${ms} ms`, pass: /Plastic detected/.test(s) && Math.abs(+top - 83) <= 3 }
  });
  await T('FA32', 'Detector — image without plastic', 'no detection (same as PyTorch)', async () => {
    const t = Date.now(); await p.setInputFiles('#img', IN('test_no_plastic.jpg')); await p.waitForTimeout(500); await p.waitForFunction(() => /detected/i.test((document.querySelector('#dres h3') || {}).textContent || '') && !document.querySelector('#dstat').textContent.includes('⏳'), null, { timeout: 120000 }); await p.waitForTimeout(500);
    const s = await p.textContent('#dres h3'); await p.screenshot({ path: SHOT + 'F32_detector_none.png' }); return { actual: `${s.trim()}; ${Date.now() - t} ms`, pass: /No plastic/.test(s) }
  });
  await T('FA33', 'Confidence slider filters detections', 'raising the threshold never increases the count', async () => {
    await p.setInputFiles('#img', IN('test_plastic.jpg')); await p.waitForFunction(() => /Plastic detected/.test((document.querySelector('#dres h3') || {}).textContent || ''), null, { timeout: 120000 }); const c = [];
    for (const v of ['0.1', '0.25', '0.5', '0.85']) { await p.$eval('#conf', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')) }, v); await p.waitForTimeout(300); c.push(v + '→' + ((await p.textContent('#dres')).match(/Plastic objects\s*(\d+)/) || [, 0])[1]) }
    const n = c.map(x => +x.split('→')[1]); return { actual: c.join(', '), pass: n.every((x, k) => k === 0 || x <= n[k - 1]) }
  });

  /* ---------------- 13. Robustness ---------------- */
  await T('FA34', 'Works offline (no internet) — map falls back to bundled coastline', 'app, data, planner and pages work with all network blocked; 0 script errors', async () => {
    const c2 = await b.newContext({ viewport: { width: 1500, height: 900 } }); await c2.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort()); const q = await c2.newPage(); const e2 = []; q.on('pageerror', e => e2.push(e.message));
    await q.goto(U); await q.click('#btnGovernment'); await q.type('#loginEmail', 'officer.fisheries@karnataka.gov.in'); await q.type('#loginId', 'GOV-KA-FIS-1001'); await q.type('#loginPassword', 'Aqua@2026'); await q.keyboard.press('Enter'); await q.waitForTimeout(800);
    for (const pg of ['overview', 'ga', 'area']) { await q.click('#nav-' + pg); await q.waitForTimeout(900) } await q.click('#nav-overview'); await q.waitForTimeout(1500); await q.screenshot({ path: SHOT + 'F34_offline.png' });
    const n = await q.evaluate(() => APP.plan().sel.length); await c2.close(); return { actual: `pages ok, plan ${n} sites, script errors ${e2.length}`, pass: !e2.length && n > 0 }
  });
  await T('FA35', 'Invalid inputs handled gracefully', 'bad upload file, empty search, out-of-range coords do not crash', async () => {
    const o = await p.evaluate(() => [localSearch('', 5).length, localSearch('95,200', 5).length, inStudyArea(28.6, 77.2).ok]);
    fs.writeFileSync(path.join(AQ.EVID, 'bad_upload.csv'), 'hello,world\n1,2\n'); await p.click('#nav-data'); await p.waitForTimeout(300); const e0 = errs.length; await p.setInputFiles('#up', path.join(AQ.EVID, 'bad_upload.csv')); await p.waitForTimeout(1500); const msg = await p.textContent('#upmsg');
    return { actual: `empty search ${o[0]} results; 95,200 → ${o[1]}; Delhi in study area ${o[2]}; bad upload: "${msg.slice(0, 90)}"; new errors ${errs.length - e0}`, pass: o[0] === 0 && o[1] === 0 && !o[2] && errs.length === e0 && /not|missing|invalid|column|could/i.test(msg) }
  });
  await T('FA36', 'Session ends on Exit; protected pages need login again', 'after Exit, landing shown and role = PUBLIC on re-entry', async () => {
    await p.click('#btnExit'); await p.waitForTimeout(300); const land = await p.isVisible('#landing'); await p.click('#btnPublic'); await p.waitForTimeout(300); const role = await p.textContent('#rolePill'); const nav = await p.$$eval('#nav button', b => b.map(x => x.dataset.p));
    return { actual: `landing ${land}; role ${role}; menu ${nav.join(',')}`, pass: land && role.trim() === 'PUBLIC' && !nav.includes('ga') && !nav.includes('detector') }
  });

  const ROUNDS = AQ.FAST ? 4 : 12;
  await T('FA38', `Stress: ${ROUNDS * 11} rapid page switches with searches while maps animate (regression for defect D-F07)`, '0 script errors', async () => {
    await asGov(); const e0 = errs.length, pages = ['area', 'overview', 'hotspots', 'ga', 'risk', 'advisories', 'forecast', 'fdi', 'area', 'ga', 'overview']; let n = 0; const t = Date.now();
    for (let r = 0; r < ROUNDS; r++) for (const pg of pages) { await p.click('#nav-' + pg); n++; if (pg === 'area') { await p.fill('#aq', ['Udupi', 'RK Beach', 'Kochi', 'Chennai', 'Puri', 'Goa', 'Kakinada', 'Karwar', 'Alappuzha', 'Digha', 'Kollam', 'Tuticorin'][r]); await p.keyboard.press('Enter') } await p.waitForTimeout(40 + (n * 37) % 160) }
    await p.waitForTimeout(1500); return { actual: `${n} switches in ${((Date.now() - t) / 1000).toFixed(1)} s; script errors ${errs.length - e0}`, pass: errs.length === e0 }
  });
  await T('FA37', 'Whole test session — no uncaught script errors', '0 page errors across every page, role and action above', async () => ({ actual: errs.length ? errs.slice(0, 5).join(' | ') : '0 errors', pass: !errs.length }));
  fs.writeFileSync(path.join(AQ.LOGS, 'final_app_results.json'), JSON.stringify(R, null, 1)); log(`\nTOTAL ${R.length}  PASS ${R.filter(r => r.status === 'PASS').length}  FAIL ${R.filter(r => r.status === 'FAIL').length}`); await b.close()
})();
