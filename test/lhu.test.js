// Hasil & Laporan: satu LHU per coupon, terbit otomatis setelah Review & Approval disetujui (lib/lhuReports.js).
const assert = require('assert');
const { registerLhuReportRoutes, parseLhuId } = require('../lib/lhuReports');

assert.deepStrictEqual(parseLhuId('12-3'), { woId: 12, rowNo: 3 });
assert.deepStrictEqual(parseLhuId('12'), { woId: 12, rowNo: null });
assert.strictEqual(parseLhuId('12-x'), null);
assert.strictEqual(parseLhuId(''), null);

// ---- data tiruan: WO 1 terbit (2 coupon), WO 2 belum terbit ----
const state = {
  issued: new Set([1]),
  marks: [
    { work_order_id: 1, coupon_row_no: 1, report_no: 'DE.1/1026/0001', sample_marking: 'ABC.10.1' },
    { work_order_id: 1, coupon_row_no: 2, report_no: 'DE.1/1026/0002', sample_marking: 'ABC.10.2' },
    { work_order_id: 2, coupon_row_no: 1, report_no: 'DE.1/1026/0003', sample_marking: 'XYZ.10.1' }
  ],
  dist: [{ id: 1, work_order_id: 1, coupon_row_no: null, status: 'sent' }],
  reports: [{ id: 5, coupon_row_no: 1, status: 'final' }, { id: 6, coupon_row_no: 1, status: 'draft' }, { id: 7, coupon_row_no: 2, status: 'final' }],
  inserted: [],
  tokens: [],
  files: [{ test_report_id: 5, filename: 'grafik-tensile.png', mime_type: 'image/png', data: Buffer.from('PNGDATA') }, { test_report_id: 5, filename: 'grafik.pdf', mime_type: 'application/pdf', data: Buffer.from('%PDF-1.4') }, { test_report_id: 7, filename: 'lain.png', mime_type: 'image/png', data: Buffer.from('X') }]
};
const pool = {
  async query(sql, p = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (/^SELECT DISTINCT wo\.id FROM work_orders wo/.test(q)) return { rows: [] };
    if (/^SELECT wo\.id AS work_order_id, wsm\.coupon_row_no/.test(q)) {
      assert.ok(/t\.task_key = 'review' AND t\.status = 'final' AND t\.approval_status = 'approved'/.test(q), 'hanya Work Order yang Review-nya disetujui');
      return { rows: state.marks.filter(m => state.issued.has(m.work_order_id)).map(m => ({ ...m, legacy_lhu_number: m.work_order_id === 1 ? 'LHU-26-00003' : null, job_number: 'DE.1.26.000' + m.work_order_id, company: 'PT A', project_name: 'P', lhu_issue_date: '2026-10-21', revision: '0', distribution_status: 'sent' })) };
    }
    if (/^SELECT wsm\.coupon_row_no FROM work_order_sample_marks wsm JOIN work_order_tasks t/.test(q)) {
      return { rows: state.issued.has(Number(p[0])) ? state.marks.filter(m => m.work_order_id === Number(p[0])).map(m => ({ coupon_row_no: m.coupon_row_no })) : [] };
    }
    if (/^SELECT \* FROM work_order_tasks/.test(q)) return { rows: [{ task_key: 'review', status: 'final', approval_status: 'approved', approval_date: '2026-10-21', approver_name: 'Fajar', updated_at: new Date() }] };
    if (/^SELECT status FROM test_reports WHERE test_request_id = \$1 AND coupon_row_no = \$2/.test(q)) return { rows: state.reports.filter(r => r.coupon_row_no === p[1]) };
    if (/^SELECT status, sent_date, method FROM lhu_distributions/.test(q)) return { rows: state.dist.filter(d => d.work_order_id === p[0] && (d.coupon_row_no === p[1] || d.coupon_row_no === null)).slice(-1) };
    if (/^SELECT MAX\(updated_at\)/.test(q)) return { rows: [{ t: null }] };
    if (/^SELECT COUNT\(\*\) AS n FROM lhu_revocations/.test(q)) return { rows: [{ n: '1' }] };
    if (/^INSERT INTO lhu_distributions/.test(q)) { state.inserted.push(p); return { rows: [{ id: 9, work_order_id: p[0] }] }; }
    if (/^SELECT id FROM test_reports WHERE test_request_id = \$1 AND coupon_row_no = \$2 AND status = 'final'/.test(q)) return { rows: state.reports.filter(r => r.coupon_row_no === p[1] && r.status === 'final').map(r => ({ id: r.id })) };
    if (/^SELECT id FROM test_reports WHERE test_request_id = \$1 AND coupon_row_no = \$2 ORDER BY/.test(q)) return { rows: state.reports.filter(r => r.coupon_row_no === p[1]).map(r => ({ id: r.id })) };
    if (/^SELECT token FROM lhu_verify_tokens WHERE work_order_id/.test(q)) return { rows: state.tokens.filter(t => t.work_order_id === p[0] && t.coupon_row_no === p[1]) };
    if (/^INSERT INTO lhu_verify_tokens/.test(q)) { const t = { token: p[0], work_order_id: p[1], coupon_row_no: p[2] }; state.tokens.push(t); return { rows: [t] }; }
    if (/^SELECT work_order_id, coupon_row_no FROM lhu_verify_tokens WHERE token/.test(q)) return { rows: state.tokens.filter(t => t.token === p[0]) };
    if (/^SELECT approver_name, approver_title, approval_date, updated_at FROM work_order_tasks/.test(q)) return { rows: [{ approver_name: 'Fajar Pangestu, S.Tr.T', approver_title: 'Technical Manager', approval_date: '2026-10-21' }] };
    if (/^SELECT test_report_id, filename, mime_type, data FROM test_report_files/.test(q)) return { rows: state.files.filter(f => p[0].includes(f.test_report_id)) };
    if (/^SELECT filename, mime_type, data FROM lhu_attachments/.test(q)) return { rows: [{ work_order_id: 1, coupon_row_no: 1, filename: 'pendukung.png', mime_type: 'image/png', data: Buffer.from('SUP') }, { work_order_id: 1, coupon_row_no: null, filename: 'umum.pdf', mime_type: 'application/pdf', data: Buffer.from('%PDF') }, { work_order_id: 1, coupon_row_no: 2, filename: 'coupon2.png', mime_type: 'image/png', data: Buffer.from('C2') }].filter(a => a.work_order_id === p[0] && (a.coupon_row_no === p[1] || a.coupon_row_no === null)) };
    throw new Error('query tidak dikenal: ' + q.slice(0, 120));
  }
};
const getFullWorkOrder = async id => (Number(id) === 1 ? {
  id: 1, test_request_id: 10, lhu_number: 'LHU-26-00003', test_request: { job_number: 'DE.1.26.0001', company: 'PT A' },
  coupon_tests: [
    { row_no: 1, coupon_type: ['Plate'], sample_marking: 'ABC.10.1', report_no: 'DE.1/1026/0001', test_items: [{ test_name: 'Tensile Test', checked: true, qty: '2' }], other_tests: [] },
    { row_no: 2, coupon_type: ['Pipe'], sample_marking: 'ABC.10.2', report_no: 'DE.1/1026/0002', test_items: [{ test_name: 'Bend Root', checked: true, qty: '2' }], other_tests: [] }
  ]
} : null);
const printed = [];
const printableReport = async id => { printed.push(id); return { id, template: 'tn-red', title: 'Tensile', test_request: { job_number: 'DE.1.26.0001' }, coupon: {}, rows: [], fields: {}, report_no: 'DE.1/1026/0001' }; };

