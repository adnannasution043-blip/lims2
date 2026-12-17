// Berita Acara Witness: pilih per jenis pengujian (klien 2026-12-17), bukan hanya per coupon.
const assert = require('assert');
const { cleanSession, coveredRows, witnessedTests, sessionPages } = require('../lib/witness');

const WO = {
  id: 5, test_request_id: 9, test_request: { job_number: 'DE.1261559', company: 'PT AZYMUTH CITRA PERKASA' },
  coupon_tests: [
    { row_no: 1, sample_marking: 'ACP.12.1', test_items: [{ test_name: 'Tensile Test', checked: true, qty: '2' }, { test_name: 'Bend Side', checked: true, qty: '4' },
      { test_name: 'Hardness Test', checked: true, qty: '1' }], other_tests: [{ test_name: 'Charpy Impact', qty: '3' }] },
    { row_no: 2, sample_marking: 'ACP.12.2', test_items: [{ test_name: 'Tensile Test', checked: true, qty: '2' }, { test_name: 'Bend Side', checked: true, qty: '4' }], other_tests: [] },
    { row_no: 3, sample_marking: 'ACP.12.3', test_items: [{ test_name: 'Tensile Test', checked: true, qty: '2' }], other_tests: [] }
  ]
};
const names = (s, row) => witnessedTests(s, WO.coupon_tests[row - 1]).map(t => t.test_name);

// sanitasi
const s = cleanSession({ coupon_rows: [1, 2], test_keys: ['1|Tensile Test', '1|Charpy Impact', 'bad', '0|X', '1|Tensile Test'] });
assert.deepStrictEqual(s.test_keys, ['1|Tensile Test', '1|Charpy Impact']);
// coupon 1: hanya yang dipilih; coupon 2 (tanpa test_keys): semua; coupon 3 tidak disaksikan
assert.deepStrictEqual(coveredRows(s, WO), [1, 2]);
assert.deepStrictEqual(names(s, 1), ['Tensile Test', 'Charpy Impact']);
assert.deepStrictEqual(names(s, 2), ['Tensile Test', 'Bend Side']);
// test_keys tanpa coupon_rows tetap mencakup coupon itu
assert.deepStrictEqual(coveredRows(cleanSession({ test_keys: ['3|Tensile Test'] }), WO), [3]);
// data lama: hanya coupon_rows -> semua jenis uji; tanpa pilihan -> semua coupon
const old = cleanSession({ coupon_rows: [2] });
assert.deepStrictEqual(coveredRows(old, WO), [2]);
assert.deepStrictEqual(names(old, 2), ['Tensile Test', 'Bend Side']);
assert.deepStrictEqual(coveredRows(cleanSession({}), WO), [1, 2, 3]);
// nama uji sudah diganti di Permintaan Uji: tampil semua, bukan kosong
assert.deepStrictEqual(names(cleanSession({ test_keys: ['2|Tensile Test (lama)'] }), 2), ['Tensile Test', 'Bend Side']);

// cetak BA: hanya jenis uji yang dipilih
const html = sessionPages({ ...s, ba_no: '0174/DPI/ADM-BA/XII/2026', session_date: '2026-12-17', attendees: [], detech_signer: {} }, WO, 'ba').join('');
const body = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
assert.ok(body.includes('Charpy Impact') && body.includes('Tensile Test'));
assert.ok(!body.includes('Hardness Test'), 'Hardness coupon 1 tidak dipilih, tidak tercetak');
assert.strictEqual((body.match(/Bend Side/g) || []).length, 1, 'Bend Side hanya dari coupon 2');
assert.ok(!body.includes('ACP.12.3') && !/rowspan="\d+">3</.test(body), 'coupon 3 tidak tercetak');
console.log('witness-tests-select: semua tes lulus');
