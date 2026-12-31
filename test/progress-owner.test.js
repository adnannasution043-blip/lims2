// Daftar Progress Work Order: On Behalf Owner di bawah nama PT (klien 2026-12-31).
const assert = require('assert');
const src = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, z) => src.slice(src.indexOf(a), src.indexOf(z, src.indexOf(a)));
const html = new Function('esc', cut('  const customerKey =', '\n') + '\n' + cut('  function progressOwnerHtml', '  async function renderWoTasks') + '; return progressOwnerHtml;')(s => String(s).replace(/</g, '&lt;'));

assert.ok(html({ company: 'PT A', on_behalf_owner: 'PT. B <LCI>' }).includes('a.n. PT. B &lt;LCI>'));
for (const o of ['', null, '-', 'PT. A', 'pt a']) assert.strictEqual(html({ company: 'PT A', on_behalf_owner: o }), '', String(o));
console.log('progress-owner: semua tes lulus');
