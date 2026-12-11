// Charpy Impact Test di coupon Permintaan Uji: baris Opsional/Lainnya bisa lebih dari satu (permintaan klien 2026-12-11).
// Baris pertama tetap di kolom lama (charpy_optional_label / charpy_optional), tambahan di charpy_optionals.
const assert = require('assert');
const { charpyOptionals, sanitizeCharpyOptionals } = require('../lib/printCommon');
const { renderWorkOrderPrintHtml } = require('../lib/workOrderPrintView');
const { renderPrintHtml } = require('../lib/printView');
const { charpyNotchPositions } = require('../lib/testReports');

// data lama (tanpa charpy_optionals) tetap satu baris
assert.deepStrictEqual(charpyOptionals({ charpy_optional_label: 'WM-Root', charpy_optional: '3' }), [{ label: 'WM-Root', value: '3' }]);
assert.deepStrictEqual(charpyOptionals({}), [{ label: '', value: '' }]);

// sanitasi: baris kosong dibuang, teks dipangkas, maksimal 20 baris
assert.deepStrictEqual(sanitizeCharpyOptionals([{ label: ' WM Cap ', value: ' 3 ' }, { label: '', value: '' }, null, 'x']), [{ label: 'WM Cap', value: '3' }]);
assert.strictEqual(sanitizeCharpyOptionals(Array.from({ length: 30 }, (_, i) => ({ label: 'L' + i, value: '1' }))).length, 20);
assert.deepStrictEqual(sanitizeCharpyOptionals('bukan array'), []);

const coupon = {
  row_no: 1, coupon_type: ['Joint Plate'], material_type_grade: 'A36', sample_marking: 'X.12.1',
  charpy_temp: '-20 deg F', charpy_wm: '3', charpy_fl2: '3', charpy_optional_label: 'WM Root', charpy_optional: '3',
  charpy_optionals: [{ label: 'HAZ Cap', value: '3' }, { label: 'HAZ Root', value: '2' }],
  test_items: [{ test_name: 'Charpy Impact Test', checked: true, qty: '14', method: 'ASTM E23 : 2024' }], other_tests: []
};

// cetak Work Order & Tinjauan Permintaan memuat semua baris
const wo = renderWorkOrderPrintHtml({ test_request: { job_number: 'DE.1' }, coupon_tests: [coupon], report_methods: {} });
['WM Root : 3', 'HAZ Cap : 3', 'HAZ Root : 2'].forEach(t => assert.ok(wo.includes(t), 'Work Order memuat ' + t));
const rq = renderPrintHtml({ job_number: 'DE.1', coupon_tests: [coupon] });
['WM Root : 3', 'HAZ Cap : 3', 'HAZ Root : 2'].forEach(t => assert.ok(rq.includes(t), 'Permintaan Uji memuat ' + t));
// baris pertama kosong tetap tercetak seperti dulu
const empty = renderWorkOrderPrintHtml({ test_request: {}, coupon_tests: [{ ...coupon, charpy_optional_label: '', charpy_optional: '', charpy_optionals: [] }], report_methods: {} });
assert.ok(empty.includes('Opsional/Lainnya : ......'), 'baris opsional kosong tetap seperti cetakan lama');

// posisi V-Notch bawaan Lembar Charpy ikut baris tambahan (3 WM + 3 FL+2 + 3 + 3 + 2 = 14)
const notch = charpyNotchPositions(coupon, 14);
assert.strictEqual(notch.length, 14);
assert.deepStrictEqual(notch.slice(6), ['WM Root', 'WM Root', 'WM Root', 'HAZ Cap', 'HAZ Cap', 'HAZ Cap', 'HAZ Root', 'HAZ Root']);
assert.deepStrictEqual(charpyNotchPositions(coupon, 9), [], 'total tidak sama dengan Qty: kosong');

console.log('charpy-optionals.test.js OK');
