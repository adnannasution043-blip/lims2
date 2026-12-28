const express = require('express');
const path = require('path');
const { pool, initSchema } = require('./db/init');
const { TEST_TYPES, LEGACY_TEST_TYPES, fixedTestNames, normalizeOtherTests, otherTestProblem } = require('./db/testTypes');
const { renderPrintHtml } = require('./lib/printView');
const { renderWorkOrderPrintHtml } = require('./lib/workOrderPrintView');
const { renderSpecimenPrintHtml } = require('./lib/specimenPrintView');
const { PROCESS_STEPS } = require('./db/workOrderSteps');
const { registerWorkOrderTaskRoutes } = require('./lib/workOrderTasks');
const { registerTestReportRoutes, canonicalTestName, formAliases, templateOptions, withCanonicalCategory } = require('./lib/testReports');
const { registerEquipmentRoutes } = require('./lib/equipment');
const { registerHardnessPatternRoutes } = require('./lib/hardnessPatterns');
const { registerMacroPatternRoutes } = require('./lib/macroPatterns');
const { registerCouponLabelRoutes } = require('./lib/couponLabels');
const { registerAcceptanceCriteriaRoutes } = require('./lib/acceptanceCriteria');
const { registerWitnessRoutes } = require('./lib/witness');
const { registerBackupRoutes } = require('./lib/backup');
const { registerDocumentBackupRoutes } = require('./lib/documentBackup');
const { registerLhuReportRoutes } = require('./lib/lhuReports');
const { registerUserRoutes } = require('./lib/users');
const { createAuth, ensureAdmin } = require('./lib/auth');
const { nextNumber, ensureUniqueNumbers, isUniqueViolation, couponChangePlan, lockGuard, yearWIB } = require('./lib/integrity');
const { auditTrail, registerAuditRoutes } = require('./lib/audit');
const { registerDashboardRoutes } = require('./lib/dashboard');
const { specimenSheetProblems } = require('./lib/completeness');
const { sanitizeCharpyOptionals } = require('./lib/printCommon');
const { registerIntegrationRoutes, registerBillingRoutes } = require('./lib/integration');

const app = express();
// Route peka huruf besar-kecil: tanpa ini Express 4 menerima "/API/..." sebagai "/api/..." sementara middleware
// login memeriksa awalan "/api/" (lihat juga lib/auth.js yang menormalkan path). Harus diset sebelum app.use pertama.
app.set('case sensitive routing', true);
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// Halaman tanpa <link rel=icon> (cetak LHU, verifikasi QR) meminta /favicon.ico: kirim ikon PNG yang sama
app.get('/favicon.ico', (req, res) => res.type('png').sendFile(path.join(__dirname, 'public', 'favicon.png'), { maxAge: '7d' }));

// API integrasi dengan aplikasi Administrasi & Keuangan: memakai token bersama (INTEGRATION_TOKEN), bukan sesi login,
// jadi dipasang sebelum middleware login (lihat lib/integration.js).
const integrationApi = registerIntegrationRoutes(app, { pool });

// Login & role: semua /api/* (kecuali /api/auth/*) dan halaman cetak wajib login saat penerapan aktif (lihat lib/auth.js).
const auth = createAuth(pool);
app.use(auth.middleware());
// Jejak aktivitas: semua perubahan data (termasuk login & yang ditolak kunci) dicatat setelah selesai (lib/audit.js).
app.use(auditTrail(pool));
auth.registerRoutes(app, { rawBody: express.raw({ type: () => true, limit: '2mb' }) });
registerAuditRoutes(app, { pool });
// Setelah LHU terbit, Permintaan Uji / Work Order / hasil uji / pengecekan spesimen terkunci (lihat lib/integrity.js).
app.use(lockGuard(pool));
// Status tagihan Job dari aplikasi Administrasi (ditampilkan di halaman LHU sebelum report asli dikirim).
registerBillingRoutes(app, { api: integrationApi });

// ---------- helpers ----------

async function generateJobNumber() {
  // e.g. DE.1.26.0001  (DE.1.yy.seq) — seq resets to 0001 each new year
  const y = yearWIB();   // tahun menurut WIB (server berjalan di UTC)
  const prefix = `DE.1.${y}.`;
  // nomor tertinggi + 1 (bukan jumlah data + 1, yang memberi nomor ganda setelah ada yang dihapus)
  return nextNumber(pool, 'test_requests', 'job_number', prefix, 4);
}

function signatureToBuffer(dataUrl) {
  if (!dataUrl) return null;
  const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  return match ? Buffer.from(match[1], 'base64') : null;
}

// undefined (field tidak dikirim) -> null supaya COALESCE mempertahankan nilai lama.
function optionalText(value) {
  return value === undefined || value === null ? null : String(value);
}

function signatureToDataUrl(buf) {
  return buf ? `data:image/png;base64,${buf.toString('base64')}` : null;
}

function attachSignatureUrls(row, fields) {
  if (!row) return row;
  for (const field of fields) row[field] = signatureToDataUrl(row[field]);
  return row;
}

const REQUEST_SIGNATURE_FIELDS = ['customer_signature', 'received_by_signature'];
const WORK_ORDER_SIGNATURE_FIELDS = ['prepared_by_signature', 'checked_by_signature', 'approved_by_signature'];

async function serializeCouponRows(testRequestId) {
  const { rows: coupons } = await pool.query(
    `SELECT * FROM coupon_tests WHERE test_request_id = $1 ORDER BY row_no ASC`,
    [testRequestId]
  );

  const result = [];
  for (const c of coupons) {
    const { rows: items } = await pool.query(
      `SELECT * FROM test_items WHERE coupon_test_id = $1 ORDER BY id ASC`,
      [c.id]
    );
    const fixed = new Set([...TEST_TYPES, ...LEGACY_TEST_TYPES]);
    const byName = {};
    items.forEach(i => { if (fixed.has(i.test_name) && !byName[i.test_name]) byName[i.test_name] = { ...i, checked: !!i.checked }; });
    result.push({
      ...c,
      coupon_type: c.coupon_type || [], // jsonb column, pg parses it already
      // jenis pengujian yang ditambahkan ke daftar setelah coupon dibuat tampil belum dicentang
      test_items: fixedTestNames(Object.values(byName)).map(name => byName[name] || { test_name: name, checked: false, qty: '', method: '' }),
      // "Other Test" rows are free-typed names that don't match the fixed TEST_TYPES list.
      other_tests: items.filter(i => !fixed.has(i.test_name)).map(i => ({ ...i, checked: !!i.checked }))
    });
  }
  return result;
}

async function getFullRequest(id) {
  const { rows } = await pool.query(
    `SELECT tr.*, wo.id AS work_order_id
     FROM test_requests tr
     LEFT JOIN work_orders wo ON wo.test_request_id = tr.id
     WHERE tr.id = $1`,
    [id]
  );
  const req = rows[0];
  if (!req) return null;
  attachSignatureUrls(req, REQUEST_SIGNATURE_FIELDS);
  req.coupon_tests = await serializeCouponRows(id);
  return req;
}

