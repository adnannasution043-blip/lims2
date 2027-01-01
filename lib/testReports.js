// Lembar Hasil Uji ("Testing Sheet") — dibuat dari tahap Testing, satu per coupon + Jenis
// Pengujian. Ini BUKAN Pengecekan Spesimen (yang tetap milik tahap Preparation: marking/cutting/
// machining). Sheet ini langsung berfungsi sebagai Laporan Hasil Uji: sekali diisi dan difinalisasi,
// halaman yang sama itu yang diekspor jadi PDF.
//
// category='bending' (Bend Root/Face/Side) dan 'charpy' memakai form resmi Detech (template Excel, lihat
// testReportTemplatePrint.js). Jenis Pengujian lain memakai layout umum sampai formulir resminya ada —
// sama seperti kategori 'general' di Pengecekan Spesimen.

const { testReportProblems } = require('./completeness');
const { charpyOptionals } = require('./printCommon');

const REPORT_TITLES = {
  tensile: 'TENSILE TEST',
  bending: 'BENDING TEST (TRANSVERSE WELDING)',
  charpy: 'CHARPY IMPACT TEST'
};

const BEND_TYPE_LABELS = {
  'Bend Root': 'Root Bend Test',
  'Bend Face': 'Face Bend Test',
  'Bend Side': 'Side Bend Test',
  'Bending Material': 'Bending Test',
  'Nick Break Test': 'Nick Break Test'
};

// Root Bend & Face Bend pada coupon yang sama memakai SATU Lembar Hasil Uji gabungan (permintaan klien): sheet disimpan
// dengan test_name pengujian pertama ('Bend Root'), barisnya memuat spesimen kedua pengujian, dan di form Bend Weld
// (dua kolom) Root dicetak di kolom kiri, Face di kolom kanan. Lembar terpisah dari data lama tetap terpisah.
// (Daftar yang sama dipakai lib/workOrderTasks.js untuk menautkan baris Testing ke Lembar gabungan.)
const BEND_COMBINED = ['Bend Root', 'Bend Face'];
const BEND_KIND_LABEL = { 'Bend Root': 'Root', 'Bend Face': 'Face' };

const RESULTS = ['', 'accepted', 'rejected'];
const DEFAULT_OBSERVATION_OK = 'No Open Discontinuity was Observed';

// Form resmi (template grid dari Excel Detech) per Jenis Pengujian. Satu jenis bisa punya beberapa
// varian (Weld / Material), dipilih per sheet; defaultnya ditebak dari data coupon.
// Nick Break Test sengaja belum ada di sini (punya folder form sendiri) — tetap layout lama.
const TEMPLATE_OPTIONS = {
  'Bend Root': [{ key: 'bend-sec', label: 'Weld — DE.1/TR/02/BEND.SEC' }, { key: 'bend-mat', label: 'Material — DE.1/TR/02/BENDING/MAT' }],
  'Bend Face': [{ key: 'bend-sec', label: 'Weld — DE.1/TR/02/BEND.SEC' }, { key: 'bend-mat', label: 'Material — DE.1/TR/02/BENDING/MAT' }],
  'Bend Side': [{ key: 'bend-sec', label: 'Weld — DE.1/TR/02/BEND.SEC' }, { key: 'bend-mat', label: 'Material — DE.1/TR/02/BENDING/MAT' }],
  // jenis sampel tersendiri untuk uji bending material (permintaan klien), selalu form Material
  'Bending Material': [{ key: 'bend-mat', label: 'Material — DE.1/TR/02/BENDING/MAT' }]
};
const CHARPY_TEMPLATES = [
  { key: 'charpy-weld', label: 'Weld — DE.1/TR/05/CHARPY/Weld' },
  { key: 'charpy-weld-eqt', label: 'Weld EQT (Electrode Qualification) — DE.1/TR/05/CHARPY/Weld-EQT' },
  { key: 'charpy-mat', label: 'Material — DE.1/TR/06/CHARPY/MAT' }
];
TEMPLATE_OPTIONS['Charpy Impact Test'] = CHARPY_TEMPLATES;
const TEMPLATE_OBSERVATION = { 'bend-sec': 'No Open Discontinuity was Observed', 'bend-mat': 'No Crack was Observed', flaring: 'No Crack was Observed' };

// Chemical Composition (13 form: Weld / Material x jenis logam). Satu form tiap jenis logam punya daftar
// elemen & metode uji bawaan sendiri. PMI bukan di daftar tetap Jenis Pengujian (diisi lewat "Lainnya"),
// jadi dikenali dari namanya.
const CHEM_METALS = {
  cs: 'Carbon & Low Alloy Steel', ss: 'Stainless & High Alloy Steel', ni: 'Nickel & Alloy Steel',
  cu: 'Copper & Alloy Steel', al: 'Aluminium & Alloy Steel', ti: 'Titanium & Alloy Steel', zn: 'Zinc', pmi: 'PMI'
};
const CHEM_WELD_METALS = ['cs', 'cu', 'ni', 'pmi', 'ss'];
const CHEM_TEMPLATES = [
  ...CHEM_WELD_METALS.map(m => ({ key: 'chem-weld-' + m, label: 'Weld — ' + CHEM_METALS[m] + ' (DE.1/TR/15/CHEM/Weld)' })),
  ...Object.keys(CHEM_METALS).map(m => ({ key: 'chem-mat-' + m, label: 'Material — ' + CHEM_METALS[m] + ' (DE.1/TR/15/CHEM/MAT)' }))
];
TEMPLATE_OPTIONS['Chemical Composition Test'] = CHEM_TEMPLATES;
// Fillet Weld Break: kriteria penerimaan tiap standar sudah tertulis di form; sheet hanya mengisi remarks per
// kriteria (bawaan form bila kosong) dan hasil per spesimen.
TEMPLATE_OPTIONS['Fillet Weld Break'] = [
  { key: 'fwb-aws-d11', label: 'AWS D1.1 — DE.1/TR/08/FWB' },
  { key: 'fwb-aws-d12', label: 'AWS D1.2 — DE.1/TR/08/FWB' },
  { key: 'fwb-asme-plate', label: 'ASME IX Plate to Plate — DE.1/TR/08/FWB' },
  { key: 'fwb-asme-pipe', label: 'ASME IX Plate to Pipe — DE.1/TR/08/FWB' }
];
// Tensile Test: 5 form (Full Section, Reduced Section, All Weld, Bolt, Material); tabel hasil per spesimen.
TEMPLATE_OPTIONS['Tensile Test'] = [
  { key: 'tn-red', label: 'Reduced Section (Transverse Weld) — DE.1/TR/01/TENSILE-RED.SEC' },
  { key: 'tn-full', label: 'Full Section — DE.1/TR/01/TENSILE-FULL.SEC' },
  { key: 'tn-weld', label: 'All Weld Tensile — DE.1/TR/03/TENSILE-All.Weld' },
  { key: 'tn-bolt', label: 'Bolt / Nut (Proof Load & Tensile) — DE.1/TR/02/TENSILE-Bolt' },
  { key: 'tn-mat', label: 'Material — DE.1/TR/02/TENSILE-MAT' }
];
// Through Thickness (DE.1/TR/04/TTT/MAT): satu form (Material), memakai tabel yang sama dengan Tensile.
TEMPLATE_OPTIONS['Through Thickness'] = [{ key: 'tn-ttt', label: 'Material — DE.1/TR/04/TTT/MAT' }];
// Compression Test (DE.1/TR/16/PRESS): satu form (Material), memakai tabel Tensile (kolom: diameter, area, beban maksimum, lokasi, tipe kegagalan).
TEMPLATE_OPTIONS['Compression Test'] = [{ key: 'tn-comp', label: 'Material — DE.1/TR/16/PRESS' }];
// Uji Geser Las (DE.1/TR/25/GESER-LAS): satu form; memakai tabel Tensile (diameter, area, beban, kekuatan, lokasi, tipe kegagalan).
TEMPLATE_OPTIONS['Geser Las Test'] = [{ key: 'tn-geser', label: 'Material — DE.1/TR/25/GESER-LAS' }];
// Peel Test (DE.1/TR/23/PEEL): satu form; blok per spesimen berisi tiga kriteria penerimaan (Remarks per kriteria) dan hasil — sama dengan Fillet Weld Break.
TEMPLATE_OPTIONS['Peel Test'] = [{ key: 'peel', label: 'Material / Weld — DE.1/TR/23/PEEL' }];
// Determination of the apparent grain size (DE.1/TR/22/GRAIN-SIZE): satu form; halaman utama + satu lampiran (foto + garis ukur) per field.
TEMPLATE_OPTIONS['Grain Size Test'] = [{ key: 'grain', label: 'Material — DE.1/TR/22/GRAIN-SIZE' }];
// SEM-EDX Examination: satu form; per spesimen dua halaman (foto SEM + hasil EDX berupa gambar).
TEMPLATE_OPTIONS['SEM-EDX Test'] = [{ key: 'sem', label: 'Material — SEM-EDX Examination' }];
// Salt Spray (Fog) Test (DE.1/TR/35/SALT-SPRAY): satu form; halaman utama (parameter + observasi) + satu halaman foto per spesimen.
TEMPLATE_OPTIONS['Salt Spray Test'] = [{ key: 'salt', label: 'Material — DE.1/TR/35/SALT-SPRAY' }];
// Hydrogen Induced Cracking / HIC (DE.1/TR/32/HIC/MAT): satu form; kondisi uji, tabel hasil CSR/CLR/CTR (dihitung dari W, T, a, b), lampiran log lingkungan.
TEMPLATE_OPTIONS['HIC Test'] = [{ key: 'hic', label: 'Material — DE.1/TR/32/HIC/MAT (NACE TM0284)' }];
// Stress Corrosion Cracking / SCC (DE.1/TR/33/SCC/MAT, ASTM G36): satu halaman per spesimen (foto 20X + teks bawaan form yang bisa diubah).
TEMPLATE_OPTIONS['SCC Test'] = [{ key: 'scc', label: 'Material — DE.1/TR/33/SCC/MAT (ASTM G36)' }];
// Sulfide Stress Corrosion Cracking / SSCC: dua form pada satu jenis pengujian (FPB = four-point bend, PR = proof ring); 4 halaman.
TEMPLATE_OPTIONS['SSCC Test'] = [
  { key: 'sscc-fpb', label: 'Four-Point Bend (FPB) — DE.1/TR/30/SSCC-FPB/MAT' },
  { key: 'sscc-pr', label: 'Proof Ring (PR) — DE.1/TR/31/SSCC-PR/MAT' }
];
// Flaring Test (DE.1/TR/14/FLAR): satu form (Material); tabel Specimen No / Observation / Results.
TEMPLATE_OPTIONS['Flaring Test'] = [{ key: 'flaring', label: 'Material — DE.1/TR/14/FLAR' }];
// Nick Break (DE.1/TR/07/NB, Weld): satu form; tabel per spesimen.
TEMPLATE_OPTIONS['Nick Break Test'] = [{ key: 'nickbreak', label: 'Weld — DE.1/TR/07/NB' }];
// Microstructure / Metallography: form biasa (Weld/Material; dua foto per spesimen) dan form Thickness (satu foto + tabel
// Spot No. 1-5). Satu halaman per spesimen (baris); foto spesimen ke-n memakai slot berurutan.
TEMPLATE_OPTIONS['Microstructure / Metallography'] = [
  { key: 'micro-weld', label: 'Weld — DE.1/TR/21/MICROSTRUCTURE/Weld' },
  { key: 'micro-mat', label: 'Material — DE.1/TR/21/MICROSTRUCTURE/MAT' },
  { key: 'micro-thick-weld', label: 'Weld + Thickness (µm) — DE.1/TR/21/MICROSTRUCTURE-THICKNESS/Weld' },
  { key: 'micro-thick-mat', label: 'Material + Thickness (µm) — DE.1/TR/21/MICROSTRUCTURE-THICKNESS/MAT' }
];
// Macro-Etching & Examination: Butt Weld, Fillet Weld, Material. Satu halaman per spesimen, masing-masing dengan foto makro
// (foto diunggah di sheet, slot s<n> untuk baris ke-n).
TEMPLATE_OPTIONS['Macro-etching & Examination'] = [
  { key: 'macro-butt', label: 'Butt Weld — DE.1/TR/09/MAC/Weld' },
  { key: 'macro-fillet', label: 'Fillet Weld — DE.1/TR/09/MAC/Weld' },
  { key: 'macro-mat', label: 'Material — DE.1/TR/09/MAC/MAT' }
];
// Intergranular / Pitting Corrosion: 6 form (Pitting G48 Weld/Material; Intergranular A262 Practice B Weld, C Weld, E Material;
// G28 Material). Tiap form = halaman utama + halaman foto sampel (foto diunggah di sheet) [+ halaman per periode untuk C].
// Sejak 2026-11 dipisah menjadi "Pitting Corrosion" dan "Intergranular Corrosion" (permintaan klien); nama gabungan
// lama tetap memakai keenam form untuk Permintaan Uji yang sudah ada.
const CORR_PITTING = [
  { key: 'corr-pit-weld', label: 'Pitting G48 Weld — DE.1/TR/17/PITT-CORROSION/Weld' },
  { key: 'corr-pit-mat', label: 'Pitting G48 Material — DE.1/TR/17/PITT-CORROSION/MAT' }
];
const CORR_INTERGRANULAR = [
  { key: 'corr-b-weld', label: 'Intergranular A262 Practice B Weld — DE.1/TR/18' },
  { key: 'corr-c-weld', label: 'Intergranular A262 Practice C Weld (3 periode) — DE.1/TR/19' },
  { key: 'corr-e-mat', label: 'Intergranular A262 Practice E Material — DE.1/TR/28' },
  { key: 'corr-g28', label: 'Intergranular G28 Material — DE.1/TR/29' },
  { key: 'corr-g28-weld', label: 'Intergranular G28 Weld — DE.1/TR/29' }
];
TEMPLATE_OPTIONS['Pitting Corrosion'] = CORR_PITTING;
TEMPLATE_OPTIONS['Intergranular Corrosion'] = CORR_INTERGRANULAR;
TEMPLATE_OPTIONS['Intergranular / Pitting Corrosion'] = [...CORR_PITTING, ...CORR_INTERGRANULAR];
// Hardness (Vickers): dua halaman (Sketch Hardness + hasil). Weld: 2 baris x 9 titik; Material: 5 titik + sketsa unggahan.
TEMPLATE_OPTIONS['Hardness Test'] = [
  { key: 'hard-weld', label: 'Weld — DE.1/TR/10 & 11 HARD (Line 1/2, 9 titik)' },
  { key: 'hard-mat', label: 'Material — DE.1/TR/10 & 12 HARD (5 titik)' }
];
TEMPLATE_OPTIONS['Flattening Test'] = [{ key: 'flat', label: 'Material — DE.1/TR/13/FLAT' }];
TEMPLATE_OPTIONS['Ferrite Point Count/ Ferrite Content'] = [
  { key: 'ferrite-weld', label: 'Weld — DE.1/TR/20/FRT-CONTENT/Weld (Base Metal, HAZ, Weld Metal)' },
  { key: 'ferrite-mat', label: 'Material — DE.1/TR/20/FRT-CONTENT/MAT (Base Metal)' }
];
const isPmiName = name => /\bPMI\b/i.test(String(name || ''));

