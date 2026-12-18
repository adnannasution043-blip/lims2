// Merender "template grid" (hasil tools/xlsx-to-template.js dari form Excel resmi Detech) menjadi HTML.
// Laporan yang dicetak = form aslinya; data diisikan ke sel lewat alamat sel ("J12") atau lewat daftar
// baris berulang (mis. baris spesimen). Teks asli form yang tidak di-override tetap tampil apa adanya
// (judul, label, Term & Conditions, alamat perusahaan, nama penandatangan).
const fs = require('fs');
const path = require('path');
const { esc } = require('./printCommon');

const cache = {};
function loadTemplate(key) {
  if (!cache[key]) cache[key] = fineBorders(key, uniformLogos(padRows(JSON.parse(fs.readFileSync(path.join(__dirname, 'reportTemplates', `${key}.json`), 'utf8')))));
  return cache[key];
}

// Sebagian baris hasil konversi Excel berhenti di sel terakhir yang berisi, jadi kolom kosong di kanannya tidak punya sel.
// Tanda tangan, stempel & QR ditempel ke sel di bawah "Approved Signatory"; bila sel itu tidak ada (mis. form
// Microstructure, SEM) tanda tangan tidak tercetak. Kolom kosong di ujung kanan tiap baris dilengkapi sel kosong tanpa gaya.
const colName = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
function padRows(tpl) {
  const width = (tpl.cols || []).length;
  if (!width) return tpl;
  let blank = -1;
  const taken = {};   // baris -> kolom yang tertutup rowspan dari baris di atasnya
  tpl.rows.forEach(row => {
    const cover = taken[row.r] || new Set();
    row.cells.forEach(c => {
      for (let k = 1; k < (c.rs || 1); k++) {
        const set = taken[row.r + k] = taken[row.r + k] || new Set();
        for (let j = 0; j < (c.cs || 1); j++) set.add(c.c + j);
      }
    });
    const end = row.cells.reduce((m, c) => Math.max(m, c.c + (c.cs || 1)), 0);
    const add = [];
    for (let col = end; col < width; col++) {
      if (cover.has(col)) continue;
      if (blank < 0) { blank = tpl.styles.length; tpl.styles.push(''); }
      add.push({ c: col, ref: colName(col) + row.r, s: blank });
    }
    if (add.length) row.cells = row.cells.concat(add);
  });
  return tpl;
}

// Garis titik hitam di tabel Macro & Hardness tampak tebal di cetakan; disamakan dengan garis titik abu-abu form
// Tensile (permintaan klien).
const FINE_BORDER_FORMS = /^(macro|hard)-/;
function fineBorders(key, tpl) {
  if (FINE_BORDER_FORMS.test(key)) tpl.styles = tpl.styles.map(s => s.replace(/1px dotted #000000/g, '1px dotted #a6a6a6'));
  return /^corr-/.test(key) ? photoCaptions(tpl) : tpl;
}

// Halaman foto Corrosion: keterangan foto ("Section 1 - Before", "Before Testing") di Excel menumpuk di tepi bawah kotak
// foto sehingga tertimpa foto. Kotak foto dipendekkan sampai tepat di atas keterangannya, keterangan diletakkan di
// tengah bawah foto dengan huruf Arial Narrow 9 seperti isian lain.
function photoCaptions(tpl) {
  const texts = (tpl.shapes || []).filter(sh => sh.type === 'text');
  tpl.slots = (tpl.slots || []).map(sl => {
    const cap = texts.find(sh => {
      const cx = sh.x + sh.w / 2;
      return cx > sl.x && cx < sl.x + sl.w && sh.y > sl.y + sl.h / 2 && sh.y < sl.y + sl.h + 80;
    });
    if (!cap) return sl;
    const h = Math.min(sl.h, Math.round(cap.y - sl.y - 2));
    Object.assign(cap, { x: Math.round(sl.x + (sl.w - cap.w) / 2), y: sl.y + h + 1, font: 'Arial Narrow', size: 9, align: 'ctr' });
    return { ...sl, h };
  });
  return tpl;
}

// Logo kepala form di file Excel ukurannya beda-beda (KAN 140–213 px, DETECH 150–215 px, satu form memakai gambar
// DETECH lain). Disamakan dengan ukuran & posisi yang dipakai mayoritas form (lebar form 837 px).
const LOGO_BOX = { detech: { x: 0, w: 215, h: 53 }, kan: { x: 608, w: 209, h: 79 } };
let detechLogo = null;
function logoKind(im) {
  if (im.y >= 100) return null;   // logo-logo kepala form ada di baris paling atas
  return im.x >= 300 ? 'kan' : 'detech';
}
function uniformLogos(tpl) {
  if (!detechLogo) {
    const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'reportTemplates', 'bend-mat.json'), 'utf8'));
    detechLogo = ref.images.find(im => logoKind(im) === 'detech');
  }
  // form G28 di Excel membawa gambar QR statis di pojok bawah (menimpa footer; diminta dihapus klien). QR verifikasi
  // keaslian yang asli dipasang aplikasi di samping tanda tangan.
  const QR_STATIC_MIN_Y = 1000;
  tpl.images = (tpl.images || []).filter(im => !(im.y >= QR_STATIC_MIN_Y && im.w < 120)).map(im => {
    const kind = logoKind(im);
    if (!kind) return im;
    const box = { ...im, ...LOGO_BOX[kind] };
    if (kind === 'kan') box.x = Math.round(tpl.cols.reduce((a, b) => a + b, 0) * (608 + 209) / 837) - box.w;   // jarak tepi kanan sebanding
    return kind === 'kan' ? box : { ...box, mime: detechLogo.mime, data: detechLogo.data };
  });
  return tpl;
}