async function getFullWorkOrder(id) {
  const { rows } = await pool.query(`SELECT * FROM work_orders WHERE id = $1`, [id]);
  const wo = rows[0];
  if (!wo) return null;
  attachSignatureUrls(wo, WORK_ORDER_SIGNATURE_FIELDS);

  const { rows: reqRows } = await pool.query(`SELECT * FROM test_requests WHERE id = $1`, [wo.test_request_id]);
  wo.test_request = attachSignatureUrls(reqRows[0] || null, REQUEST_SIGNATURE_FIELDS);
  // Tanggal testing tidak diisi di Work Order: ikut tanggal "Pelaksanaan pengujian" di Permintaan Uji
  // (kolom work_orders.testing_date hanya cadangan untuk data lama).
  wo.testing_date = (wo.test_request && wo.test_request.witness_date) || wo.testing_date || '';

  const couponRows = await serializeCouponRows(wo.test_request_id);
  const { rows: marks } = await pool.query(
    `SELECT coupon_row_no, sample_marking, report_no FROM work_order_sample_marks WHERE work_order_id = $1`,
    [id]
  );
  const markByRow = {};
  const reportByRow = {};
  marks.forEach(m => { markByRow[m.coupon_row_no] = m.sample_marking; reportByRow[m.coupon_row_no] = m.report_no; });

  const missingRowNos = couponRows.map(c => c.row_no).filter(rowNo => !markByRow[rowNo]);
  if (missingRowNos.length) {
    const assigned = await autoAssignSampleMarks(id, wo.test_request, missingRowNos);
    Object.assign(markByRow, assigned);
  }
  // No. Laporan per coupon diketik manual di Lembar Hasil Uji (permintaan klien, 2026-11); tidak lagi dibuat otomatis

  wo.coupon_tests = couponRows.map(c => ({ ...c, sample_marking: markByRow[c.row_no] || '', report_no: reportByRow[c.row_no] || '' }));

  return wo;
}

const SPECIMEN_SIGNATURE_FIELDS = ['inspected_by_signature', 'approved_by_signature'];

// Which Jenis Pengujian (from the fixed TEST_TYPES list) has one of the paper-form
// layouts (Tensile / Bending / Charpy). Nick Break Test is grouped under "bending"
// because it uses the same Type/Location/Accepted-Rejected layout as Bend Root/
// Face/Side. Every OTHER Jenis Pengujian (Hardness, Macro, Microstructure, PMI, free
// "other tests", ...) has no official paper form yet and uses the generic layout
// (category 'general') so that every coupon can still get a Pengecekan Spesimen.
const CATEGORY_TEST_NAMES = {
  tensile: ['Tensile Test'],
  bending: ['Bend Root', 'Bend Face', 'Bend Side', 'Bending Material', 'Nick Break Test'],
  charpy: ['Charpy Impact Test']
};

const CATEGORY_BY_NAME = {};
Object.entries(CATEGORY_TEST_NAMES).forEach(([cat, names]) => {
  names.forEach(name => { CATEGORY_BY_NAME[name] = cat; });
});
// Nama "Other Test" bebas (mis. "Impact Test", "Tensile All Weld") memakai kategori nama bakunya, jadi Pengecekan
// Spesimen & Lembar Hasil Uji-nya sama dengan jenis tetapnya.
const TEST_NAME_TO_CATEGORY = withCanonicalCategory(CATEGORY_BY_NAME);

// Kategori form Pengecekan Spesimen untuk satu Jenis Pengujian. Hampir sama dengan TEST_NAME_TO_CATEGORY
// (yang juga dipakai Lembar Hasil Uji & antrian, jadi tidak diubah), kecuali dua form resmi sendiri:
// Nick Break (DPI-LP-FR-26-5, kolom Notch Depth — bukan layout Bending) dan HIC/SSCC/SCC (DPI-LP-FR-26-6;
// belum ada di daftar tetap Jenis Pengujian, jadi dikenali dari namanya).
const NO_SHAPE_CATEGORIES = ['charpy', 'nickbreak', 'hic', 'general'];
function specimenCategoryOf(testName) {
  const name = String(testName || '');
  if (name === 'Nick Break Test' || canonicalTestName(name) === 'Nick Break Test') return 'nickbreak';
  if (TEST_NAME_TO_CATEGORY[name]) return TEST_NAME_TO_CATEGORY[name];
  if (/\b(HIC|SSCC|SCC)\b/i.test(name)) return 'hic';
  return 'general';
}

// Returns the bare Sample Marking (e.g. "ADK.9.1", same value shown on the
// Work Order) for the sheet's linked coupon row, plus — when testName is
// given — the Jenis Pengujian's code, its checked Qty, and the full list of
// per-specimen Marking Specimen values ("{Sample Marking}-{code}1",
// "...{code}2", ... up to Qty), one per physical specimen in that row's Qty.
// Falls back to the first coupon row when no coupon_row_no is set (older
// sheets created before this field existed).
async function computeMarkingInfo(testRequestId, testName, couponRowNo) {
  const empty = { sample_marking: '', code: '', qty: 0, markings: [] };

  const { rows: couponRows } = await pool.query(
    couponRowNo
      ? `SELECT id, row_no FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2`
      : `SELECT id, row_no FROM coupon_tests WHERE test_request_id = $1 ORDER BY row_no ASC LIMIT 1`,
    couponRowNo ? [testRequestId, couponRowNo] : [testRequestId]
  );
  const coupon = couponRows[0];
  if (!coupon) return empty;

  const { rows: woRows } = await pool.query(`SELECT id FROM work_orders WHERE test_request_id = $1`, [testRequestId]);
  if (!woRows.length) return empty;
  const wo = await getFullWorkOrder(woRows[0].id);
  const couponInWo = (wo.coupon_tests || []).find(c => c.row_no === coupon.row_no);
  const sampleMarking = (couponInWo || {}).sample_marking || '';
  if (!sampleMarking) return empty;
  if (!testName) return { sample_marking: sampleMarking, code: '', qty: 0, markings: [] };

  const { rows: items } = await pool.query(
    `SELECT qty FROM test_items WHERE coupon_test_id = $1 AND test_name = $2 AND checked = TRUE LIMIT 1`,
    [coupon.id, testName]
  );
  const qty = items[0] ? (parseInt(items[0].qty, 10) || 0) : 0;

  const { rows: codeRows } = await pool.query(`SELECT code FROM test_type_codes WHERE test_name = $1`, [testName]);
  let code = (codeRows[0] || {}).code || '';
  if (!code && canonicalTestName(testName) !== testName) {   // nama bebas dari "Other Test": pakai kode nama bakunya
    const { rows: canonRows } = await pool.query(`SELECT code FROM test_type_codes WHERE test_name = $1`, [canonicalTestName(testName)]);
    code = (canonRows[0] || {}).code || '';
  }

  const markings = [];
  for (let i = 1; i <= qty; i++) markings.push(`${sampleMarking}-${code}${i}`);

  return { sample_marking: sampleMarking, code, qty, markings };
}

async function getFullSpecimenInspection(id) {
  const { rows } = await pool.query(`SELECT * FROM specimen_inspections WHERE id = $1`, [id]);
  const insp = rows[0];
  if (!insp) return null;
  attachSignatureUrls(insp, SPECIMEN_SIGNATURE_FIELDS);

  const { rows: reqRows } = await pool.query(`SELECT * FROM test_requests WHERE id = $1`, [insp.test_request_id]);
  insp.test_request = reqRows[0] || null;

  const { rows: specimenRows } = await pool.query(
    `SELECT * FROM specimen_rows WHERE specimen_inspection_id = $1 ORDER BY row_no ASC`,
    [id]
  );
  insp.rows = specimenRows.map(r => ({ ...r, measurements: r.measurements || {} }));
  const markingInfo = await computeMarkingInfo(insp.test_request_id, insp.test_name, insp.coupon_row_no);
  insp.sample_marking = markingInfo.sample_marking;
  insp.code = markingInfo.code;
  insp.qty = markingInfo.qty;
  insp.markings = markingInfo.markings;

  // Coupon summary for on-screen traceability only — never printed on the PDF,
  // which must keep matching the official paper form.
  if (insp.coupon_row_no) {
    const { rows: couponRows } = await pool.query(
      `SELECT row_no, coupon_type, coupon_type_other, material_type_grade, ref_code
       FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2`,
      [insp.test_request_id, insp.coupon_row_no]
    );
    insp.coupon = couponRows[0] || null;
  } else {
    insp.coupon = null;
  }

  return insp;
}