// Jenis Pengujian di luar daftar tetap form Permintaan Uji diketik bebas di "Other Test", jadi namanya dikenali dari pola.
const NAME_ALIASES = [[/compression|uji tekan/i, 'Compression Test'], [/flaring|flare test/i, 'Flaring Test'], [/geser[ -]?las/i, 'Geser Las Test'], [/peel/i, 'Peel Test'], [/grain[ -]?size|apparent grain|ukuran butir/i, 'Grain Size Test'], [/edx|sem[ -]?eds/i, 'SEM-EDX Test'], [/salt[ -]?spray|salt fog|kabut garam/i, 'Salt Spray Test'], [/hydrogen induced|(^|[^a-z])hic([^a-z]|$)/i, 'HIC Test'],
  [/sulfide|sulphide|sscc/i, 'SSCC Test'],
  [/^(?!.*(sulfide|sulphide|sscc)).*(stress corrosion cracking|(^|[^a-z])scc([^a-z]|$))/i, 'SCC Test'],
  // Other Test bebas untuk jenis uji tetap (permintaan klien 2026-11: mis. Hardness kedua dengan metode lain):
  // nama yang menyebut jenisnya memakai form report jenis itu. Urutan penting (Micro Vickers = Hardness, bukan Micro).
  [/hardness|kekerasan|vickers|rockwell|brinell|(^|[^a-z])(hv|hrc|hrb|hb|hbw)([^a-z]|$)/i, 'Hardness Test'],
  [/nick[ -]?break/i, 'Nick Break Test'],
  [/fillet[ -]?weld[ -]?break|(^|[^a-z])fwb([^a-z]|$)|fracture test/i, 'Fillet Weld Break'],
  [/flatten/i, 'Flattening Test'],
  [/through[ -]?thick|z[ -]?direction/i, 'Through Thickness'],
  [/pitting/i, 'Pitting Corrosion'],
  [/intergranular|(^|[^a-z])igc([^a-z]|$)|a ?262|g ?28/i, 'Intergranular Corrosion'],
  [/ferrite|ferit/i, 'Ferrite Point Count/ Ferrite Content'],
  [/charpy|impact|(^|[^a-z])cvn([^a-z]|$)|takik/i, 'Charpy Impact Test'],
  [/macro|makro/i, 'Macro-etching & Examination'],
  [/micro|metallograph|mikro/i, 'Microstructure / Metallography'],
  [/chemical|chemistry|kimia|spectro|(^|[^a-z])oes([^a-z]|$)|komposisi/i, 'Chemical Composition Test'],
  [/root[ -]?bend|bend[ -]?root/i, 'Bend Root'],
  [/face[ -]?bend|bend[ -]?face/i, 'Bend Face'],
  [/side[ -]?bend|bend[ -]?side/i, 'Bend Side'],
  [/bend|tekuk/i, 'Bending Material'],
  [/tensile|(^|[^a-z])tarik|proof[ -]?load/i, 'Tensile Test']];
// Nama baku untuk nama yang diketik bebas (mis. "Compression test (ASTM E9)" -> "Compression Test"); dipakai juga untuk mencari kode spesimen.
function canonicalTestName(testName) {
  const alias = NAME_ALIASES.find(([re]) => re.test(String(testName || '')));
  return alias ? alias[1] : testName;
}
function templateOptions(testName) {
  if (TEMPLATE_OPTIONS[testName]) return TEMPLATE_OPTIONS[testName];
  const alias = NAME_ALIASES.find(([re]) => re.test(String(testName || '')));
  if (alias) return TEMPLATE_OPTIONS[alias[1]];
  return isPmiName(testName) ? CHEM_TEMPLATES : [];
}

function guessMetal(coupon, testName) {
  if (isPmiName(testName) || /\bPMI\b/i.test(String((coupon || {}).testing_purpose || ''))) return 'pmi';
  const g = String((coupon || {}).material_type_grade || '');
  if (/alumin|\bAl\b|\b(5083|6061|7075|1100)\b/i.test(g)) return 'al';
  if (/stainless|\bSS\b|SUS|(?:\b|TP)3(04|16)L?\b|duplex|\b2205\b|\b904L\b/i.test(g)) return 'ss';
  if (/nickel|inconel|monel|hastelloy|alloy 6[0-9]{2}|\bN0[0-9]{4}\b/i.test(g)) return 'ni';
  if (/copper|brass|bronze|cupro/i.test(g)) return 'cu';
  if (/titan|\bTi\b|grade ?[0-9]\b/i.test(g) && !/steel/i.test(g)) return 'ti';
  if (/zinc|\bZn\b/i.test(g)) return 'zn';
  return 'cs';
}

