// Customer di LHU / report = Atas Nama Perusahaan, walau Perusahaan yang mengajukan berbeda (klien 2026-12-30).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/testReportTemplatePrint');
const { lhuCustomer } = require('../lib/printCommon');
const { renderTestReportPrintHtml } = require('../lib/testReportPrintView');

const A = 'PT PENGAJU CONTOH', B = 'PT PEMILIK CONTOH';
assert.strictEqual(lhuCustomer({ company: A, on_behalf_owner: ' ' + B + ' ' }), B);
for (const kosong of ['', null, undefined, ' ', '-']) assert.strictEqual(lhuCustomer({ company: A, on_behalf_owner: kosong }), A);
assert.strictEqual(lhuCustomer(null), '');

const rep = (template, tr) => ({ template, title: 'Uji', test_name: 'Uji', report_no: 'X', fields: {}, rows: [], coupon: {}, test_request: { job_number: 'DE.1', ...tr } });
const dir = path.join(__dirname, '../lib/reportTemplates');
let n = 0;
for (const key of fs.readdirSync(dir).map(f => f.replace('.json', '')).filter(k => P.hasTemplate(k))) {
  const html = P.renderTemplateBundleHtml([rep(key, { company: A, on_behalf_owner: B })], {});
  assert.ok(html.includes(B), key + ': Atas Nama tercetak');
  assert.ok(!html.includes(A), key + ': Perusahaan pengaju tidak tercetak');
  assert.ok(P.renderTemplateBundleHtml([rep(key, { company: A, on_behalf_owner: '' })], {}).includes(A), key + ': Atas Nama kosong memakai Perusahaan');
  n++;
}
assert.ok(n > 30, 'semua form dicek: ' + n);
const umum = renderTestReportPrintHtml(rep('', { company: A, on_behalf_owner: B }));
assert.ok(umum.includes(B) && !umum.includes(A), 'form umum');
// halaman verifikasi QR menampilkan nama yang sama dengan LHU
const { verifyPageHtml } = require('../lib/lhuReports');
const ver = verifyPageHtml({ issued: true, revision: 0, review: {}, coupon: { report_no: 'X' }, wo: { test_request: { company: A, on_behalf_owner: B } } }, null);
assert.ok(ver.includes(B) && !ver.includes(A), 'halaman verifikasi');

console.log(`lhu-customer: semua tes lulus (${n} form)`);
