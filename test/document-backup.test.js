// Backup dokumen (.zip): struktur ZIP, nama file aman & unik, isi per pekerjaan, dokumen gagal dicatat, hak akses.
const assert = require('assert');
const zlib = require('zlib');
const { ZipWriter, writeDocumentsZip, registerDocumentBackupRoutes, crc32, safe, fileName } = require('../lib/documentBackup');

assert.strictEqual(crc32(Buffer.from('123456789')), 0xCBF43926);
assert.strictEqual(safe('DE.1/1026/0001 : a?'), 'DE.1-1026-0001 - a-');
assert.strictEqual(safe('../../etc'), '..-..-etc', 'tidak bisa keluar folder');
assert.strictEqual(safe('PT ABC. '), 'PT ABC');
assert.strictEqual(fileName('grafik.pdf', 'application/pdf'), 'grafik.pdf');
assert.strictEqual(fileName('foto', 'image/jpeg'), 'foto.jpg');

function unzip(buf) {
  const e = buf.length - 22;
  assert.strictEqual(buf.readUInt32LE(e), 0x06054B50);
  let p = buf.readUInt32LE(e + 16);
  const out = {};
  for (let i = 0; i < buf.readUInt16LE(e + 10); i++) {
    assert.strictEqual(buf.readUInt32LE(p), 0x02014B50);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), off = buf.readUInt32LE(p + 42), cs = buf.readUInt32LE(p + 20);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    assert.strictEqual(buf.readUInt32LE(off), 0x04034B50);
    const at = off + 30 + buf.readUInt16LE(off + 26);
    const raw = buf.slice(at, at + cs), data = buf.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.strictEqual(crc32(data), buf.readUInt32LE(p + 16), 'crc ' + name);
    assert.ok(!(name in out), 'nama unik ' + name);
    out[name] = data;
    p += 46 + nl + xl;
  }
  return out;
}

const one = d => [{ data: Buffer.from(d), created_at: '2026-12-01T00:00:00Z' }];
const pool = { params: [], async query(sql, p) {
  const r = rows => ({ rows });
  if (/FROM test_requests tr LEFT JOIN/.test(sql)) { this.params.push(p[0]); return r([{ id: 1, job_number: 'DE.1.26.1', company: 'PT A/B', wo_id: 5 }, { id: 2, job_number: 'DE.1.26.2', company: '', wo_id: null }]); }
  if (/FROM work_order_sample_marks/.test(sql)) return r([{ coupon_row_no: 1, sample_marking: 'GP.1', report_no: 'DE.1/1226/0001' }, { coupon_row_no: 2, sample_marking: 'GP.2', report_no: 'DE.1/1226/0002' }]);
  if (/FROM work_order_tasks t/.test(sql)) return r([{}]);
  if (/^SELECT id, coupon_row_no, test_name, status FROM test_reports/.test(sql)) return r(p[0] === 1 ? [{ id: 10, coupon_row_no: 1, test_name: 'Tensile Test', status: 'final' }, { id: 11, coupon_row_no: 2, test_name: 'Bend Side', status: 'draft' }] : []);
  if (/^SELECT slot/.test(sql)) return r(p[0] === 10 ? [{ slot: 'macro/s1', mime_type: 'image/jpeg' }] : []);
  if (/^SELECT data, created_at/.test(sql)) return r(one('ISI'));
  if (/FROM test_report_files WHERE test_report_id/.test(sql)) return r(p[0] === 10 ? [{ id: 1, filename: 'grafik.pdf', mime_type: 'application/pdf' }, { id: 2, filename: 'Grafik.pdf', mime_type: 'application/pdf' }] : []);
  if (/FROM specimen_inspections/.test(sql)) return r(p[0] === 1 ? [{ id: 3, coupon_row_no: 1, test_name: 'Tensile Test', status: 'final' }] : []);
  if (/FROM witness_sessions/.test(sql)) return r(p[0] === 1 ? [{ id: 4, ba_no: '0001/DPI/ADM-BA/XII/2026' }] : []);
  if (/FROM work_order_files/.test(sql)) return r([{ id: 1, task_key: 'receiving', coupon_row_no: 1, marking_state: 'before', filename: 'a.jpg', mime_type: 'image/jpeg' }]);
  if (/FROM equipment/.test(sql) && !p) return r([]);
  return r([]);
} };

