// Nama customer (PT) tercetak tebal di semua halaman report Hardness, termasuk halaman hasil (klien 2026-12-28).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');

for (const template of ['hard-mat', 'hard-weld']) {
  const html = P.renderTemplateBundleHtml([{ template, test_name: 'Hardness Test', report_no: 'X', fields: {}, rows: [],
    test_request: { company: 'PT CONTOH JAYA', job_number: 'DE.1' }, coupon: {} }], {});
  const cells = [...html.matchAll(/<td class="(s\d+)"[^>]*>PT CONTOH JAYA/g)].map(m => m[1]);
  assert.strictEqual(cells.length, 2, template + ': halaman 1 dan halaman hasil');
  cells.forEach((cls, i) => {   // gaya sel berlaku per halaman: .rt.pg0 .s8{...}
    const css = html.split(`.pg${i} .${cls}{`)[1].split('}')[0];
    assert.ok(/font-weight:700/.test(css), `${template} halaman ${i + 1}: nama PT harus tebal`);
  });
}
console.log('hardness-customer-bold: semua tes lulus');