// opts:
//   values   : { 'J12': 'DE.1.26.0001', ... }  -> menimpa teks sel
//   repeat   : { row: 39, items: [ {A: 'SB1', D: '...', O: 'Accepted'}, ... ] } -> baris `row` digandakan per item;
//              nilai per kolom huruf ({kolom: teks}); item kosong dilewati. Dipakai untuk baris spesimen.
//   blocks   : { from: 35, to: 38, items: [ { 'A+0': 'FWB-1', 'AF+0': 'Accepted', 'Y+1': 'No inclusion' }, ... ] }
//              -> seluruh baris from..to digandakan per item (rowspan ikut); nilai ditimpa per kolom+offset baris
//                 (offset 0 = baris `from`); sel yang tidak disebut tetap memakai teks bawaan form (mis. kriteria).
//   theme    : { headRows: [35, 36] } -> tabel hasil bergaya berwarna (header gelap bertulisan putih, baris data selang-seling putih/abu-abu
//              muda, tanpa garis kotak); baris template `headRows` jadi header, baris hasil (repeat/blocks/groups) diberi zebra per item.
//              auto: true -> setiap sel berlatar abu-abu form (#d9d9d9, sel judul kolom di Excel) ikut jadi header gelap
//   groups   : { row: 40, otherRow: 41, skipRows: [41,42], items: [ { first: {C:'Base Metal', P:'87'}, rows: [ {A:'1',H:'80'}, ... ] } ] }
//              -> blok baris dgn sel rowspan (mis. V-Notch Position & Average): tiap item = satu blok sebanyak
//              `rows.length` baris; baris pertama memakai pola `row` (sel ber-rowspan diperluas), sisanya pola `otherRow`.
//   photos   : { s1: dataUrl, ... } -> foto unggahan ditempatkan pada kotak `tpl.slots` (id sama); slot tanpa foto dibiarkan kosong
//   hideRows : [nomorBaris,...] -> baris disembunyikan
//   spans    : { AD18: 7 } -> sel diperlebar (colspan) & rata kiri, untuk isian panjang di sel yang aslinya hanya memuat "-"
//   overlays : [ { ref:'AC50', toRef:'AJ54', src:dataUrl } ] -> gambar (mis. tanda tangan) menempel di sel `ref`, seluas kotak ref..toRef
//   stretchBefore : nomor baris -> baris pengisi (tinggi 0) disisipkan sebelum baris itu; tingginya diatur skrip halaman
//              cetak agar bagian bawah form (Term & Conditions, alamat) menempel di dasar kertas
//   inject   : { from: 36, to: 44, html: '<table>...' } -> baris from..to diganti satu baris selebar halaman berisi `html`
//              (tabel yang bentuknya tidak tetap, mis. hasil Hardness menurut Pola Hardness)