// Coupon las (punya WPS / proses las) -> form Weld; selain itu uji material.
function defaultTemplate(testName, coupon) {
  const opts = templateOptions(testName);
  if (!opts.length) return null;
  if (opts.some(o => o.key === 'nickbreak')) return 'nickbreak';
  if (opts.some(o => o.key === 'tn-ttt')) return 'tn-ttt';
  if (opts.some(o => o.key === 'tn-comp')) return 'tn-comp';
  if (opts.some(o => o.key === 'flaring')) return 'flaring';
  if (opts.some(o => o.key === 'tn-geser')) return 'tn-geser';
  if (opts.some(o => o.key === 'peel')) return 'peel';
  if (opts.some(o => o.key === 'grain')) return 'grain';
  if (opts.some(o => o.key === 'sem')) return 'sem';
  if (opts.some(o => o.key === 'salt')) return 'salt';
  if (opts.some(o => o.key === 'hic')) return 'hic';
  if (opts.some(o => o.key === 'scc')) return 'scc';
  if (opts.some(o => o.key === 'sscc-fpb')) {
    const hint = String(testName || '') + ' ' + String((coupon || {}).testing_purpose || '') + ' ' + String((coupon || {}).note || '') + ' ' + String((coupon || {}).ref_code || '');
    return /proof ring|proof load|tensile|TM0177 ?-? ?(24|method a)|(^|[^a-z])pr([^a-z]|$)/i.test(hint) ? 'sscc-pr' : 'sscc-fpb';   // bawaan FPB; bisa diganti lewat pilihan form
  }
  if (opts.some(o => o.key === 'tn-red')) {
    const text = JSON.stringify((coupon || {}).coupon_type || '') + ' ' + String((coupon || {}).ref_code || '') + ' ' + String((coupon || {}).testing_purpose || '') + ' ' + String((coupon || {}).note || '');
    const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
    if (/bolt|nut|baut|mur/i.test(text)) return 'tn-bolt';
    if (/all[ -]?weld/i.test(text)) return 'tn-weld';
    if (!weld) return 'tn-mat';
    return /full[ -]?sec/i.test(text) ? 'tn-full' : 'tn-red';
  }
  if (opts.some(o => /^micro-/.test(o.key))) {
    const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
    const thick = /thickness|ketebalan|layer|coating/i.test(String((coupon || {}).ref_code || '') + ' ' + String((coupon || {}).testing_purpose || ''));
    return 'micro-' + (thick ? 'thick-' : '') + (weld ? 'weld' : 'mat');
  }
  if (opts.some(o => /^macro-/.test(o.key))) {
    const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
    if (!weld) return 'macro-mat';
    const text = JSON.stringify((coupon || {}).coupon_type || '') + ' ' + String((coupon || {}).ref_code || '') + ' ' + String((coupon || {}).testing_purpose || '');
    return /fillet/i.test(text) ? 'macro-fillet' : 'macro-butt';
  }
  if (opts.some(o => /^corr-/.test(o.key))) {
    const ref = String((coupon || {}).ref_code || '') + ' ' + String((coupon || {}).testing_purpose || '');
    const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
    if (!opts.some(o => o.key === 'corr-b-weld')) return weld ? 'corr-pit-weld' : 'corr-pit-mat';   // Pitting Corrosion
    if (/Practice[ ]?E/i.test(ref)) return 'corr-e-mat';
    if (/Practice[ ]?C/i.test(ref)) return 'corr-c-weld';
    if (/Practice[ ]?B/i.test(ref)) return 'corr-b-weld';
    if (/G28/i.test(ref)) return weld ? 'corr-g28-weld' : 'corr-g28';
    if (!opts.some(o => o.key === 'corr-pit-mat')) return weld ? 'corr-b-weld' : 'corr-e-mat';   // Intergranular Corrosion
    return weld ? 'corr-pit-weld' : 'corr-pit-mat';
  }
  if (opts.some(o => /^hard-/.test(o.key))) {
    return coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim()) ? 'hard-weld' : 'hard-mat';
  }
  if (opts.some(o => o.key === 'flat')) return 'flat';
  if (opts.some(o => /^fwb-/.test(o.key))) {
    const ref = String((coupon || {}).ref_code || '') + ' ' + String((coupon || {}).testing_purpose || '');
    if (/D1[.]2/i.test(ref)) return 'fwb-aws-d12';
    if (/ASME|[ ]IX[ ]|section IX/i.test(ref)) return /pipe/i.test(JSON.stringify((coupon || {}).coupon_type || '')) ? 'fwb-asme-pipe' : 'fwb-asme-plate';
    return 'fwb-aws-d11';
  }
  if (opts.some(o => /^ferrite-/.test(o.key))) {
    return coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim()) ? 'ferrite-weld' : 'ferrite-mat';
  }
  if (opts.some(o => /^chem-/.test(o.key))) {
    const metal = guessMetal(coupon, testName);
    const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
    return weld && CHEM_WELD_METALS.includes(metal) ? 'chem-weld-' + metal : 'chem-mat-' + metal;
  }
  if (testName === 'Charpy Impact Test') {
    if (coupon && /electrode/i.test(String(coupon.testing_purpose || ''))) return 'charpy-weld-eqt';
    return coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim()) ? 'charpy-weld' : 'charpy-mat';
  }
  if (opts.length === 1) return opts[0].key;   // mis. Bending Material
  const weld = coupon && (String(coupon.no_wps || '').trim() || String(coupon.welding_process || '').trim());
  return weld ? 'bend-sec' : 'bend-mat';
}

// {kunci template: [label elemen,...]} untuk form Chemical, dipakai UI untuk menampilkan isian per elemen.
function chemElementsMap(testName) {
  const opts = templateOptions(testName).filter(o => /^chem-/.test(o.key));
  if (!opts.length) return null;
  const { templateElements } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = templateElements(o.key).map(e => e.label); });
  return map;
}

function tnInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^tn-/.test(o.key));
  if (!opts.length) return null;
  const { tnInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = tnInfo(o.key); });
  return map;
}

// Halaman kondisi uji + log lingkungan (HIC dan SSCC): info per template.
function hicInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => o.key === 'hic' || /^sscc-/.test(o.key));
  if (!opts.length) return null;
  const { hicInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = hicInfo(o.key); });
  return map;
}

function microInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^micro-/.test(o.key));
  if (!opts.length) return null;
  const { microInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = microInfo(o.key); });
  return map;
}

function macroInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^macro-/.test(o.key));
  if (!opts.length) return null;
  const { macroInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = macroInfo(o.key); });
  return map;
}

function corrInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^corr-/.test(o.key));
  if (!opts.length) return null;
  const { corrInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = corrInfo(o.key); });
  return map;
}

function hardInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^hard-/.test(o.key));
  if (!opts.length) return null;
  const { hardInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = hardInfo(o.key); });
  return map;
}

function fwbInfoMap(testName) {
  const opts = templateOptions(testName).filter(o => /^fwb-|^peel$/.test(o.key));
  if (!opts.length) return null;
  const { fwbInfo } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = fwbInfo(o.key).criteria.map(c => c.text); });
  return map;
}
// kalimat kriteria bawaan tiap form FWB/Peel (titik awal saat kriteria diubah di Lembar)
function fwbCriteriaMap(testName) {
  const opts = templateOptions(testName).filter(o => /^fwb-|^peel$/.test(o.key));
  if (!opts.length) return null;
  const { fwbInfo } = require('./testReportTemplatePrint');
  return Object.fromEntries(opts.map(o => [o.key, fwbInfo(o.key).criteria.map(c => ({ text: c.crit, remark: c.text }))]));
}

function ferriteLocationsMap(testName) {
  const opts = templateOptions(testName).filter(o => /^ferrite-/.test(o.key));
  if (!opts.length) return null;
  const { ferriteLocations } = require('./testReportTemplatePrint');
  const map = {};
  opts.forEach(o => { map[o.key] = ferriteLocations(o.key); });
  return map;
}

function pickTemplate(testName, value, coupon) {
  const opts = templateOptions(testName);
  if (!opts.length) return null;
  return opts.some(o => o.key === value) ? value : defaultTemplate(testName, coupon);
}

function reportTitle(category, testName) {
  if (category === 'bending') return BEND_TYPE_LABELS[testName] || REPORT_TITLES.bending;
  return REPORT_TITLES[category] || String(testName || 'PENGUJIAN').toUpperCase();
}

function str(value, max = 300) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function pick(value, allowed) {
  return allowed.includes(value) ? value : '';
}

function couponLabel(c) {
  const types = [...(c.coupon_type || [])];
  if (c.coupon_type_other) types.push(c.coupon_type_other);
  const typeText = types.length ? types.join(', ') : (c.material_type_grade || '-');
  return `Coupon #${c.row_no} — ${typeText}`;
}

// ---- Charpy: baris = {marking_specimen, notch_position, impact, lateral, remarks} ----
const CHARPY_FIELD_KEYS = ['test_temp', 'specimen_size', 'orientation'];
const CHARPY_DEFAULT_SIZE = '10 x 10 x 55';

// Posisi V-Notch tiap spesimen diambil dari jumlah per lokasi yang diisi di Permintaan Uji (WM/BM/HAZ/FL/FL+2/
// opsional), berurutan sesuai nomor spesimen. Hanya dipakai bila totalnya sama dengan Qty; kalau tidak, kosong.
function charpyNotchPositions(coupon, count) {
  if (!coupon) return [];
  const groups = [
    ['Weld Center Line', coupon.charpy_wm], ['Base Metal', coupon.charpy_bm], ['HAZ', coupon.charpy_haz],
    ['Fusion Line', coupon.charpy_fl], ['Fusion Line + 2 mm', coupon.charpy_fl2],
    ...charpyOptionals(coupon).map(o => [o.label || 'Other', o.value])
  ];
  const list = [];
  groups.forEach(([label, n]) => { for (let i = 0; i < (parseInt(n, 10) || 0); i++) list.push(label); });
  return list.length === count ? list : [];
}

function charpyDefaultRows(markings, coupon, template) {
  const notches = charpyNotchPositions(coupon, markings.length);
  const fallback = template === 'charpy-mat' ? 'Base Metal' : 'Weld Center Line';
  return markings.map((m, i) => ({ marking_specimen: m, notch_position: notches[i] || fallback, impact: '', lateral: '', remarks: '' }));
}

function charpyFieldDefaults(template, coupon) {
  return {
    test_temp: coupon && coupon.charpy_temp ? String(coupon.charpy_temp) : '',
    specimen_size: CHARPY_DEFAULT_SIZE,
    orientation: template === 'charpy-mat' ? 'Longitudinal' : 'Transversal'
  };
}

const CORR_MAX_SPECIMENS = 30;
const HARD_MAX_SPECIMENS = 30;   // Hardness: set hasil per spesimen (Qty), maks. 30
const FERRITE_MAX_LOCS = 10;   // lokasi Ferrite per Lembar (masing-masing satu halaman Lampiran #16)

// Corrosion: satu set isian per spesimen sesuai Qty; spesimen ke-2 dst. (corr.more) diberi Sample Identification
// bawaan dari penanda spesimen berikutnya
function corrWithSpecimens(corr, markings) {
  const c = { ...(corr || {}) };
  c.sample_id = c.sample_id || markings[0] || '';
  const more = Array.isArray(c.more) ? c.more.slice() : [];
  const want = Math.min(CORR_MAX_SPECIMENS, Math.max(1, markings.length)) - 1;
  while (more.length < want) more.push({});
  c.more = more.map((m, i) => ({ ...m, sample_id: (m && m.sample_id) || markings[i + 1] || '' }));
  return c;
}

