// Backup dokumen (halaman Pengaturan): semua dokumen & file unggahan dalam satu ZIP, satu folder per No. Pekerjaan.
// Dokumen (Permintaan Uji, Work Order, LHU, Lembar, Pengecekan Spesimen, Berita Acara) diambil dari halaman cetak aplikasi
// sendiri sebagai .html yang bisa dibuka dan dicetak ke PDF; file unggahan disalin apa adanya.
// ZIP dialirkan langsung ke browser, satu file demi satu file, supaya memori server tidak penuh. Khusus Administrator.
const http = require('http');
const zlib = require('zlib');

// ----- penulis ZIP (tanpa pustaka tambahan; ZIP64 bila lebih dari 4 GB / 65.535 file) -----
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf);
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
const MAX32 = 0xFFFFFFFF, MAX16 = 0xFFFF;

class ZipWriter {
  constructor(write) { this.write = write; this.offset = 0; this.entries = []; this.names = new Set(); }
  async out(buf) { this.offset += buf.length; await this.write(buf); }
  // nama kembar dalam folder yang sama diberi (2), (3), ... (Windows tidak membedakan huruf besar/kecil)
  unique(name) {
    const m = /^(.*?)(\.[^./]{1,8})?$/.exec(name);
    let n = name;
    for (let i = 2; this.names.has(n.toLowerCase()); i++) n = `${m[1]} (${i})${m[2] || ''}`;
    this.names.add(n.toLowerCase());
    return n;
  }
  async add(rawName, data, date = new Date()) {
    const fileName = this.unique(rawName);
    const name = Buffer.from(fileName, 'utf8');
    // teks dikompres; foto & PDF sudah terkompres, disimpan apa adanya
    const deflate = /\.(html|txt|csv|svg)$/i.test(fileName);
    const body = deflate ? await new Promise((ok, no) => zlib.deflateRaw(data, (e, r) => (e ? no(e) : ok(r)))) : data;
    const d = new Date(date.getTime() + 7 * 3600 * 1000);   // WIB
    const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
    const day = (Math.max(0, d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(deflate ? 8 : 0, 4);
    common.writeUInt16LE(time, 6); common.writeUInt16LE(day, 8); common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(body.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(name.length, 22);
    this.entries.push({ name, common, offset: this.offset });
    await this.out(Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), common, name]));
    await this.out(body);
    return fileName;
  }
  async finish() {
    const start = this.offset;
    for (const e of this.entries) {
      const big = e.offset >= MAX32;
      const extra = Buffer.alloc(big ? 12 : 0);
      if (big) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(8, 2); extra.writeBigUInt64LE(BigInt(e.offset), 4); }
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014B50, 0); h.writeUInt16LE(big ? 45 : 20, 4); e.common.copy(h, 6);
      h.writeUInt16LE(extra.length, 30); h.writeUInt32LE(big ? MAX32 : e.offset, 42);
      await this.out(Buffer.concat([h, e.name, extra]));
    }
    const size = this.offset - start, n = this.entries.length;
    if (n >= MAX16 || start >= MAX32 || size >= MAX32) {
      const z = Buffer.alloc(76), at = this.offset;
      z.writeUInt32LE(0x06064B50, 0); z.writeBigUInt64LE(44n, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14);
      z.writeBigUInt64LE(BigInt(n), 24); z.writeBigUInt64LE(BigInt(n), 32); z.writeBigUInt64LE(BigInt(size), 40); z.writeBigUInt64LE(BigInt(start), 48);
      z.writeUInt32LE(0x07064B50, 56); z.writeBigUInt64LE(BigInt(at), 64); z.writeUInt32LE(1, 72);
      await this.out(z);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054B50, 0);
    end.writeUInt16LE(Math.min(n, MAX16), 8); end.writeUInt16LE(Math.min(n, MAX16), 10);
    end.writeUInt32LE(Math.min(size, MAX32), 12); end.writeUInt32LE(Math.min(start, MAX32), 16);
    await this.out(end);
  }
}

