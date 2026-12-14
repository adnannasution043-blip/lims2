// Remarks panjang di Testing Report: dipecah per kata ke beberapa baris di sel Remarks (tidak dikecilkan / terpotong)
// dan lebarnya berhenti sebelum blok Approved Signatory (klien 2026-12-14, kalimat etsa ASTM A923).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');

const rem = 'Specimen was etched according to ASTM A923 Clause 5 and observed at 400x Magnification. The Etched Surface show Ferrite '
  + 'and Austenite Phase without revelation of intermetallic phase. The interphase boundaries are smooth. This type of etched '
  + 'surface classified as "Unaffected Structure" according to ASTM A923 Clause 6.';
const html = P.renderTemplateBundleHtml([{ template: 'micro-weld', test_request: { job_number: 'DE.1' }, coupon: {}, fields: {},
  rows: [{ marking_specimen: 'X-1' }], remarks: rem + '\nCatatan kedua', testing_machine: 'Optical Microscope, S/N : 102749' }], {});
const cell = /<td[^>]*>(Specimen was etched[\s\S]*?)<\/td>/.exec(html);
assert.ok(cell, 'Remarks tercetak');
const lines = cell[1].replace(/&quot;/g, '"').split('<br>');
assert.ok(lines.length >= 4, 'kalimat panjang dipecah ke beberapa baris: ' + lines.length);
assert.ok(lines.every(l => l.length <= 80), 'tiap baris muat sebelum kolom tanda tangan');
assert.strictEqual(lines.join(' '), rem + ' Catatan kedua', 'tidak ada kata yang hilang');
assert.strictEqual(lines[lines.length - 1], 'Catatan kedua', 'baris baru manual tetap dipertahankan');
console.log('remarks-wrap: semua tes lulus');