const routes = {};
const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; }, delete: (p, h) => { routes['DELETE ' + p] = h; } };
registerLhuReportRoutes(app, { pool, getFullWorkOrder, printableReport, rawBody: (q, s, n) => n() });
const call = (key, params, body, query) => new Promise(resolve => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve({ status: this.code, body: o }); }, send(o) { resolve({ status: this.code, body: o }); }, setHeader() {} };
  routes[key]({ params, body: body || {}, query: query || {}, protocol: 'http', get: h => ({ host: 'lims.test', 'x-forwarded-proto': 'https' })[h.toLowerCase()] }, res);
});

(async () => {
  // daftar: satu baris per coupon Work Order yang terbit, No. LHU = No. Laporan coupon
  let r = await call('GET /api/lhu-reports', {});
  assert.deepStrictEqual(r.body.items.map(i => [i.id, i.lhu_number, i.sample_marking, i.distribution_status]),
    [['1-1', 'DE.1/1026/0001', 'ABC.10.1', 'sent'], ['1-2', 'DE.1/1026/0002', 'ABC.10.2', 'sent']]);
  assert.strictEqual(r.body.items[0].legacy_lhu_number, 'LHU-26-00003');

  // detail per coupon; id lama tanpa coupon = coupon pertama; WO belum terbit / coupon asing = 404
  r = await call('GET /api/lhu-reports/:id', { id: '1-2' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.lhu_number, 'DE.1/1026/0002');
  assert.strictEqual(r.body.coupon.sample_marking, 'ABC.10.2');
  assert.strictEqual(r.body.final_check.coupons, 1);
  assert.strictEqual(r.body.final_check.result_sheets, 1);
  assert.strictEqual(r.body.lhu_issue_date, '2026-10-21');
  assert.strictEqual(r.body.revision, 1);
  assert.strictEqual((await call('GET /api/lhu-reports/:id', { id: '1' })).body.lhu_number, 'DE.1/1026/0001');
  assert.strictEqual((await call('GET /api/lhu-reports/:id', { id: '2-1' })).status, 404);
  assert.strictEqual((await call('GET /api/lhu-reports/:id', { id: '1-9' })).status, 404);

  // distribusi dicatat per coupon
  r = await call('POST /api/lhu-reports/:id/distributions', { id: '1-2' }, { status: 'sent', sent_date: '2026-10-22', method: 'Email', recipient: 'QC' });
  assert.strictEqual(r.status, 201);
  assert.deepStrictEqual(state.inserted[0].slice(0, 2), [1, 2]);
  assert.strictEqual((await call('POST /api/lhu-reports/:id/distributions', { id: '2-1' }, { sent_date: 'x', recipient: 'y' })).status, 404);

  // dokumen LHU: hanya Lembar Final coupon itu, digabung jadi satu
  r = await call('GET /lhu-reports/:id/print', { id: '1-1' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(printed, [5]);
  assert.ok(r.body.includes('Laporan Hasil Uji DE.1/1026/0001'));
  assert.ok(r.body.includes('1 of 1'));

  // Preliminary Report: semua Lembar coupon (termasuk Draft), tanpa logo KAN & tanda tangan, dengan watermark
  printed.length = 0;
  r = await call('GET /work-orders/:id/preliminary/:rowNo', { id: '1', rowNo: '1' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(printed, [5, 6]);
  assert.ok(r.body.includes('PRELIMINARY REPORT'));
  const imgs = body => (body.match(/class="rt-img" style="left:\d+px/g) || []).map(m => Number(m.match(/left:(\d+)/)[1]));
  assert.ok(imgs(r.body).some(x => x < 300), 'logo DETECH tetap dicetak');
  assert.ok(!imgs(r.body).some(x => x >= 300), 'logo KAN tidak dicetak');
  assert.ok(!/Approved Signatory|Technical Manager|Pangestu/.test(r.body), 'blok tanda tangan approval kosong');
  const official = await call('GET /lhu-reports/:id/print', { id: '1-1' });
  assert.ok(imgs(official.body).some(x => x >= 300) && official.body.includes('Approved Signatory') && !official.body.includes('PRELIMINARY'));
  // Lampiran Hasil Mesin Uji Lembar Final coupon ini ikut terlampir (gambar langsung, PDF dirender pdf.js); coupon lain tidak
  assert.ok(official.body.includes('grafik-tensile.png') && official.body.includes('data:image/png;base64,' + Buffer.from('PNGDATA').toString('base64')));
  assert.ok(official.body.includes('data-pdf="' + Buffer.from('%PDF-1.4').toString('base64') + '"') && official.body.includes('pdf.min.js'));
  assert.ok(!official.body.includes('lain.png'));
  // Attachment Pendukung halaman LHU (coupon ini + yang untuk seluruh Work Order) juga ikut tercetak
  assert.ok(official.body.includes('Attachment Pendukung') && official.body.includes('pendukung.png') && official.body.includes('umum.pdf') && !official.body.includes('coupon2.png'));
  assert.strictEqual((await call('GET /work-orders/:id/preliminary/:rowNo', { id: '1', rowNo: '7' })).status, 404);

  // QR verifikasi keaslian: ada di LHU resmi (bukan di Preliminary), berisi alamat /verify/<token acak>
  r = await call('GET /lhu-reports/:id/print', { id: '1-1' });
  assert.ok(r.body.includes('class="rt-qr"') && r.body.includes('Scan untuk verifikasi keaslian'), 'QR di LHU');
  assert.strictEqual(state.tokens.length, 1);
  const token = state.tokens[0].token;
  assert.ok(/^[A-Za-z0-9_-]{20,}$/.test(token), 'token acak, bukan nomor urut');
  r = await call('GET /lhu-reports/:id/print', { id: '1-1' });
  assert.strictEqual(state.tokens.length, 1, 'token yang sama dipakai ulang');
  const pre = await call('GET /work-orders/:id/preliminary/:rowNo', { id: '1', rowNo: '1' });
  assert.ok(!pre.body.includes('class="rt-qr"'), 'Preliminary tanpa QR');
  // halaman verifikasi publik
  r = await call('GET /verify/:token', { token });
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.includes('Valid') && r.body.includes('DE.1/1026/0001') && r.body.includes('ABC.10.1') && r.body.includes('Tensile Test') && r.body.includes('Fajar Pangestu'));
  // tombol Lihat / Unduh LHU asli dinonaktifkan (permintaan klien): halaman hanya menyatakan Valid, alamat unduh ditutup
  assert.ok(!r.body.includes('/verify/' + token + '/lhu') && !r.body.includes('Unduh LHU asli'), 'tanpa tautan LHU asli');
  r = await call('GET /verify/:token/lhu', { token });
  assert.strictEqual(r.status, 404);
  r = await call('GET /verify/:token', { token: 'tidak-ada-token-seperti-ini' });
  assert.strictEqual(r.status, 404);
  assert.ok(r.body.includes('tidak terdaftar'));
  assert.strictEqual((await call('GET /verify/:token', { token: '<script>' })).status, 404);
  // LHU dicabut untuk revisi -> status peringatan, LHU asli tidak dibuka
  state.issued.delete(1);
  r = await call('GET /verify/:token', { token });
  assert.ok(r.body.includes('dicabut untuk revisi') && !r.body.includes('/lhu"'));
  assert.strictEqual((await call('GET /verify/:token/lhu', { token })).status, 404);
  state.issued.add(1);

  // Unduh banyak sekaligus: coupon yang dicentang digabung jadi satu dokumen, tiap coupon utuh dengan nomor halamannya sendiri
  printed.length = 0;
  r = await call('GET /work-orders/:id/lhu-print', { id: '1' }, null, { rows: '2,1,9' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(printed, [5, 7], 'urutan coupon Work Order; coupon asing diabaikan; hanya Lembar Final');
  assert.strictEqual((r.body.match(/1 of 1/g) || []).length, 2, 'nomor halaman dihitung per LHU');
  assert.strictEqual((r.body.match(/class="rt-qr"/g) || []).length, 2, "QR verifikasi di tiap LHU");
  assert.ok(r.body.includes('2 LHU') && !r.body.includes('PRELIMINARY'));
  // lampiran ikut per coupon: pendukung.png (coupon 1), coupon2.png (coupon 2), umum.pdf (seluruh WO) dua kali
  assert.ok(r.body.indexOf('pendukung.png') < r.body.indexOf('coupon2.png'));
  assert.strictEqual((r.body.match(/class="mf-pdf"[^>]*umum\.pdf/g) || []).length, 2, 'lampiran WO ikut di tiap LHU');
  assert.strictEqual((r.body.match(/pdf\.min\.js/g) || []).length, 1, 'skrip pdf.js sekali saja');
  // halaman lampiran PDF di dalam .mf-pdf tetap memutus halaman, agar coupon berikutnya tidak menyambung & terpotong
  assert.ok(r.body.includes('body > .paper:last-child') && !/[^>] \.paper:last-child/.test(r.body), 'pemutus halaman hanya dilepas di halaman terakhir dokumen');
  // halaman (scope CSS) tidak bertabrakan antar coupon
  assert.ok(r.body.includes('pg0') && r.body.includes('pg1'));
  assert.strictEqual((await call('GET /work-orders/:id/lhu-print', { id: '1' }, null, { rows: '' })).status, 400);
  assert.strictEqual((await call('GET /work-orders/:id/lhu-print', { id: '9' }, null, { rows: '1' })).status, 404);
  state.issued.delete(1);
  assert.strictEqual((await call('GET /work-orders/:id/lhu-print', { id: '1' }, null, { rows: '1,2' })).status, 400, 'LHU belum terbit tidak ikut');
  state.issued.add(1);

  printed.length = 0;
  r = await call('GET /work-orders/:id/preliminary', { id: '1' }, null, { rows: '1,2' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(printed, [5, 6, 7], 'Preliminary memuat Lembar Draft juga');
  assert.ok(r.body.includes('PRELIMINARY REPORT') && r.body.includes('2 coupon') && !r.body.includes('class="rt-qr"'));
  assert.ok(r.body.includes('1 of 2') && r.body.includes('2 of 2') && r.body.includes('1 of 1'));

  console.log('LHU OK');
})().catch(e => { console.error(e); process.exit(1); });
