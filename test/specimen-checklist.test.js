// Pengecekan Spesimen "Umum" (pengujian selain Tensile/Bending/Charpy/Nick Break/HIC): checklist per spesimen,
// sheet lama yang berisi ukuran tetap memakai tabel ukur lamanya (klien 2026-12-14).
const assert = require('assert');
const { specimenSheetProblems } = require('../lib/completeness');
const { renderSpecimenPrintHtml } = require('../lib/specimenPrintView');

const sheet = { category: 'general', inspection_date: '2026-12-14', inspected_by_name: 'QC' };
const ok = { marking_specimen: 'H-1', accepted: 'Y', measurements: { chk_marking: true, chk_qty: true, chk_condition: true, chk_surface: false, note: '' } };
assert.deepStrictEqual(specimenSheetProblems(sheet, [ok]), []);
let p = specimenSheetProblems(sheet, [{ marking_specimen: 'H-2', accepted: 'Y', measurements: {} }]);
assert.ok(p.join(' ').includes('checklist'), 'baris tanpa centang ditolak: ' + p);
p = specimenSheetProblems(sheet, [{ marking_specimen: 'H-3', accepted: 'N', measurements: {} }]);
assert.ok(p.join(' ').includes('Catatan'), 'ditolak N wajib alasan: ' + p);
assert.deepStrictEqual(specimenSheetProblems(sheet, [{ marking_specimen: 'H-3', accepted: 'N', measurements: { note: 'retak' } }]), []);
// sheet lama: aturan ukuran tetap berlaku
assert.deepStrictEqual(specimenSheetProblems(sheet, [{ marking_specimen: 'L-1', accepted: 'Y', measurements: { length_actual: '20' } }]), []);

const base = { category: 'general', test_name: 'Hardness', test_request: { job_number: 'DE.1' }, inspection_date: '2026-12-14' };
let html = renderSpecimenPrintHtml({ ...base, rows: [ok, { marking_specimen: 'H-4', accepted: 'N', measurements: { note: 'korosi' } }] });
assert.ok(html.includes('spec-table tall checklist'), 'tabel checklist dicetak');
assert.ok(html.includes('Kondisi Fisik Baik'), 'judul poin checklist');
assert.strictEqual((html.match(/<td class="chk">&#10003;<\/td>/g) || []).length, 3, 'tiga poin tercentang');
assert.ok(!html.includes('All measurement in mm'), 'catatan ukur tidak relevan');
assert.ok(html.includes('korosi'));
html = renderSpecimenPrintHtml({ ...base, rows: [{ marking_specimen: 'L-1', accepted: 'Y', measurements: { length_actual: '20' } }] });
assert.ok(!html.includes('spec-table tall checklist') && html.includes('Width / Diameter'), 'sheet lama tetap tabel ukur');
console.log('specimen-checklist: semua tes lulus');