async function insertCouponRows(client, testRequestId, couponRows) {
  let rowNo = 0;
  for (const row of (couponRows || [])) {
    rowNo += 1;
    const { rows: [coupon] } = await client.query(
      `INSERT INTO coupon_tests (
         test_request_id, row_no, coupon_type, coupon_type_other, material_type_grade,
         material_size, outside_diameter, thickness, heat_number, welding_process,
         welding_position, ref_code, no_wps, testing_purpose, note,
         charpy_temp, charpy_wm, charpy_bm, charpy_haz, charpy_fl, charpy_fl2,
         charpy_optional_label, charpy_optional, hardness_spot, welder_name, pqr_no, charpy_optionals
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
       RETURNING id`,
      [
        testRequestId, rowNo, JSON.stringify(row.coupon_type || []), row.coupon_type_other || '',
        row.material_type_grade || '', row.material_size || '', row.outside_diameter || '',
        row.thickness || '', row.heat_number || '', row.welding_process || '',
        row.welding_position || '', row.ref_code || '', row.no_wps || '',
        row.testing_purpose || '', row.note || '',
        row.charpy_temp || '', row.charpy_wm || '', row.charpy_bm || '', row.charpy_haz || '',
        row.charpy_fl || '', row.charpy_fl2 || '', row.charpy_optional_label || '', row.charpy_optional || '',
        row.hardness_spot || '', String(row.welder_name || '').trim().slice(0, 200), String(row.pqr_no || '').trim().slice(0, 120),
        JSON.stringify(sanitizeCharpyOptionals(row.charpy_optionals))
      ]
    );

    const itemsByName = {};
    (row.test_items || []).forEach(ti => { itemsByName[ti.test_name] = ti; });

    for (const name of fixedTestNames(row.test_items)) {
      const ti = itemsByName[name] || {};
      await client.query(
        `INSERT INTO test_items (coupon_test_id, test_name, checked, qty, method)
         VALUES ($1,$2,$3,$4,$5)`,
        [coupon.id, name, !!ti.checked, ti.qty || '', ti.method || '']
      );
    }

    for (const ot of (row.other_tests || [])) {
      const name = (ot.test_name || '').trim();
      if (!name) continue;
      await client.query(
        `INSERT INTO test_items (coupon_test_id, test_name, checked, qty, method)
         VALUES ($1,$2,$3,$4,$5)`,
        [coupon.id, name, true, ot.qty || '', ot.method || '']
      );
    }
  }
}

async function upsertMasterValues(client, table, couponRows, extract) {
  const names = [...new Set(
    (couponRows || [])
      .flatMap(row => extract(row))
      .map(name => (name || '').trim())
      .filter(Boolean)
  )];
  for (const name of names) {
    await client.query(
      `INSERT INTO ${table} (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
      [name]
    );
  }
}

async function upsertCouponMasters(client, couponRows) {
  await upsertMasterValues(client, 'welding_processes', couponRows, row => [row.welding_process]);
  await upsertMasterValues(client, 'welding_positions', couponRows, row => [row.welding_position]);
  await upsertMasterValues(client, 'ref_codes', couponRows, row => [row.ref_code]);
  await upsertMasterValues(client, 'coupon_types', couponRows, row => [row.coupon_type_other]);
  await upsertMasterValues(client, 'test_methods', couponRows, row => [
    ...(row.test_items || []).map(ti => ti.method),
    ...(row.other_tests || []).map(ot => ot.method)
  ]);
}

async function upsertCustomer(client, customerId, onBehalfOwner) {
  const custId = (customerId || '').trim();
  const owner = (onBehalfOwner || '').trim();
  if (!custId || !owner) return;
  await client.query(
    `INSERT INTO customers (customer_id, on_behalf_owner) VALUES ($1, $2)
     ON CONFLICT (customer_id, on_behalf_owner) DO NOTHING`,
    [custId, owner]
  );
}

// Sample Marking = "{customer_id}.{month}.{seq}" (e.g. "WGJ.7.1"), seq counting
// existing marks for that customer within the same "YYYY-MM" as the request's
// received_date, resetting to 1 each new month. Assigned lazily (on first view)
// for any coupon row that doesn't have one yet, in row_no order, and persisted
// so it stays stable.
async function autoAssignSampleMarks(workOrderId, testRequest, rowNos) {
  const customerId = ((testRequest || {}).customer_id || '').trim();
  const receivedDate = (testRequest || {}).received_date || '';
  const monthBucket = receivedDate.slice(0, 7);
  if (!customerId || !monthBucket) return {};
  const monthNumber = parseInt(receivedDate.slice(5, 7), 10);

  const { rows: existing } = await pool.query(
    `SELECT wsm.sample_marking
     FROM work_order_sample_marks wsm
     JOIN work_orders wo ON wo.id = wsm.work_order_id
     JOIN test_requests tr ON tr.id = wo.test_request_id
     WHERE tr.customer_id = $1 AND LEFT(tr.received_date, 7) = $2`,
    [customerId, monthBucket]
  );

  const escaped = customerId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}\\.${monthNumber}\\.(\\d+)$`);
  let next = existing.reduce((max, row) => {
    const m = pattern.exec(row.sample_marking || '');
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0) + 1;

  const assigned = {};
  for (const rowNo of [...rowNos].sort((a, b) => a - b)) {
    const marking = `${customerId}.${monthNumber}.${next}`;
    await pool.query(
      `INSERT INTO work_order_sample_marks (work_order_id, coupon_row_no, sample_marking)
       VALUES ($1, $2, $3)
       ON CONFLICT (work_order_id, coupon_row_no) DO UPDATE
         SET sample_marking = COALESCE(NULLIF(work_order_sample_marks.sample_marking, ''), EXCLUDED.sample_marking)`,
      [workOrderId, rowNo, marking]
    );
    assigned[rowNo] = marking;
    next += 1;
  }
  return assigned;
}

// ---------- API routes ----------

app.get('/api/test-types', (req, res) => {
  // formAliases: pola nama Other Test -> nama baku yang punya form report (lihat NAME_ALIASES di lib/testReports.js);
  // formNames: semua nama yang bisa dipilih untuk Other Test (jenis tetap + jenis yang hanya lewat Other Test)
  const extra = [...new Set(formAliases().map(a => a[2]))].filter(n => !TEST_TYPES.includes(n) && templateOptions(n).length);
  res.json({ testTypes: TEST_TYPES, formAliases: formAliases(), formNames: [...TEST_TYPES, ...extra, 'PMI'] });
});

app.get('/api/welding-processes', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT name FROM welding_processes ORDER BY id ASC`);
    res.json({ weldingProcesses: rows.map(r => r.name) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master welding process' });
  }
});

app.get('/api/welding-positions', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT name FROM welding_positions ORDER BY id ASC`);
    res.json({ weldingPositions: rows.map(r => r.name) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master welding position' });
  }
});

app.get('/api/ref-codes', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT name FROM ref_codes ORDER BY id ASC`);
    res.json({ refCodes: rows.map(r => r.name) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master ref code' });
  }
});

app.get('/api/coupon-types', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT name FROM coupon_types ORDER BY id ASC`);
    res.json({ couponTypes: rows.map(r => r.name) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master coupon type' });
  }
});

