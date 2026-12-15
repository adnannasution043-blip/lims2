// Material Type/Grade panjang (4 baris) di kolom kanan kepala form: Heat No / Welding Position / Welding Process digeser
// turun tetapi tidak boleh menembus garis pemisah di bawah Welder's Name; baris kosong disisipkan di atas garis itu dan
// garis / gambar di bawahnya ikut turun (klien 2026-12-15, Tensile Reduced Section).
const assert = require('assert');
const P = require('../lib/testReportTemplatePrint');

const grade = 'API 5L Gr. X52 + 3 mm Cladding 316L TO API 5L Gr. X52 + 3 mm Cladding 625';
const render = g => P.renderTemplateBundleHtml([{ template: 'tn-red', test_request: { job_number: 'DE.1' },
  coupon: { no_wps: 'W-1', material_type_grade: g, heat_number: 'H-9', welding_position: '5G', welding_process: 'GTAW + SMAW' },
  fields: {}, rows: [{ marking_specimen: 'X-1' }] }], {});

function check(html) {
  // kelas sel yang bergaris bawah (garis pemisah kepala form)
  const bordered = new Set();
  for (const m of html.matchAll(/\.s(\d+)\{([^}]*)\}/g)) if (/border-bottom\s*:\s*(?!none)/.test(m[2])) bordered.add(m[1]);
  const rows = html.split('<tr').slice(1);
  const at = re => rows.findIndex(r => re.test(r));
  const welder = at(/Welder/), env = at(/Environment Temp/);
  const line = rows.findIndex((r, i) => i > welder && i < env && [...r.matchAll(/class="s(\d+)/g)].filter(m => bordered.has(m[1])).length >= 10);
  assert.ok(line > 0, 'baris garis pemisah ditemukan');
  const proc = at(/GTAW \+ SMAW/);
  assert.ok(proc > 0 && proc < line, `Welding Process (baris ${proc}) di atas garis (baris ${line})`);
  assert.ok(!/GTAW/.test(rows[line]), 'baris garis tidak berisi isian');
  return { rows, at, proc };
}

const { at, proc } = check(render(grade));
assert.ok(at(/Cladding 625/) < at(/>H-9</) && at(/>H-9</) < at(/>5G</) && at(/>5G</) < proc, 'urutan grade -> heat -> posisi -> proses');
// grade pendek tetap seperti biasa
check(render('A790 UNS S31803'));
console.log('header-reflow-ruled: semua tes lulus');