// Isian teks form yang bisa diubah di semua Lembar (Type of Test, catatan metode Ferrite); kosong = teks bawaan form
const SPEC_META_MAX = 30;
function sanitizeFields(category, testName, input) {
  const out = sanitizeFieldsByKind(category, testName, input);
  const typeTest = str(input && input.type_test, 150), note = str(input && input.method_note, 800);
  delete out.type_test; delete out.method_note;
  if (typeTest) out.type_test = typeTest;
  if (note) out.method_note = note;
  // Pola Macro (tabel ukur & sketsa khusus) disalin ke Lembar Macro
  if (templateOptions(testName).some(o => /^macro-/.test(o.key))) {
    const mp = require('./macroPatterns').sanitizeMacroSnapshot(input && input.macro_pattern);
    if (mp) out.macro_pattern = mp;
  }
  // No. Laporan & Remarks per spesimen (indeks = spesimen ke-(i+1); kosong = isian umum Lembar)
  const meta = (Array.isArray(input && input.spec_meta) ? input.spec_meta : []).slice(0, SPEC_META_MAX)
    .map(m => ({ report_no: str((m || {}).report_no, 80).trim(), remarks: str((m || {}).remarks, 2000).trim() }));
  if (meta.some(m => m.report_no || m.remarks)) out.spec_meta = meta;
  return out;
}
function sanitizeFieldsByKind(category, testName, input) {
  const out = {};
  if (category === 'bending') {
    // ukuran uji Bend diketik di Lembar; namanya Thickness atau Diameter sesuai spesimen (permintaan klien)
    out.test_size = str(input && input.test_size, 40);
    out.test_size_kind = pick(input && input.test_size_kind, ['Thickness', 'Diameter']) || 'Thickness';
    return out;
  }
  if (category === 'charpy') {
    CHARPY_FIELD_KEYS.forEach(k => { if (input && input[k] !== undefined) out[k] = str(input[k], 80); });
  } else if (templateOptions(testName).some(o => o.key === 'scc')) {
    require('./testReportTemplatePrint').SCC_FIELDS.forEach(f => { out[f.key] = str(input && input[f.key], f.long ? 800 : 120); });
  } else if (templateOptions(testName).some(o => o.key === 'hic' || /^sscc-/.test(o.key))) {
    require('./testReportTemplatePrint').HIC_FIELDS.forEach(f => { out[f.key] = str(input && input[f.key], f.key === 'hic_solution' ? 500 : 120); });
    out.hic_log = (Array.isArray(input && input.hic_log) ? input.hic_log : []).slice(0, 120).map(l => ({ date: str((l || {}).date, 20), h2s: str((l || {}).h2s, 20), ph: str((l || {}).ph, 20), temp: str((l || {}).temp, 20) }));
  } else if (templateOptions(testName).some(o => o.key === 'salt')) {
    require('./testReportTemplatePrint').SALT_FIELDS.forEach(f => { out[f.key] = str(input && input[f.key], f.key === 'salt_observation' ? 500 : 120); });
  } else if (templateOptions(testName).some(o => o.key === 'grain')) {
    ['grain_g', 'grain_mm2', 'grain_dia', 'grain_area'].forEach(k => { out[k] = str(input && input[k], 40); });
  } else if (templateOptions(testName).some(o => /^tn-/.test(o.key))) {
    out.type_specimen = str(input && input.type_specimen, 60);
    out.test_speed = str(input && input.test_speed, 60);
    // ceklist Remarks otomatis (form dengan Yield & Tensile): Material Manufactured by + TS/YS Ratio
    out.tsys_mfr_on = input && input.tsys_mfr_on ? '1' : '';
    out.tsys_mfr = str(input && input.tsys_mfr, 160);
    out.tsys_ratio_on = input && input.tsys_ratio_on ? '1' : '';
  } else if (templateOptions(testName).some(o => /^corr-/.test(o.key))) {
    const c = (input && input.corr && typeof input.corr === 'object') ? input.corr : {};
    const five = arr => [0, 1, 2, 3, 4].map(i => str((Array.isArray(arr) ? arr : [])[i], 14));
    // isian per spesimen; spesimen ke-2 dst. disimpan di corr.more (jam uji, volume, density & summary ikut spesimen 1)
    const spec = x => ({
      sample_id: str(x.sample_id, 80), l: str(x.l, 12), w: str(x.w, 12), t: str(x.t, 12), area: str(x.area, 14),
      before: five(x.before), after: five(x.after),
      periods: [0, 1, 2].map(i => ({ before: five(((x.periods || [])[i] || {}).before), after: five(((x.periods || [])[i] || {}).after) })),
      observation: str(x.observation, 1500),
      obs: [0, 1].map(i => str((Array.isArray(x.obs) ? x.obs : [])[i], 1500))
    });
    out.corr = {
      hours: str(c.hours, 10), volume: str(c.volume, 10), density: str(c.density, 10), summary: str(c.summary, 1500),
      ...spec(c),
      more: (Array.isArray(c.more) ? c.more : []).slice(0, CORR_MAX_SPECIMENS - 1).map(x => spec(x && typeof x === 'object' ? x : {}))
    };
  } else if (templateOptions(testName).some(o => /^hard-/.test(o.key))) {
    out.spec = str(input && input.spec, 200);
    const lines = (input && input.hardness && Array.isArray(input.hardness.lines)) ? input.hardness.lines : [];
    // maks. 3 line x 30 titik (Pola Hardness); form bawaan memakai 2 x 9 (Weld) / 1 x 5 (Material)
    const hardLines = src => [0, 1, 2].map(i => (Array.isArray(src[i]) ? src[i] : []).slice(0, 30).map(v => str(v, 12)));   // maks. 3 line x 30 titik
    out.hardness = { lines: hardLines(lines) };
    // spesimen ke-2 dst. (Qty > 1): set hasil sendiri dengan pola/susunan yang sama
    const more = (input && input.hardness && Array.isArray(input.hardness.more)) ? input.hardness.more : [];
    if (more.length) out.hardness.more = more.slice(0, HARD_MAX_SPECIMENS - 1).map(m => ({ lines: hardLines(m && Array.isArray(m.lines) ? m.lines : []) }));
    const pattern = require('./hardnessPatterns').sanitizePatternSnapshot(input && input.pattern);
    if (pattern) out.pattern = pattern;
    const sk = input && input.sketch;
    if (typeof sk === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+\/=]+$/.test(sk) && sk.length <= 1500000) out.sketch = sk;
  } else if (templateOptions(testName).some(o => /^ferrite-/.test(o.key))) {
    out.sample_id = str(input && input.sample_id, 80);
    out.ferrite = {};
    const src = (input && input.ferrite && typeof input.ferrite === 'object') ? input.ferrite : {};
    ['Base Metal', 'HAZ', 'Weld Metal'].forEach(name => {
      const l = src[name];
      if (!l || typeof l !== 'object') return;
      out.ferrite[name] = {
        n: str(l.n, 4), pt: str(l.pt, 6),
        pi: (Array.isArray(l.pi) ? l.pi : []).slice(0, 30).map(v => str(v, 8))
      };
    });
    // Lokasi bebas (permintaan klien): ditambah satu per satu dan diberi nama sendiri (mis. Base Metal Cap / Root),
    // berurutan sesuai Lembar. Bila ada, menggantikan lokasi bawaan form (out.ferrite tetap disimpan untuk data lama).
    if (Array.isArray(input && input.ferrite_locs)) {
      out.ferrite_locs = input.ferrite_locs.slice(0, FERRITE_MAX_LOCS).filter(l => l && typeof l === 'object').map(l => ({
        name: str(l.name, 60) || 'Location', n: str(l.n, 4), pt: str(l.pt, 6),
        pi: (Array.isArray(l.pi) ? l.pi : []).slice(0, 30).map(v => str(v, 8))
      }));
    }
  } else if (templateOptions(testName).some(o => /^fwb-|^peel$/.test(o.key))) {
    // Acceptance Criteria pilihan (Master Data) / diketik di Lembar; kosong = kalimat bawaan form
    const s = require('./acceptanceCriteria').sanitizeCriteriaSnapshot(input && input.fwb_criteria);
    if (s) out.fwb_criteria = s;
  } else if (templateOptions(testName).some(o => /^chem-/.test(o.key))) {
    const src = (input && input.elements && typeof input.elements === 'object') ? input.elements : {};
    out.elements = {};
    Object.keys(src).slice(0, 80).forEach(k => { if (typeof src[k] !== 'string' && typeof src[k] !== 'number') return; const v = str(src[k], 30); if (v) out.elements[str(k, 12)] = v; });
    // unsur tambahan di luar daftar form (mis. PMI), diketik di Lembar; urutan sesuai Lembar, tanpa duplikat
    const extra = Array.isArray(input && input.extra_elements) ? input.extra_elements : [];
    out.extra_elements = [...new Set(extra.filter(x => typeof x === 'string').map(x => str(x, 12)).filter(Boolean))].slice(0, 30);
    // susunan unsur sendiri (daftar & urutan cetak); kosong = unsur form + unsur tambahan
    const order = Array.isArray(input && input.element_order) ? input.element_order : [];
    out.element_order = [...new Set(order.filter(x => typeof x === 'string').map(x => str(x, 12)).filter(Boolean))].slice(0, 40);
  }
  // Qty > 1 (Chemical / Ferrite / Grain): spesimen ke-2 dst. punya isian hasil sendiri di fields.more; spesimen ke-1
  // tetap di tempat lama sehingga Lembar lama tidak berubah
  const multi = specKindOf(testName);
  if (multi && input && Array.isArray(input.more) && input.more.length) {
    out.more = input.more.slice(0, SPEC_MAX_SPECIMENS - 1).map(m => {
      const src = m && typeof m === 'object' ? m : {};
      const one = sanitizeFields(category, testName, { ...src, more: undefined });
      const o = {};
      SPEC_KEYS[multi].forEach(k => { if (one[k] !== undefined) o[k] = one[k]; });
      // susunan unsur spesimen ini sendiri (PMI: base material berbeda); tanpa ini dipakai susunan spesimen ke-1
      if (multi === 'chem' && one.element_order.length) o.element_order = one.element_order;
      if (multi === 'grain') o.rows = sanitizeRows(src.rows, [], 'grain', grainDefaultRows());
      return o;
    });
  }
  return out;
}

// Jenis uji yang hasilnya satu set per Lembar (bukan baris per spesimen): Qty > 1 = set hasil per spesimen
const SPEC_MAX_SPECIMENS = 30;   // maks. 30 spesimen per Lembar (mis. PMI 12 titik)
const SPEC_KEYS = { chem: ['elements'], ferrite: ['sample_id', 'ferrite', 'ferrite_locs'], grain: ['grain_g', 'grain_mm2', 'grain_dia', 'grain_area'] };
function specKindOf(testName) {
  const opts = templateOptions(testName);
  if (opts.some(o => /^chem-/.test(o.key))) return 'chem';
  if (opts.some(o => /^ferrite-/.test(o.key))) return 'ferrite';
  if (opts.some(o => o.key === 'grain')) return 'grain';
  return '';
}

// Baris hasil per spesimen (Specimen No. / Observation / Result). `markings` = urutan Specimen
// Marking dari computeMarkingInfo (rumus sama dengan Preparation/Pengecekan Spesimen), sehingga
// nomor spesimen di laporan ini selalu identik dengan yang ada di sheet Pengecekan Spesimen.
function defaultRows(markings, observation = DEFAULT_OBSERVATION_OK) {
  return markings.map(m => ({ marking_specimen: m, observation, result: '' }));
}

// Jenis baris sheet: charpy / fwb punya kolom sendiri, selain itu Specimen/Observation/Result.
function rowKind(category, testName) {
  if (category === 'charpy') return 'charpy';
  if (templateOptions(testName).some(o => o.key === 'nickbreak')) return 'nb';
  if (templateOptions(testName).some(o => /^tn-/.test(o.key))) return 'tn';
  if (templateOptions(testName).some(o => o.key === 'grain')) return 'grain';
  if (templateOptions(testName).some(o => o.key === 'sem' || o.key === 'salt' || o.key === 'scc')) return 'pset';
  if (templateOptions(testName).some(o => o.key === 'hic')) return 'hic';
  if (templateOptions(testName).some(o => /^sscc-/.test(o.key))) return 'sscc';
  if (templateOptions(testName).some(o => o.key === 'flat')) return 'flat';
  if (templateOptions(testName).some(o => /^macro-/.test(o.key))) return 'macro';
  if (templateOptions(testName).some(o => /^micro-/.test(o.key))) return 'micro';
  return templateOptions(testName).some(o => /^fwb-|^peel$/.test(o.key)) ? 'fwb' : category;
}

// Baris Macro: kolom tabel + isian khusus form (kv); kosong = teks bawaan form saat cetak.
const MACRO_BASE_KEYS = ['thickness', 'width', 'mag', 'result'];
const MACRO_ALL_KV = ['weld_type', 'fusion', 'crack', 'undercut', 'porosity', 'slag', 'deposit', 'size_x', 'size_y', 'root'];
// Tensile: baris = spesimen; semua kolom yang mungkin dipakai form mana pun (form hanya mencetak kolom miliknya).
const TN_ROW_KEYS = ['kind', 'dia', 'thickness', 'width', 'area', 'load', 'strength', 'gauge', 'l1', 'elong', 'ra', 'yield', 'tensile', 'location', 'failure'];
// Bolt / Nut (tn-bolt): tiap spesimen diuji Proof Load lalu Tensile (contoh form klien: B/N-PL1, B/N-TS1, ...), jadi baris
// awalnya berpasangan; penanda Proof Load = penanda spesimen dengan kode PL.
const proofMarking = m => String(m || '').replace(/[A-Za-z]+(\d+)$/, 'PL$1');
function tnDefaultRows(markings, template) {
  const row = (m, kind) => { const o = { marking_specimen: m }; TN_ROW_KEYS.forEach(k => { o[k] = k === 'kind' ? kind : ''; }); return o; };
  return template === 'tn-bolt'
    ? markings.flatMap(m => [row(proofMarking(m), 'Proof Load'), row(m, 'Tensile')])
    : markings.map(m => row(m, 'Tensile'));
}

