// Blok tanda tangan tidak renggang bila Remarks panjang (permintaan klien 2026-12-12): di form yang label "Approved Signatory"-nya
// sebaris dengan Testing Machine Used (mis. Microstructure), label dipindah tepat di atas kotak tanda tangan bila ada isian
// berbaris banyak di antaranya. Remarks pendek: label tetap di tempat aslinya (cetakan lama tidak berubah).
const assert = require('assert');
const { renderTemplateBundleHtml } = require('../lib/testReportTemplatePrint');

const qr = 'data:image/png;base64,iVBORw0KGgo=';
const base = { template: 'micro-weld', test_request: {}, coupon: {}, fields: {}, rows: [{ marking_specimen: 'X-1' }],
  approved_signatory: { status: 'approved', name: 'A', title: 'Technical Manager', signature: qr } };
const labelCells = html => (html.match(/<td[^>]*>Approved Signatory<\/td>/g) || []).length;
const caps = html => (html.match(/<div class="rt-sig-cap[^"]*"[^>]*>Approved Signatory<\/div>/g) || []).length;

const many = renderTemplateBundleHtml([{ ...base, remarks: 'Material Taken from Longseam\nSigma Phase: None\nChi Phase: None\nCr2N: None\nR Phase: None' }], { qr });
assert.strictEqual(caps(many), 1, 'Remarks panjang: label dicetak di atas tanda tangan');
assert.strictEqual(labelCells(many), 0, 'sel label asli dikosongkan (tidak dobel)');

const one = renderTemplateBundleHtml([{ ...base, remarks: 'Material Taken from Longseam' }], { qr });
assert.strictEqual(caps(one), 0);
assert.strictEqual(labelCells(one), 1, 'Remarks pendek: label tetap di tempat aslinya');

// Preliminary: label tanda tangan memang tidak dicetak
const pre = renderTemplateBundleHtml([{ ...base, remarks: 'a\nb\nc\nd' }], { preliminary: true });
assert.strictEqual(caps(pre) + labelCells(pre), 0);

console.log('signatory-caption.test.js OK');
