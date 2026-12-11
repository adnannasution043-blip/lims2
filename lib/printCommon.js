// Helper bersama untuk halaman-halaman cetak (Tinjauan Permintaan Pengujian & Work Order):
// logo DETECH sebagai data URI, escaping HTML, dan format tanggal dd/mm/yy.
const fs = require('fs');
const path = require('path');

const LOGO_BASE64 = fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'detech-logo.png')).toString('base64');

function esc(s) {
  return (s ?? '').toString().replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  if (!m) return esc(s || '');
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

// Baris Opsional/Lainnya Charpy di coupon: baris pertama di kolom lama (charpy_optional_label/charpy_optional),
// baris tambahan di charpy_optionals (JSONB [{label, value}]). Baris tambahan yang kosong dilewati.
function charpyOptionals(row) {
  const r = row || {};
  const extra = (Array.isArray(r.charpy_optionals) ? r.charpy_optionals : [])
    .map(o => ({ label: String((o && o.label) || '').trim(), value: String((o && o.value) || '').trim() }))
    .filter(o => o.label || o.value);
  return [{ label: String(r.charpy_optional_label || '').trim(), value: String(r.charpy_optional || '').trim() }, ...extra];
}

// Data baris tambahan dari form, dibersihkan sebelum disimpan
function sanitizeCharpyOptionals(list) {
  return (Array.isArray(list) ? list : []).slice(0, 20)
    .map(o => ({ label: String((o && o.label) || '').trim().slice(0, 60), value: String((o && o.value) || '').trim().slice(0, 60) }))
    .filter(o => o.label || o.value);
}

module.exports = { LOGO_BASE64, esc, fmtDate, charpyOptionals, sanitizeCharpyOptionals };
