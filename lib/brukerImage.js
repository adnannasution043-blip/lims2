// Laporan PMI Bruker (XRF genggam) disimpan alatnya sebagai PDF berisi GAMBAR, tanpa teks. Gambarnya selalu dicetak
// komputer dengan font & ukuran yang sama (Trebuchet MS 16 px, 816 x 1056), jadi tabel "Element Name | Min | % | Max | +/-"
// dibaca dengan mencocokkan bentuk tiap huruf, bukan OCR yang menebak. Sel yang tidak cocok benar TIDAK diisi dan
// dilaporkan di warnings; total % juga diperiksa (hasil Bruker selalu berjumlah 100%).
const GLYPHS = require('./brukerGlyphs.json');

// unsur yang bisa dilaporkan alat XRF/PMI
const SYMBOLS = ('Mg Al Si P S K Ca Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Y Zr Nb Mo Ru Rh Pd Ag Cd In Sn Sb Te Ba Hf Ta W Re Os Ir Pt Au Hg Pb Bi').split(' ');
const ROW = 22, BOX = 21;           // tinggi baris tabel & kotak huruf (px)
const box = rows => rows.map(r => [...r].map(h => parseInt(h, 16)));   // kegelapan 0..15
const DIGITS = Object.fromEntries(Object.entries(GLYPHS.digits).map(([k, v]) => [k, box(v)]));
const WORDS = Object.fromEntries(Object.entries(GLYPHS.words).map(([k, v]) => [k, box(v)]));
const LETTERS = Object.fromEntries(Object.entries(GLYPHS.letters).map(([k, v]) => [k, box(v)]));

// px(x, y) -> kegelapan 0..15. Mengembalikan { rows: [{ el, value }], warnings } atau null bila bukan tabel Bruker.
function readBrukerTable({ width, height, px }) {
  const dark = (x, y) => px(x, y) >= 4;
  // garis mendatar tabel: baris piksel yang gelap di sebagian besar lebar halaman
  const lines = [];
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) if (dark(x, y)) n++;
    if (n > width * 0.6) lines.push(y);
  }
  // deret garis berjarak tepat satu baris yang paling panjang = tabel unsur
  let best = [];
  lines.forEach(start => {
    const run = [start];
    while (lines.includes(run[run.length - 1] + ROW)) run.push(run[run.length - 1] + ROW);
    if (run.length > best.length) best = run;
  });
  if (best.length < 4) return null;
  const top = best[0] - ROW, bottom = best[best.length - 1];   // baris pertama tidak punya garis atas sendiri
  const cols = [];
  for (let x = 0; x < width; x++) {
    let n = 0;
    for (let y = best[0]; y < bottom; y++) if (dark(x, y)) n++;
    if (n > (bottom - best[0]) * 0.95 && (!cols.length || x - cols[cols.length - 1] > 3)) cols.push(x);
  }
  if (cols.length !== 6) return null;

  const rows = [], warnings = [];
  for (let y = top; y < bottom; y += ROW) {
    const el = readSymbol(px, cols[0] + 3, cols[1], y + 1);
    const value = readNumber(px, cols[2] + 2, cols[3], y + 1);
    const no = Math.round((y - top) / ROW) + 1;
    if (el === '' && value === '') continue;
    if (!el) warnings.push(`Baris ${no}: nama unsur tidak terbaca${value ? ` (nilai ${value})` : ''}`);
    else if (!value) warnings.push(`${el}: nilai tidak terbaca`);
    else if (rows.some(r => r.el === el)) warnings.push(`${el}: muncul dua kali, periksa nilainya`);
    else rows.push({ el, value });
  }
  const total = rows.reduce((a, r) => a + Number(r.value), 0);
  if (rows.length && Math.abs(total - 100) > 0.5) warnings.push(`Total unsur yang terbaca ${total.toFixed(2)}%, seharusnya sekitar 100%`);
  return { rows, warnings };
}

