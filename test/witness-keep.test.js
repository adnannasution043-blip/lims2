// Berita Acara Witness tetap ada saat Work Order dihapus lalu dibuat lagi setelah coupon direvisi (klien 2026-12-28).
const assert = require('assert');
const { liveSession, snapshotOf, cleanSession, coveredRows, sessionPages, registerWitnessRoutes } = require('../lib/witness');
const { lockGuard } = require('../lib/integrity');

const coupon = (row, grade, welder, tests = ['Tensile Test', 'Bend Side']) => ({
  row_no: row, sample_marking: 'GP.' + row, coupon_type: ['Plate'], material_type_grade: grade, welder_name: welder,
  test_items: tests.map(n => ({ test_name: n, checked: true, qty: '2' })), other_tests: []
});
const wo = (...c) => ({ id: 5, test_request_id: 9, test_request: { job_number: 'DE.1.26.1', company: 'PT A', customer_signature: 'RAHASIA' }, coupon_tests: c });
const old = wo(coupon(1, 'SS400', 'Budi'), coupon(2, 'A36', 'Andi'), coupon(3, 'A106', 'Cici'));
const snapshot = snapshotOf(old);
assert.ok(!JSON.stringify(snapshot).includes('RAHASIA'), 'tanda tangan Permintaan Uji tidak ikut disalin');

const s = { ...cleanSession({ session_date: '2026-12-20', coupon_rows: [2, 3], test_keys: ['3|Bend Side'], attendees: [{ name: 'Indra', company: 'PT A' }] }), ba_no: '0001', snapshot };
// coupon 1 dihapus: 2 -> 1 dan 3 -> 2, pilihan jenis uji ikut pindah
const live = liveSession(s, wo(coupon(1, 'A36', 'Andi'), coupon(2, 'A106', 'Cici')));
assert.deepStrictEqual(live.coupon_rows, [1, 2]);
assert.deepStrictEqual(live.test_keys, ['2|Bend Side']);
// coupon yang disaksikan dihapus: coupon lain tidak ikut dianggap disaksikan
assert.strictEqual(liveSession({ ...s, coupon_rows: [2], test_keys: [] }, wo(coupon(1, 'SS400', 'Budi'))), null);
// semua coupon (tanpa pilihan): coupon baru yang ditambah kemudian tidak ikut
assert.deepStrictEqual(liveSession({ ...s, coupon_rows: [], test_keys: [] }, wo(coupon(1, 'SS400', 'Budi'), coupon(2, 'BARU', 'Dedi'))).coupon_rows, [1]);
// coupon kembar yang jumlahnya berubah tidak ditebak
const twin = { ...s, coupon_rows: [2], test_keys: [], snapshot: snapshotOf(wo(coupon(1, 'X', 'B'), coupon(2, 'X', 'B'))) };
assert.strictEqual(liveSession(twin, wo(coupon(1, 'X', 'B'))), null);
assert.deepStrictEqual(liveSession(twin, wo(coupon(1, 'X', 'B'), coupon(2, 'X', 'B'))).coupon_rows, [2]);
// tidak beku: apa adanya
assert.strictEqual(liveSession({ ...s, snapshot: null }, old).coupon_rows, s.coupon_rows);
// cetakan BA beku tetap memuat coupon yang sudah dihapus
assert.ok(sessionPages(s, s.snapshot, 'ba').join('').includes('A36'));
assert.deepStrictEqual(coveredRows(s, s.snapshot), [2, 3]);

(async () => {
  // lampiran LHU: hanya coupon yang cocok, isinya data yang ditandatangani
  const pool = { query: async sql => {
    if (/FROM witness_sessions WHERE work_order_id/.test(sql)) return { rows: [{ ...s, snapshot: JSON.stringify(snapshot) }] };
    if (/SELECT ba_no FROM witness_sessions/.test(sql)) return { rows: [{ ba_no: '0001/DPI/ADM-BA/XII/2026' }] };
    return { rows: [] };
  } };
  const app = { get() {}, post() {}, put() {}, delete() {} };
  const api = registerWitnessRoutes(app, { pool, getFullWorkOrder: async () => null });
  const now = wo(coupon(1, 'SS400', 'Budi'), coupon(2, 'A106', 'Cici'));
  assert.strictEqual(await api.witnessAttachment(now, 1), null, 'coupon 1 tidak disaksikan');
  assert.ok((await api.witnessAttachment(now, 2)).pages.join('').includes('A36'));
  assert.strictEqual(await api.witnessDefault(now, 1), '');
  assert.strictEqual(await api.witnessDefault(now, 2), 'Indra of PT A');

  // Permintaan Uji yang punya Berita Acara tidak bisa dihapus diam-diam
  const out = await new Promise(resolve => lockGuard(pool)({ method: 'DELETE', path: '/api/requests/9' },
    { status(c) { this.c = c; return this; }, json(b) { resolve({ c: this.c, b }); } }, () => resolve({ c: 200 })));
  assert.strictEqual(out.c, 409);
  assert.ok(out.b.error.includes('0001/DPI/ADM-BA/XII/2026'));
  console.log('witness-keep: semua tes lulus');
})().catch(e => { console.error(e); process.exit(1); });