app.get('/api/test-methods', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT name FROM test_methods ORDER BY id ASC`);
    res.json({ testMethods: rows.map(r => r.name) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master metode tes' });
  }
});

const CUSTOMER_COLS = 'id, customer_id, on_behalf_owner, company, address, phone';
const customerFields = b => ({
  customer_id: String(b.customer_id || '').trim(),
  on_behalf_owner: String(b.on_behalf_owner || '').trim(),
  company: String(b.company || '').trim().slice(0, 300),
  address: String(b.address || '').trim().slice(0, 1000),
  phone: String(b.phone || '').trim().slice(0, 100)
});

app.get('/api/customers', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${CUSTOMER_COLS} FROM customers ORDER BY id ASC`
    );
    res.json({ customers: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master customer' });
  }
});

app.post('/api/customers', async (req, res) => {
  const f = customerFields(req.body || {});
  if (!f.customer_id || !f.on_behalf_owner) {
    return res.status(400).json({ error: 'ID Perusahaan dan Atas Nama Perusahaan tidak boleh kosong' });
  }
  try {
    // pasangan ID + Atas Nama yang sudah ada dilengkapi (nama perusahaan/alamat/telepon yang diisi menimpa yang lama)
    await pool.query(
      `INSERT INTO customers (customer_id, on_behalf_owner, company, address, phone) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (customer_id, on_behalf_owner) DO UPDATE SET
         company = COALESCE(NULLIF(EXCLUDED.company, ''), customers.company),
         address = COALESCE(NULLIF(EXCLUDED.address, ''), customers.address),
         phone = COALESCE(NULLIF(EXCLUDED.phone, ''), customers.phone)`,
      [f.customer_id, f.on_behalf_owner, f.company, f.address, f.phone]
    );
    const { rows } = await pool.query(`SELECT ${CUSTOMER_COLS} FROM customers ORDER BY id ASC`);
    res.status(201).json({ customers: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menambah customer' });
  }
});

app.put('/api/customers/:id', async (req, res) => {
  const f = customerFields(req.body || {});
  if (!f.customer_id || !f.on_behalf_owner) {
    return res.status(400).json({ error: 'ID Perusahaan dan Atas Nama Perusahaan tidak boleh kosong' });
  }
  try {
    const r = await pool.query(
      `UPDATE customers SET customer_id = $1, on_behalf_owner = $2, company = $3, address = $4, phone = $5 WHERE id = $6`,
      [f.customer_id, f.on_behalf_owner, f.company, f.address, f.phone, req.params.id]
    );
    if (!r.rowCount) return res.status(404).json({ error: 'Customer tidak ditemukan' });
    const { rows } = await pool.query(`SELECT ${CUSTOMER_COLS} FROM customers ORDER BY id ASC`);
    res.json({ customers: rows });
  } catch (err) {
    if (err && err.code === '23505') return res.status(400).json({ error: 'Pasangan ID Perusahaan + Atas Nama Perusahaan itu sudah ada di master' });
    console.error(err);
    res.status(500).json({ error: 'Gagal menyimpan customer' });
  }
});

app.delete('/api/customers/:id', async (req, res) => {
  try {
    await pool.query(`DELETE FROM customers WHERE id = $1`, [req.params.id]);
    const { rows } = await pool.query(`SELECT ${CUSTOMER_COLS} FROM customers ORDER BY id ASC`);
    res.json({ customers: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus customer' });
  }
});

// Generic CRUD for the simple "name only" master tables, used by the Master Data
// menu. :key maps to a table through this allow-list — never interpolated raw.
const SIMPLE_MASTERS = {
  'welding-processes': 'welding_processes',
  'welding-positions': 'welding_positions',
  'ref-codes': 'ref_codes',
  'coupon-types': 'coupon_types',
  'test-methods': 'test_methods',
  'wo-pics': 'wo_pics'
};

app.get('/api/master/:key', async (req, res) => {
  const table = SIMPLE_MASTERS[req.params.key];
  if (!table) return res.status(404).json({ error: 'Master data tidak dikenal' });
  try {
    const { rows } = await pool.query(`SELECT id, name FROM ${table} ORDER BY name ASC`);
    res.json({ items: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master data' });
  }
});

app.post('/api/master/:key', async (req, res) => {
  const table = SIMPLE_MASTERS[req.params.key];
  if (!table) return res.status(404).json({ error: 'Master data tidak dikenal' });
  const name = ((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nama tidak boleh kosong' });
  try {
    await pool.query(`INSERT INTO ${table} (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, [name]);
    const { rows } = await pool.query(`SELECT id, name FROM ${table} ORDER BY name ASC`);
    res.status(201).json({ items: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menambah data' });
  }
});

app.delete('/api/master/:key/:id', async (req, res) => {
  const table = SIMPLE_MASTERS[req.params.key];
  if (!table) return res.status(404).json({ error: 'Master data tidak dikenal' });
  try {
    await pool.query(`DELETE FROM ${table} WHERE id = $1`, [req.params.id]);
    const { rows } = await pool.query(`SELECT id, name FROM ${table} ORDER BY name ASC`);
    res.json({ items: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus data' });
  }
});

app.get('/api/next-job-number', async (req, res) => {
  try {
    res.json({ jobNumber: await generateJobNumber() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal membuat nomor pekerjaan' });
  }
});

app.get('/api/requests', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT tr.id, tr.job_number, tr.company, tr.project_name, tr.received_date, tr.status, tr.created_at,
              wo.id AS work_order_id
       FROM test_requests tr
       LEFT JOIN work_orders wo ON wo.test_request_id = tr.id
       ORDER BY tr.id DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

app.get('/api/requests/:id', async (req, res) => {
  try {
    const data = await getFullRequest(req.params.id);
    if (!data) return res.status(404).json({ error: 'Not found' });
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

app.post('/api/requests', async (req, res) => {
  const b = req.body || {};
  if ((b.status || 'draft') === 'final' && !b.confirmation_agreed) {
    return res.status(400).json({ error: 'Konfirmasi persetujuan permintaan harus dicentang sebelum Finalisasi' });
  }
  const otherProblem = otherTestProblem(normalizeOtherTests(b.coupon_tests));
  if (otherProblem) return res.status(400).json({ error: otherProblem });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let jobNumber = String(b.job_number || '').trim() || await generateJobNumber();
    const { rows: taken } = await client.query('SELECT 1 FROM test_requests WHERE job_number = $1', [jobNumber]);
    if (taken.length) {
      // nomor otomatis (format DE.1.yy.nnnn) yang keduluan dipakai orang lain -> ambil nomor berikutnya; nomor ketikan sendiri -> tolak
      if (!/^DE[.]1[.][0-9]{2}[.][0-9]+$/.test(jobNumber)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `No. Pekerjaan ${jobNumber} sudah dipakai` });
      }
      jobNumber = await generateJobNumber();
    }
    const { rows: [inserted] } = await client.query(
      `INSERT INTO test_requests (
         job_number, received_date, company, po_number, customer_id, on_behalf_owner,
         project_name, address, phone,
         uncertainty_clarification, capability_test_methods, contract_differences, equipment_availability,
         witness_status, witness_date, specimen_status, lhu_target_date, lhu_handling,
         customer_name, customer_date, customer_signature, received_by_name, received_by_date, received_by_signature,
         confirmation_agreed, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
       RETURNING id`,
      [
        jobNumber, b.received_date || '', b.company || '', b.po_number || '', b.customer_id || '',
        b.on_behalf_owner || '', b.project_name || '', b.address || '', b.phone || '',
        b.uncertainty_clarification || '', b.capability_test_methods || '',
        b.contract_differences || '', b.equipment_availability || '',
        b.witness_status || '', b.witness_date || '', b.specimen_status || '',
        b.lhu_target_date || '', b.lhu_handling || '',
        b.customer_name || '', b.customer_date || '', signatureToBuffer(b.customer_signature),
        b.received_by_name || '', b.received_by_date || '', signatureToBuffer(b.received_by_signature),
        !!b.confirmation_agreed, b.status || 'draft'
      ]
    );

    await insertCouponRows(client, inserted.id, b.coupon_tests);
    if ((b.status || 'draft') === 'final') {
      await upsertCouponMasters(client, b.coupon_tests);
      await upsertCustomer(client, b.customer_id, b.on_behalf_owner);
    }
    await client.query('COMMIT');

    res.status(201).json(await getFullRequest(inserted.id));
  } catch (err) {
    await client.query('ROLLBACK');
    if (isUniqueViolation(err)) return res.status(409).json({ error: 'No. Pekerjaan bentrok dengan penyimpanan lain pada saat yang sama. Silakan simpan lagi.' });
    console.error(err);
    res.status(500).json({ error: 'Gagal menyimpan data', detail: String(err.message || err) });
  } finally {
    client.release();
  }
});

app.put('/api/requests/:id', async (req, res) => {
  const id = req.params.id;
  const b = req.body || {};
  if ((b.status || 'draft') === 'final' && !b.confirmation_agreed) {
    return res.status(400).json({ error: 'Konfirmasi persetujuan permintaan harus dicentang sebelum Finalisasi' });
  }
  const otherProblem = otherTestProblem(normalizeOtherTests(b.coupon_tests));
  if (otherProblem) return res.status(400).json({ error: otherProblem });
  const client = await pool.connect();
  try {
    const { rows: existingRows } = await client.query(`SELECT id, status FROM test_requests WHERE id = $1`, [id]);
    if (!existingRows.length) return res.status(404).json({ error: 'Not found' });   // client dilepas di finally
    const jn = String(b.job_number || '').trim();
    if (jn) {
      const { rows: dup } = await client.query('SELECT 1 FROM test_requests WHERE job_number = $1 AND id <> $2', [jn, id]);
      if (dup.length) return res.status(400).json({ error: `No. Pekerjaan ${jn} sudah dipakai Permintaan Uji lain` });
    }
    const couponPlan = await couponChangePlan(client, Number(id), b.coupon_tests);
    if (couponPlan.problem) return res.status(400).json({ error: couponPlan.problem });

    await client.query('BEGIN');

    // Lembar Hasil Uji / Pengecekan Spesimen yang masih kosong milik pengujian yang centangnya dihapus atau namanya diganti:
    // ikut dihapus (sheet terbuat otomatis saat halamannya dibuka; klien 2026-12-02 tidak perlu menghapus manual dulu)
    if (couponPlan.removeReports.length) await client.query('DELETE FROM test_reports WHERE id = ANY($1::int[])', [couponPlan.removeReports]);
    if (couponPlan.removeInspections.length) await client.query('DELETE FROM specimen_inspections WHERE id = ANY($1::int[])', [couponPlan.removeInspections]);

    // If this request was already Final, snapshot its current state as history
    // before applying the amendment, so previous versions stay viewable.
    if (existingRows[0].status === 'final') {
      const snapshot = await getFullRequest(id);
      await client.query(
        `INSERT INTO test_request_history (test_request_id, snapshot) VALUES ($1, $2)`,
        [id, JSON.stringify(snapshot)]
      );
    }

    await client.query(
      `UPDATE test_requests SET
         job_number=$1, received_date=$2, company=$3, po_number=$4, customer_id=$5, on_behalf_owner=$6,
         project_name=$7, address=$8, phone=$9,
         uncertainty_clarification=$10, capability_test_methods=$11,
         contract_differences=$12, equipment_availability=$13,
         witness_status=$14, witness_date=$15, specimen_status=$16,
         lhu_target_date=$17, lhu_handling=$18,
         customer_name=$19, customer_date=$20, customer_signature=$21,
         received_by_name=$22, received_by_date=$23, received_by_signature=$24,
         confirmation_agreed=$25, status=$26, updated_at=NOW()
       WHERE id=$27`,
      [
        b.job_number || '', b.received_date || '', b.company || '', b.po_number || '', b.customer_id || '',
        b.on_behalf_owner || '', b.project_name || '', b.address || '', b.phone || '',
        b.uncertainty_clarification || '', b.capability_test_methods || '',
        b.contract_differences || '', b.equipment_availability || '',
        b.witness_status || '', b.witness_date || '', b.specimen_status || '',
        b.lhu_target_date || '', b.lhu_handling || '',
        b.customer_name || '', b.customer_date || '', signatureToBuffer(b.customer_signature),
        b.received_by_name || '', b.received_by_date || '', signatureToBuffer(b.received_by_signature),
        !!b.confirmation_agreed,
        b.status || 'draft', id
      ]
    );

    await client.query(`DELETE FROM coupon_tests WHERE test_request_id = $1`, [id]);
    await insertCouponRows(client, Number(id), b.coupon_tests);
    if ((b.status || 'draft') === 'final') {
      await upsertCouponMasters(client, b.coupon_tests);
      await upsertCustomer(client, b.customer_id, b.on_behalf_owner);
    }

    await client.query('COMMIT');
    res.json(await getFullRequest(id));
  } catch (err) {
    await client.query('ROLLBACK');
    if (isUniqueViolation(err)) return res.status(400).json({ error: 'No. Pekerjaan sudah dipakai Permintaan Uji lain' });
    console.error(err);
    res.status(500).json({ error: 'Gagal memperbarui data', detail: String(err.message || err) });
  } finally {
    client.release();
  }
});

app.get('/requests/:id/print', async (req, res) => {
  try {
    const data = await getFullRequest(req.params.id);
    if (!data) return res.status(404).send('Permintaan tidak ditemukan');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPrintHtml(data));
  } catch (err) {
    console.error(err);
    res.status(500).send('Gagal membuat halaman cetak');
  }
});

app.get('/api/requests/:id/history', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, amended_at FROM test_request_history WHERE test_request_id = $1 ORDER BY amended_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat riwayat' });
  }
});

app.get('/requests/history/:historyId/print', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT snapshot FROM test_request_history WHERE id = $1`, [req.params.historyId]);
    if (!rows.length) return res.status(404).send('Versi riwayat tidak ditemukan');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPrintHtml(rows[0].snapshot));
  } catch (err) {
    console.error(err);
    res.status(500).send('Gagal membuat halaman cetak');
  }
});

app.delete('/api/requests/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM test_requests WHERE id = $1`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus data' });
  }
});

// ---------- Work Order (DPI-LP-FR-25) ----------

app.get('/api/work-order-steps', (req, res) => {
  res.json({ steps: PROCESS_STEPS });
});

// Rute Tasks (Receiving .. Released) + status tahap tiap Work Order.
const { loadProgressRows, stageBlocker } = registerWorkOrderTaskRoutes(app, {
  pool, getFullWorkOrder, signatureToBuffer, signatureToDataUrl, TEST_NAME_TO_CATEGORY,
  // upload evidence: body mentah (gambar/PDF), tanpa library multipart
  rawBody: express.raw({ type: () => true, limit: '12mb' })
});

// Witness oleh client (Daftar Kehadiran & Berita Acara Witness), dipakai Lembar baru dan lampiran LHU.
const witness = registerWitnessRoutes(app, { pool, getFullWorkOrder });

// Lembar Hasil Uji tahap Testing (beda dari Pengecekan Spesimen milik tahap Preparation).
const { printableReport } = registerTestReportRoutes(app, {
  witnessDefault: witness.witnessDefault,
  pool, getFullWorkOrder, computeMarkingInfo, TEST_NAME_TO_CATEGORY, signatureToDataUrl, stageBlocker,
  rawBody: express.raw({ type: () => true, limit: '8mb' })
});

// Master Data > Equipment/Peralatan.
registerEquipmentRoutes(app, { pool, rawBody: express.raw({ type: () => true, limit: '12mb' }) });

// Master Data > Pola Hardness (sketsa & susunan titik uji Hardness).
registerHardnessPatternRoutes(app, { pool });
// Master Data > Pola Macro (baris ukur & sketsa report Macro-Etching).
registerMacroPatternRoutes(app, { pool });
registerAcceptanceCriteriaRoutes(app, { pool });

// Pengguna & Role (hak akses); diterapkan oleh middleware login di lib/auth.js.
registerUserRoutes(app, { pool });

// Modul Hasil & Laporan (daftar LHU + status distribusi).
// Dashboard manajemen laboratorium (ringkasan dari data yang ada)
registerDashboardRoutes(app, { pool, loadProgressRows });

registerLhuReportRoutes(app, { pool, getFullWorkOrder, printableReport, witnessAttachment: witness.witnessAttachment, rawBody: express.raw({ type: () => true, limit: '12mb' }) });

// Reset Data (halaman Pengaturan) — untuk mengosongkan data uji coba supaya bisa mulai input
// dari awal saat pengujian end-to-end. Hanya menghapus data transaksional (Permintaan Uji dan
// semua yang mengikutinya lewat FK CASCADE: coupon_tests, test_items, riwayat amandemen, Work
// Order beserta sample marking/Tasks/file evidence, Pengecekan Spesimen, dan Lembar Hasil Uji).
// Master Data (Customer, Equipment, Tipe Spesimen, Kode Jenis Pengujian, dll) sengaja TIDAK
// disentuh karena bukan data uji coba dan biasanya perlu diisi ulang manual.
// Sejak aplikasi dipakai sungguhan, Reset Data dimatikan: hanya bisa dipakai bila variabel server ALLOW_DATA_RESET=1.
app.post('/api/admin/reset-data', async (req, res) => {
  if (process.env.ALLOW_DATA_RESET !== '1') return res.status(403).json({ error: 'Reset Data dinonaktifkan karena aplikasi sudah dipakai.' });
  try {
    await pool.query('TRUNCATE TABLE test_requests RESTART IDENTITY CASCADE');
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal mereset data' });
  }
});

// Backup database (.sql) dari halaman Pengaturan, khusus Administrator.
registerBackupRoutes(app, { pool });
// Backup dokumen (.zip): dokumen cetak + semua file unggahan per pekerjaan, khusus Administrator.
registerDocumentBackupRoutes(app, { pool });

// "stage" = tahap yang sedang berjalan menurut urutan proses (Receiving -> ... -> Review & Approval).
// "status" Work Order tidak difinalisasi manual: 'complete' otomatis setelah semua tahap selesai
// (tahap terakhir, Review & Approval yang disetujui, menerbitkan LHU per coupon). Tanggal testing diambil dari Permintaan
// Uji (tanggal "Pelaksanaan pengujian").
app.get('/api/work-orders', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT wo.id, wo.test_request_id,
              COALESCE(NULLIF(tr.witness_date, ''), wo.testing_date) AS testing_date, wo.status, wo.created_at,
              tr.job_number, tr.company, tr.project_name
       FROM work_orders wo
       JOIN test_requests tr ON tr.id = wo.test_request_id
       ORDER BY wo.id DESC`
    );
    const progress = await loadProgressRows();
    const byWorkOrder = new Map(progress.map(p => [p.work_order_id, p]));
    res.json(rows.map(r => {
      const p = byWorkOrder.get(r.id);
      if (!p) return { ...r, stage: null };
      const statuses = Object.fromEntries(p.stages.map(s => [s.key, s.status]));
      return {
        ...r,
        status: p.done_count === p.total ? 'complete' : 'draft',
        machining_status: p.machining_status,
        machining_started_at: p.machining_started_at,
        machining_finished_at: p.machining_finished_at,
        stage: { ...p.current, done_count: p.done_count, total: p.total, statuses }
      };
    }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

app.get('/api/work-orders/:id', async (req, res) => {
  try {
    const data = await getFullWorkOrder(req.params.id);
    if (!data) return res.status(404).json({ error: 'Not found' });
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

app.post('/api/requests/:id/work-order', async (req, res) => {
  try {
    const { rows: reqRows } = await pool.query(`SELECT * FROM test_requests WHERE id = $1`, [req.params.id]);
    const testRequest = reqRows[0];
    if (!testRequest) return res.status(404).json({ error: 'Permintaan tidak ditemukan' });
    if (testRequest.status !== 'final') {
      return res.status(400).json({ error: 'Permintaan harus difinalisasi dulu sebelum membuat Work Order' });
    }

    const { rows: existing } = await pool.query(
      `SELECT id FROM work_orders WHERE test_request_id = $1`, [req.params.id]
    );
    if (existing.length) {
      return res.status(409).json({ error: 'Work Order untuk permintaan ini sudah ada', workOrderId: existing[0].id });
    }

    const { rows: couponRows } = await pool.query(
      `SELECT ref_code FROM coupon_tests WHERE test_request_id = $1 ORDER BY row_no ASC`,
      [req.params.id]
    );
    const ourReference = [...new Set(couponRows.map(r => (r.ref_code || '').trim()).filter(Boolean))].join(', ');

    const { rows: [wo] } = await pool.query(
      `INSERT INTO work_orders (test_request_id, our_reference) VALUES ($1, $2) RETURNING id`,
      [req.params.id, ourReference]
    );
    await witness.relinkSessions(Number(req.params.id), wo.id);   // Berita Acara dari Work Order yang pernah dihapus
    res.status(201).json(await getFullWorkOrder(wo.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal membuat Work Order' });
  }
});

app.put('/api/work-orders/:id', async (req, res) => {
  const id = req.params.id;
  const b = req.body || {};
  const client = await pool.connect();
  try {
    const { rows: existing } = await client.query(`SELECT id FROM work_orders WHERE id = $1`, [id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });   // client dilepas di finally

    await client.query('BEGIN');

    await client.query(
      `UPDATE work_orders SET
         our_reference=$1, contact_person=$2,
         receiving_pic=COALESCE($3, receiving_pic), machining_pic=COALESCE($4, machining_pic),
         inspection_pic=COALESCE($5, inspection_pic), testing_pic=COALESCE($6, testing_pic),
         reporting_pic=COALESCE($7, reporting_pic), doc_checked_pic=COALESCE($8, doc_checked_pic),
         prepared_by_name=$9, prepared_by_signature=$10,
         checked_by_name=$11, checked_by_signature=$12,
         approved_by_name=$13, approved_by_signature=$14, approval_date=$15,
         updated_at=NOW()
       WHERE id=$16`,
      [
        b.our_reference || '', b.contact_person || '',
        optionalText(b.receiving_pic), optionalText(b.machining_pic), optionalText(b.inspection_pic),
        optionalText(b.testing_pic), optionalText(b.reporting_pic), optionalText(b.doc_checked_pic),
        b.prepared_by_name || '', signatureToBuffer(b.prepared_by_signature),
        b.checked_by_name || '', signatureToBuffer(b.checked_by_signature),
        b.approved_by_name || '', signatureToBuffer(b.approved_by_signature), b.approval_date || '',
        id
      ]
    );

    for (const mark of (b.sample_marks || [])) {
      await client.query(
        `INSERT INTO work_order_sample_marks (work_order_id, coupon_row_no, sample_marking)
         VALUES ($1,$2,$3)
         ON CONFLICT (work_order_id, coupon_row_no) DO UPDATE SET sample_marking = EXCLUDED.sample_marking`,
        [id, mark.row_no, mark.sample_marking || '']
      );
    }

    await client.query('COMMIT');
    res.json(await getFullWorkOrder(id));
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Gagal memperbarui Work Order', detail: String(err.message || err) });
  } finally {
    client.release();
  }
});

app.delete('/api/work-orders/:id', async (req, res) => {
  try {
    const wo = await getFullWorkOrder(req.params.id);
    if (!wo) return res.status(404).json({ error: 'Not found' });
    // Berita Acara Witness tidak ikut terhapus: data pekerjaannya dibekukan dulu, lalu dilepas dari Work Order (FK SET NULL)
    await witness.freezeSessions(wo);
    const { rowCount } = await pool.query(`DELETE FROM work_orders WHERE id = $1`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus Work Order' });
  }
});

// Label Coupon / kertas penanda material per coupon (bisa diubah & disimpan di halaman cetaknya)
registerCouponLabelRoutes(app, { pool, getFullWorkOrder });

app.get('/work-orders/:id/print', async (req, res) => {
  try {
    const data = await getFullWorkOrder(req.params.id);
    if (!data) return res.status(404).send('Work Order tidak ditemukan');
    // Remarks = metode tes; bila Metode tes di Permintaan Uji kosong, pakai Test Method yang diisi di Lembar Hasil Uji
    const { rows: methods } = await pool.query(
      `SELECT coupon_row_no, test_name, test_method FROM test_reports WHERE test_request_id = $1 AND COALESCE(test_method, '') <> ''`,
      [data.test_request_id]);
    data.report_methods = {};
    methods.forEach(m => { data.report_methods[m.coupon_row_no + '|' + m.test_name] = m.test_method; });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderWorkOrderPrintHtml(data));
  } catch (err) {
    console.error(err);
    res.status(500).send('Gagal membuat halaman cetak');
  }
});

// ---------- Pengecekan Spesimen (DPI-LP-FR-26-1..4) ----------

const SPECIMEN_CATEGORIES = ['tensile', 'bending', 'charpy', 'nickbreak', 'hic'];

app.get('/api/test-type-codes', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT id, test_name, code FROM test_type_codes ORDER BY test_name ASC`);
    res.json({ codes: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master kode jenis pengujian' });
  }
});

app.post('/api/test-type-codes', async (req, res) => {
  const b = req.body || {};
  const testName = (b.test_name || '').trim();
  const code = (b.code || '').trim();
  if (!testName || !code) return res.status(400).json({ error: 'Jenis Pengujian dan Kode tidak boleh kosong' });
  try {
    await pool.query(
      `INSERT INTO test_type_codes (test_name, code) VALUES ($1,$2)
       ON CONFLICT (test_name) DO UPDATE SET code = EXCLUDED.code`,
      [testName, code]
    );
    const { rows } = await pool.query(`SELECT id, test_name, code FROM test_type_codes ORDER BY test_name ASC`);
    res.status(201).json({ codes: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menyimpan kode jenis pengujian' });
  }
});

app.delete('/api/test-type-codes/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM test_type_codes WHERE id = $1`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus kode jenis pengujian' });
  }
});

app.get('/api/specimen-types', async (req, res) => {
  const category = req.query.category || '';
  const shape = req.query.shape || '';
  try {
    const { rows } = category
      ? (await pool.query(
          `SELECT id, category, shape, name, code_values FROM specimen_types WHERE category = $1 AND shape = $2 ORDER BY name ASC`,
          [category, shape]
        ))
      : (await pool.query(`SELECT id, category, shape, name, code_values FROM specimen_types ORDER BY category ASC, shape ASC, name ASC`));
    res.json({ types: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat master tipe spesimen' });
  }
});

app.post('/api/specimen-types', async (req, res) => {
  const b = req.body || {};
  const name = (b.name || '').trim();
  if (!SPECIMEN_CATEGORIES.includes(b.category)) return res.status(400).json({ error: 'Kategori tidak valid' });
  if (!name) return res.status(400).json({ error: 'Nama tipe spesimen tidak boleh kosong' });
  const shape = NO_SHAPE_CATEGORIES.includes(b.category) ? '' : (b.shape === 'round' ? 'round' : 'flat');
  try {
    await pool.query(
      `INSERT INTO specimen_types (category, shape, name, code_values) VALUES ($1,$2,$3,$4)
       ON CONFLICT (category, shape, name) DO UPDATE SET code_values = EXCLUDED.code_values`,
      [b.category, shape, name, JSON.stringify(b.code_values || {})]
    );
    const { rows } = await pool.query(
      `SELECT id, category, shape, name, code_values FROM specimen_types WHERE category = $1 AND shape = $2 ORDER BY name ASC`,
      [b.category, shape]
    );
    res.status(201).json({ types: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menambah tipe spesimen' });
  }
});

app.delete('/api/specimen-types/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM specimen_types WHERE id = $1`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus tipe spesimen' });
  }
});

app.get('/api/specimen-inspections', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT si.id, si.test_request_id, si.coupon_row_no, si.category, si.shape, si.test_name, si.inspection_date, si.status, si.created_at,
              tr.job_number, tr.company, ti.qty
       FROM specimen_inspections si
       JOIN test_requests tr ON tr.id = si.test_request_id
       LEFT JOIN coupon_tests ct ON ct.test_request_id = si.test_request_id AND ct.row_no = si.coupon_row_no
       LEFT JOIN test_items ti ON ti.coupon_test_id = ct.id AND ti.test_name = si.test_name AND ti.checked = TRUE
       ORDER BY si.id DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

// Jenis Pengujian checked on a specific Coupon Test row (with a Qty) that don't
// already have a Pengecekan Spesimen sheet for that coupon — this is what the
// creator wizard's "Jenis Pengujian" dropdown is restricted to, so a sheet can't be
// made twice for the same test on the same coupon. Checked tests without a Qty are
// reported separately (missing_qty) so the UI can say why they are not listed.
app.get('/api/requests/:id/coupon-tests/:rowNo/available-tests', async (req, res) => {
  try {
    const { rows: couponRows } = await pool.query(
      `SELECT id, row_no, coupon_type, coupon_type_other, material_type_grade
       FROM coupon_tests WHERE test_request_id = $1 AND row_no = $2`,
      [req.params.id, req.params.rowNo]
    );
    const coupon = couponRows[0];
    if (!coupon) return res.status(404).json({ error: 'Coupon Test tidak ditemukan' });

    const { rows: checkedItems } = await pool.query(
      `SELECT test_name, qty FROM test_items WHERE coupon_test_id = $1 AND checked = TRUE ORDER BY id`,
      [coupon.id]
    );
    const hasQty = it => it.qty !== null && it.qty !== undefined && String(it.qty).trim() !== '';
    const items = checkedItems.filter(hasQty);
    const missingQty = checkedItems.filter(it => !hasQty(it)).map(it => it.test_name);
    const { rows: usedRows } = await pool.query(
      `SELECT test_name FROM specimen_inspections WHERE test_request_id = $1 AND coupon_row_no = $2`,
      [req.params.id, req.params.rowNo]
    );
    const used = new Set(usedRows.map(r => r.test_name));

    const { rows: codeRows } = await pool.query(`SELECT test_name, code FROM test_type_codes`);
    const codeByName = {};
    codeRows.forEach(c => { codeByName[c.test_name] = c.code; });

    // Rough auto-suggestion for Bentuk from the coupon's Jenis Coupon text —
    // stays a manually-editable select on the form either way.
    const couponTypeText = [
      ...(coupon.coupon_type || []), coupon.coupon_type_other || '', coupon.material_type_grade || ''
    ].join(' ').toLowerCase();
    const suggestedShape = /pipe|pipa|round|bulat|bar|bolt|nut|baut|mur/.test(couponTypeText) ? 'round' : 'flat';

    const available = items
      .filter(it => !used.has(it.test_name))
      .map(it => {
        const category = specimenCategoryOf(it.test_name);
        return {
          test_name: it.test_name,
          qty: it.qty,
          category,
          code: codeByName[it.test_name] || '',
          suggested_shape: NO_SHAPE_CATEGORIES.includes(category) ? null : suggestedShape
        };
      });

    res.json({ available, suggested_shape: suggestedShape, checked_count: checkedItems.length, missing_qty: missingQty });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat Jenis Pengujian' });
  }
});

app.get('/api/specimen-inspections/:id', async (req, res) => {
  try {
    const data = await getFullSpecimenInspection(req.params.id);
    if (!data) return res.status(404).json({ error: 'Not found' });
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memuat data' });
  }
});

app.post('/api/requests/:id/specimen-inspections', async (req, res) => {
  const b = req.body || {};
  const testName = (b.test_name || '').trim();
  if (!testName) {
    return res.status(400).json({ error: 'Jenis Pengujian tidak valid' });
  }
  const category = specimenCategoryOf(testName);
  const shape = NO_SHAPE_CATEGORIES.includes(category) ? null : (b.shape === 'round' ? 'round' : 'flat');
  try {
    const { rows: reqRows } = await pool.query(`SELECT * FROM test_requests WHERE id = $1`, [req.params.id]);
    const testRequest = reqRows[0];
    if (!testRequest) return res.status(404).json({ error: 'Permintaan tidak ditemukan' });
    if (testRequest.status !== 'final') {
      return res.status(400).json({ error: 'Permintaan harus difinalisasi dulu sebelum membuat Pengecekan Spesimen' });
    }

    // Inspeksi spesimen baru boleh dimulai setelah tim machining menekan "Selesai" pada tahap
    // Preparation. Permintaan tanpa Work Order tidak punya proses machining, jadi tidak dicegah.
    const { rows: machRows } = await pool.query(`SELECT machining_status FROM work_orders WHERE test_request_id = $1`, [req.params.id]);
    if (machRows.length && machRows[0].machining_status !== 'selesai') {
      return res.status(400).json({ error: 'Machining spesimen belum selesai — tim machining perlu menekan "Selesai Machining" di tahap Preparation dulu' });
    }

    const { rows: couponRows } = await pool.query(
      `SELECT row_no, ref_code FROM coupon_tests WHERE test_request_id = $1 ORDER BY row_no ASC`,
      [req.params.id]
    );
    if (!couponRows.length) {
      return res.status(400).json({ error: 'Permintaan ini belum punya Coupon Test' });
    }
    const couponRowNo = Number(b.coupon_row_no) || null;
    const selectedCoupon = couponRowNo
      ? couponRows.find(c => c.row_no === couponRowNo)
      : couponRows[0];
    if (!selectedCoupon) {
      return res.status(400).json({ error: 'Coupon Test yang dipilih tidak ditemukan pada Permintaan ini' });
    }
    const refCode = selectedCoupon.ref_code || '';

    // Jenis Pengujian harus benar-benar dipilih pada coupon ini (bukan sembarang teks).
    const { rows: onCoupon } = await pool.query(
      `SELECT 1 FROM test_items ti JOIN coupon_tests ct ON ct.id = ti.coupon_test_id
       WHERE ct.test_request_id = $1 AND ct.row_no = $2 AND ti.test_name = $3 AND ti.checked = TRUE`,
      [req.params.id, selectedCoupon.row_no, testName]
    );
    if (!onCoupon.length) {
      return res.status(400).json({ error: 'Jenis Pengujian ini tidak dipilih pada Coupon tersebut' });
    }

    const { rows: dupeRows } = await pool.query(
      `SELECT id FROM specimen_inspections WHERE test_request_id = $1 AND coupon_row_no = $2 AND test_name = $3`,
      [req.params.id, selectedCoupon.row_no, testName]
    );
    if (dupeRows.length) {
      return res.status(400).json({ error: 'Jenis Pengujian ini sudah punya Pengecekan Spesimen untuk Coupon tersebut' });
    }

    const { rows: [insp] } = await pool.query(
      `INSERT INTO specimen_inspections (test_request_id, coupon_row_no, category, shape, ref_code, test_name)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.params.id, selectedCoupon.row_no, category, shape, refCode, testName]
    );
    res.status(201).json(await getFullSpecimenInspection(insp.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal membuat Pengecekan Spesimen' });
  }
});

app.put('/api/specimen-inspections/:id', async (req, res) => {
  const id = req.params.id;
  const b = req.body || {};
  const client = await pool.connect();
  try {
    const { rows: existing } = await client.query(`SELECT id, category, shape FROM specimen_inspections WHERE id = $1`, [id]);
    if (!existing.length) return res.status(404).json({ error: 'Not found' });   // client dilepas di finally
    if (b.status === 'final') {
      const problems = specimenSheetProblems({ ...b, category: existing[0].category, shape: existing[0].shape }, b.rows);
      if (problems.length) {
        return res.status(400).json({ error: 'Data belum lengkap untuk Finalisasi — ' + problems.join('; '), code: 'INCOMPLETE', problems });
      }
    }

    await client.query('BEGIN');

    await client.query(
      `UPDATE specimen_inspections SET
         inspection_date=$1, type_of_specimen=$2, ref_code=$3, marking=$4,
         inspected_by_name=$5, inspected_by_signature=$6,
         approved_by_name=$7, approved_by_signature=$8,
         status=$9, updated_at=NOW()
       WHERE id=$10`,
      [
        b.inspection_date || '', b.type_of_specimen || '', b.ref_code || '', b.marking || '',
        b.inspected_by_name || '', signatureToBuffer(b.inspected_by_signature),
        b.approved_by_name || '', signatureToBuffer(b.approved_by_signature),
        b.status || 'draft', id
      ]
    );

    await client.query(`DELETE FROM specimen_rows WHERE specimen_inspection_id = $1`, [id]);
    let rowNo = 0;
    for (const row of (b.rows || [])) {
      rowNo += 1;
      await client.query(
        `INSERT INTO specimen_rows (specimen_inspection_id, row_no, marking_specimen, type_lt, location, accepted, measurements)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          id, rowNo, row.marking_specimen || '', row.type_lt || '', row.location || '', row.accepted || '',
          JSON.stringify(row.measurements || {})
        ]
      );
    }

    await client.query('COMMIT');
    res.json(await getFullSpecimenInspection(id));
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Gagal memperbarui data', detail: String(err.message || err) });
  } finally {
    client.release();
  }
});

app.delete('/api/specimen-inspections/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM specimen_inspections WHERE id = $1`, [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal menghapus data' });
  }
});

app.get('/specimen-inspections/:id/print', async (req, res) => {
  try {
    const data = await getFullSpecimenInspection(req.params.id);
    if (!data) return res.status(404).send('Pengecekan Spesimen tidak ditemukan');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderSpecimenPrintHtml(data));
  } catch (err) {
    console.error(err);
    res.status(500).send('Gagal membuat halaman cetak');
  }
});

// ---------- startup ----------

initSchema()
  .then(() => ensureUniqueNumbers(pool).catch(err => console.error('[integritas]', err.message)))
  .then(() => ensureAdmin(pool).catch(err => console.error('[auth] Gagal menyiapkan Administrator awal:', err.message)))
  .then(() => {
    app.listen(PORT, () => {
      console.log(`DETECH LIMS running on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('[db] Failed to initialize schema:', err);
    process.exit(1);
  });
