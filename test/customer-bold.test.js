// Nama customer (PT) tercetak tebal di semua halaman report Hardness dan Flattening (klien 2026-12-28).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');

for (const template of ['hard-mat', 'hard-weld', 'flat']) {
  const html = P.renderTemplateBundleHtml([{ template, test_name: 'Uji', report_no: 'X', fields: {}, rows: [],
    test_request: { company: 'PT CONTOH JAYA', job_number: 'DE.1' }, coupon: {} }], {});
  const cells = [...html.matchAll(/<td class="(s\d+)"[^>]*>PT CONTOH JAYA/g)].map(m => m[1]);
  assert.strictEqual(cells.length, template === 'flat' ? 1 : 2, template + ': jumlah halaman');
  cells.forEach((cls, i) => {   // gaya sel berlaku per halaman: .rt.pg0 .s8{...}
    const css = html.split(`.pg${i} .${cls}{`)[1].split('}')[0];
    assert.ok(/font-weight:700/.test(css), `${template} halaman ${i + 1}: nama PT harus tebal`);
  });
}
console.log('customer-bold: semua tes lulus');
