// Report Corrosion: angka sangat kecil dicetak desimal biasa, bukan notasi ilmiah (klien 2026-12-28).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');
const before = ['130.5582', '130.5581', '130.5581', '130.5581', '130.5581'], after = ['130.5582', '130.5582', '130.5580', '130.5581', '130.5578'];
const render = (template, corr) => P.renderTemplateBundleHtml([{ template, test_request: { job_number: 'DE.1' }, coupon: {}, rows: [],
  fields: { corr: { sample_id: 'X-1', hours: '24', area: '0.00451', before, after, periods: [0, 1, 2].map(() => ({ before, after })), ...corr } } }], {});
const text = html => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/src="[^"]*"/g, '');
const sci = /\d(?:\.\d+)?e[+-]\d+/i;

let h = text(render('corr-pit-weld'));
for (const v of ['0.00006', '0.01330377', '0.1330377', '0.00451']) assert.ok(h.includes('>' + v + '<'), 'pit-weld: ' + v);
for (const t of ['corr-pit-weld', 'corr-pit-mat', 'corr-b-weld', 'corr-c-weld', 'corr-g28', 'corr-g28-weld']) {
  const m = sci.exec(text(render(t)).replace(/<[^>]*>/g, ' '));
  assert.ok(!m, t + ': masih notasi ilmiah ' + (m && m[0]));
  const same = sci.exec(text(render(t, { after: before, periods: [0, 1, 2].map(() => ({ before, after: before })) })).replace(/<[^>]*>/g, ' '));
  assert.ok(!same, t + ': berat sama ' + (same && same[0]));
}
assert.ok(text(render('corr-pit-weld', { after: before })).includes('>0<'), 'berat sama: weight loss 0');
console.log('corrosion-decimal: semua tes lulus');
