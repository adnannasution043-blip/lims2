// Impor hasil mesin uji: membaca file langsung dari alat (PDF, Excel .xlsx, CSV/TXT) dan mengubahnya menjadi
// daftar spesimen + nilai yang siap diisikan ke Lembar Hasil Uji. Tidak menyimpan apa pun: Lembar baru berubah
// setelah petugas memeriksa pratinjau, klik Terapkan, lalu Simpan seperti biasa.
//
// Alat yang dikenali (satu pembaca per jenis laporan alat; alat baru = tambah satu pembaca):
//   - Tensile  : ZwickRoell testXpert  (PDF "Results table" / Excel sheet "Results")
//   - Impact   : ZwickRoell testXpert  (PDF "Results" Specimen designation / Ec)
//   - Chemical : Bruker Q4 Tasman      (PDF blok unsur: baris rata-rata di bawah simbol unsur)
//   - Chemical / PMI : Quantolux OES portabel (PDF satu unsur per baris, kolom Average)
//   - Chemical / PMI : Bruker XRF genggam     (PDF berisi gambar, dibaca lib/brukerImage.js)
// Excel/CSV memakai pembaca tabel umum: baris judul kolom dicari dari nama kolom yang dikenal.
const zlib = require('zlib');

const MAX_SPECIMENS = 60;

// ---------- angka ----------
// "505,26" -> "505.26"; "1.234,5" -> "1234.5"; "<0,0003" -> "<0.0003". Bukan angka -> null.
function normNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v == null ? '' : v).trim().replace(/\s+/g, '');
  if (!s) return null;
  let prefix = '';
  const m = /^([<>≤≥]=?)(.*)$/.exec(s);
  if (m) { prefix = m[1]; s = m[2]; }
  if (!/^[-+]?[\d.,]+(?:[eE][-+]?\d+)?$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  if (!Number.isFinite(Number(s))) return null;
  return prefix ? prefix + s : s;
}
const isNum = v => normNum(v) !== null;
// Nilai dari Excel (float panjang) dibulatkan secukupnya; teks dari PDF dipakai apa adanya (sudah dibulatkan alat).
function fmt(v, decimals) {
  const n = normNum(v);
  if (n === null) return '';
  if (typeof n === 'string' && !/e/i.test(n)) {
    if (/^[<>≤≥]/.test(n)) return n;
    const dec = (n.split('.')[1] || '').length;
    if (decimals == null || dec <= decimals) return n;
  }
  const num = Number(n);
  if (decimals == null) return String(Math.round(num * 1e6) / 1e6);
  return num.toFixed(decimals);
}

// ---------- pembaca file ----------
function fileKind(buf, filename) {
  const head = buf.slice(0, 8).toString('latin1');
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('PK')) return 'xlsx';
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'xls';
  if (/\.(csv|txt|tsv|asc|dat)$/i.test(filename || '')) return 'csv';
  // teks biasa tanpa ekstensi yang dikenal: anggap CSV bila tidak ada byte biner
  return buf.slice(0, 2048).some(b => b === 0) ? 'unknown' : 'csv';
}

