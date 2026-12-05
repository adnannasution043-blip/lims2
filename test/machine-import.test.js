// Impor dari File Alat: pembaca PDF / Excel / CSV untuk Tensile, Impact (Charpy) dan Chemical.
// File contoh dibuat di sini (bukan file klien), meniru tata letak laporan testXpert dan Bruker Q4 Tasman.
const assert = require('assert');
const zlib = require('zlib');
const M = require('../lib/machineImport');

// ---- PDF sederhana: tiap teks diletakkan di posisi (x, y) dengan font Helvetica ----
function makePdf(pages) {
  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pagesId = objs.length + 1; objs.push(null);
  const kids = pages.map(items => {
    const esc = s => String(s).replace(/([\\()])/g, '\\$1');
    const content = items.map(([x, y, s]) => `BT /F1 9 Tf ${x} ${y} Td (${esc(s)}) Tj ET`).join('\n');
    const c = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`);
  });
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

// ---- xlsx sederhana (ZIP deflate): sheet berisi string inline & angka ----
function makeXlsx(sheets) {
  const col = i => String.fromCharCode(65 + i);
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    'xl/workbook.xml': `<workbook><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => v === '' ? '' : (typeof v === 'number'
      ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  });
  const locals = [], centrals = [];
  let off = 0;
  Object.entries(files).forEach(([name, text]) => {
    const raw = Buffer.from(text), comp = zlib.deflateRawSync(raw), nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, comp); centrals.push(ch, nb);
    off += 30 + nb.length + comp.length;
  });
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

(async () => {
  // ---- angka ----
  assert.strictEqual(M.normNum('505,26'), '505.26');
  assert.strictEqual(M.normNum('1.234,5'), '1234.5');
  assert.strictEqual(M.normNum('<0,0003'), '<0.0003');
  assert.strictEqual(M.normNum('MPa'), null);

  // ---- Tensile PDF (testXpert): judul kolom dengan subskrip terpisah, dua spesimen, grafik di bawah tabel ----
  const tnPdf = makePdf([[
    [57, 478, 'Results table:'],
    [146, 447, 'Specimen ID'], [233, 447, 'd'], [240, 447, '0'], [264, 447, 'Area'], [308, 447, 'L'], [314, 447, '0'],
    [333, 447, 'Elongation Red. of Area'], [474, 447, 'Y'], [481, 447, '0.2'], [511, 447, 'F'], [517, 447, 'max'], [547, 447, 'UTS'],
    [60, 430, 'Legend'], [109, 430, 'No.'], [229, 430, 'mm'], [264, 430, 'mm2'], [303, 430, 'mm'], [357, 430, '%'], [423, 430, '%'], [471, 430, 'MPa'], [517, 430, 'kN'], [546, 430, 'MPa'],
    [115, 414, '1'], [139, 414, 'JOB.11-TS1'], [228, 414, '6,01'], [259, 414, '28,369'], [307, 414, '25'], [347, 414, '39,32'], [421, 414, '66'], [465, 414, '505,26 17,254'], [548, 414, '608'],
    [115, 400, '2'], [139, 400, 'JOB.11-TS2'], [228, 400, '6,02'], [259, 400, '28,463'], [307, 400, '25'], [347, 400, '38,10'], [421, 400, '65'], [465, 400, '501,10'], [511, 400, '17,301'], [548, 400, '611'],
    [57, 362, 'Curve graph:'], [110, 87, '0'], [227, 87, '10'], [347, 87, '20'], [468, 87, '30']
  ]]);
  const tn = await M.parseMachineFile(tnPdf, 'TS.pdf', 'tn');
  assert.strictEqual(tn.tool, 'ZwickRoell testXpert');
  assert.deepStrictEqual(tn.specimens.map(s => s.id), ['JOB.11-TS1', 'JOB.11-TS2']);
  assert.deepStrictEqual(tn.specimens[0].values, { dia: '6.01', area: '28.369', gauge: '25', elong: '39.32', ra: '66', yield: '505.26', load: '17254', tensile: '608' });
  assert.strictEqual(tn.specimens[1].values.load, '17301', 'kN dari baris Legend diubah ke N');

  // ---- Tensile Excel (testXpert export): sheet Results, baris satuan, statistik diabaikan ----
  const tnX = makeXlsx([
    { name: 'Parameters', rows: [['Heading', '', 'Tensile Test Attachment']] },
    { name: 'Results', rows: [['', 'Specimen ID', 'T', 'W', 'Area', 'Elong. at break', 'Y0.2', 'Fmax', 'UTS'], ['', '', 'mm', 'mm', 'mm²', '%', 'MPa', 'N', 'MPa'],
      ['1-1', '1-1', 5.81, 6.04, 35.092399999999998, 71.363786471922808, 281.50805310061463, 23962.4453125, 682.83860073691176]] },
    { name: 'Statistics', rows: [['Series', 'Specimen ID', 'T'], ['n = 0', '', 'mm'], ['x', '', 5.81]] }
  ]);
  const tx = await M.parseMachineFile(tnX, 'E8.xlsx', 'tn');
  assert.strictEqual(tx.tool, 'ZwickRoell testXpert (Excel)');
  assert.deepStrictEqual(tx.specimens, [{ id: '1-1', values: { thickness: '5.81', width: '6.04', area: '35.092', elong: '71.36', yield: '281.51', load: '23962', tensile: '683' } }]);

  // ---- Tensile CSV (titik koma, koma desimal) ----
  const tc = await M.parseMachineFile(Buffer.from('Specimen ID;d0;S0;L0;A;Z;Rp0.2;Fm;Rm\n;mm;mm²;mm;%;%;MPa;kN;MPa\nA-1;6,00;28,27;30;25,5;60;410,2;15,1;534\n'), 'x.csv', 'tn');
  assert.deepStrictEqual(tc.specimens[0].values, { dia: '6.00', area: '28.27', gauge: '30', elong: '25.5', ra: '60', yield: '410.2', load: '15100', tensile: '534' });

  // ---- Tensile PDF (UTM laporan "Attachment"): penanda di baris Sample, tanpa kolom penanda; Yield Load (N) dilewati,
  //      Y'S = yield strength; pangkat "2" satuan mm² ada di baris terpisah ----
  const attPdf = (sample, head, units, row) => makePdf([[
    [257, 723, 'Attachment'], [70, 655, 'Report No. :'], [137, 655, 'DE.1/1126/5541'], [71, 629, 'Sample'], [130, 629, ':'], [136, 629, sample],
    ...head.map(([x, s]) => [x, 573, s]), [38, 564, 'No.'], [181, 564, '2'],
    ...units.map(([x, s]) => [x, 558, s]), ...row.map(([x, s]) => [x, 536, s]),
    [398, 70, 'Test Conducted By :']
  ]]);
  const flat = await M.parseMachineFile(attPdf('BTU.11.57-TS2',
    [[60, 'Thickness'], [113, 'Width'], [159, 'Area'], [205, 'Gauge'], [257, 'Elong'], [297, 'Red. of Area'], [358, 'Yield Load'], [430, "Y'S"], [462, 'Max Load'], [528, 'UTS']],
    [[77, 'mm'], [119, 'mm'], [162, 'mm'], [211, 'mm'], [267, '%'], [325, '%'], [379, 'N'], [420, 'N/mm'], [480, 'N'], [520, 'N/mm']],
    [[42, '1'], [74, '5.95'], [117, '40.22'], [157, '239.31'], [213, '200'], [259, '35.39'], [319, '70'], [370, '56907'], [420, '237.80'], [472, '77831'], [528, '325']]), 'TS2.pdf', 'tn');
  assert.strictEqual(flat.tool, 'UTM (laporan Attachment)');
  assert.deepStrictEqual(flat.specimens, [{ id: 'BTU.11.57-TS2', values: { thickness: '5.95', width: '40.22', area: '239.31', gauge: '200', elong: '35.39', ra: '70', yield: '237.80', load: '77831', tensile: '325' } }]);
  const pl = await M.parseMachineFile(attPdf('BTU.11.58-BN-PL1', [[267, 'Diameter'], [365, 'Max Load']], [[280, 'mm'], [384, 'N']], [[210, '1'], [277, '19.15'], [369, '174911']]), 'PL1.pdf', 'tn');
  assert.deepStrictEqual(pl.specimens, [{ id: 'BTU.11.58-BN-PL1', values: { dia: '19.15', load: '174911' } }], 'Proof Load bolt: diameter + beban');

  // ---- Impact PDF (testXpert): Ec(%) dan acN dilewati; sumbu grafik tidak terbaca sebagai spesimen ----
  const cvPdf = makePdf([[
    [125, 519, 'Specimen designation'], [256, 519, 'E'], [262, 519, 'c'], [282, 519, 'E'], [288, 519, 'c'], [292, 519, '(%)'], [324, 519, 'a'], [330, 519, 'cN'],
    [46, 503, 'Legend'], [95, 503, 'No.'], [259, 503, 'J'], [290, 503, '%'], [318, 503, 'kJ/m2'],
    [102, 486, '1'], [167, 486, 'WM 1'], [247, 486, '14,08'], [291, 486, '3,1'], [315, 486, '175,95'],
    [102, 470, '2'], [167, 470, 'WM 2'], [247, 470, '76,93'], [284, 470, '17,1'], [315, 470, '961,64'],
    [43, 389, 'Series graph:'], [92, 186, '0'], [179, 186, '2'], [265, 186, '4'], [351, 186, '6'], [438, 186, '8']
  ]]);
  const cv = await M.parseMachineFile(cvPdf, 'CV.pdf', 'charpy');
  assert.deepStrictEqual(cv.specimens, [{ id: 'WM 1', values: { impact: '14.08' } }, { id: 'WM 2', values: { impact: '76.93' } }]);

  // ---- Chemical PDF (Bruker Q4 Tasman): baris rata-rata di bawah simbol unsur, nilai "<" dipertahankan ----
  const chPdf = makePdf([[
    [63, 729, 'Sample:'], [135, 729, 'TRK.11.1-CA1'], [270, 729, 'Material:'],
    [94, 647, 'C'], [165, 647, 'Si'], [235, 647, 'Mn'],
    [85, 634, '0,056'], [158, 634, '0,343'], [230, 634, '0,715'],
    [83, 621, '0,0022'], [155, 621, '0,0026'], [227, 621, '0,0044'],
    [61, 592, '1'], [85, 592, '0,055'], [158, 592, '0,340'], [230, 592, '0,710'],
    [93, 538, 'Ni'], [164, 538, 'Al'],
    [85, 525, '4,950'], [158, 525, '<0,0003'],
    [61, 482, '1'], [85, 482, '4,929'], [158, 482, '<0,0003'],
    [69, 22, 'Bruker Q4 Tasman']
  ]]);
  const ch = await M.parseMachineFile(chPdf, 'CA1.pdf', 'chem');
  assert.strictEqual(ch.tool, 'Bruker Q4 Tasman');
  assert.deepStrictEqual(ch.specimens, [{ id: 'TRK.11.1-CA1', values: { C: '0.056', Si: '0.343', Mn: '0.715', Ni: '4.950', Al: '<0.0003' } }]);

  // ---- Chemical CSV: baris rata-rata dipilih bila ada ----
  const cc = await M.parseMachineFile(Buffer.from('Sample,Type,C,Si,Mn,Cr\nX1,1,0.05,0.30,0.70,16.1\nX1,2,0.06,0.32,0.72,16.0\nX1,Average,0.055,0.31,0.71,16.05\n'), 'c.csv', 'chem');
  assert.deepStrictEqual(cc.specimens, [{ id: 'X1', values: { C: '0.055', Si: '0.31', Mn: '0.71', Cr: '16.05' } }]);

  // ---- file yang tidak cocok / tidak didukung: pesan jelas ----
  await assert.rejects(M.parseMachineFile(cvPdf, 'CV.pdf', 'tn'), /Tidak ditemukan data Tensile/);
  await assert.rejects(M.parseMachineFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), 'old.xls', 'tn'), /\.xls\) belum didukung/);
  await assert.rejects(M.parseMachineFile(Buffer.from('%PDF-1.4 rusak'), 'x.pdf', 'tn'), /PDF tidak bisa dibaca/);

  console.log('machine-import: semua tes lulus');
})().catch(e => { console.error(e); process.exit(1); });