// Nick Break: baris = spesimen; kosong = "-" (jenis cacat bawaan: tidak ada diskontinuitas)
function nbDefaultRows(markings) {
  return markings.map(m => ({ marking_specimen: m, defect: 'No Discontinuity was Observed', depth: '', length: '', distance: '', result: '' }));
}

const MICRO_KEYS = ['t1', 't2', 't3', 't4', 't5'];
function microDefaultRows(markings) {
  return markings.slice(0, 10).map(m => ({ marking_specimen: m, t1: '', t2: '', t3: '', t4: '', t5: '', remarks: '' }));
}

function macroDefaultRows(markings) {
  return markings.map(m => ({ marking_specimen: m, thickness: '', width: '', mag: '', result: '', remarks: '' }));
}

// Grain Size: baris = field pengamatan (bukan spesimen), selalu 5 baris sesuai tabel form.
function grainDefaultRows() {
  return Array.from({ length: 5 }, () => ({ l1: '', l2: '', l3: '', len: '' }));
}

// SEM-EDX dan Salt Spray (foto per spesimen): baris = spesimen (maks. 10), minimal satu baris meski Qty kosong.
function psetDefaultRows(markings) {
  return (markings.length ? markings : ['']).slice(0, 10).map(m => ({ marking_specimen: m }));
}

// HIC: baris = spesimen (CT1..), maks. 20; minimal satu baris meski Qty kosong.
const HIC_ROW_KEYS = ['w1', 't1', 'a1', 'b1', 'w2', 't2', 'a2', 'b2', 'w3', 't3', 'a3', 'b3'];
function hicDefaultRows(markings) {
  return (markings.length ? markings : ['']).slice(0, 20).map(m => { const o = { marking_specimen: m, orient: 'Longitudinal' }; HIC_ROW_KEYS.forEach(k => { o[k] = ''; }); return o; });
}

// SSCC (FPB/PR): baris = spesimen (CT1..), maks. 10 (satu slot foto per spesimen); minimal satu baris meski Qty kosong.
function ssccDefaultRows(markings) {
  return (markings.length ? markings : ['']).slice(0, 10).map(m => { const o = { marking_specimen: m }; require('./testReportTemplatePrint').SSCC_ROW_KEYS.forEach(k => { o[k] = k === 'orient' ? 'Longitudinal' : ''; }); return o; });
}

function flatDefaultRows(markings) {
  return markings.map(m => ({ marking_specimen: m, length: '', od: '', wt: '', e: '', h: '', first: '', second: '' }));
}

function fwbDefaultRows(markings) {
  return markings.map(m => ({ marking_specimen: m, remarks: [], result: '' }));
}

// Baris awal sebuah Lembar menurut jenis barisnya; null = baris umum (Specimen/Observation/Result)
function kindDefaultRows(kind, markings, coupon, template) {
  const make = {
    charpy: () => charpyDefaultRows(markings, coupon, template), sscc: () => ssccDefaultRows(markings), hic: () => hicDefaultRows(markings),
    pset: () => psetDefaultRows(markings), grain: () => grainDefaultRows(), tn: () => tnDefaultRows(markings, template), nb: () => nbDefaultRows(markings),
    micro: () => microDefaultRows(markings), macro: () => macroDefaultRows(markings), flat: () => flatDefaultRows(markings), fwb: () => fwbDefaultRows(markings)
  }[kind];
  return make ? make() : null;
}

// Jenis baris yang satu barisnya = satu spesimen; bila Qty pengujian dinaikkan setelah Lembar dibuat, baris spesimen
// yang kurang ditambahkan otomatis saat Lembar dibuka (sebelumnya Lembar tetap berisi jumlah spesimen saat dibuat).
const ROW_PRESET_KEYS = ['orient', 'kind', 'notch_position', 'defect', 'observation'];
const isBlankRow = row => Object.entries(row || {}).every(([k, v]) => ROW_PRESET_KEYS.includes(k) || (Array.isArray(v) ? !v.some(x => String(x || '').trim()) : !String(v == null ? '' : v).trim()));
const SPECIMEN_ROW_KINDS = ['charpy', 'sscc', 'hic', 'pset', 'tn', 'nb', 'micro', 'macro', 'flat', 'fwb', 'bending'];

// Foto tambahan per spesimen (Micro, HIC, SSCC): spesimen tetap satu (Qty tidak berubah), tetapi bisa punya beberapa foto.
// Disimpan di baris spesimennya sebagai more_photos [{ n, caption }]; n = nomor slot tetap "<form>/s<n>" (51..99) supaya foto lain
// tidak bergeser saat foto ditambah/dihapus. Nomor ganda di seluruh Lembar dibuang.
function withMore(src, rows) {
  const { EXTRA_PHOTO_FROM: lo, EXTRA_PHOTO_TO: hi } = require('./testReportTemplatePrint');
  const used = new Set();
  rows.forEach((o, i) => {
    const list = [];
    ((src[i] && Array.isArray(src[i].more_photos)) ? src[i].more_photos : []).forEach(e => {
      const n = parseInt((e || {}).n, 10);
      if (!(n >= lo && n <= hi) || used.has(n)) return;
      used.add(n);
      list.push({ n, caption: str((e || {}).caption, 1000) });
    });
    if (list.length) o.more_photos = list;
  });
  return rows;
}

function sanitizeRows(input, fallbackMarkings, category, fallbackRows) {
  const arr = Array.isArray(input) ? input : null;
  if (!arr || !arr.length) return fallbackRows || defaultRows(fallbackMarkings);
  if (category === 'tn') {
    return arr.slice(0, 50).map(r => {
      const o = { marking_specimen: str((r || {}).marking_specimen, 80) };
      TN_ROW_KEYS.forEach(k => { o[k] = str((r || {})[k], k === 'location' || k === 'failure' ? 80 : 30); });
      if (o.kind !== 'Proof Load') o.kind = 'Tensile';
      return o;
    });
  }
  if (category === 'sscc') {
    return withMore(arr, arr.slice(0, 10).map(r => { const o = { marking_specimen: str((r || {}).marking_specimen, 80) }; require('./testReportTemplatePrint').SSCC_ROW_KEYS.forEach(k => { o[k] = str((r || {})[k], k === 'obs' ? 200 : 120); }); return o; }));
  }
  if (category === 'hic') {
    return withMore(arr, arr.slice(0, 20).map(r => { const o = { marking_specimen: str((r || {}).marking_specimen, 80), orient: str((r || {}).orient, 40) }; HIC_ROW_KEYS.forEach(k => { o[k] = str((r || {})[k], 120); }); return o; }));
  }
  if (category === 'pset') {
    return arr.slice(0, 10).map(r => ({ marking_specimen: str((r || {}).marking_specimen, 80) }));
  }
  if (category === 'grain') {
    return arr.slice(0, 5).map(r => ({ l1: str((r || {}).l1, 20), l2: str((r || {}).l2, 20), l3: str((r || {}).l3, 20), len: str((r || {}).len, 20) }));
  }
  if (category === 'nb') {
    return arr.slice(0, 50).map(r => ({
      marking_specimen: str((r || {}).marking_specimen, 80), defect: str((r || {}).defect, 200),
      depth: str((r || {}).depth, 30), length: str((r || {}).length, 30), distance: str((r || {}).distance, 60), result: str((r || {}).result, 30)
    }));
  }
  if (category === 'micro') {
    return withMore(arr, arr.slice(0, 10).map(r => {
      const o = { marking_specimen: str((r || {}).marking_specimen, 80) };
      MICRO_KEYS.forEach(k => { o[k] = str((r || {})[k], 20); });
      o.remarks = str((r || {}).remarks, 1000);   // Remarks halaman spesimen ini (mis. Base Metal Cap), dicetak di baris Remarks
      return o;
    }));
  }
  if (category === 'macro') {
    return arr.slice(0, 50).map(r => {   // maks. 50 spesimen (= slot foto Macro)
      const o = { marking_specimen: str((r || {}).marking_specimen, 80) };
      MACRO_BASE_KEYS.concat(MACRO_ALL_KV).forEach(k => { o[k] = str((r || {})[k], 80); });
      o.remarks = str((r || {}).remarks, 1000);   // Remarks halaman spesimen ini, dicetak di baris Remarks (seperti Microstructure)
      const lp = pick((r || {}).label_pos, ['tl', 'tc', 'tr', 'bl', 'bc', 'br', 'none']);   // posisi label marking di foto
      if (lp) o.label_pos = lp;
      // nilai ukur menurut Pola Macro (fields.macro_pattern): mvals[baris][titik]
      const mv = Array.isArray((r || {}).mvals) ? r.mvals : [];
      if (mv.length) o.mvals = mv.slice(0, 10).map(g => (Array.isArray(g) ? g : []).slice(0, 8).map(v => str(v, 30)));
      return o;
    });
  }
  if (category === 'flat') {
    return arr.slice(0, 200).map(r => ({
      marking_specimen: str((r || {}).marking_specimen, 80),
      length: str((r || {}).length, 40), od: str((r || {}).od, 40), wt: str((r || {}).wt, 40), e: str((r || {}).e, 40), h: str((r || {}).h, 40),
      first: str((r || {}).first, 300), second: str((r || {}).second, 300)
    }));
  }
  if (category === 'fwb') {
    return arr.slice(0, 200).map(r => ({
      marking_specimen: str((r || {}).marking_specimen, 80),
      remarks: (Array.isArray((r || {}).remarks) ? r.remarks : []).slice(0, 8).map(x => str(x, 300)),
      result: pick((r || {}).result, RESULTS)
    }));
  }
  if (category === 'charpy') {
    return arr.slice(0, 200).map(r => ({
      marking_specimen: str((r || {}).marking_specimen, 80),
      notch_position: str((r || {}).notch_position, 80),
      impact: str((r || {}).impact, 40),
      lateral: str((r || {}).lateral, 40),
      remarks: str((r || {}).remarks, 200)
    }));
  }
  return arr.slice(0, 200).map(r => ({
    marking_specimen: str((r || {}).marking_specimen, 80),
    observation: str((r || {}).observation, 300),
    result: pick((r || {}).result, RESULTS)
  }));
}

const REPORT_COLUMNS = `id, test_request_id, coupon_row_no, test_name, category, report_no, date_tested,
  environment_temp, test_method, reference_code, testing_purpose,
  specimen_width_code, specimen_width_actual, former_diameter_code, former_diameter_actual,
  bend_angle_code, bend_angle_actual, shoulder_distance_code, shoulder_distance_actual,
  testing_machine, welder_name, witnessed_by, test_conducted_by, remarks, rows, template, pqr_no, heat_no, fields, status, created_at, updated_at`;

