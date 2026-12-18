// Posisi label marking di foto Macro bisa dipilih per spesimen (klien 2026-12-18: pindahkan label ke kanan atas foto).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');
const { sanitizeRows } = require('../lib/testReports');

assert.strictEqual(sanitizeRows([{ marking_specimen: 'A', label_pos: 'tr' }], [], 'macro')[0].label_pos, 'tr');
assert.strictEqual(sanitizeRows([{ marking_specimen: 'A', label_pos: 'xx' }], [], 'macro')[0].label_pos, undefined, 'nilai asing dibuang');

const photo = 'data:image/png;base64,iVBORw0KGgo=';
const rec = (pos, pat) => ({ template: 'macro-fillet', test_request: { job_number: 'DE.1' }, coupon: { welding_position: '3F' }, welder_name: 'RUDI I.',
  sample_marking: 'SKK.12.14', fields: pat ? { macro_pattern: { groups: [{ label: 'Weld Size (mm)', points: ['A1'] }] } } : {},
  rows: [{ marking_specimen: 'M1', label_pos: pos }], photo_data: { 'macro-fillet/s1': photo } });
const labelDiv = html => { const i = html.indexOf('SKK.12.14 / RUDI I. (3F)'); return i < 0 ? null : html.slice(html.lastIndexOf('<div', i), i); };

const def = labelDiv(P.renderTemplateBundleHtml([rec('')], {}));
assert.ok(def && !/background:#fff/.test(def), 'bawaan: posisi & gaya form');
const tr = labelDiv(P.renderTemplateBundleHtml([rec('tr')], {}));
assert.ok(tr && /text-align:right/.test(tr), 'kanan atas: rata kanan');
assert.notStrictEqual(/top:(\d+)px/.exec(tr)[1], /top:(\d+)px/.exec(def)[1], 'kanan atas: posisi berubah');
assert.ok(P.renderTemplateBundleHtml([rec('tr')], {}).includes('background:#fff;padding:0 4px'), 'label pindahan berkotak putih');
assert.strictEqual(labelDiv(P.renderTemplateBundleHtml([rec('none')], {})), null, 'tanpa label');
// susunan Pola Macro
const pt = labelDiv(P.renderTemplateBundleHtml([rec('tr', true)], {}));
assert.ok(pt && /top:6px;right:8px/.test(pt), 'Pola Macro: kanan atas');
assert.strictEqual(labelDiv(P.renderTemplateBundleHtml([rec('none', true)], {})), null, 'Pola Macro: tanpa label');
console.log('macro-label-pos: semua tes lulus');