function inkBounds(px, x0, x1, y0) {
  let a = -1, b = -1;
  for (let x = x0; x < x1; x++) for (let y = 0; y < BOX; y++) if (px(x, y0 + y) >= 2) { if (a < 0) a = x; b = x; break; }
  return a < 0 ? null : [a, b];
}

// Angka: lebar tiap digit 8 px dan titik 6 px, jadi posisi tiap karakter pasti. '' = sel kosong, null = tidak terbaca.
function readNumber(px, x0, x1, y0) {
  const ink = inkBounds(px, x0, x1, y0);
  if (!ink) return '';
  for (const start of [ink[0], ink[0] - 1, ink[0] - 2]) {   // jarak kiri huruf berbeda (0 = 0 px, 1 = 2 px)
    let pen = start, out = '';
    while (pen <= ink[1]) {
      const c = bestChar(px, pen, y0);
      if (!c) { out = ''; break; }
      out += c;
      pen += c === '.' ? 6 : 8;
    }
    if (/^\d{1,3}\.\d{1,4}$/.test(out) && Number(out) <= 100.5) return out;
  }
  return null;
}

function bestChar(px, pen, y0) {
  const scores = Object.entries(DIGITS).map(([c, g]) => {
    let diff = 0, ink = 0;
    for (let y = 0; y < BOX; y++) for (let x = 0; x < g[0].length; x++) {
      const v = px(pen + x, y0 + y), edge = x === 0 || x === g[0].length - 1;
      // kolom tepi bisa ikut gelap karena huruf sebelahnya: hanya kurangnya tinta yang dihitung
      diff += edge ? Math.max(0, g[y][x] - v) : Math.abs(g[y][x] - v);
      ink += g[y][x];
    }
    return [diff / ink, c];
  }).sort((a, b) => a[0] - b[0]);
  return scores[0][0] < 0.12 && scores[1][0] - scores[0][0] > 0.1 ? scores[0][1] : null;
}

// Simbol unsur. Unsur yang polanya diambil dari cetakan alat (WORDS) harus cocok hampir persis; unsur lain disusun dari
// huruf-hurufnya (LETTERS, jarak antarhuruf boleh bergeser beberapa px) dan harus jelas berbeda dari kemungkinan kedua.
function readSymbol(px, x0, x1, y0) {
  const ink = inkBounds(px, x0, x1, y0);
  if (!ink) return '';
  const w = ink[1] - ink[0] + 1;
  const at = (g, x, y) => (g && g[y][x]) || 0;
  const cell = (x, y) => (x >= 0 && x < w ? px(ink[0] + x, y0 + y) : 0);
  const compare = (shape, width, dx) => {
    let diff = 0, sum = 0;
    for (let y = 0; y < BOX; y++) for (let x = -1; x <= Math.max(width, w); x++) {
      const t = Math.min(15, shape(x, y));
      diff += Math.abs(t - cell(x + dx, y));
      sum += t;
    }
    return diff / sum;
  };
  const known = Object.entries(WORDS).filter(([, g]) => g[0].length === w).map(([s, g]) => [compare((x, y) => at(g, x, y), w, 0), s]).sort((p, q) => p[0] - q[0])[0];
  if (known && known[0] < 0.05) return known[1];
  const scores = composed(w, compare, at);
  return scores[0][0] < 0.45 && scores[1][0] - scores[0][0] > 0.1 ? scores[0][1] : null;
}
function composed(w, compare, at) {
  return SYMBOLS.map(sym => {
    const [a, b] = [...sym].map(c => LETTERS[c]);
    let min = 9;
    (b ? [-4, -3, -2, -1, 0, 1, 2, 3].map(d => a[0].length + d) : [0]).forEach(off => {
      const width = b ? off + b[0].length : a[0].length;
      if (Math.abs(width - w) <= 1) [-1, 0, 1].forEach(dx => { min = Math.min(min, compare((x, y) => at(a, x, y) + (b ? at(b, x - off, y) : 0), width, dx)); });
    });
    return [min, sym];
  }).sort((p, q) => p[0] - q[0]);
}

module.exports = { readBrukerTable, SYMBOLS, DIGITS, WORDS, LETTERS, ROW };
