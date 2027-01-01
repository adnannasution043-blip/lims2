// Form Intergranular G28 Weld (klien 2027-01-01): data las tercetak, hasil dan foto sama dengan form G28 Material.
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const corr = { sample_id: 'X-IC1', hours: '24', volume: '600', area: '15.5', before: Array(5).fill('15.7414'), after: Array(5).fill('15.7270') };
const report = (template, over = {}) => ({
  template, test_name: 'Intergranular Corrosion', report_no: 'R-1', rows: [], pqr_no: 'PQR-7', welder_name: 'Welder Satu', sample_marking: 'X.1', heat_no: 'H-9',
  test_request: { job_number: 'DE.1', company: 'PT Contoh' }, photo_data: { 'corr-g28-ph1/s1': PNG },
  coupon: { no_wps: 'WPS-7', welding_position: '5G', welding_process: 'GTAW + SMAW', material_type_grade: 'API 5L' }, fields: { corr }, ...over
});
const render = (...a) => P.renderTemplateBundleHtml([report(...a)], {}).replace(/<style[\s\S]*?<\/style>/g, '');
const weld = render('corr-g28-weld'), mat = render('corr-g28');

for (const v of ['WPS-7', 'PQR-7', 'Welder Satu', '5G', 'GTAW + SMAW', 'API 5L', 'H-9', 'X.1', 'X-IC1', '24 Hours', '600', '15.7414', '15.7270', '0.0144']) assert.ok(weld.includes('>' + v + '<'), v);
assert.ok(!mat.includes('WPS-7') && !mat.includes('Welder Satu'), 'form Material tidak berubah');
assert.ok(/on a weld metal specimen[\s\S]*subjected to 24 h of/.test(weld), 'jam di Summary mengikuti isian');
assert.ok(render('corr-g28-weld', { fields: { corr: { ...corr, summary: 'Diuji xxx h, teks sendiri' } } }).includes('Diuji 24 h, teks sendiri'), 'teks yang diedit: xxx tetap jadi jam uji');
const rate = h => /Corrosion rate[\s\S]*?>([0-9.]+)</.exec(h)[1];
assert.ok(Number(rate(weld)) > 0);
assert.strictEqual(rate(weld), rate(mat), 'hasil hitung sama');

// foto dari form Material tetap tampil; No. Form di ketiga halaman mengikuti form yang dipilih
const photos = h => h.split(PNG).length - 1;
assert.strictEqual(photos(weld), photos(mat));
assert.ok(photos(weld) >= 1);
assert.strictEqual(weld.split('G28-A/Weld').length - 1, 3);
assert.ok(!weld.includes('G28-A/MAT'));
assert.strictEqual(mat.split('G28-A/MAT').length - 1, 3);
console.log('g28-weld: semua tes lulus');
