// Remarks per foto Microstructure / Macro dan keterangan Foto tambahan boleh panjang (klien 2026-12-18: kalimat
// penjelasan void + "This is further supported by ..." melebihi batas lama 200/300 karakter).
const assert = require('assert');
const { sanitizeRows } = require('../lib/testReports');

const long = 'Material identification: Fusion Line (Void), Magnification 200x. The feature is not a crack, rather a void. It occurs '
  + 'because micro-gas has been traped inside before the filler metal solidifies. This is further supported by the fact of the '
  + 'feature is oval-shaped and oriented in the same direction as the base material.';
assert.ok(long.length > 300);
for (const cat of ['micro', 'macro']) {
  const rows = sanitizeRows([{ marking_specimen: 'A', remarks: long, more_photos: [{ n: 51, caption: long }] }], [], cat);
  assert.strictEqual(rows[0].remarks, long, cat + ': Remarks foto utama utuh');
  if (rows[0].more_photos) assert.strictEqual(rows[0].more_photos[0].caption, long, cat + ': keterangan Foto tambahan utuh');
}
assert.strictEqual(sanitizeRows([{ remarks: 'x'.repeat(5000) }], [], 'micro')[0].remarks.length, 1000, 'tetap dibatasi 1000 karakter');
console.log('long-remarks-limit: semua tes lulus');
