/* Same folder finder as aq_paths.py, for the Node/Playwright tests */
const fs = require('fs'), path = require('path');
const ROOT = __dirname, SKIP = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.git', 'logs', 'evidence', 'inputs']);
function find(env, markers) {
  const ok = d => markers.every(m => fs.existsSync(path.join(d, m)));
  const v = (process.env[env] || '').trim().replace(/^"|"$/g, ''); if (v && ok(v)) return path.resolve(v);
  for (const base of [ROOT, path.dirname(ROOT), path.dirname(path.dirname(ROOT))]) {
    const q = [[base, 0]];
    while (q.length) { const [d, k] = q.shift(); if (ok(d)) return d; if (k >= 4) continue; let s = []; try { s = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) } catch (e) { } for (const e of s) if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) q.push([path.join(d, e.name), k + 1]) }
  }
  return null;
}
const APP = find('AQ_APP', ['index.html', path.join('data', 'lstm.js'), path.join('assets', 'js', 'planner.js')]);
module.exports = { ROOT, APP, INPUTS: path.join(ROOT, 'inputs'), LOGS: path.join(ROOT, 'logs'), EVID: path.join(ROOT, 'evidence') };

/* Browser: uses the Chrome or Edge already installed on the laptop (no 150 MB download).
   Order: AQ_BROWSER env (chrome / msedge / chromium) -> chrome -> msedge -> Playwright's own Chromium */
let PW; try { PW = require('playwright-core') } catch (e) { PW = require('playwright') }
async function launchBrowser() {
  const want = (process.env.AQ_BROWSER || '').trim(), tries = want ? [want] : ['chrome', 'msedge', 'chromium'];
  const SHOW = process.env.AQ_SHOW === '1', errs = [];
  const visible = { headless: false, slowMo: 100, args: ['--force-device-scale-factor=0.8', '--window-position=0,0', '--window-size=1220,800'] };
  for (const mode of SHOW ? [visible, {}] : [{}]) {          // live mode: try visible first, else fall back to hidden so the run never fails
    for (const ch of tries) {
      try {
        const b = await PW.chromium.launch(ch === 'chromium' ? mode : Object.assign({ channel: ch }, mode));
        console.log('Browser: ' + (ch === 'chromium' ? 'Playwright Chromium' : ch === 'msedge' ? 'Microsoft Edge' : 'Google Chrome') + ' ' + b.version() + (mode.headless === false ? ' (visible)' : ' (hidden)'));
        module.exports.SHOW = mode.headless === false; return b
      } catch (e) { errs.push(ch + (mode.headless === false ? ' visible' : '') + ': ' + String(e.message || e).split('\n')[0]) }
    }
    if (SHOW) console.log('Could not open a visible browser - continuing with the hidden browser.');
  }
  console.log(errs.join('\n'));
  throw new Error('No Chrome or Edge found. Install Google Chrome, then run again.');
}
module.exports.launchBrowser = launchBrowser;
module.exports.FAST = process.env.AQ_FULL !== '1';
module.exports.SHOW = process.env.AQ_SHOW === '1';