(async () => {
  const chunks = [], asked = [];
  const getPage = async path => {
    asked.push(path);
    if (path === '/lhu-reports/5-2/print') return { status: 404, body: Buffer.from('') };
    if (path === '/specimen-inspections/3/print') return { status: 500, body: Buffer.from('') };
    return { status: 200, body: Buffer.from('<html>' + path + '</html>') };
  };
  const done = await writeDocumentsZip({ pool, zip: new ZipWriter(async b => { chunks.push(b); }), getPage, period: '2026-12' });
  const z = unzip(Buffer.concat(chunks));
  assert.deepStrictEqual(Object.keys(z), [
    'DE.1.26.1 - PT A-B/Permintaan Uji.html', 'DE.1.26.1 - PT A-B/Work Order.html', 'DE.1.26.1 - PT A-B/LHU/LHU DE.1-1226-0001 GP.1.html',
    'DE.1.26.1 - PT A-B/Foto Lembar/GP.1 Tensile Test/macro-s1.jpg', 'DE.1.26.1 - PT A-B/Hasil Mesin Uji/GP.1 Tensile Test/grafik.pdf',
    'DE.1.26.1 - PT A-B/Hasil Mesin Uji/GP.1 Tensile Test/Grafik (2).pdf', 'DE.1.26.1 - PT A-B/Lembar Hasil Uji/GP.2 Bend Side (Draft).html',
    'DE.1.26.1 - PT A-B/Berita Acara Witness/BA 0001-DPI-ADM-BA-XII-2026.html', 'DE.1.26.1 - PT A-B/Foto Receiving/GP.1 belum marking a.jpg',
    'DE.1.26.2/Permintaan Uji.html', 'BACA DULU.txt']);
  assert.ok(!asked.includes('/test-reports/10/print'), 'Lembar Final yang sudah menjadi LHU tidak digandakan');
  assert.strictEqual(z['DE.1.26.2/Permintaan Uji.html'].toString(), '<html>/requests/2/print</html>');
  assert.strictEqual(pool.params[0], '2026-12');
  assert.strictEqual(done.failed.length, 1, 'dokumen yang gagal dicatat; LHU tanpa Lembar Final bukan kegagalan');
  assert.ok(z['BACA DULU.txt'].toString().includes('Pengecekan Spesimen/GP.1 Tensile Test.html (kode 500)'));

  // ZIP64: posisi file lewat 4 GB
  const tail = [];
  const big = new ZipWriter(async b => { tail.push(b); });
  big.offset = 5 * 2 ** 30;
  await big.add('a.jpg', Buffer.from('x'));
  await big.finish();
  const t = Buffer.concat(tail), rec = t.indexOf(Buffer.from([0x50, 0x4B, 6, 6]));
  assert.ok(rec > 0 && t.readUInt32LE(rec + 56) === 0x07064B50);
  assert.strictEqual(t.readBigUInt64LE(rec + 32), 1n);
  assert.strictEqual(t.readBigUInt64LE(rec + 48), BigInt(5 * 2 ** 30 + 30 + 5 + 1));

  // hak akses & validasi periode
  const routes = {};
  registerDocumentBackupRoutes({ get: (p, h) => { routes[p] = h; } }, { pool });
  const call = (path, user, query = {}) => new Promise(ok => { const res = { c: 200, on() {}, setHeader() {}, status(c) { this.c = c; return this; }, json() { ok(this.c); } }; routes[path]({ user, query, headers: {} }, res); });
  assert.strictEqual(await call('/api/admin/backup-documents', { is_admin: false }), 403);
  assert.strictEqual(await call('/api/admin/backup-documents/periods', { is_admin: false }), 403);
  assert.strictEqual(await call('/api/admin/backup-documents', { is_admin: true }, { period: "2026' OR 1=1" }), 400);
  console.log('document-backup: semua tes lulus');
})().catch(e => { console.error(e); process.exit(1); });
