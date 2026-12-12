// Tensile BjTS/BjTP: ceklist Remarks "Material Manufactured by" + "TS/YS Ratio" (permintaan klien 2026-12-12).
// Rasio = Tensile ÷ Yield per spesimen, 2 desimal DIPOTONG (bukan dibulatkan); baris ceklist di atas Remarks yang diketik.
const assert = require('assert');
const { tsysRatio, tsysRemarkLines, tnHasRatio, renderTemplateReportHtml } = require('../lib/testReportTemplatePrint');
const { sanitizeFields } = require('../lib/testReports');

// contoh dari report klien
assert.strictEqual(tsysRatio('627', '502.22'), '1.24');
assert.strictEqual(tsysRatio('705', '549.30'), '1.28');
assert.strictEqual(tsysRatio('708', '561.99'), '1.25', 'dipotong, bukan 1.26');
assert.strictEqual(tsysRatio('688', '527,12'), '1.30', 'koma desimal diterima');
assert.strictEqual(tsysRatio('130', '100'), '1.30', 'hasil pas tidak turun karena pembulatan float');
assert.strictEqual(tsysRatio('', '500'), '-');
assert.strictEqual(tsysRatio('600', '0'), '-');

const one = [{ marking_specimen: 'A-TS1', yield: '502.22', tensile: '627' }];
const three = [{ yield: '549.30', tensile: '705' }, { yield: '561.99', tensile: '708' }, { yield: '527.12', tensile: '688' }];
assert.deepStrictEqual(tsysRemarkLines({}, one), [], 'tidak dicentang: tidak ada baris');
assert.deepStrictEqual(tsysRemarkLines({ tsys_mfr_on: '1', tsys_mfr: 'PT Baja Perkasa Sentosa', tsys_ratio_on: '1' }, one),
  ['Material Manufactured by PT Baja Perkasa Sentosa', 'TS/YS Ratio : 1.24']);
assert.deepStrictEqual(tsysRemarkLines({ tsys_ratio_on: '1' }, three), ['TS/YS Ratio :', 'TS-1 : 1.28', 'TS-2 : 1.25', 'TS-3 : 1.30']);

// hanya form dengan kolom Yield & Tensile
assert.ok(tnHasRatio('tn-mat') && tnHasRatio('tn-weld') && !tnHasRatio('tn-full') && !tnHasRatio('tn-bolt'));

// tersimpan lewat sanitizeFields (Tensile)
const f = sanitizeFields('tensile', 'Tensile Test', { tsys_mfr_on: 'on', tsys_mfr: '  PT X  ', tsys_ratio_on: '' });
assert.strictEqual(f.tsys_mfr_on, '1'); assert.strictEqual(f.tsys_mfr, 'PT X'); assert.strictEqual(f.tsys_ratio_on, '');

// tercetak di Remarks: baris ceklist dulu, lalu catatan yang diketik, lalu keterangan BBGM/BOGM bawaan form
const base = { template: 'tn-mat', test_request: {}, coupon: {}, rows: three, remarks: 'Catatan manual' };
const html = renderTemplateReportHtml({ ...base, fields: { tsys_mfr_on: '1', tsys_mfr: 'PT Baja Perkasa Sentosa', tsys_ratio_on: '1' } });
const text = html.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '');
const at = s => { const i = text.indexOf(s); assert.ok(i >= 0, 'tercetak: ' + s); return i; };
assert.ok(at('Material Manufactured by PT Baja Perkasa Sentosa') < at('TS/YS Ratio :'));
assert.ok(at('TS-3 : 1.30') < at('Catatan manual'), 'catatan manual tetap ada, di bawah baris ceklist');
assert.ok(at('Catatan manual') < at('BBGM'), 'keterangan BBGM/BOGM tetap di bawah');
const plain = renderTemplateReportHtml({ ...base, fields: {} });
assert.ok(!plain.includes('TS/YS Ratio') && plain.includes('Catatan manual'), 'tanpa ceklist: Remarks seperti biasa');
// form tanpa kolom Yield (Full Section) tidak mencetak rasio walau tersimpan
const full = renderTemplateReportHtml({ template: 'tn-full', test_request: {}, coupon: {}, rows: [{}], fields: { tsys_ratio_on: '1' } });
assert.ok(!full.includes('TS/YS Ratio'));

console.log('tsys-ratio.test.js OK');