// ZIP (xlsx): baca central directory lalu inflate entri yang dibutuhkan
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('File Excel rusak atau bukan .xlsx');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    files[name] = () => {
      const ln = buf.readUInt16LE(local + 26), le = buf.readUInt16LE(local + 28);
      const data = buf.slice(local + 30 + ln + le, local + 30 + ln + le + csize);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error('Kompresi Excel tidak didukung');
    };
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const xmlText = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d))).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
const colIndex = ref => { const l = /^[A-Z]+/.exec(ref)[0]; let n = 0; for (const ch of l) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

// -> [{ name, rows: [[cell,...],...] }]; hanya baris awal secukupnya (sheet kurva bisa berisi ribuan baris)
function readXlsx(buf, maxRows = 400) {
  const files = unzip(buf);
  const get = n => (files[n] ? files[n]().toString('utf8') : '');
  const ss = [];
  for (const m of get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    ss.push(xmlText([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  }
  const rels = {};
  for (const m of get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = (/Id="([^"]+)"/.exec(m[0]) || [])[1], target = (/Target="([^"]+)"/.exec(m[0]) || [])[1];
    if (id && target) rels[id] = target.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const sheets = [];
  for (const m of get('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlText((/name="([^"]*)"/.exec(m[0]) || [])[1] || '');
    const rid = (/r:id="([^"]+)"/.exec(m[0]) || [])[1];
    const path = 'xl/' + (rels[rid] || `worksheets/sheet${sheets.length + 1}.xml`);
    if (!files[path]) continue;
    const xml = files[path]().toString('utf8');
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      if (rows.length >= maxRows) break;
      const cells = [];
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = (/r="([A-Z]+)\d+"/.exec(c[1]) || [])[1];
        const t = (/t="(\w+)"/.exec(c[1]) || [])[1];
        const v = (/<v>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1];
        let val = '';
        if (t === 's') val = ss[Number(v)] || '';
        else if (t === 'inlineStr') val = xmlText([...(c[2] || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (v != null) val = t === 'str' ? xmlText(v) : v;
        cells[ref ? colIndex(ref) : cells.length] = String(val).trim();
      }
      rows.push(Array.from(cells, x => x || ''));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

function readCsv(buf) {
  let text = buf.toString('utf8');
  if (text.includes('�')) text = buf.toString('latin1');
  text = text.replace(/^﻿/, '');
  const lines = text.split(/\r\n|\n|\r/).slice(0, 2000);
  const sample = lines.slice(0, 30).join('\n');
  const delim = ['\t', ';', ','].map(d => [d, (sample.match(new RegExp(d === '\t' ? '\\t' : d, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0];
  const d = delim[1] ? delim[0] : ',';
  const rows = lines.map(line => {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === d) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  });
  return [{ name: 'CSV', rows }];
}

// PDF -> halaman berisi baris teks (item diurutkan kiri ke kanan, dengan posisi x)
async function readPdf(buf) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.trim())
      .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width || 0 }));
    const lines = [];
    items.forEach(i => {
      const line = lines.find(l => Math.abs(l.y - i.y) <= 2.5);
      if (line) line.items.push(i); else lines.push({ y: i.y, items: [i] });
    });
    lines.sort((a, b) => b.y - a.y).forEach(l => l.items.sort((a, b) => a.x - b.x));
    pages.push(lines);
  }
  await doc.destroy();
  return pages;
}
// teks satu baris; item yang menempel (subskrip, mis. "d" "0") digabung tanpa spasi
function lineText(line) {
  let out = '', prevEnd = null;
  line.items.forEach(i => {
    if (prevEnd !== null) out += (i.x - prevEnd > 1.5 ? ' ' : '');
    out += i.s;
    prevEnd = i.x + i.w;
  });
  return out;
}
const lineTokens = line => line.items.flatMap(i => i.s.split(/\s+/)).filter(Boolean);

// ---------- kamus kolom ----------
// [kunci, pola sel Excel/CSV (satu sel = satu judul kolom), pola di baris judul PDF (teks satu baris penuh)]
// Urutan penting: pola yang lebih khusus di depan (mis. "Red. of Area" sebelum "Area", "Ec (%)" sebelum "Ec").
const TN_COLS = [
  ['id', /specimen\s*(?:id|designation|name|no\.?)|sample\s*(?:id|name)|probe|kennung/, /specimen\s*(?:id|designation)|sample\s*id/],
  ['ra', /red(?:uction)?\.?\s*(?:of\s*)?area|^z$|^z\s*\(/, /red(?:uction)?\.?\s*of\s*area/],
  // "Yield Load" (UTM laporan Attachment) = gaya luluh dalam N, bukan yield strength: kolomnya dilewati
  ['skip', /yield\s*load|yield\s*force/, /yield\s*load|yield\s*force/],
  ['yield', /y\s*0[.,]2|r\s*p\s*0[.,]2|rp0[.,]?2|\bre\s*h\b|\breh\b|\brel\b|yield|^y'?s$/, /\by\s*0[.,]2|\brp\s*0[.,]2|\breh\b|\brel\b|\by'\s*s\b/],
  ['load', /f\s*max|max(?:imum)?\.?\s*(?:load|force)|^fm$/, /\bf\s*max\b|\bfm\b|max(?:imum)?\.?\s*load/],
  ['tensile', /\buts\b|^rm$|^rm\s*\(|tensile\s*strength|ultimate/, /\buts\b|\brm\b/],
  ['elong', /elong|^a\s*(?:\(%\)|%|\d+|gt|t)?$|\bat\s*break\b/, /elong(?:ation)?\.?(?:\s*at\s*break)?|\ba\s*gt\b/],
  ['gauge', /\bl\s*0\b|l0|gauge/, /\bl\s*0\b|\bgauge(?:\s*length)?\b/],
  ['dia', /\bd\s*0\b|d0|diam/, /\bd\s*0\b|\bdiameter\b/],
  ['thickness', /\ba\s*0\b|a0|thick|^t$|^t\s*\(/, /\ba\s*0\b|\bthickness\b/],
  ['width', /\bb\s*0\b|b0|width|^w$|^w\s*\(/, /\bb\s*0\b|\bwidth\b/],
  ['area', /area|\bs\s*0\b|s0|cross/, /\barea\b|\bs\s*0\b/]
];
const CHARPY_COLS = [
  ['id', /specimen\s*(?:id|designation|name|no\.?)|sample\s*(?:id|name)|probe/, /specimen\s*(?:id|designation)|sample\s*id/],
  ['skip', /e\s*c\s*\(?%|kv\s*%|%\s*of/, /\be\s*c\s*\(\s*%\s*\)/],
  ['skip', /a\s*c\s*n|\bkcv\b|\bak\b|kj\/m/, /\ba\s*c\s*n\b|\bkcv\b/],
  ['lateral', /lateral|^le$|^le\s*\(/, /lateral\s*exp\w*|\ble\b/],
  ['impact', /^e\s*c\b|^ec\b|\bkv\s*\d*\b|\bkv2\b|absorbed|impact\s*energy|^w\s*\(?j|^e\s*\(?j/, /\be\s*c\b|\bkv\s*2?\b/]
];
const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U').split(' '));

const colKey = (dict, text) => {
  const t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const hit = dict.find(([, re]) => re.test(t));
  return hit ? hit[0] : null;
};

// Satuan beban kN -> N (form mencetak Tensile load dalam N)
// Pembulatan nilai Excel/CSV (float panjang) mengikuti cetakan PDF testXpert; nilai PDF dipakai persis seperti tercetak.
const DECIMALS = { dia: 2, thickness: 2, width: 2, area: 3, gauge: 2, elong: 2, ra: 0, yield: 2, tensile: 0, load: 0, impact: 2, lateral: 2 };
function cleanValues(values, units = {}, asPrinted = false) {
  const out = {};
  Object.entries(values).forEach(([k, v]) => {
    if (k === 'skip' || k === 'id') return;
    let n = normNum(v);
    if (n === null) return;
    if (k === 'load' && /^kn$/i.test(String(units[k] || '').trim()) && !/^[<>]/.test(String(n))) n = String(Number(n) * 1000);
    const s = fmt(n, asPrinted ? null : DECIMALS[k]);
    if (s !== '') out[k] = s;
  });
  return out;
}

// ---------- pembaca tabel umum (Excel / CSV) ----------
// Cari baris judul kolom: minimal 3 kolom dikenal + kolom penanda spesimen (atau kolom pertama sebagai penanda).
function tableSpecimens(sheets, dict) {
  const sorted = sheets.slice().sort((a, b) => (/result|ergebnis|hasil/i.test(b.name) ? 1 : 0) - (/result|ergebnis|hasil/i.test(a.name) ? 1 : 0));
  for (const sh of sorted) {
    for (let h = 0; h < Math.min(sh.rows.length, 60); h++) {
      const head = sh.rows[h];
      const keys = head.map(c => colKey(dict, c));
      const known = keys.filter(k => k && k !== 'id' && k !== 'skip');
      if (new Set(known).size < (dict === CHARPY_COLS ? 1 : 3)) continue;
      let idCol = keys.indexOf('id');
      const unitsRow = sh.rows[h + 1] || [];
      const units = {};
      keys.forEach((k, i) => { if (k && unitsRow[i] && !isNum(unitsRow[i])) units[k] = unitsRow[i]; });
      const specimens = [];
      for (let r = h + 1; r < sh.rows.length && specimens.length < MAX_SPECIMENS; r++) {
        const row = sh.rows[r];
        if (!row || !row.some(c => String(c).trim())) { if (specimens.length) break; continue; }
        if (idCol < 0) idCol = keys.findIndex((k, i) => !k && row[i] && !isNum(row[i]));
        const id = idCol >= 0 ? String(row[idCol] || '').trim() : '';
        if (!id || /^(x|s|n|mean|average|avg|min|max|std|σ|ø|x̄|ν|cv)\b/i.test(id) && id.length <= 8) continue;
        const values = {};
        keys.forEach((k, i) => { if (k && k !== 'id' && k !== 'skip' && values[k] === undefined && isNum(row[i])) values[k] = row[i]; });
        const vals = cleanValues(values, units);
        if (Object.keys(vals).length) specimens.push({ id, values: vals });
      }
      if (specimens.length) return { specimens, sheet: sh.name };
    }
  }
  return null;
}

// ---------- pembaca PDF per alat ----------
// testXpert: baris judul berisi nama kolom; baris data diawali No. urut. Kolom angka diambil dari kanan.
// UTM laporan "Attachment" (Tensile): tabel tanpa kolom penanda; penanda spesimen di baris "Sample : ...",
// baris data = No. lalu angka saja (allowNoId).
function pdfTableSpecimens(pages, dict, allowNoId = false) {
  const specimens = [];
  pages.forEach(lines => {
    let cols = null, units = null, started = false, noId = false, rowNo = 0;
    let sampleId = '';
    lines.forEach(line => {
      const toks = lineTokens(line).filter(t => t !== ':');
      const si = toks.findIndex(t => /^sample:?$/i.test(t));
      if (si >= 0 && toks[si + 1] && !sampleId) sampleId = toks[si + 1];
    });
    lines.forEach(line => {
      const text = lineText(line);
      if (!cols) {
        if (started) return;   // tabel hasil sudah lewat (sisa halaman: grafik, statistik)
        const found = [];
        // cari nama kolom berurutan di teks baris judul (satu grup per pola; grup yang cocok = kolomnya)
        const re = new RegExp(dict.map(([, , r]) => '(' + r.source + ')').join('|'), 'gi');
        const t = text.toLowerCase();
        let m;
        while ((m = re.exec(t))) {
          const idx = m.slice(1).findIndex(g => g !== undefined);
          if (idx >= 0) found.push(dict[idx][0]);
          if (m[0] === '') re.lastIndex++;
        }
        const known = new Set(found.filter(k => k !== 'id' && k !== 'skip'));
        if (found.includes('id') && known.size >= (dict === CHARPY_COLS ? 1 : 3)) cols = found.slice(found.indexOf('id'));
        else if (allowNoId && sampleId && !found.includes('id') && known.size >= 2) { cols = ['id', ...found]; noId = true; }
        return;
      }
      const toks = lineTokens(line);
      const numCols = cols.length - 1;
      if (noId) {
        const isRow = /^\d+$/.test(toks[0] || '') && toks.length === numCols + 1 && toks.slice(1).every(isNum);
        if (!isRow) { if (started) cols = null; return; }
        started = true;
        rowNo++;
        const values = {};
        cols.slice(1).forEach((k, i) => { if (values[k] === undefined) values[k] = toks[i + 1]; });
        const clean = cleanValues(values, {}, true);
        // satu baris = spesimen di "Sample"; baris berikutnya (jarang) diberi nomor urutnya
        if (Object.keys(clean).length && specimens.length < MAX_SPECIMENS) specimens.push({ id: rowNo === 1 ? sampleId : `${sampleId} (${toks[0]})`, values: clean });
        return;
      }
      if (/^legend$/i.test(toks[0] || '')) {
        const u = toks.slice(1).filter(x => !/^no\.?$/i.test(x));
        if (u.length === numCols) units = u;
        return;
      }
      const isRow = /^\d+$/.test(toks[0] || '') && toks.length >= numCols + 2 && toks.slice(-numCols).every(isNum);
      if (!isRow) { if (started) cols = null; return; }   // baris pertama yang bukan data = akhir tabel
      started = true;
      const vals = toks.slice(-numCols);
      const id = toks.slice(1, toks.length - numCols).join(' ');
      if (!id) return;
      const values = {}, u = {};
      cols.slice(1).forEach((k, i) => { if (values[k] === undefined) { values[k] = vals[i]; if (units) u[k] = units[i]; } });
      const clean = cleanValues(values, u, true);
      if (Object.keys(clean).length && specimens.length < MAX_SPECIMENS) specimens.push({ id, values: clean });
    });
  });
  return specimens;
}

// Bruker Q4 Tasman: per sampel ada beberapa blok; tiap blok = baris simbol unsur, lalu baris rata-rata (tanpa label),
// simpangan, %RSD, lalu hasil tiap pembakaran (1, 2, 3...). Yang diambil baris rata-rata.
function brukerSpecimens(pages) {
  const specimens = [];
  let cur = null;
  pages.forEach(lines => {
    lines.forEach((line, li) => {
      const toks = lineTokens(line);
      const si = toks.findIndex(t => /^sample:?$/i.test(t));
      if (si >= 0 && toks[si + 1] && !/:$/.test(toks[si + 1])) {
        cur = { id: toks[si + 1], values: {} };
        specimens.push(cur);
        return;
      }
      const els = line.items.map(i => i.s.trim());
      if (els.length < 2 || !els.every(e => ELEMENTS.has(e))) return;
      const next = lines[li + 1];
      if (!next) return;
      const vals = next.items.filter(i => isNum(i.s));
      if (!vals.length || /^\d+$/.test((next.items[0] || {}).s || '') && next.items[0].x < line.items[0].x - 10) return;
      if (!cur) { cur = { id: '', values: {} }; specimens.push(cur); }
      // pasangkan tiap nilai dengan simbol unsur terdekat (posisi x)
      vals.forEach(v => {
        const cx = v.x + v.w / 2;
        let best = null, bd = Infinity;
        line.items.forEach(e => { const d = Math.abs(e.x + e.w / 2 - cx); if (d < bd) { bd = d; best = e; } });
        if (best && cur.values[best.s] === undefined) cur.values[best.s] = normNum(v.s);
      });
    });
  });
  return specimens.filter(s => Object.keys(s.values).length).slice(0, MAX_SPECIMENS);
}

// Quantolux (OES portabel): satu unsur per baris "C [%] | Average | Standard Deviation | Min | Max". Yang diambil kolom
// Average; "<0.0200" (di bawah batas ukur alat) dipertahankan. Satu laporan "Analysis" = satu spesimen.
function quantoluxSpecimens(pages) {
  const specimens = [];
  let cur = null, avgEnd = 100;
  const start = () => { cur = { id: '', values: {} }; specimens.push(cur); };
  pages.forEach(lines => lines.forEach(line => {
    const text = lineText(line);
    if (/^analysis$/i.test(text)) { start(); return; }
    if (!cur) start();
    const sid = /^sample\s*id\b\s*:?\s*(.*)$/i.exec(text);
    if (sid) { cur.id = sid[1].trim(); return; }
    const std = line.items.find(i => /^standard/i.test(i.s));
    if (std) { avgEnd = std.x - 1; return; }
    const m = /^([A-Z][a-z]?)\s*\[\s*%\s*\]/.exec(text);
    if (!m || !ELEMENTS.has(m[1])) return;
    const avg = line.items.find(i => isNum(i.s) && i.x < avgEnd);
    if (avg && cur.values[m[1]] === undefined) cur.values[m[1]] = normNum(avg.s);
  }));
  return specimens.filter(s => Object.keys(s.values).length).slice(0, MAX_SPECIMENS);
}

// Bruker XRF genggam: tiap halaman satu gambar = satu pengujian
async function brukerImageSpecimens(buf) {
  const { readBrukerTable } = require('./brukerImage');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // gambar besar (hasil scan) dilewati pdf.js supaya tidak membebani server
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, verbosity: 0, maxImageSize: 4e6 }).promise;
  const specimens = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
      const page = await doc.getPage(p);
      const ops = await page.getOperatorList();
      const names = ops.argsArray.filter((a, i) => ops.fnArray[i] === pdfjs.OPS.paintImageXObject).map(a => a[0]);
      for (const name of new Set(names)) {
        const store = String(name).startsWith('g_') ? page.commonObjs : page.objs;
        let timer;
        const img = await Promise.race([new Promise(r => store.get(name, r)), new Promise(r => { timer = setTimeout(r, 10000, null); })]);
        clearTimeout(timer);
        const ch = img && img.data ? img.data.length / (img.width * img.height) : 0;
        if (img && img.width >= 400 && (ch === 3 || ch === 4)) {
          const { width, height, data } = img;
          const px = (x, y) => {
            if (x < 0 || y < 0 || x >= width || y >= height) return 0;
            const i = (y * width + x) * ch;
            return Math.min(15, Math.round((255 - (data[i] + data[i + 1] + data[i + 2]) / 3) / 17));
          };
          const t = readBrukerTable({ width, height, px });
          if (t && t.rows.length) {
            specimens.push({ id: '', values: Object.fromEntries(t.rows.map(r => [r.el, r.value])), ...(t.warnings.length ? { warnings: t.warnings } : {}) });
          }
        }
      }
      page.cleanup();
    }
  } finally { await doc.destroy(); }
  return specimens;
}

// Chemical dari Excel/CSV: baris judul berisi >= 3 simbol unsur. Bila ada baris rata-rata (Average/Mean/Ø/x̄),
// hanya baris itu yang diambil; selain itu setiap baris = satu spesimen.
function chemTableSpecimens(sheets) {
  for (const sh of sheets) {
    for (let h = 0; h < Math.min(sh.rows.length, 60); h++) {
      const head = sh.rows[h].map(c => String(c || '').trim().replace(/\s*\(.*\)$/, '').replace(/\s*\[.*\]$/, ''));
      const elCols = head.map((c, i) => (ELEMENTS.has(c) ? i : -1)).filter(i => i >= 0);
      if (elCols.length < 3) continue;
      const idCol = head.findIndex(c => /sample|specimen|name|id|probe/i.test(c));
      const data = sh.rows.slice(h + 1).filter(r => r && elCols.some(i => isNum(r[i])));
      const labelOf = r => r.filter((c, i) => !elCols.includes(i) && c && !isNum(c)).join(' ');
      const avg = data.filter(r => /average|mean|avg|rata|ø|x̄|\bx\b/i.test(labelOf(r)));
      const use = (avg.length ? avg : data).slice(0, MAX_SPECIMENS);
      const specimens = use.map(r => {
        const values = {};
        elCols.forEach(i => { const v = normNum(r[i]); if (v !== null) values[head[i]] = String(v); });
        return { id: idCol >= 0 ? String(r[idCol] || '').trim() : '', values };
      }).filter(s => Object.keys(s.values).length);
      if (specimens.length) return specimens;
    }
  }
  return [];
}

// ---------- titik masuk ----------
const KIND_LABEL = { tn: 'Tensile', charpy: 'Impact / Charpy', chem: 'Chemical Composition' };

// expect: 'tn' | 'charpy' | 'chem' (jenis Lembar yang sedang dibuka)
async function parseMachineFile(buf, filename, expect) {
  const kind = fileKind(buf, filename);
  if (kind === 'xls') throw new Error('Format Excel lama (.xls) belum didukung. Simpan ulang sebagai .xlsx atau CSV dari alat/Excel, lalu impor lagi.');
  if (kind === 'unknown') throw new Error('Format file tidak dikenali. Gunakan PDF, Excel (.xlsx) atau CSV dari alat uji.');
  let specimens = [], source = '', tool = '';
  if (kind === 'pdf') {
    let pages;
    try { pages = await readPdf(buf); } catch (e) { throw new Error('PDF tidak bisa dibaca (rusak atau terkunci password).'); }
    const all = pages.map(ls => ls.map(lineText).join('\n')).join('\n');
    if (!all.replace(/\s/g, '')) {
      if (expect === 'chem') { try { specimens = await brukerImageSpecimens(buf); } catch (e) { console.error('Baca gambar PMI gagal:', e.message); } }
      if (!specimens.length) throw new Error('PDF ini tidak berisi teks (hasil scan/gambar). Gunakan PDF asli dari software alat, atau file Excel/CSV-nya.');
      tool = 'Bruker PMI (XRF)';
    } else if (expect === 'chem') {
      const quantolux = (all.match(/^[A-Z][a-z]?\s*\[\s*%\s*\]/gm) || []).length >= 3;
      specimens = quantolux ? quantoluxSpecimens(pages) : brukerSpecimens(pages);
      tool = quantolux ? 'Quantolux (OES portabel)' : /bruker|tasman|q4/i.test(all) ? 'Bruker Q4 Tasman' : 'Spektrometer (PDF)';
    } else {
      specimens = pdfTableSpecimens(pages, expect === 'charpy' ? CHARPY_COLS : TN_COLS, expect === 'tn');
      tool = /testxpert|zwick|results table:|parameters table:/i.test(all) || /\.zs2\b/i.test(all) ? 'ZwickRoell testXpert'
        : (/^\s*attachment\b/im.test(all) && /max\s*load/i.test(all) ? 'UTM (laporan Attachment)' : 'Mesin uji (PDF)');
    }
    source = 'PDF';
  } else {
    let sheets;
    try { sheets = kind === 'xlsx' ? readXlsx(buf) : readCsv(buf); } catch (e) { throw new Error(e.message || 'File tidak bisa dibaca'); }
    if (expect === 'chem') specimens = chemTableSpecimens(sheets);
    else {
      const t = tableSpecimens(sheets, expect === 'charpy' ? CHARPY_COLS : TN_COLS);
      specimens = t ? t.specimens : [];
    }
    source = kind === 'xlsx' ? 'Excel' : 'CSV';
    const names = sheets.map(s => s.name.toLowerCase());
    tool = (names.includes('results') && (names.includes('parameters') || names.includes('statistics')) ? 'ZwickRoell testXpert' : 'Tabel') + ' (' + source + ')';
  }
  if (!specimens.length) {
    throw new Error(`Tidak ditemukan data ${KIND_LABEL[expect] || ''} di file ini. Pastikan file berasal dari alat yang sesuai dengan jenis Lembar ini (mis. hasil Tensile untuk Lembar Tensile).`);
  }
  // Quantolux & Bruker PMI tidak menulis penanda sampel di tabelnya: dipakai nama file (petugas menamai file per sampel)
  if (expect === 'chem') {
    const base = String(filename || '').replace(/\.[a-z0-9]{1,5}$/i, '').trim();
    specimens.forEach((s, i) => { if (!s.id && base) s.id = specimens.length > 1 ? `${base} (${i + 1})` : base; });
  }
  return { kind: expect, label: KIND_LABEL[expect], tool, source, specimens };
}

module.exports = { parseMachineFile, normNum, readXlsx, readCsv, readPdf, lineText, KIND_LABEL };
