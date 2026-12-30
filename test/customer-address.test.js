// Alamat di Permintaan Uji (tercetak di LHU) mengikuti Atas Nama Perusahaan (klien 2026-12-30).
const assert = require('assert');
const src = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8').replace(/\r\n/g, '\n');
const part = src.slice(src.indexOf('  function customerCompany(c)'), src.indexOf('  // Perusahaan: daftar nama perusahaan di Master Customer'));
const customerAddress = new Function(part + '; return customerAddress;')();

const list = [
  { company: 'PT A', on_behalf_owner: 'PT B', address: 'Jl. A' },     // alamat milik PT A, bukan PT B
  { company: 'PT B', on_behalf_owner: 'PT B', address: '' },
  { company: 'PT. B', on_behalf_owner: 'PT B', address: ' Jl. B ' },
  { company: '', on_behalf_owner: 'PT C', address: 'Jl. C' },         // data lama tanpa Nama Perusahaan
  { company: 'PT A', on_behalf_owner: 'PT D', address: 'Jl. A' },
  { company: 'PT E', on_behalf_owner: 'PT E', address: '-' }
];
assert.strictEqual(customerAddress(list, 'PT A'), 'Jl. A');
assert.strictEqual(customerAddress(list, 'pt b'), 'Jl. B');
assert.strictEqual(customerAddress(list, 'PT C'), 'Jl. C');
for (const x of ['PT D', 'PT E', '', null]) assert.strictEqual(customerAddress(list, x), '', String(x));
console.log('customer-address: semua tes lulus');