function registerTestReportRoutes(app, deps) {
  const { pool, getFullWorkOrder, computeMarkingInfo, TEST_NAME_TO_CATEGORY, signatureToDataUrl, rawBody, stageBlocker, witnessDefault } = deps;

  // Pengujian yang berbagi satu Lembar dengan `testName` pada coupon itu (biasanya hanya dirinya sendiri)
  async function bendGroupFor(testRequestId, couponRowNo, testName) {
    if (!BEND_COMBINED.includes(testName)) return [testName];
    const { rows: checked } = await pool.query(
      `SELECT ti.test_name FROM test_items ti JOIN coupon_tests ct ON ct.id = ti.coupon_test_id
       WHERE ct.test_request_id = $1 AND ct.row_no = $2 AND ti.checked = TRUE AND ti.test_name = ANY($3)`,
      [testRequestId, couponRowNo, BEND_COMBINED]);
    const group = BEND_COMBINED.filter(n => checked.some(c => c.test_name === n));
    if (group.length < 2) return [testName];
    const { rows: own } = await pool.query(
      `SELECT test_name FROM test_reports WHERE test_request_id = $1 AND coupon_row_no = $2 AND test_name = ANY($3)`,
      [testRequestId, couponRowNo, group]);
    // data lama: sudah ada Lembar Face sendiri -> tetap terpisah
    if (own.some(o => o.test_name !== group[0])) return [testName];
    return group;
  }

  // Marking spesimen untuk satu Lembar; Lembar gabungan = marking semua pengujiannya berurutan
  async function markingFor(testRequestId, group, couponRowNo) {
    const infos = [];
    for (const name of group) infos.push({ test_name: name, ...(await computeMarkingInfo(testRequestId, name, couponRowNo)) });
    if (infos.length === 1) return { ...infos[0], groups: null };
    return {
      sample_marking: infos[0].sample_marking,
      code: infos.map(i => i.code).join('/'),
      qty: infos.reduce((n, i) => n + (Number(i.qty) || 0), 0),
      markings: infos.flatMap(i => i.markings || []),
      groups: infos.map(i => ({ test_name: i.test_name, kind: BEND_KIND_LABEL[i.test_name], markings: i.markings || [] }))
    };
  }

  async function reportNoOf(workOrderId, couponRowNo) {
    const { rows } = await pool.query(
      `SELECT report_no FROM work_order_sample_marks WHERE work_order_id = $1 AND coupon_row_no = $2`, [workOrderId, couponRowNo]);
    return (rows[0] && rows[0].report_no) || '';
  }

  // Witnessed By biasanya sama untuk semua Lembar satu pekerjaan (Permintaan Uji): nama saksi dari Lembar lain jadi saran,
  // dan isian terakhir jadi nilai awal Lembar baru. Tetap bisa diubah per Lembar.
  const splitWitness = v => String(v || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
  async function witnessSuggestions(row) {
    const { rows } = await pool.query(
      `SELECT witnessed_by FROM test_reports WHERE test_request_id = $1 AND id <> $2 AND COALESCE(witnessed_by, '') <> '' ORDER BY updated_at DESC`,
      [row.test_request_id, row.id]);
    const names = [];
    rows.forEach(r => splitWitness(r.witnessed_by).forEach(n => { if (!names.some(x => x.toLowerCase() === n.toLowerCase())) names.push(n); }));
    return names.slice(0, 60);
  }
  async function latestWitness(requestId, exceptId) {
    const { rows } = await pool.query(
      `SELECT witnessed_by FROM test_reports WHERE test_request_id = $1 AND id <> $2 AND COALESCE(witnessed_by, '') <> '' ORDER BY updated_at DESC LIMIT 1`,
      [requestId, exceptId]);
    return rows.length ? rows[0].witnessed_by : '';
  }

  async function fullReport(row) {
    if (!row) return null;
    const { rows: couponRows } = await pool.query(
      `SELECT row_no, coupon_type, coupon_type_other, material_type_grade, material_size, thickness,
              welding_process, welding_position, no_wps, ref_code, testing_purpose,
              charpy_temp, charpy_wm, charpy_bm, charpy_haz, charpy_fl, charpy_fl2, charpy_optional_label, charpy_optional, charpy_optionals, welder_name, heat_number, pqr_no, note
       FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2`,
      [row.test_request_id, row.coupon_row_no]
    );
    // Note coupon hanya dipakai sebagai Remarks bawaan; tidak ikut menentukan form bawaan (perilaku lama tetap)
    const { note: couponNote, ...couponRest } = couponRows[0] || {};
    const coupon = couponRows[0] ? couponRest : null;

    const { rows: reqRows } = await pool.query(
      `SELECT job_number, company, project_name, received_date, address, po_number, on_behalf_owner
       FROM test_requests WHERE id = $1`,
      [row.test_request_id]
    );
    const testRequest = reqRows[0] || null;

    const { rows: itemRows } = coupon
      ? await pool.query(
          `SELECT method FROM test_items WHERE coupon_test_id = (
             SELECT id FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2
           ) AND test_name = $3 LIMIT 1`,
          [row.test_request_id, row.coupon_row_no, row.test_name]
        )
      : { rows: [] };

    const { rows: woRows } = await pool.query(`SELECT id, testing_pic FROM work_orders WHERE test_request_id = $1`, [row.test_request_id]);
    const wo = woRows[0] || null;

    const { rows: reviewRows } = wo
      ? await pool.query(`SELECT approver_name, approver_title, approver_signature, approval_stamp, approval_stamp_image, approval_status FROM work_order_tasks WHERE work_order_id = $1 AND task_key = 'review'`, [wo.id])
      : { rows: [] };
    const review = reviewRows[0] || null;
    const couponReportNo = wo ? await reportNoOf(wo.id, row.coupon_row_no) : '';

    const group = await bendGroupFor(row.test_request_id, row.coupon_row_no, row.test_name);
    const marking = await markingFor(row.test_request_id, group, row.coupon_row_no);
    // Lembar gabungan dari Lembar Root lama: spesimen Face yang belum ada barisnya ditambahkan
    let rows = row.rows || [];
    if (marking.groups && rowKind(row.category, row.test_name) === row.category) {
      const have = new Set(rows.map(x => x.marking_specimen));
      const missing = marking.markings.filter(m => !have.has(m));
      if (missing.length) rows = rows.concat(defaultRows(missing, TEMPLATE_OBSERVATION[row.template || defaultTemplate(row.test_name, coupon)]));
    } else if (SPECIMEN_ROW_KINDS.includes(rowKind(row.category, row.test_name)) && rows.length < marking.markings.length) {
      const tpl = row.template || defaultTemplate(row.test_name, coupon);
      const kind = rowKind(row.category, row.test_name);
      const all = kindDefaultRows(kind, marking.markings, coupon, tpl) || defaultRows(marking.markings, TEMPLATE_OBSERVATION[tpl]);
      const have = new Set(rows.map(x => x.marking_specimen));
      // satu baris kosong tanpa nomor (bawaan "minimal satu baris" saat Qty masih kosong) diganti baris bernomor
      if (rows.length === 1 && isBlankRow(rows[0])) rows = [];
      const add = all.filter(x => !have.has(x.marking_specimen)).slice(0, all.length - rows.length);
      rows = rows.concat(add);
    }

    const { rows: photoRows } = await pool.query(`SELECT slot FROM test_report_photos WHERE test_report_id = $1`, [row.id]);
    const photoSlots = photoRows.map(p => p.slot);

    return {
      ...row,
      rows,
      combined_tests: group,
      bend_groups: marking.groups,
      // Welder's Name diisi di coupon Permintaan Uji; isian lama di Lembar dipakai bila coupon belum diisi
      welder_name: (coupon && String(coupon.welder_name || '').trim()) || row.welder_name || '',
      // Heat Number diisi di coupon Permintaan Uji (penerimaan sampel); isian lama di Lembar dipakai bila coupon kosong
      heat_no: (coupon && String(coupon.heat_number || '').trim()) || row.heat_no || '',
      // No. PQR diisi di coupon Permintaan Uji (di bawah No WPS); isian lama di Lembar dipakai bila coupon kosong
      pqr_no: (coupon && String(coupon.pqr_no || '').trim()) || row.pqr_no || '',
      // Remarks: isian di Lembar; bila masih kosong diambil dari Note coupon Permintaan Uji (tidak perlu diketik ulang)
      remarks: String(row.remarks || '').trim() ? row.remarks : String(couponNote || '').trim(),
      // No. Laporan otomatis per coupon (DE.1/MMYY/nnnn); isian lama dipakai bila coupon belum punya nomor
      report_no: couponReportNo || row.report_no || '',
      title: marking.groups ? 'Root & Face Bend Test' : reportTitle(row.category, row.test_name),
      template: row.template || defaultTemplate(row.test_name, coupon),
      fields: row.category === 'charpy'
        ? { ...charpyFieldDefaults(row.template || defaultTemplate(row.test_name, coupon), coupon), ...(row.fields || {}) }
        : (templateOptions(row.test_name).some(o => /^hard-/.test(o.key))
          ? { spec: (coupon || {}).material_type_grade || '', ...(row.fields || {}) }
          : templateOptions(row.test_name).some(o => /^corr-/.test(o.key))
            ? { ...(row.fields || {}), corr: corrWithSpecimens((row.fields || {}).corr, marking.markings.length ? marking.markings : [((row.rows || [])[0] || {}).marking_specimen || '']) }
            : templateOptions(row.test_name).some(o => /^ferrite-/.test(o.key))
          ? { sample_id: ((row.rows || [])[0] || {}).marking_specimen || '', ...(row.fields || {}) }
          : (row.fields || {})),
      template_locations: ferriteLocationsMap(row.test_name),
      // form yang mencetak satu halaman per spesimen: No. Laporan & Remarks bisa dibedakan per spesimen (fields.spec_meta)
      spec_pages: require('./testReportTemplatePrint').perSpecimenPages(row.template || defaultTemplate(row.test_name, coupon))
        ? marking.markings.slice(0, SPEC_META_MAX) : [],
      template_fwb: fwbInfoMap(row.test_name),
      template_fwb_crit: fwbCriteriaMap(row.test_name),
      template_hard: hardInfoMap(row.test_name),
      // teks bawaan tiap form yang bisa diubah di Lembar (isian terisi teks ini lebih dulu)
      template_defaults: Object.fromEntries(templateOptions(row.test_name).map(o => [o.key, require("./testReportTemplatePrint").formDefaults(o.key)])),
      // Hardness: satu set hasil per spesimen sesuai Qty (mis. X-HD1, X-HD2); set ke-1 = fields.hardness.lines
      hard_markings: hardInfoMap(row.test_name) ? marking.markings.slice(0, HARD_MAX_SPECIMENS) : [],
      // Chemical / Ferrite / Grain: set hasil per spesimen (fields.more) bila Qty > 1
      spec_kind: specKindOf(row.test_name),
      spec_markings: specKindOf(row.test_name) ? marking.markings.slice(0, SPEC_MAX_SPECIMENS) : [],
      witness_suggestions: await witnessSuggestions(row),
      template_corr: corrInfoMap(row.test_name),
      template_macro: macroInfoMap(row.test_name),
      template_micro: microInfoMap(row.test_name),
      template_tn: tnInfoMap(row.test_name),
      template_grain: templateOptions(row.test_name).some(o => o.key === 'grain') ? { grain: {} } : null,
      template_hic: hicInfoMap(row.test_name),
      template_pset: (() => { const o = templateOptions(row.test_name).find(x => x.key === 'sem' || x.key === 'salt' || x.key === 'scc'); return o ? require('./testReportTemplatePrint').psetInfo(o.key) : null; })(),
      photos: photoSlots,
      template_options: templateOptions(row.test_name),
      template_elements: chemElementsMap(row.test_name),
      coupon: coupon ? { ...coupon, label: couponLabel(coupon) } : null,
      test_request: testRequest,
      sample_marking: marking.sample_marking,
      qty: marking.qty,
      method: (itemRows[0] || {}).method || '',
      testing_pic: wo ? wo.testing_pic || '' : '',
      approved_signatory: review ? {
        name: review.approver_name || '', title: review.approver_title || '', status: review.approval_status || '',
        signature: signatureToDataUrl(review.approver_signature),
        stamp: review.approval_stamp ? signatureToDataUrl(review.approval_stamp_image) : null
      } : null
    };
  }

  // Buat (atau ambil, kalau sudah ada) sheet untuk satu coupon + Jenis Pengujian.
  app.post('/api/work-orders/:id/test-reports', async (req, res) => {
    try {
      const wo = await getFullWorkOrder(req.params.id);
      if (!wo) return res.status(404).json({ error: 'Not found' });
      const b = req.body || {};
      const testName = str(b.test_name, 120);
      const couponRowNo = Number(b.coupon_row_no);
      if (!testName || !couponRowNo) return res.status(400).json({ error: 'Coupon dan Jenis Pengujian wajib diisi' });

      const coupon = (wo.coupon_tests || []).find(c => c.row_no === couponRowNo);
      if (!coupon) return res.status(400).json({ error: 'Coupon tidak ditemukan pada Work Order ini' });
      const onCoupon = [...(coupon.test_items || []), ...(coupon.other_tests || [])].some(t => t.checked && t.test_name === testName);
      if (!onCoupon) return res.status(400).json({ error: 'Jenis Pengujian ini tidak dipilih pada Coupon tersebut' });

      // Root & Face Bend pada coupon yang sama: satu Lembar gabungan (disimpan atas nama pengujian pertama)
      const group = await bendGroupFor(wo.test_request_id, couponRowNo, testName);
      const sheetName = group[0];

      // Tidak melompati tahap: Lembar Hasil Uji baru bisa dibuat setelah Pengecekan Spesimen jenis pengujian ini Final
      // (sheet lama tanpa test_name pada coupon yang sama ikut dihitung). Lembar yang sudah ada tetap bisa dibuka.
      const { rows: existing } = await pool.query(
        `SELECT id FROM test_reports WHERE test_request_id = $1 AND coupon_row_no = $2 AND test_name = $3`, [wo.test_request_id, couponRowNo, sheetName]);
      if (!existing.length) {
        const blocker = stageBlocker ? await stageBlocker(wo, 'testing') : null;
        if (blocker) {
          return res.status(400).json({ error: `Tahap ${blocker.label} belum selesai. Selesaikan dulu sebelum membuat Lembar Hasil Uji.`, code: 'STAGE_ORDER' });
        }
        const { rows: insp } = await pool.query(
          `SELECT test_name, status FROM specimen_inspections WHERE test_request_id = $1 AND coupon_row_no = $2 AND (test_name = ANY($3) OR test_name = '')`,
          [wo.test_request_id, couponRowNo, group]);
        const notReady = group.filter(n => !insp.some(s => (s.test_name === n || !s.test_name) && s.status === 'final'));
        if (notReady.length) {
          const made = notReady.every(n => insp.some(s => s.test_name === n || !s.test_name));
          return res.status(400).json({
            error: (made
              ? 'Pengecekan Spesimen untuk pengujian ini belum Final. Finalisasi dulu di tahap Preparation.'
              : 'Pengecekan Spesimen untuk pengujian ini belum dibuat. Selesaikan dulu di tahap Preparation.')
              + (group.length > 1 ? ` (${notReady.join(', ')})` : ''),
            code: 'STAGE_ORDER'
          });
        }
      }

      const category = TEST_NAME_TO_CATEGORY[sheetName] || 'general';
      const marking = await markingFor(wo.test_request_id, group, couponRowNo);
      const template = defaultTemplate(sheetName, coupon);

      const { rows: [report] } = await pool.query(
        `INSERT INTO test_reports (test_request_id, coupon_row_no, test_name, category, rows, reference_code, testing_purpose, template)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (test_request_id, coupon_row_no, test_name) DO UPDATE SET test_request_id = EXCLUDED.test_request_id
         RETURNING ${REPORT_COLUMNS}`,
        [wo.test_request_id, couponRowNo, sheetName, category, JSON.stringify(kindDefaultRows(rowKind(category, sheetName), marking.markings, coupon, template) || defaultRows(marking.markings, TEMPLATE_OBSERVATION[template])), coupon.ref_code || '', coupon.testing_purpose || '', template]
      );
      // Witnessed By awal: Daftar Hadir sesi witness yang mencakup coupon ini, kalau tidak ada dari Lembar lain pekerjaan ini
      if (!report.witnessed_by) {
        const names = (witnessDefault ? await witnessDefault(wo, couponRowNo) : '') || await latestWitness(wo.test_request_id, report.id);
        if (names) {
          await pool.query('UPDATE test_reports SET witnessed_by = $1 WHERE id = $2', [names, report.id]);
          report.witnessed_by = names;
        }
      }
      res.status(201).json(await fullReport(report));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal membuat Lembar Hasil Uji' });
    }
  });

  app.get('/api/test-reports/:id', async (req, res) => {
    try {
      const { rows } = await pool.query(`SELECT ${REPORT_COLUMNS} FROM test_reports WHERE id = $1`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: 'Not found' });
      res.json(await fullReport(rows[0]));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal memuat Lembar Hasil Uji' });
    }
  });

  app.put('/api/test-reports/:id', async (req, res) => {
    try {
      const { rows: repRows } = await pool.query(`SELECT test_request_id, coupon_row_no, test_name, category FROM test_reports WHERE id = $1`, [req.params.id]);
      if (!repRows.length) return res.status(404).json({ error: 'Not found' });
      const r = repRows[0];
      const b = req.body || {};
      const marking = await markingFor(r.test_request_id, await bendGroupFor(r.test_request_id, r.coupon_row_no, r.test_name), r.coupon_row_no);
      const { rows: couponRows } = await pool.query(
        `SELECT no_wps, welding_process, testing_purpose, ref_code, coupon_type, charpy_wm, charpy_bm, charpy_haz, charpy_fl, charpy_fl2, charpy_optional_label, charpy_optional, charpy_optionals
         FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2`,
        [r.test_request_id, r.coupon_row_no]
      );

      const cleanRows = sanitizeRows(b.rows, marking.markings, rowKind(r.category, r.test_name), kindDefaultRows(rowKind(r.category, r.test_name), marking.markings, couponRows[0], pickTemplate(r.test_name, b.template, couponRows[0])));

      if (b.status === 'final') {
        const { rows: photoRows } = await pool.query(`SELECT COUNT(*) AS n FROM test_report_photos WHERE test_report_id = $1`, [req.params.id]);
        const problems = testReportProblems({
          kind: rowKind(r.category, r.test_name), template: pickTemplate(r.test_name, b.template, couponRows[0]),
          body: { ...b, rows: cleanRows, fields: sanitizeFields(r.category, r.test_name, b.fields) }, photoCount: Number(photoRows[0] && photoRows[0].n) || 0
        });
        if (problems.length) {
          return res.status(400).json({ error: 'Data belum lengkap untuk Finalisasi — ' + problems.join('; '), code: 'INCOMPLETE', problems });
        }
      }

      // No. Laporan per spesimen tidak boleh sama dengan No. Laporan (No. LHU) coupon lain
      const specNos = [...new Set(((sanitizeFields(r.category, r.test_name, b.fields).spec_meta) || []).map(m => m.report_no).filter(Boolean))];
      if (specNos.length) {
        const { rows: clash } = await pool.query(
          `SELECT wsm.report_no FROM work_order_sample_marks wsm JOIN work_orders wo ON wo.id = wsm.work_order_id
           WHERE wsm.report_no = ANY($1) AND NOT (wo.test_request_id = $2 AND wsm.coupon_row_no = $3)`,
          [specNos, r.test_request_id, r.coupon_row_no]);
        if (clash.length) return res.status(400).json({ error: `No. Laporan ${clash[0].report_no} (per spesimen) sudah dipakai coupon lain` });
      }

      // No. Laporan diketik manual dan berlaku untuk satu coupon (semua Lembar coupon itu; sekaligus No. LHU)
      const reportNo = str(b.report_no, 80).trim();
      if (b.report_no !== undefined) {
        const { rows: woRows } = await pool.query(`SELECT id FROM work_orders WHERE test_request_id = $1`, [r.test_request_id]);
        if (woRows[0]) {
          try {
            await pool.query(
              `INSERT INTO work_order_sample_marks (work_order_id, coupon_row_no, report_no) VALUES ($1, $2, $3)
               ON CONFLICT (work_order_id, coupon_row_no) DO UPDATE SET report_no = EXCLUDED.report_no`,
              [woRows[0].id, r.coupon_row_no, reportNo || null]);
          } catch (err) {
            if (String(err.code) === '23505') return res.status(400).json({ error: `No. Laporan ${reportNo} sudah dipakai coupon lain` });
            throw err;
          }
        }
      }

      const { rows: [updated] } = await pool.query(
        `UPDATE test_reports SET
           report_no=$1, date_tested=$2, environment_temp=$3, test_method=$4, reference_code=$5, testing_purpose=$6,
           specimen_width_code=$7, specimen_width_actual=$8, former_diameter_code=$9, former_diameter_actual=$10,
           bend_angle_code=$11, bend_angle_actual=$12, shoulder_distance_code=$13, shoulder_distance_actual=$14,
           testing_machine=$15, welder_name=$16, witnessed_by=$17, test_conducted_by=$18, remarks=$19,
           rows=$20, status=$21, template=$22, pqr_no=$23, heat_no=$24, fields=$25, updated_at=NOW()
         WHERE id=$26 RETURNING ${REPORT_COLUMNS}`,
        [
          str(b.report_no, 80), str(b.date_tested, 20), str(b.environment_temp, 60), str(b.test_method, 120),
          str(b.reference_code, 120), str(b.testing_purpose, 300),
          str(b.specimen_width_code, 40), str(b.specimen_width_actual, 40),
          str(b.former_diameter_code, 40), str(b.former_diameter_actual, 40),
          str(b.bend_angle_code, 40), str(b.bend_angle_actual, 40),
          str(b.shoulder_distance_code, 40), str(b.shoulder_distance_actual, 40),
          str(b.testing_machine, 200), str(b.welder_name, 200), str(b.witnessed_by, 1500), str(b.test_conducted_by, 200),
          str(b.remarks, 2000),
          JSON.stringify(cleanRows),
          b.status === 'final' ? 'final' : 'draft',
          pickTemplate(r.test_name, b.template, couponRows[0]),
          str(b.pqr_no, 120), str(b.heat_no, 120),
          JSON.stringify(sanitizeFields(r.category, r.test_name, b.fields)),
          req.params.id
        ]
      );
      // Lembar lain di pekerjaan yang sama yang Witnessed By-nya masih kosong (dan belum Final) ikut terisi
      let linked = 0;
      if (updated && updated.witnessed_by) {
        const { rowCount } = await pool.query(
          `UPDATE test_reports SET witnessed_by = $1, updated_at = NOW()
           WHERE test_request_id = $2 AND id <> $3 AND COALESCE(witnessed_by, '') = '' AND status <> 'final'`,
          [updated.witnessed_by, updated.test_request_id, updated.id]);
        linked = rowCount || 0;
      }
      res.json({ ...(await fullReport(updated)), witness_linked: linked });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal menyimpan Lembar Hasil Uji', detail: String(err.message || err) });
    }
  });

  app.delete('/api/test-reports/:id', async (req, res) => {
    try {
      const { rowCount } = await pool.query(`DELETE FROM test_reports WHERE id = $1`, [req.params.id]);
      if (!rowCount) return res.status(404).json({ error: 'Not found' });
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal menghapus Lembar Hasil Uji' });
    }
  });

  // Lampiran hasil pengukuran mesin uji (permintaan klien): file mentah dari mesin sebagai referensi, tidak dicetak.
  const MACHINE_FILE_TYPES = [
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/csv', 'text/plain', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip', 'application/x-zip-compressed'
  ];
  const MAX_MACHINE_FILE_BYTES = 8 * 1024 * 1024;   // sama dengan batas rawBody Lembar di server.js
  const MAX_MACHINE_FILES = 20;
  const FILE_COLS = 'id, test_report_id, filename, mime_type, size_bytes, created_at';
  const safeName = h => { let n = ''; try { n = decodeURIComponent(String(h || '')); } catch (e) { n = ''; } return n.replace(/[\\/\u0000-\u001f]/g, '_').trim().slice(0, 200) || 'file'; };

  app.get('/api/test-reports/:id/files', async (req, res) => {
    try {
      const { rows } = await pool.query(`SELECT ${FILE_COLS} FROM test_report_files WHERE test_report_id = $1 ORDER BY id ASC`, [req.params.id]);
      res.json({ items: rows });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal memuat lampiran' });
    }
  });

  if (rawBody) {
    app.post('/api/test-reports/:id/files', rawBody, async (req, res) => {
      try {
        const { rows: rep } = await pool.query(`SELECT id FROM test_reports WHERE id = $1`, [req.params.id]);
        if (!rep.length) return res.status(404).json({ error: 'Lembar Hasil Uji tidak ditemukan' });
        let mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        const filename = safeName(req.headers['x-filename']);
        if (mime === 'application/octet-stream' && /\.csv$/i.test(filename)) mime = 'text/csv';   // CSV sering tanpa tipe dari browser
        if (!MACHINE_FILE_TYPES.includes(mime)) return res.status(400).json({ error: 'Format file tidak didukung (PDF, gambar, CSV/TXT, Excel, ZIP)' });
        const data = req.body;
        if (!Buffer.isBuffer(data) || !data.length) return res.status(400).json({ error: 'File kosong' });
        if (data.length > MAX_MACHINE_FILE_BYTES) return res.status(413).json({ error: 'Ukuran file maksimal 8 MB' });
        const { rows: cnt } = await pool.query(`SELECT COUNT(*)::int AS n FROM test_report_files WHERE test_report_id = $1`, [req.params.id]);
        if (cnt[0].n >= MAX_MACHINE_FILES) return res.status(400).json({ error: `Maksimal ${MAX_MACHINE_FILES} lampiran per Lembar` });
        const { rows } = await pool.query(
          `INSERT INTO test_report_files (test_report_id, filename, mime_type, size_bytes, data) VALUES ($1,$2,$3,$4,$5) RETURNING ${FILE_COLS}`,
          [req.params.id, filename, mime, data.length, data]);
        res.status(201).json(rows[0]);
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Gagal mengunggah lampiran' });
      }
    });
  }

  // Impor hasil mesin uji: baca file alat (PDF / Excel / CSV) -> daftar spesimen + nilai untuk pratinjau di layar.
  // Tidak menyimpan apa pun; nilai baru masuk Lembar setelah petugas klik Terapkan lalu Simpan.
  if (rawBody) {
    app.post('/api/test-reports/:id/machine-import', rawBody, async (req, res) => {
      try {
        const { rows: rep } = await pool.query(`SELECT id, category, test_name FROM test_reports WHERE id = $1`, [req.params.id]);
        if (!rep.length) return res.status(404).json({ error: 'Lembar Hasil Uji tidak ditemukan' });
        const { category, test_name: testName } = rep[0];
        const kind = category === 'charpy' ? 'charpy' : (rowKind(category, testName) === 'tn' ? 'tn' : (specKindOf(testName) === 'chem' ? 'chem' : ''));
        if (!kind) return res.status(400).json({ error: 'Import & Ekstract dari file alat baru tersedia untuk Lembar Tensile, Impact (Charpy) dan Chemical' });
        const data = req.body;
        if (!Buffer.isBuffer(data) || !data.length) return res.status(400).json({ error: 'File kosong' });
        if (data.length > MAX_MACHINE_FILE_BYTES) return res.status(413).json({ error: 'Ukuran file maksimal 8 MB' });
        const { parseMachineFile } = require('./machineImport');
        try {
          res.json(await parseMachineFile(data, safeName(req.headers['x-filename']), kind));
        } catch (e) {
          res.status(422).json({ error: e.message || 'File tidak bisa dibaca' });
        }
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Gagal membaca file alat' });
      }
    });
  }

  app.get('/api/test-report-files/:fileId', async (req, res) => {
    try {
      const { rows } = await pool.query(`SELECT filename, mime_type, data FROM test_report_files WHERE id = $1`, [req.params.fileId]);
      if (!rows.length) return res.status(404).send('File tidak ditemukan');
      const f = rows[0];
      res.setHeader('Content-Type', f.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
      res.send(f.data);
    } catch (err) {
      console.error(err);
      res.status(500).send('Gagal memuat file');
    }
  });

  app.delete('/api/test-report-files/:fileId', async (req, res) => {
    try {
      const { rowCount } = await pool.query(`DELETE FROM test_report_files WHERE id = $1`, [req.params.fileId]);
      if (!rowCount) return res.status(404).json({ error: 'Not found' });
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal menghapus lampiran' });
    }
  });

  // Foto pada Lembar Hasil Uji: satu foto per slot ("<template>/<id>"). Gambar diperkecil di sisi klien sebelum diunggah.
  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
  const validSlot = s => /^[a-z0-9-]{3,40}[/](n[0-9]{1,2}-)?s[0-9]{1,2}$/.test(String(s || ''));   // n<k>- = spesimen ke-k (Corrosion)

  if (rawBody) {
    app.post('/api/test-reports/:id/photos', rawBody, async (req, res) => {
      try {
        const slot = String(req.query.slot || '');
        if (!validSlot(slot)) return res.status(400).json({ error: 'Slot foto tidak valid' });
        const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (!PHOTO_TYPES.includes(mime)) return res.status(400).json({ error: 'Format foto harus JPG, PNG atau WEBP' });
        const data = req.body;
        if (!Buffer.isBuffer(data) || !data.length) return res.status(400).json({ error: 'File kosong' });
        if (data.length > MAX_PHOTO_BYTES) return res.status(413).json({ error: 'Ukuran foto maksimal 6 MB' });
        const { rows: rep } = await pool.query(`SELECT id, test_name FROM test_reports WHERE id = $1`, [req.params.id]);
        if (!rep.length) return res.status(404).json({ error: 'Not found' });
        const { photoSlotIds } = require('./testReportTemplatePrint');
        const allowed = templateOptions(rep[0].test_name).some(o => photoSlotIds(o.key).includes(slot));
        if (!allowed) return res.status(400).json({ error: 'Slot foto tidak dikenal untuk jenis pengujian ini' });
        await pool.query(
          `INSERT INTO test_report_photos (test_report_id, slot, mime_type, data) VALUES ($1,$2,$3,$4)
           ON CONFLICT (test_report_id, slot) DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, created_at = NOW()`,
          [req.params.id, slot, mime, data]
        );
        res.status(201).json({ ok: true, slot });
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Gagal mengunggah foto' });
      }
    });
  }

  app.get('/api/test-reports/:id/photo', async (req, res) => {
    try {
      const slot = String(req.query.slot || '');
      if (!validSlot(slot)) return res.status(400).send('Slot tidak valid');
      const { rows } = await pool.query(`SELECT mime_type, data FROM test_report_photos WHERE test_report_id = $1 AND slot = $2`, [req.params.id, slot]);
      if (!rows.length) return res.status(404).send('Foto tidak ada');
      res.setHeader('Content-Type', rows[0].mime_type);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.send(rows[0].data);
    } catch (err) {
      console.error(err);
      res.status(500).send('Gagal memuat foto');
    }
  });

  app.delete('/api/test-reports/:id/photo', async (req, res) => {
    try {
      const slot = String(req.query.slot || '');
      if (!validSlot(slot)) return res.status(400).json({ error: 'Slot foto tidak valid' });
      await pool.query(`DELETE FROM test_report_photos WHERE test_report_id = $1 AND slot = $2`, [req.params.id, slot]);
      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal menghapus foto' });
    }
  });

  // Lembar siap cetak: data lengkap + foto disisipkan sebagai data URL agar halaman cetak berdiri sendiri
  async function printableReport(id) {
    const { rows } = await pool.query(`SELECT ${REPORT_COLUMNS} FROM test_reports WHERE id = $1`, [id]);
    if (!rows.length) return null;
    const report = await fullReport(rows[0]);
    const { rows: photoRows } = await pool.query(`SELECT slot, mime_type, data FROM test_report_photos WHERE test_report_id = $1`, [id]);
    report.photo_data = Object.fromEntries(photoRows.map(p => [p.slot, `data:${p.mime_type};base64,${Buffer.from(p.data).toString('base64')}`]));
    return report;
  }

  app.get('/test-reports/:id/print', async (req, res) => {
    try {
      const report = await printableReport(req.params.id);
      if (!report) return res.status(404).send('Lembar Hasil Uji tidak ditemukan');
      const { renderTestReportPrintHtml } = require('./testReportPrintView');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(renderTestReportPrintHtml(report));
    } catch (err) {
      console.error(err);
      res.status(500).send('Gagal membuat halaman cetak');
    }
  });

  return { fullReport, printableReport };
}

// pola nama bebas -> nama baku yang punya form report, untuk keterangan "form report" di Other Test (layar)
// Peta kategori (tensile/bending/charpy) yang juga mengenali nama Other Test bebas lewat nama bakunya
const withCanonicalCategory = base => new Proxy(base, { get: (o, k) => (typeof k === 'string' && !(k in o) ? o[canonicalTestName(k)] : o[k]) });
const formAliases = () => NAME_ALIASES.map(([re, name]) => [re.source, re.flags, name]);

module.exports = { registerTestReportRoutes, charpyNotchPositions, sanitizeRows, sanitizeFields, canonicalTestName, formAliases, withCanonicalCategory, BEND_COMBINED, reportTitle, BEND_TYPE_LABELS, TEMPLATE_OBSERVATION, defaultTemplate, pickTemplate, templateOptions };