// Nama file/folder yang aman di Windows
function safe(v, max = 90) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '');
  return s || '-';
}
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };
function fileName(name, mime) {
  const s = String(name || 'file'), m = /\.[A-Za-z0-9]{1,8}$/.exec(s);
  return m ? safe(s.slice(0, m.index)) + m[0] : safe(s) + (EXT[mime] || '');
}

const PERIOD_RE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const TASK_FOLDER = { receiving: 'Foto Receiving', preparation: 'File Preparation', testing: 'File Testing', reporting: 'File Reporting', review: 'File Review' };

// getPage(path) -> { status, body: Buffer }; stopped() -> true bila unduhan dibatalkan
async function writeDocumentsZip({ pool, zip, getPage, period = '', stopped = () => false, now = new Date() }) {
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const failed = [];
  let docs = 0, files = 0;
  const page = async (name, path, optional) => {
    if (stopped()) return false;
    try {
      const r = await getPage(path);
      if (r.status === 200) { await zip.add(name, r.body, now); docs++; return true; }
      if (!(optional && r.status === 404)) failed.push(`${name} (kode ${r.status})`);
    } catch (e) { if (!stopped()) failed.push(`${name} (${e.message})`); }
    return false;
  };
  // isi file diambil satu per satu supaya tidak semuanya dimuat ke memori
  const file = async (name, sql, params) => {
    if (stopped()) return;
    const [r] = await q(sql, params);
    if (r && r.data) { await zip.add(name, Buffer.from(r.data), r.created_at ? new Date(r.created_at) : now); files++; }
  };

  const jobs = await q(
    `SELECT tr.id, tr.job_number, tr.company, w.id AS wo_id FROM test_requests tr LEFT JOIN work_orders w ON w.test_request_id = tr.id
     WHERE $1 = '' OR to_char(tr.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') LIKE $1 || '%' ORDER BY tr.id`, [period]);
  for (const j of jobs) {
    if (stopped()) return null;
    const dir = safe(`${j.job_number || 'Tanpa nomor ' + j.id} - ${j.company || ''}`.replace(/ - $/, ''));
    await page(`${dir}/Permintaan Uji.html`, `/requests/${j.id}/print`);
    const issued = new Set();
    let marks = [];
    if (j.wo_id) {
      await page(`${dir}/Work Order.html`, `/work-orders/${j.wo_id}/print`);
      marks = await q('SELECT coupon_row_no, sample_marking, report_no FROM work_order_sample_marks WHERE work_order_id = $1 ORDER BY coupon_row_no', [j.wo_id]);
      const done = await q(`SELECT 1 FROM work_order_tasks t WHERE t.work_order_id = $1 AND ${require('./integrity').LHU_ISSUED_SQL}`, [j.wo_id]);
      if (done.length) {
        for (const m of marks.filter(x => x.report_no)) {
          if (await page(`${dir}/LHU/${safe(`LHU ${m.report_no} ${m.sample_marking || ''}`)}.html`, `/lhu-reports/${j.wo_id}-${m.coupon_row_no}/print`, true)) issued.add(m.coupon_row_no);
        }
      }
    }
    const label = row => { const m = marks.find(x => x.coupon_row_no === row); return (m && m.sample_marking) || (row ? 'Coupon ' + row : 'Umum'); };

    // Lembar yang belum menjadi LHU (yang sudah terbit isinya ada di folder LHU)
    const reports = await q('SELECT id, coupon_row_no, test_name, status FROM test_reports WHERE test_request_id = $1 ORDER BY id', [j.id]);
    for (const r of reports) {
      const title = safe(`${label(r.coupon_row_no)} ${r.test_name}`);
      if (!(issued.has(r.coupon_row_no) && r.status === 'final')) await page(`${dir}/Lembar Hasil Uji/${title}${r.status === 'final' ? '' : ' (Draft)'}.html`, `/test-reports/${r.id}/print`);
      for (const p of await q('SELECT slot, mime_type FROM test_report_photos WHERE test_report_id = $1 ORDER BY slot', [r.id])) {
        await file(`${dir}/Foto Lembar/${title}/${safe(p.slot)}${EXT[p.mime_type] || '.jpg'}`, 'SELECT data, created_at FROM test_report_photos WHERE test_report_id = $1 AND slot = $2', [r.id, p.slot]);
      }
      for (const f of await q('SELECT id, filename, mime_type FROM test_report_files WHERE test_report_id = $1 ORDER BY id', [r.id])) {
        await file(`${dir}/Hasil Mesin Uji/${title}/${fileName(f.filename, f.mime_type)}`, 'SELECT data, created_at FROM test_report_files WHERE id = $1', [f.id]);
      }
    }
    for (const s of await q('SELECT id, coupon_row_no, test_name, status FROM specimen_inspections WHERE test_request_id = $1 ORDER BY id', [j.id])) {
      await page(`${dir}/Pengecekan Spesimen/${safe(`${label(s.coupon_row_no)} ${s.test_name || ''}`)}${s.status === 'final' ? '' : ' (Draft)'}.html`, `/specimen-inspections/${s.id}/print`);
    }
    for (const w of await q('SELECT id, ba_no FROM witness_sessions WHERE test_request_id = $1 ORDER BY id', [j.id])) {
      await page(`${dir}/Berita Acara Witness/${safe('BA ' + (w.ba_no || w.id))}.html`, `/witness-sessions/${w.id}/print`);
    }
    if (j.wo_id) {
      for (const f of await q('SELECT id, task_key, coupon_row_no, marking_state, filename, mime_type FROM work_order_files WHERE work_order_id = $1 ORDER BY id', [j.wo_id])) {
        const st = { before: 'belum marking ', after: 'sudah marking ' }[f.marking_state] || '';
        await file(`${dir}/${TASK_FOLDER[f.task_key] || safe('File ' + f.task_key)}/${safe(label(f.coupon_row_no), 40)} ${st}${fileName(f.filename, f.mime_type)}`, 'SELECT data, created_at FROM work_order_files WHERE id = $1', [f.id]);
      }
      for (const f of await q('SELECT id, filename, mime_type FROM lhu_attachments WHERE work_order_id = $1 ORDER BY id', [j.wo_id])) {
        await file(`${dir}/Attachment LHU/${fileName(f.filename, f.mime_type)}`, 'SELECT data, created_at FROM lhu_attachments WHERE id = $1', [f.id]);
      }
      for (const f of await q('SELECT id, proof_filename, proof_mime_type FROM lhu_distributions WHERE work_order_id = $1 AND proof_data IS NOT NULL ORDER BY id', [j.wo_id])) {
        await file(`${dir}/Bukti Kirim LHU/${fileName(f.proof_filename, f.proof_mime_type)}`, 'SELECT proof_data AS data, created_at FROM lhu_distributions WHERE id = $1', [f.id]);
      }
    }
  }
  for (const e of await q('SELECT id, equipment_id, name, certificate_filename, certificate_mime_type FROM equipment WHERE certificate_data IS NOT NULL ORDER BY id')) {
    await file(`Sertifikat Kalibrasi/${safe(`${e.equipment_id} ${e.name}`, 60)} - ${fileName(e.certificate_filename, e.certificate_mime_type)}`, 'SELECT certificate_data AS data, updated_at AS created_at FROM equipment WHERE id = $1', [e.id]);
  }
  if (stopped()) return null;
  // ditulis paling akhir: keberadaannya menandakan ZIP selesai dibuat
  const wib = new Date(now.getTime() + 7 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);
  await zip.add('BACA DULU.txt', Buffer.from('\ufeff' + [
    'DETECH LIMS - backup dokumen', `Dibuat   : ${wib} WIB`, `Periode  : ${period || 'semua'} (tanggal Permintaan Uji dibuat)`,
    `Isi      : ${jobs.length} pekerjaan, ${docs} dokumen, ${files} file unggahan`, '',
    'Dokumen berformat .html: buka di browser, lalu Print / Simpan sebagai PDF.',
    'File ini untuk arsip. Untuk memulihkan aplikasi, pakai Backup Database (.sql).', '',
    failed.length ? `TIDAK BERHASIL DISALIN (${failed.length}):` : 'Semua dokumen berhasil disalin.', ...failed.map(f => '- ' + f), ''
  ].join('\r\n'), 'utf8'), now);
  await zip.finish();
  return { jobs: jobs.length, docs, files, failed };
}