// Teks rumus: "a/b" menjadi pecahan bertingkat; "x 100" di ujung dibiarkan di luar pecahan; "P ̅" (P + garis atas) dan "_p" (subskrip).
function mathHtml(sh) {
  const fix = t => esc(t).split(' ̅').join('̄').split(' ̄').join('̄').replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>');
  if (!sh.math || !sh.text.includes('/')) return fix(sh.text);
  let text = sh.text, tail = '';
  const m = /\s+x\s+([0-9]+)\s*$/.exec(text);
  if (m) { tail = ' × ' + m[1]; text = text.slice(0, m.index); }
  const i = text.indexOf('/');
  return `<span class="rt-frac"><span>${fix(text.slice(0, i))}</span><span>${fix(text.slice(i + 1))}</span></span>${esc(tail)}`;
}

// Kotak piksel dari sel `ref` sampai `toRef` (inklusif) di grid template.
function cellBox(tpl, ref, toRef) {
  const parse = r => { const m = /^([A-Z]+)(\d+)$/.exec(r); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return { c: c - 1, r: Number(m[2]) }; };
  const a = parse(ref), b = parse(toRef || ref);
  const x = tpl.cols.slice(0, a.c).reduce((s, w) => s + w, 0);
  const w = tpl.cols.slice(a.c, b.c + 1).reduce((s, v) => s + v, 0);
  let y = 0, h = 0;
  for (const row of tpl.rows) { if (row.r < a.r) y += row.h; else if (row.r <= b.r) h += row.h; }
  return { x, y, w, h };
}

