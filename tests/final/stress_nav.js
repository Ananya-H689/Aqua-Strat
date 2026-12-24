/* Regression test for defect D-F07: rapid page switching while a map is animating (Leaflet '_leaflet_pos' error). */
const path = require('path'), { pathToFileURL } = require('url'), AQ = require('../aq_paths.js');
(async () => { const b = await AQ.launchBrowser(); const p = await (await b.newContext({ viewport: { width: 1500, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(pathToFileURL(path.join(AQ.APP, 'index.html')).href); await p.click('#btnGovernment'); await p.type('#loginEmail', 'officer.fisheries@karnataka.gov.in'); await p.type('#loginId', 'GOV-KA-FIS-1001'); await p.type('#loginPassword', 'Aqua@2026'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  const pages = ['area', 'overview', 'hotspots', 'ga', 'risk', 'advisories', 'forecast', 'fdi', 'area', 'ga', 'overview']; let n = 0;
  for (let r = 0; r < 6; r++) for (const pg of pages) { await p.click('#nav-' + pg); n++; if (pg === 'area') { await p.fill('#aq', ['Udupi', 'RK Beach', 'Kochi', 'Chennai', 'Puri', 'Goa'][r]); await p.keyboard.press('Enter') } await p.waitForTimeout(40 + (n * 37) % 160) }
  await p.waitForTimeout(800); console.log(JSON.stringify({ switches: n, errors: errs.length, sample: errs.slice(0, 2) })); await b.close() })();
