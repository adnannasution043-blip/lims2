// Import PMI: Quantolux (OES portabel, PDF teks) dan Bruker XRF genggam (PDF gambar), serta daftar unsur Lembar yang
// mengikuti file (klien 2026-12-30). Semua angka di sini buatan, bukan data klien.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const M = require('../lib/machineImport');
const { DIGITS, WORDS, LETTERS, ROW } = require('../lib/brukerImage');

function pdf(objs) {   // objs: Buffer isi objek 1..n; objek 1 = Catalog
  let out = Buffer.from('%PDF-1.4\n'); const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from('\nendobj\n')]); });
  const x = out.length;
  return Buffer.concat([out, Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`)]);
}
const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);
const page = (res, content) => [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << ${res} >> /Contents 4 0 R >>`, stream('', Buffer.from(content, 'latin1'))];
const textPdf = items => pdf([...page('/Font << /F1 5 0 R >>', items.map(([x, y, s]) => `BT /F1 9 Tf ${x} ${y} Td (${s}) Tj ET`).join('\n')), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']);

// gambar laporan Bruker tiruan, digambar dengan pola huruf yang sama seperti cetakan alat
function brukerPdf(rows, spoil) {
  const W = 816, H = 1056, d = Buffer.alloc(W * H * 3, 255);
  const put = (x, y, v) => { if (v) for (let k = 0; k < 3; k++) d[(y * W + x) * 3 + k] = Math.min(d[(y * W + x) * 3 + k], 255 - v * 17); };
  const draw = (g, x, y) => g.forEach((r, yy) => r.forEach((v, xx) => put(x + xx, y + yy, v)));
  const xs = [53, 184, 315, 446, 577, 706], top = 398, end = top + rows.length * ROW;
  rows.forEach(([el, val], i) => {
    const y = top + i * ROW;
    for (let x = xs[0]; x <= xs[5]; x++) put(x, y + ROW, 12);
    if (WORDS[el]) draw(WORDS[el], 58, y + 1);
    else { draw(LETTERS[el[0]], 58, y + 1); if (el[1]) draw(LETTERS[el[1]], 58 + LETTERS[el[0]][0].length, y + 1); }
    let pen = 325;
    for (const c of val) { draw(DIGITS[c], pen, y + 1); pen += c === '.' ? 6 : 8; }
    draw(DIGITS[0], 189, y + 1);
  });
  xs.forEach(x => { for (let y = top; y <= end; y++) put(x, y, 12); });
  if (spoil) for (let x = 325; x < 360; x += 2) for (let y = 0; y < 21; y++) put(x, top + spoil * ROW + 1 + y, 9);
  return pdf([...page('/XObject << /I 5 0 R >>', 'q 612 0 0 792 0 0 cm /I Do Q'), stream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, zlib.deflateSync(d))]);
}

(async () => {
  // ---- Quantolux: kolom Average, bukan simpangan / min / max; "<" dipertahankan; penanda = nama file ----
  const q = await M.parseMachineFile(textPdf([
    [230, 780, 'Analysis'], [17, 740, 'Method'], [185, 740, 'Low Alloy'], [17, 720, 'Sample Id'],
    [103, 676, 'Standard'], [154, 676, 'Min'], [196, 676, 'Max'], [62, 672, 'Average'], [103, 668, 'Deviation'],
    [18, 654, 'C [%]'], [71, 653, '0.123'], [109, 653, '0.0099'], [157, 653, '0.110'], [200, 653, '0.140'],
    [18, 638, 'P [%]'], [61, 637, '<0.0200'], [132, 637, '0'], [174, 637, '0'], [217, 637, '0'],
    [18, 622, 'Mg [%]'], [109, 621, '0.0011'], [157, 621, '0.2'],
    [18, 606, 'Fe [%]'], [71, 605, '98.76'], [109, 605, '0.03'], [157, 605, '98.1'], [200, 605, '99.2'], [289, 12, '1 / 1']
  ]), 'Pipa A-1.pdf', 'chem');
  assert.strictEqual(q.tool, 'Quantolux (OES portabel)');
  assert.deepStrictEqual(q.specimens, [{ id: 'Pipa A-1', values: { C: '0.123', P: '<0.0200', Fe: '98.76' } }]);

  // ---- Bruker: gambar; termasuk unsur di luar sampel alat (Zn, Pb, Mg) dan semua digit ----
  const rows = [['Al', '0.000'], ['Si', '0.147'], ['Cr', '18.265'], ['Mn', '1.903'], ['Fe', '70.418'], ['Ni', '8.052'], ['Zn', '0.369'], ['Pb', '0.210'], ['Mg', '0.636']];
  const b = await M.parseMachineFile(brukerPdf(rows), 'WPS-X.pdf', 'chem');
  assert.strictEqual(b.tool, 'Bruker PMI (XRF)');
  assert.deepStrictEqual(b.specimens, [{ id: 'WPS-X', values: Object.fromEntries(rows) }]);

  // sel rusak tidak ditebak: dikosongkan dan dilaporkan
  const s = (await M.parseMachineFile(brukerPdf(rows, 4), 'WPS-X.pdf', 'chem')).specimens[0];
  assert.strictEqual(s.values.Fe, undefined);
  assert.ok(s.warnings.some(w => /^Fe: nilai tidak terbaca/.test(w)) && s.warnings.some(w => /Total unsur/.test(w)));

  // gambar lain (scan biasa) tetap ditolak dengan pesan jelas, juga untuk Lembar selain Chemical
  await assert.rejects(M.parseMachineFile(brukerPdf([['Al', '1.000']]), 'scan.pdf', 'chem'), /tidak berisi teks/);
  await assert.rejects(M.parseMachineFile(brukerPdf(rows), 'x.pdf', 'tn'), /tidak berisi teks/);

  // ---- Lembar: tiap spesimen memakai unsur & urutan dari filenya sendiri; spesimen lain tidak berubah ----
  const src = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const cut = (a, z) => src.slice(src.indexOf(a), src.indexOf(z, src.indexOf(a)));
  const F = new Function('state', 'document', 'miTemplate', 'testReportElementsHtml', [cut('  function specElOrder', '  function specCapture'), cut('  function miChemLabels', '\n\n'),
    cut('  const miIsZero =', '  // Testing Machine Used')].join('\n') + '; return { applyMachineImport, miIsZero };');
  const state = {
    testReport: { template_elements: { t: ['C', 'Fe'] } }, testReportElements: { C: '1' }, testReportElOrder: [], testReportElExtra: [],
    testReportSpec: { marks: ['A', 'B', 'C', 'D'], cur: 0, snaps: [null, { elements: { Fe: '9' } }, {}, {}] }
  };
  const f = F(state, { getElementById: () => null }, () => 't', () => '');
  const files = [{ values: { Al: '94.5', Si: '5', P: '0.000' } }, { values: { Fe: '99', C: '0.1' } }];
  assert.strictEqual(f.applyMachineImport('chem', files, [0, 2], { ownEls: true, skipZero: true }), 2);
  assert.deepStrictEqual([state.testReportElements, state.testReportElOrder], [{ Al: '94.5', Si: '5' }, ['Al', 'Si']]);
  assert.deepStrictEqual(state.testReportSpec.snaps.slice(1), [{ elements: { Fe: '9' }, element_order: ['C', 'Fe'] }, { elements: { Fe: '99', C: '0.1' }, element_order: ['Fe', 'C'] }, {}]);

  // cetakan: tiap halaman hanya unsur spesimen itu, urut seperti file
  const html = require('../lib/testReportTemplatePrint').renderTemplateBundleHtml([{ template: 'chem-mat-pmi', test_name: 'PMI', report_no: 'X', rows: [], coupon: {}, test_request: {}, spec_markings: ['S-1', 'S-2'],
    fields: { elements: { Al: '94.51', Si: '5.02' }, element_order: ['Al', 'Si'], more: [{ elements: { Fe: '98.76', C: '0.123' }, element_order: ['C', 'Fe'] }] } }], {});
  const at = v => html.indexOf('>' + v + '<');
  assert.ok(at('94.51') > 0 && at('94.51') < at('5.02') && at('5.02') < at('0.123') && at('0.123') < at('98.76'), 'urutan unsur per spesimen');
  assert.deepStrictEqual(['0', '0.000', '0,0', '0.001', '<0.0200', ''].map(f.miIsZero), [true, true, true, false, false, false]);
  console.log('pmi-import: semua tes lulus');
})().catch(e => { console.error(e); process.exit(1); });