function renderTemplateTable(tpl, opts = {}) {
  const values = opts.values || {};
  const hide = new Set(opts.hideRows || []);
  const rep = opts.repeat;
  const widthTotal = tpl.cols.reduce((a, b) => a + b, 0);

  const hosts = {};
  (opts.overlays || []).filter(o => o.src || o.stamp || o.qr).forEach(o => { hosts[o.ref] = { ...cellBox(tpl, o.ref, o.toRef), src: o.src, stamp: o.stamp, qr: o.qr, caption: o.caption }; });

  // Foto unggahan ditempelkan di dalam sel yang memuat sudut kiri-atas kotak fotonya (posisi relatif ke sel), bukan
  // koordinat absolut halaman, supaya tetap sejajar bila baris di atasnya memanjang.
  const hostImgs = {};
  const hostShapes = {};
  const hostedShape = new Set();
  {
    const rects = [];
    let top = 0;
    for (const row of tpl.rows) {
      for (const c of row.cells) {
        const x = tpl.cols.slice(0, c.c).reduce((s, w) => s + w, 0);
        const w = tpl.cols.slice(c.c, c.c + (c.cs || 1)).reduce((s, v) => s + v, 0);
        const h = tpl.rows.filter(q => q.r >= row.r && q.r < row.r + (c.rs || 1)).reduce((s, q) => s + q.h, 0);
        rects.push({ ref: c.ref, x, y: top, w, h });
      }
      top += row.h;
    }
    const findHost = (x, y) => rects.filter(q => q.x <= x + 1 && x + 1 < q.x + q.w && q.y <= y + 1 && y + 1 < q.y + q.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    (tpl.shapes || []).forEach((sh, i) => {
      if (sh.type !== 'text' && !(sh.type === 'line' && sh.h >= 3)) return;
      const hit = findHost(sh.x, sh.y);
      if (!hit) return;
      hostedShape.add(i);
      (hostShapes[hit.ref] = hostShapes[hit.ref] || []).push({ sh, left: sh.x - hit.x, top: sh.y - hit.y });
    });
    (tpl.slots || []).filter(sl => (opts.photos || {})[sl.id]).forEach(sl => {
      const hit = rects.filter(q => q.x <= sl.x + 1 && sl.x + 1 < q.x + q.w && q.y <= sl.y + 1 && sl.y + 1 < q.y + q.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (!hit) return;
      (hostImgs[hit.ref] = hostImgs[hit.ref] || []).push({ left: sl.x - hit.x, top: sl.y - hit.y, w: sl.w, h: sl.h, src: opts.photos[sl.id], fit: sl.fit || 'contain', bg: sl.bg });
    });
  }

  // Teks yang diisikan ke sel nowrap tanpa colspan meluber ke sel kosong di sebelahnya (seperti di Excel),
  // jadi sel itu menyerap sel kosong berikutnya supaya tidak terpotong.
  const spans = opts.spans || {};
  const spill = (cells) => {
    const out = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (spans[c.ref]) {
        out.push({ ...c, cs: spans[c.ref], left: true });
        i += spans[c.ref] - 1;
        continue;
      }
      const val = values[c.ref];
      // sel judul tabel (latar abu-abu form) tidak ikut melebar: lebarnya harus tetap sama dengan kolom di bawahnya
      if (!c.rs && val !== undefined && val !== '' && /white-space:nowrap/.test(tpl.styles[c.s]) && !/text-align:center/.test(tpl.styles[c.s]) && !isHeadStyle(c.s)) {
        let span = c.cs || 1;
        const startSpan = span;
        while (i + 1 < cells.length) {
          const n = cells[i + 1];
          if (n.rs || (n.v !== undefined && n.v !== '') || (values[n.ref] !== undefined && values[n.ref] !== '') || hosts[n.ref] || hostImgs[n.ref] || hostShapes[n.ref] || /border-(top|bottom|left|right):/.test(tpl.styles[n.s] || '')) break;
          span += n.cs || 1; i++;
        }
        if (span === startSpan) { out.push(c); continue; }
        out.push(span > 1 ? { ...c, cs: span } : c);
      } else out.push(c);
    }
    return out;
  };

  const shapeDiv = (sh, pos) => {
    if (sh.type === 'line') return `<svg class="rt-shape" style="left:${pos.left}px;top:${pos.top}px;overflow:visible" width="${Math.max(sh.w, 1)}" height="${Math.max(sh.h, 1)}"><line x1="0" y1="0" x2="${sh.w}" y2="${sh.h}" stroke="${sh.color}" stroke-width="1"/></svg>`;
    // simbol tunggal (mis. P berbar) menutupi huruf polos pada sel di bawahnya
    const cover = sh.math && !sh.text.includes('/') ? 'background:#fff;' : '';
    // `captions`: teks pengganti untuk kotak teks non-rumus (label foto berisi penanda seperti "XXX.X.X-MC.X")
    let body = !sh.math && opts.captions !== undefined ? esc(opts.captions) : mathHtml(sh);
    // label foto yang dipindah (Macro): kotak putih supaya terbaca di atas bagian foto mana pun
    if (sh.tag) body = `<span style="background:#fff;padding:0 4px;-webkit-print-color-adjust:exact;print-color-adjust:exact">${body}</span>`;
    const tone = (sh.color ? `color:${sh.color};` : '') + (sh.bold ? 'font-weight:bold;' : '');
    const algn = sh.align === 'ctr' ? `width:${sh.w}px;text-align:center;` : (sh.align === 'r' ? `width:${sh.w}px;text-align:right;` : '');
    // kotak teks non-rumus memakai font form (default tema Excel = Calibri), bukan font rumus
    const face = sh.math ? '' : `font-family:'${sh.font || 'Calibri'}',Arial,sans-serif;line-height:1.1;`;
    return `<div class="rt-shape ${sh.math ? 'rt-math' : ''}" style="${face}left:${pos.left}px;top:${pos.top}px;min-width:${sh.w}px;font-size:${sh.size}pt;${cover}${tone}${algn}">${body}</div>`;
  };

  const theme = opts.theme || null;
  const headRows = new Set(theme ? theme.headRows || [] : []);
  const isHeadStyle = s => /background(-color)?:\s*#d9d9d9/i.test(tpl.styles[s] || '');
  // Footer form (Term & Conditions, nama & alamat perusahaan): kotak gabungan di Excel lebih tinggi dari teksnya sehingga
  // tercetak renggang (keluhan klien 2026-11-28). Baris-baris kotak itu dibuat setinggi teksnya + jarak kecil.
  const footRefs = new Set(), footRows = new Set();
  tpl.rows.forEach(row => row.cells.forEach(c => {
    if ((c.rs || 1) > 1 && /^\s*(Term\s*&\s*Condition|PT\.?\s*DETECH\s+PROFESIONAL)/i.test(String(c.v || ''))) {
      footRefs.add(c.ref);
      for (let i = 0; i < c.rs; i++) footRows.add(row.r + i);
    }
  }));
  const rowH = row => (footRows.has(row.r) ? 1 : row.h);
  const cellHtml = (cell, rowNo, override, extraCls) => {
    const attrs = [];
    const cls = [extraCls || (theme && theme.auto && isHeadStyle(cell.s) ? 'th-head' : ''), footRefs.has(cell.ref) ? 'rt-foot' : ''].filter(Boolean).join(' ');
    const xc = cls ? ' ' + cls : '';
    if (hosts[cell.ref]) {
      const h = hosts[cell.ref];
      if (cell.rs) attrs.push(`rowspan="${cell.rs}"`);
      if (cell.cs) attrs.push(`colspan="${cell.cs}"`);
      // stempel perusahaan menimpa sebagian tanda tangan (seperti cap basah), sedikit ke kanan bawah
      const stampImg = h.stamp ? `<img class="rt-stamp" style="left:${Math.round(h.w * 0.38)}px;top:${Math.round(h.h * 0.08)}px;width:${Math.round(h.h * 0.92)}px;height:${Math.round(h.h * 0.92)}px" src="${esc(h.stamp)}" alt="">` : '';
      // QR verifikasi keaslian LHU: di sebelah kiri kotak tanda tangan, dengan keterangan kecil di bawahnya
      const qrSize = h.qr ? Math.min(84, Math.max(64, h.h)) : 0;
      const qrImg = h.qr ? `<img class="rt-qr" style="left:-${qrSize + 12}px;top:0;width:${qrSize}px;height:${qrSize}px" src="${esc(h.qr)}" alt="QR verifikasi"><span class="rt-qr-cap" style="left:-${qrSize + 22}px;top:${qrSize + 2}px;width:${qrSize + 20}px">Scan untuk verifikasi keaslian</span>` : '';
      // label "Approved Signatory" yang dipindah tepat di atas kotak tanda tangan (lihat signatoryCaption)
      // label Approved Signatory pengganti (Remarks panjang): menempel tepat di atas tanda tangan / cap (klien 2026-12-15:
      // sebelumnya ±30 px di atas tanda tangan, diminta lebih turun)
      const cap = h.caption ? `<div class="rt-sig-cap s${h.caption.s}" style="left:${h.caption.dx}px;top:-${h.caption.h - 6}px;width:${h.caption.w}px;height:${h.caption.h}px">${esc(h.caption.text)}</div>` : '';
      return `<td class="s${cell.s} rt-host" ${attrs.join(' ')}>${h.src ? `<img style="width:${h.w}px;height:${h.h}px" src="${esc(h.src)}" alt="">` : ''}${stampImg}${qrImg}${cap}</td>`;
    }
    if (cell.rs) attrs.push(`rowspan="${cell.rs}"`);
    if (cell.cs) attrs.push(`colspan="${cell.cs}"`);
    const v = override !== undefined ? override : (values[cell.ref] !== undefined ? values[cell.ref] : cell.v);
    if (hostImgs[cell.ref] || hostShapes[cell.ref]) {
      const pics = (hostImgs[cell.ref] || []).map(p => `<img style="left:${p.left}px;top:${p.top}px;width:${p.w}px;height:${p.h}px;object-fit:${p.fit}${p.bg ? ';background:' + p.bg + ';-webkit-print-color-adjust:exact;print-color-adjust:exact' : ''}" src="${esc(p.src)}" alt="">`).join('');
      const labels = (hostShapes[cell.ref] || []).map(h => shapeDiv(h.sh, h)).join('');
      return `<td class="s${cell.s} rt-host rt-photo${xc}" ${attrs.join(' ')}>${v === undefined || v === '' ? '' : esc(v)}${pics}${labels}</td>`;
    }
    if (cell.left) attrs.push('style="text-align:left"');
    return `<td class="s${cell.s}${cell.fill ? ' rt-fill' : ''}${xc}" ${attrs.join(' ')}>${v === undefined || v === '' ? '' : esc(v).replace(/\r?\n|\r/g, '<br>')}</td>`;   // baris baru di nilai (mis. daftar saksi) dicetak ke bawah; \r\n dari Excel dihitung satu baris
  };

  const grp = opts.groups;
  const blk = opts.blocks;
  const skip = new Set(grp ? grp.skipRows || [] : []);
  if (blk) for (let n = blk.from + 1; n <= blk.to; n++) skip.add(n);
  const blockRows = () => {
    const out = [];
    const tplRows = tpl.rows.filter(x => x.r >= blk.from && x.r <= blk.to);
    let bi = 0;
    for (const item of blk.items || []) {
      const zc = theme ? 'th-body th-' + (bi % 2 ? 'b' : 'a') : '';
      bi++;
      for (const row of tplRows) {
        const off = row.r - blk.from;
        const cells = row.cells.map(c => {
          const key = c.ref.replace(/[0-9]+/g, '') + '+' + off;
          return cellHtml(item[key] !== undefined ? { ...c, fill: false } : c, row.r, item[key], zc);
        }).join('');
        out.push(`<tr style="height:${row.h}px">${cells}</tr>`);
      }
    }
    return out;
  };
  const rowByNo = n => tpl.rows.find(r => r.r === n);
  const groupRows = () => {
    const out = [];
    let gi = 0;
    for (const item of grp.items || []) {
      const zc = theme ? 'th-body th-' + (gi % 2 ? 'b' : 'a') : '';
      gi++;
      const n = item.rows.length;
      item.rows.forEach((vals, i) => {
        const pattern = i === 0 ? rowByNo(grp.row) : rowByNo(grp.otherRow);
        const cells = pattern.cells.map(c => {
          const letter = c.ref.replace(/[0-9]+/g, '');
          const text = vals[letter] !== undefined ? vals[letter] : (i === 0 && item.first && item.first[letter] !== undefined ? item.first[letter] : '');
          const cc = { ...(c.rs ? { ...c, rs: n > 1 ? n : undefined } : c), fill: text !== '' };
          return cellHtml(cc, pattern.r, text, zc);
        }).join('');
        out.push(`<tr style="height:${pattern.h}px">${cells}</tr>`);
      });
    }
    return out;
  };

  // Garis lurus dari drawing Excel disisipkan sebagai baris tabel setinggi 0 tepat di posisi aslinya, supaya ikut
  // bergeser bila baris di atasnya memanjang (posisi absolut akan menabrak isi form).
  const lines = (tpl.shapes || []).filter(sh => sh.type === 'line' && sh.h < 3).sort((a, b) => a.y - b.y);
  let nextLine = 0, yTop = 0;
  const lineRow = sh => `<tr class="rt-linerow" style="height:0"><td colspan="${tpl.cols.length}" style="padding:0;height:0;border-top:1px solid ${sh.color}"></td></tr>`;
  const rowsHtml = [];
  for (const row of tpl.rows) {
    if (opts.stretchBefore === row.r) rowsHtml.push(`<tr class="rt-stretch" style="height:0"><td colspan="${tpl.cols.length}" style="padding:0;height:0"></td></tr>`);
    while (nextLine < lines.length && lines[nextLine].y <= yTop + 0.5) rowsHtml.push(lineRow(lines[nextLine++]));
    yTop += row.h;
    if (hide.has(row.r) || skip.has(row.r)) continue;
    if (opts.inject && row.r >= opts.inject.from && row.r <= opts.inject.to) {
      if (row.r === opts.inject.from) rowsHtml.push(`<tr><td colspan="${tpl.cols.length}" style="padding:0">${opts.inject.html}</td></tr>`);
      continue;
    }
    if (grp && grp.row === row.r) { rowsHtml.push(...groupRows()); continue; }
    if (blk && blk.from === row.r) { rowsHtml.push(...blockRows()); continue; }
    if (rep && rep.row === row.r) {
      (rep.items || []).forEach((item, i) => {
        const cells = row.cells.map(c => {
          const letter = c.ref.replace(/\d+/g, '');
          return cellHtml(c, row.r, item[letter] !== undefined ? item[letter] : (c.v !== undefined && !rep.keepStatic ? '' : c.v), theme ? 'th-body th-' + (i % 2 ? 'b' : 'a') : '');
        }).join('');
        rowsHtml.push(`<tr style="height:${row.h}px">${cells}</tr>`);
      });
      continue;
    }
    const hc = headRows.has(row.r) ? 'th-head' : '';
    // isian beberapa baris (mis. daftar Witnessed By): label, titik dua, dan baris pertama isian sejajar di atas,
    // baris berikutnya tersusun ke bawah (sel form Excel rata bawah membuat isian seolah naik ke atas)
    const multi = row.cells.some(c => String(values[c.ref] ?? '').includes('\n')) ? ' class="rt-multi"' : '';
    rowsHtml.push(`<tr${multi} style="height:${rowH(row)}px">${spill(row.cells).map(c => cellHtml(c, row.r, undefined, hc)).join('')}</tr>`);
  }

  // `scope` memisahkan kelas gaya antar template bila beberapa form dicetak dalam satu dokumen (laporan + lampiran)
  const pre = opts.scope ? '.rt.' + opts.scope : '.rt';
  while (nextLine < lines.length) rowsHtml.push(lineRow(lines[nextLine++]));

  const css = tpl.styles.map((s, i) => `${pre} .s${i}{${s}}`).join('\n');
  const imgs = (tpl.images || []).map(im =>
    `<img class="rt-img" style="left:${im.x}px;top:${im.y}px;width:${im.w}px;height:${im.h}px" src="data:${im.mime};base64,${im.data}" alt="">`).join('');

  // kotak teks & garis dari drawing Excel (rumus s/√n, garis pemisah footer)
  const shapesHtml = (tpl.shapes || []).map((sh, idx) => {
    if (sh.type === 'line' && sh.h < 3) return '';   // garis pemisah footer: sudah disisipkan sebagai baris tabel
    return hostedShape.has(idx) ? '' : shapeDiv(sh, { left: sh.x, top: sh.y });
  }).join('');

  return {
    css: `.rt{position:relative}
.rt table{border-collapse:collapse;table-layout:fixed}
.rt td{padding:0 2px;overflow:hidden;line-height:1.15}
.rt-img{position:absolute;pointer-events:none;mix-blend-mode:multiply}   /* latar putih gambar form (mis. sketsa Hardness) tidak menutupi garis tabel di bawahnya */
.rt-shape{position:absolute;pointer-events:none;white-space:nowrap}
.rt-math{font-family:'Cambria Math',Cambria,'Times New Roman',serif;line-height:1.1}
.rt-frac{display:inline-block;vertical-align:middle;text-align:center}
.rt-frac>span{display:block;padding:0 2px}
.rt-frac>span:first-child{border-bottom:1px solid #000}
.rt.rt.rt td.th-head{background:#4a4f57 !important;color:#fff !important;font-weight:700 !important;text-align:center !important;text-align-last:center !important;border:1px solid #4a4f57 !important;border-left-color:#6b717b !important}
.rt.rt td.th-body{border:0 !important;border-bottom:1px solid #d9dce1 !important;font-family:'Arial Narrow',Arial,sans-serif;font-size:9pt}
.rt.rt td.th-a{background:#fff !important}
.rt.rt td.th-b{background:#eceef1 !important}
.rt td.th-head,.rt td.th-b{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rt td.rt-fill{font-family:'Arial Narrow',Arial,sans-serif;font-size:9pt}
.rt.rt tr.rt-multi>td{vertical-align:top !important}
.rt td.rt-foot{padding-bottom:6px}
.rt td.rt-host{position:relative;overflow:visible;padding:0}
.rt td.rt-host img{position:absolute;left:0;top:0;object-fit:contain;z-index:2;mix-blend-mode:multiply}
.rt td.rt-host img.rt-stamp{z-index:3;opacity:.9;mix-blend-mode:multiply}
.rt td.rt-host img.rt-qr{object-fit:contain;image-rendering:pixelated}
.rt td.rt-host .rt-qr-cap{position:absolute;font:6.5pt Arial,sans-serif;text-align:center;color:#333;line-height:1.1;white-space:normal}
.rt td.rt-photo img{z-index:auto}
.rt td.rt-host .rt-sig-cap{position:absolute;display:flex;align-items:flex-end;justify-content:center;border:none !important;background:none !important;white-space:nowrap;z-index:1}
${css}`,
    html: `<div class="rt ${opts.scope || ''}" style="width:${widthTotal}px"><table style="width:${widthTotal}px"><colgroup>${tpl.cols.map(w => `<col style="width:${w}px">`).join('')}</colgroup><tbody>${rowsHtml.join('')}</tbody></table>${imgs}${shapesHtml}</div>`,
    width: widthTotal
  };
}

module.exports = { loadTemplate, renderTemplateTable, cellBox, colName };