function registerDocumentBackupRoutes(app, deps) {
  const { pool } = deps;
  let running = false;
  const denied = req => req.user && !req.user.is_admin;

  // Pilihan periode: bulan Permintaan Uji dibuat beserta jumlah pekerjaannya
  app.get('/api/admin/backup-documents/periods', async (req, res) => {
    if (denied(req)) return res.status(403).json({ error: 'Hanya Administrator.' });
    try {
      const { rows } = await pool.query(
        `SELECT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month, COUNT(*)::int AS jobs FROM test_requests GROUP BY 1 ORDER BY 1 DESC`);
      res.json({ months: rows, running });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Gagal memuat periode' });
    }
  });

  app.get('/api/admin/backup-documents', async (req, res) => {
    if (denied(req)) return res.status(403).json({ error: 'Hanya Administrator yang boleh mengunduh backup dokumen.' });
    const period = String(req.query.period || '');
    if (period && !PERIOD_RE.test(period)) return res.status(400).json({ error: 'Periode tidak valid' });
    if (running) return res.status(409).json({ error: 'Backup dokumen lain sedang dibuat. Tunggu sampai selesai.' });
    running = true;
    let gone = false;
    res.on('close', () => { gone = true; });
    try {
      const stamp = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="detech-lims-dokumen-${period || 'semua'}-${stamp}.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      const write = buf => {
        if (gone) return Promise.reject(new Error('unduhan dibatalkan'));
        if (res.write(buf)) return Promise.resolve();
        return new Promise(ok => { const next = () => { res.off('drain', next); res.off('close', next); ok(); }; res.on('drain', next); res.on('close', next); });
      };
      // halaman cetak diambil dari server ini sendiri dengan sesi login Administrator yang meminta
      const headers = { host: req.headers.host || 'localhost' };
      ['cookie', 'x-forwarded-proto', 'x-forwarded-host'].forEach(k => { if (req.headers[k]) headers[k] = req.headers[k]; });
      const getPage = path => new Promise((ok, no) => {
        const r = http.get({ host: '127.0.0.1', port: req.socket.localPort, path, headers, agent: false }, x => {
          const parts = [];
          x.on('data', c => parts.push(c));
          x.on('end', () => ok({ status: x.statusCode, body: Buffer.concat(parts) }));
          x.on('error', no);
        });
        r.setTimeout(120000, () => r.destroy(new Error('terlalu lama')));
        r.on('error', no);
      });
      const done = await writeDocumentsZip({ pool, zip: new ZipWriter(write), getPage, period, stopped: () => gone });
      if (!done) return;
      res.end();
      pool.query(`INSERT INTO audit_log (user_id, username, method, path, status, ip) VALUES ($1, $2, 'GET', '/api/admin/backup-documents', 200, $3)`,
        [req.user ? req.user.id : null, req.user ? req.user.username : '', String(req.ip || '').slice(0, 64)]).catch(() => {});
    } catch (err) {
      if (!gone) console.error(err);
      // koneksi diputus supaya browser menandai unduhan gagal (bukan ZIP yang tampak selesai padahal terpotong)
      if (!res.headersSent) { res.removeHeader('Content-Disposition'); res.status(500).json({ error: 'Gagal membuat backup dokumen' }); } else res.destroy();
    } finally { running = false; }
  });
}

module.exports = { registerDocumentBackupRoutes, writeDocumentsZip, ZipWriter, crc32, safe, fileName };
