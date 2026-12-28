const { Pool } = require('pg');
const { COMPANY_IDS } = require('./companyIds');
const { TEST_METHOD_SEED } = require('./testMethodSeed');
const { DEFAULT_ROLES, MACHINING_ROLE } = require('../lib/users');
const { DEFAULT_PATTERNS } = require('../lib/hardnessPatterns');
const { DEFAULT_PATTERNS: DEFAULT_MACRO_PATTERNS } = require('../lib/macroPatterns');

// Railway (and most managed Postgres) inject DATABASE_URL automatically once
// the Postgres plugin is attached to this service. For local dev, put your
// own connection string in a .env file / exported env var, see .env.example.
if (!process.env.DATABASE_URL) {
  console.warn('[db] DATABASE_URL not set — falling back to default local Postgres connection.');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/detech_lims',
  // Railway's public proxy requires SSL; its private/internal network does not.
  // Set PGSSL=true if your DATABASE_URL needs SSL (e.g. connecting from outside Railway).
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false
});

pool.on('error', (err) => {
  console.error('[db] Unexpected error on idle Postgres client', err);
});

async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS test_requests (
      id SERIAL PRIMARY KEY,
      job_number TEXT,
      received_date TEXT,
      company TEXT,
      po_number TEXT,
      customer_id TEXT,
      on_behalf_owner TEXT,
      project_name TEXT,
      address TEXT,
      phone TEXT,

      uncertainty_clarification TEXT,     -- 'Y' | 'N'
      capability_test_methods TEXT,       -- 'Y' | 'N'
      contract_differences TEXT,          -- 'Y' | 'N'
      equipment_availability TEXT,        -- 'Y' | 'N'

      witness_status TEXT,                -- 'Witness' | 'Not Witness'
      witness_date TEXT,
      specimen_status TEXT,               -- 'Taken' | 'Not Taken'
      lhu_target_date TEXT,
      lhu_handling TEXT,                  -- 'Taken by customer' | 'sent by PT Detech'

      customer_name TEXT,
      customer_date TEXT,
      customer_signature BYTEA,           -- PNG bytes captured from the signature pad
      received_by_name TEXT,
      received_by_date TEXT,
      received_by_signature BYTEA,        -- PNG bytes captured from the signature pad
      confirmation_agreed BOOLEAN DEFAULT FALSE,  -- final "I agree to this request" checklist

      status TEXT DEFAULT 'draft',        -- 'draft' | 'final'
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- test_requests already exists in deployed DBs from before signatures were added,
    -- so CREATE TABLE IF NOT EXISTS above is a no-op there — add the columns explicitly.
    ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS customer_signature BYTEA;
    ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS received_by_signature BYTEA;
    ALTER TABLE test_requests ADD COLUMN IF NOT EXISTS confirmation_agreed BOOLEAN DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS coupon_tests (
      id SERIAL PRIMARY KEY,
      test_request_id INTEGER NOT NULL REFERENCES test_requests(id) ON DELETE CASCADE,
      row_no INTEGER NOT NULL,

      coupon_type JSONB DEFAULT '[]',    -- e.g. ["Plate","Pipe"]
      coupon_type_other TEXT,            -- free text for custom checkbox (e.g. "Joint Pipe")
      material_type_grade TEXT,
      material_size TEXT,
      outside_diameter TEXT,
      thickness TEXT,
      heat_number TEXT,
      welding_process TEXT,
      welding_position TEXT,
      ref_code TEXT,
      no_wps TEXT,
      testing_purpose TEXT,
      note TEXT,

      charpy_temp TEXT,
      charpy_wm TEXT,
      charpy_bm TEXT,
      charpy_haz TEXT,
      charpy_fl TEXT,
      charpy_fl2 TEXT,
      charpy_optional_label TEXT,   -- editable label, defaults to "Opsional/Lainnya"
      charpy_optional TEXT,
      hardness_spot TEXT            -- Jumlah Spot, shown under Hardness Test
    );

    -- coupon_tests already existed before the FL/FL+2/Opsional Charpy columns were added.
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS charpy_fl TEXT;
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS charpy_fl2 TEXT;
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS charpy_optional TEXT;
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS hardness_spot TEXT;
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS charpy_optional_label TEXT;
    -- Baris Opsional/Lainnya tambahan (baris pertama tetap di charpy_optional_label/charpy_optional)
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS charpy_optionals JSONB DEFAULT '[]';

    CREATE TABLE IF NOT EXISTS test_items (
      id SERIAL PRIMARY KEY,
      coupon_test_id INTEGER NOT NULL REFERENCES coupon_tests(id) ON DELETE CASCADE,
      test_name TEXT NOT NULL,
      test_name_other TEXT,        -- free-text label typed in when test_name is 'Lainnya'
      checked BOOLEAN DEFAULT FALSE,
      qty TEXT,
      method TEXT
    );

    ALTER TABLE test_items ADD COLUMN IF NOT EXISTS test_name_other TEXT;

    CREATE INDEX IF NOT EXISTS idx_coupon_tests_request ON coupon_tests(test_request_id);
    CREATE INDEX IF NOT EXISTS idx_test_items_coupon ON test_items(coupon_test_id);

    -- Amendment history: a full snapshot of the request (+ coupon tests) taken
    -- right before a Final request gets saved again, so earlier versions stay
    -- viewable even though the request itself remains editable after Final.
    CREATE TABLE IF NOT EXISTS test_request_history (
      id SERIAL PRIMARY KEY,
      test_request_id INTEGER NOT NULL REFERENCES test_requests(id) ON DELETE CASCADE,
      snapshot JSONB NOT NULL,
      amended_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_test_request_history_request ON test_request_history(test_request_id);

    -- Work Order (DPI-LP-FR-25): satu per Tinjauan Permintaan Pengujian yang sudah final.
    -- Info pelanggan & coupon test tidak diduplikasi di sini, cukup dibaca dari test_requests/
    -- coupon_tests lewat test_request_id — tabel ini hanya menyimpan data yang memang khas
    -- Work Order (tanggal testing, PIC tiap tahap proses, approval).
    CREATE TABLE IF NOT EXISTS work_orders (
      id SERIAL PRIMARY KEY,
      test_request_id INTEGER NOT NULL UNIQUE REFERENCES test_requests(id) ON DELETE CASCADE,

      testing_date TEXT,
      our_reference TEXT,
      contact_person TEXT,

      receiving_pic TEXT,
      machining_pic TEXT,
      inspection_pic TEXT,
      testing_pic TEXT,
      reporting_pic TEXT,
      doc_checked_pic TEXT,

      prepared_by_name TEXT,
      prepared_by_signature BYTEA,         -- PNG bytes captured from the signature pad
      checked_by_name TEXT,
      checked_by_signature BYTEA,          -- PNG bytes captured from the signature pad
      approved_by_name TEXT,
      approved_by_signature BYTEA,         -- PNG bytes captured from the signature pad
      approval_date TEXT,

      status TEXT DEFAULT 'draft',        -- 'draft' | 'final'
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- work_orders already existed before Approval signatures were added.
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS prepared_by_signature BYTEA;
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS checked_by_signature BYTEA;
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS approved_by_signature BYTEA;

    -- PIC tahap Report Issued (Tasks; kolomnya masih bernama released_pic peninggalan nama
    -- tahap sebelumnya). Sengaja bukan bagian Description of Process di form/PDF Work Order
    -- (DPI-LP-FR-25), yang tetap 6 PIC lama.
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS released_pic TEXT;

    -- Machining spesimen (tahap Preparation): tim machining menekan "Mulai" lalu "Selesai". Pengecekan
    -- Spesimen (inspeksi) baru bisa dibuat setelah machining selesai. Status: 'belum' | 'proses' | 'selesai'.
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS machining_status TEXT NOT NULL DEFAULT 'belum';
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS machining_started_at TIMESTAMPTZ;
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS machining_finished_at TIMESTAMPTZ;

    -- No. LHU (Laporan Hasil Uji) — dibuat otomatis (format LHU-{yy}-{urutan}) begitu tahap
    -- Report Issued diselesaikan, tidak diketik manual. Tetap tersimpan walau tahap diedit lagi.
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS lhu_number TEXT;
    -- Welder's Name diisi sekali per coupon di Permintaan Uji (dulu di tiap Lembar Hasil Uji)
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS welder_name TEXT;
    -- No. PQR diisi sekali per coupon di Permintaan Uji, di bawah No WPS (dulu di tiap Lembar Hasil Uji)
    ALTER TABLE coupon_tests ADD COLUMN IF NOT EXISTS pqr_no TEXT;

    -- Kolom distribusi lama (satu status per Work Order) — sudah digantikan tabel
    -- lhu_distributions di bawah (riwayat, bisa kirim berkali-kali). Dibiarkan ada (tidak dipakai
    -- lagi oleh kode) daripada di-drop, konsisten dengan kolom peninggalan lain di tabel ini.
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS distribution_status TEXT NOT NULL DEFAULT 'belum_dikirim';
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS distribution_date TEXT;
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS distribution_method TEXT;
    ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS distribution_recipient TEXT;

    -- Riwayat pengiriman LHU ke customer (modul Hasil & Laporan) — satu Work Order bisa dikirim
    -- lebih dari sekali (mis. dikirim ulang), jadi disimpan sebagai riwayat, bukan satu status.
    -- Status LHU terkini = baris dengan id terbesar. Bukti kirim (foto/PDF resi, screenshot, dll)
    -- disimpan langsung sebagai BYTEA, sama alasannya dengan work_order_files: disk server
    -- bersifat sementara di Railway.
    CREATE TABLE IF NOT EXISTS lhu_distributions (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      sent_date TEXT,
      method TEXT,
      recipient TEXT,
      status TEXT NOT NULL DEFAULT 'sent',  -- 'sent' | 'delivered'
      proof_filename TEXT,
      proof_mime_type TEXT,
      proof_data BYTEA,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_lhu_distributions_wo ON lhu_distributions(work_order_id);

    -- Attachment pendukung LHU (modul Hasil & Laporan) — mis. Calculation Sheet, dokumentasi
    -- foto, data tambahan — terpisah dari dokumen utama (yang masih memakai print Work Order).
    CREATE TABLE IF NOT EXISTS lhu_attachments (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_lhu_attachments_wo ON lhu_attachments(work_order_id);

    -- Sample Marking per baris coupon test, dikaitkan lewat row_no (bukan coupon_tests.id)
    -- karena PUT /api/requests/:id men-delete+insert ulang seluruh coupon_tests setiap
    -- request disimpan — mengikat lewat id akan membuat data ini gampang lepas/orphan.
    CREATE TABLE IF NOT EXISTS work_order_sample_marks (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      coupon_row_no INTEGER NOT NULL,
      sample_marking TEXT,
      UNIQUE(work_order_id, coupon_row_no)
    );

    CREATE INDEX IF NOT EXISTS idx_work_orders_request ON work_orders(test_request_id);
    CREATE INDEX IF NOT EXISTS idx_wo_sample_marks_wo ON work_order_sample_marks(work_order_id);
    -- No. Laporan per coupon (DE.1/MMYY/nnnn), dibuat otomatis sekali per coupon Work Order dan sekaligus menjadi
    -- No. LHU coupon itu. Unik lewat indeks parsial (lib/integrity.js ensureUniqueNumbers).
    ALTER TABLE work_order_sample_marks ADD COLUMN IF NOT EXISTS report_no TEXT;
    -- Label Coupon (kertas penanda material) yang sudah diubah di halaman cetak; NULL = isi bawaan dari data coupon
    ALTER TABLE work_order_sample_marks ADD COLUMN IF NOT EXISTS label_data JSONB;
    -- LHU kini satu per coupon: distribusi & attachment dicatat per coupon (NULL = data lama tingkat Work Order)
    ALTER TABLE lhu_distributions ADD COLUMN IF NOT EXISTS coupon_row_no INTEGER;
    ALTER TABLE lhu_attachments ADD COLUMN IF NOT EXISTS coupon_row_no INTEGER;

    -- Tahap pengerjaan ("Tasks") per Work Order: Receiving, Testing, Reporting,
    -- Review & Approval, Released. Preparation (= Pengecekan Spesimen) sengaja tidak punya
    -- baris di sini — statusnya diturunkan dari sheet. Tidak ada baris = tahap belum dimulai.
    -- "data" JSONB menyimpan isian per baris, kuncinya coupon_row_no atau
    -- "coupon_row_no|test_name" (bukan id) karena PUT /api/requests/:id menghapus+memasukkan
    -- ulang coupon_tests/test_items setiap disimpan. PIC tiap tahap tetap disimpan di
    -- work_orders.*_pic supaya satu sumber dengan form Work Order.
    CREATE TABLE IF NOT EXISTS work_order_tasks (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      task_key TEXT NOT NULL,             -- 'receiving' | 'testing' | 'reporting' | 'review' | 'released'
      status TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'final'
      task_date TEXT,
      notes TEXT,
      data JSONB NOT NULL DEFAULT '{}',

      -- Hanya dipakai tahap Review & Approval.
      approval_status TEXT NOT NULL DEFAULT '', -- '' (menunggu) | 'approved' | 'rejected'
      approver_name TEXT,
      approver_signature BYTEA,
      approval_date TEXT,
      approval_notes TEXT,

      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(work_order_id, task_key)
    );

    CREATE INDEX IF NOT EXISTS idx_wo_tasks_wo ON work_order_tasks(work_order_id);
    -- Tanda tangan approval: manual (digambar) atau otomatis (gambar tersimpan di akun approver), plus stempel perusahaan.
    -- Gambar tanda tangan & stempel disalin ke sini saat disimpan, supaya LHU yang sudah terbit tidak ikut berubah bila
    -- gambar di akun / Pengaturan diganti kemudian.
    ALTER TABLE work_order_tasks ADD COLUMN IF NOT EXISTS approval_sig_mode TEXT;
    ALTER TABLE work_order_tasks ADD COLUMN IF NOT EXISTS approver_title TEXT;
    ALTER TABLE work_order_tasks ADD COLUMN IF NOT EXISTS approval_stamp BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE work_order_tasks ADD COLUMN IF NOT EXISTS approval_stamp_image BYTEA;

    -- Foto / dokumen evidence (mis. kondisi sampel sebelum & sesudah marking di tahap Receiving).
    -- Disimpan langsung di Postgres (BYTEA) karena disk server bersifat sementara. coupon_row_no
    -- (bukan id) mengaitkan file ke coupon, sama alasannya dengan tabel lain; NULL = file umum.
    CREATE TABLE IF NOT EXISTS work_order_files (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      task_key TEXT NOT NULL,
      coupon_row_no INTEGER,
      marking_state TEXT NOT NULL DEFAULT '',   -- 'before' (belum dimarking) | 'after' (sudah dimarking) | ''
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_wo_files_wo ON work_order_files(work_order_id, task_key);

    -- Lembar hasil uji ("Testing Sheet") tahap Testing — satu per coupon + Jenis Pengujian, dibuat
    -- lewat halaman Testing (bukan Pengecekan Spesimen, yang tetap milik tahap Preparation). Sheet ini
    -- SEKALIGUS jadi Laporan Hasil Uji yang diekspor sebagai PDF. category='bending' memakai layout
    -- resmi DE.1/TR/02/BEND.SEC (Bend Root/Face/Side/Nick Break); kategori lain memakai layout umum
    -- sampai ada form resmi Detech untuk jenis itu. coupon_row_no+test_name (bukan id) mengaitkan ke
    -- coupon/jenis pengujian, sama alasannya dengan tabel tahap lain.
    CREATE TABLE IF NOT EXISTS test_reports (
      id SERIAL PRIMARY KEY,
      test_request_id INTEGER NOT NULL REFERENCES test_requests(id) ON DELETE CASCADE,
      coupon_row_no INTEGER NOT NULL,
      test_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',

      report_no TEXT,
      date_tested TEXT,
      environment_temp TEXT,
      test_method TEXT,
      reference_code TEXT,
      testing_purpose TEXT,

      -- Khusus Bend Test (DE.1/TR/02/BEND.SEC); kosong/tidak dipakai untuk kategori lain.
      specimen_width_code TEXT, specimen_width_actual TEXT,
      former_diameter_code TEXT, former_diameter_actual TEXT,
      bend_angle_code TEXT, bend_angle_actual TEXT,
      shoulder_distance_code TEXT, shoulder_distance_actual TEXT,

      testing_machine TEXT,
      welder_name TEXT,
      witnessed_by TEXT,
      test_conducted_by TEXT,
      remarks TEXT,

      rows JSONB NOT NULL DEFAULT '[]',  -- [{marking_specimen, observation, result}], satu per spesimen fisik

      status TEXT NOT NULL DEFAULT 'draft',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(test_request_id, coupon_row_no, test_name)
    );

    CREATE INDEX IF NOT EXISTS idx_test_reports_request ON test_reports(test_request_id);

    -- Form resmi yang dipakai untuk mencetak (kunci template di lib/reportTemplates, mis. 'bend-sec' = Weld,
    -- 'bend-mat' = Material). NULL = layout lama/umum. pqr_no & heat_no dipakai form Weld (PQR No / Heat No).
    ALTER TABLE test_reports ADD COLUMN IF NOT EXISTS template TEXT;
    ALTER TABLE test_reports ADD COLUMN IF NOT EXISTS pqr_no TEXT;
    ALTER TABLE test_reports ADD COLUMN IF NOT EXISTS heat_no TEXT;
    -- Isian khusus per jenis form (mis. Charpy: test_temp, specimen_size, orientation) tanpa kolom baru per form.
    ALTER TABLE test_reports ADD COLUMN IF NOT EXISTS fields JSONB NOT NULL DEFAULT '{}';

    -- Foto pada Lembar Hasil Uji (mis. foto sampel sebelum/sesudah uji korosi); satu foto per slot, slot = "<template>/<id>"
    -- sesuai kotak foto di form (disimpan sebagai BYTEA seperti file lain, karena disk server bersifat sementara).
    -- Lampiran hasil pengukuran langsung dari mesin uji (PDF/foto/CSV/Excel dari UTM, Charpy, OES, dll) pada Lembar Hasil Uji,
    -- sebagai referensi data mentah; tidak dicetak di laporan. Disimpan sebagai BYTEA seperti file lain.
    CREATE TABLE IF NOT EXISTS test_report_files (
      id SERIAL PRIMARY KEY,
      test_report_id INTEGER NOT NULL REFERENCES test_reports(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_test_report_files_report ON test_report_files(test_report_id);

    CREATE TABLE IF NOT EXISTS test_report_photos (
      test_report_id INTEGER NOT NULL REFERENCES test_reports(id) ON DELETE CASCADE,
      slot TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (test_report_id, slot)
    );

    -- Master Data > Equipment/Peralatan (diminta klien: dipakai untuk mencatat alat uji beserta
    -- status & masa kalibrasinya). Sertifikat kalibrasi disimpan langsung sebagai BYTEA (satu file
    -- per alat, mewakili sertifikat yang berlaku saat ini), sama alasannya dengan work_order_files —
    -- disk server bersifat sementara di Railway.
    CREATE TABLE IF NOT EXISTS equipment (
      id SERIAL PRIMARY KEY,
      equipment_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT,
      manufacturer TEXT,
      model TEXT,
      serial_number TEXT,

      status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'maintenance' | 'calibration_due' | 'out_of_service'

      calibration_number TEXT,
      last_calibration_date TEXT,
      next_calibration_due TEXT,
      certificate_filename TEXT,
      certificate_mime_type TEXT,
      certificate_data BYTEA,

      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Jejak aktivitas: setiap perubahan data lewat API (siapa, kapan, apa, hasil). Isi permintaan tidak disimpan.
    CREATE TABLE IF NOT EXISTS audit_log (
      id BIGSERIAL PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      user_id INTEGER,
      username TEXT,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status INTEGER,
      ip TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at);

    -- Riwayat pencabutan LHU (revisi): siapa, kapan, alasan. Jumlah baris per Work Order = nomor revisi (Rev.).
    CREATE TABLE IF NOT EXISTS lhu_revocations (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      lhu_number TEXT,
      reason TEXT NOT NULL,
      revoked_by TEXT,
      revoked_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Pengaturan aplikasi (key/value): auth_enforced ('true'/'false'), session_secret (penanda tangan cookie sesi).
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Pengguna & Role. Baru disiapkan (belum ada login / pemeriksaan hak akses). permissions berbentuk
    -- {"modul": ["view","create","edit","delete"]}; kata sandi disimpan sebagai hash scrypt.
    CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      permissions JSONB NOT NULL DEFAULT '{}',
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      role_id INTEGER REFERENCES roles(id),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Jabatan & gambar tanda tangan (PNG) milik tiap akun, untuk tanda tangan otomatis di Review & Approval / LHU
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS job_title TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS signature_image BYTEA;

    -- Token QR verifikasi keaslian LHU (satu per Work Order + coupon); dipakai halaman publik /verify/<token>
    CREATE TABLE IF NOT EXISTS lhu_verify_tokens (
      token TEXT PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      coupon_row_no INTEGER NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (work_order_id, coupon_row_no)
    );

    -- Witness oleh client (tahap Testing): satu sesi = Daftar Kehadiran + Berita Acara Witness (nomor BA urut per tahun)
    CREATE TABLE IF NOT EXISTS witness_sessions (
      id SERIAL PRIMARY KEY,
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      ba_no TEXT UNIQUE,
      ba_seq INTEGER,
      ba_year INTEGER,
      session_date TEXT,
      session_time TEXT,
      place TEXT,
      agenda TEXT,
      coupon_rows JSONB NOT NULL DEFAULT '[]',     -- coupon yang disaksikan; kosong = semua coupon
      attendees JSONB NOT NULL DEFAULT '[]',       -- [{name, company, phone, email, signature(data URL PNG)}]
      detech_signer JSONB NOT NULL DEFAULT '{}',   -- {name, title, signature}
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS witness_sessions_wo ON witness_sessions (work_order_id);
    -- jenis pengujian yang disaksikan per coupon ("row|Nama Uji"); coupon tanpa entri di sini = semua jenis ujinya
    ALTER TABLE witness_sessions ADD COLUMN IF NOT EXISTS test_keys JSONB NOT NULL DEFAULT '[]';
    -- Berita Acara tidak ikut terhapus bersama Work Order (klien 2026-12-28): menempel ke Permintaan Uji; snapshot = data
    -- pekerjaan & coupon saat Work Order dihapus (BA tetap tercetak seperti yang ditandatangani), NULL = ikut data terkini
    ALTER TABLE witness_sessions ADD COLUMN IF NOT EXISTS test_request_id INTEGER REFERENCES test_requests(id) ON DELETE CASCADE;
    ALTER TABLE witness_sessions ADD COLUMN IF NOT EXISTS snapshot JSONB;
    UPDATE witness_sessions s SET test_request_id = w.test_request_id FROM work_orders w WHERE w.id = s.work_order_id AND s.test_request_id IS NULL;
    ALTER TABLE witness_sessions ALTER COLUMN work_order_id DROP NOT NULL;
    ALTER TABLE witness_sessions DROP CONSTRAINT IF EXISTS witness_sessions_work_order_id_fkey;
    ALTER TABLE witness_sessions ADD CONSTRAINT witness_sessions_work_order_id_fkey FOREIGN KEY (work_order_id) REFERENCES work_orders(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS witness_sessions_tr ON witness_sessions (test_request_id);

    -- Master Data > Acceptance Criteria: kalimat kriteria penerimaan per standar (Fillet Weld Break / Peel)
    CREATE TABLE IF NOT EXISTS acceptance_criteria_sets (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      customer TEXT,
      criteria JSONB NOT NULL DEFAULT '[]',  -- [{"text":"The fractured surface ...","remark":"Showing complete fusion"}]
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Master Data > Pola Hardness: sketsa posisi titik + susunan titik uji (line, zona & jumlah titik) per client
    CREATE TABLE IF NOT EXISTS hardness_patterns (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      kind TEXT NOT NULL DEFAULT 'weld',     -- 'weld' | 'material'
      customer TEXT,
      lines JSONB NOT NULL DEFAULT '[]',     -- label tiap line, mis. ["Line 1","Line 2"]
      zones JSONB NOT NULL DEFAULT '[]',     -- [{"name":"Base Metal","points":3}, ...]
      notes TEXT,
      sketch_image TEXT,                     -- data URL gambar sketsa
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Master Data > Pola Macro: baris ukur (label + nama titik) & sketsa report Macro-Etching per client
    CREATE TABLE IF NOT EXISTS macro_patterns (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      customer TEXT,
      groups JSONB NOT NULL DEFAULT '[]',    -- [{"label":"Weld Size (mm)","points":["A1","A2","A3"]}, ...]
      notes TEXT,
      sketch_image TEXT,                     -- data URL gambar sketsa
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Berkas aplikasi tunggal (mis. stempel perusahaan 'company_stamp'), diunggah Administrator di Pengaturan
    CREATE TABLE IF NOT EXISTS app_files (
      key TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data BYTEA NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS welding_processes (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS welding_positions (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ref_codes (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS coupon_types (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Shared across all Metode Tes fields (Tensile, Bend, Hardness, dst) in the
    -- Jenis Pengujian table — one growing list, not split per test type.
    CREATE TABLE IF NOT EXISTS test_methods (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Master list of PIC names, managed via the Master Data menu — used to fill the
    -- Description of Process dropdowns (Receiving/Machining/Inspection/Testing/
    -- Reporting/Doc. Checked) on the Work Order form.
    CREATE TABLE IF NOT EXISTS wo_pics (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- ID Perusahaan + Atas Nama Perusahaan are one paired record here, not two
    -- separate lists — picking one side should be able to fill in the other.
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      customer_id TEXT NOT NULL,
      on_behalf_owner TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(customer_id, on_behalf_owner)
    );
    -- Perusahaan di Permintaan Uji dipilih dari master ini (tidak diketik), jadi master juga menyimpan nama perusahaan,
    -- alamat & telepon yang ikut terisi saat dipilih
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS company TEXT;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS address TEXT;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone TEXT;

    -- Pengecekan Spesimen (DPI-LP-FR-26-1..4). One sheet per test category
    -- (Tensile Flat/Round, Bending Flat/Round, Charpy Impact) — a single
    -- Permintaan Pengujian can have several sheets (different categories, or
    -- repeats). "category"+"shape" decide which fixed template renders/prints;
    -- Kode Acuan/standard is just data on the sheet, never changes the template.
    CREATE TABLE IF NOT EXISTS specimen_inspections (
      id SERIAL PRIMARY KEY,
      test_request_id INTEGER NOT NULL REFERENCES test_requests(id) ON DELETE CASCADE,

      -- Which Coupon Test row (by row_no, not coupon_tests.id — PUT /api/requests/:id
      -- deletes+reinserts all coupon_tests on every save, so an id-based link would
      -- go stale) this sheet was made for. Only for tracing sheets on jobs with many
      -- coupons — never printed on the PDF, which must keep matching the paper form.
      coupon_row_no INTEGER,

      category TEXT NOT NULL,           -- 'tensile' | 'bending' | 'charpy'
      shape TEXT,                       -- 'flat' | 'round' (tensile & bending only)

      inspection_date TEXT,
      type_of_specimen TEXT,
      ref_code TEXT,
      marking TEXT,

      inspected_by_name TEXT,
      inspected_by_signature BYTEA,
      approved_by_name TEXT,
      approved_by_signature BYTEA,

      status TEXT DEFAULT 'draft',        -- 'draft' | 'final'
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    -- Per-specimen rows. "measurements" is a JSONB bag because the field set
    -- differs a lot per category/shape (3-point width+thickness vs diameter vs
    -- V-notch + profile projector check, etc.) — the frontend owns that shape.
    CREATE TABLE IF NOT EXISTS specimen_rows (
      id SERIAL PRIMARY KEY,
      specimen_inspection_id INTEGER NOT NULL REFERENCES specimen_inspections(id) ON DELETE CASCADE,
      row_no INTEGER NOT NULL,

      marking_specimen TEXT,
      type_lt TEXT,                     -- 'L' | 'T'
      location TEXT,                    -- Charpy only: Base Metal / Weld Metal / HAZ / Fusion Line ...
      accepted TEXT,                    -- 'Y' | 'N' (Bending & Charpy)
      measurements JSONB DEFAULT '{}'
    );

    -- specimen_inspections already existed before coupon_row_no was added.
    ALTER TABLE specimen_inspections ADD COLUMN IF NOT EXISTS coupon_row_no INTEGER;

    -- Which exact checked Jenis Pengujian (test_items.test_name on the linked
    -- coupon) this sheet was created for — drives the Qty/marking-sequence
    -- lookup and lets the creator wizard hide Jenis Pengujian that already
    -- have a sheet for that coupon. Existing sheets predate this column.
    ALTER TABLE specimen_inspections ADD COLUMN IF NOT EXISTS test_name TEXT NOT NULL DEFAULT '';

    CREATE INDEX IF NOT EXISTS idx_specimen_inspections_request ON specimen_inspections(test_request_id);
    CREATE INDEX IF NOT EXISTS idx_specimen_rows_inspection ON specimen_rows(specimen_inspection_id);

    -- Master "Tipe Spesimen" per category+shape — picking one in the Pengecekan
    -- Spesimen form auto-fills every "Code" (standard/nominal) column; "Actual"
    -- stays for the technician to measure. Managed via Master Data menu.
    CREATE TABLE IF NOT EXISTS specimen_types (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL,           -- 'tensile' | 'bending' | 'charpy'
      shape TEXT NOT NULL DEFAULT '',   -- 'flat' | 'round' (tensile & bending), '' for charpy
      name TEXT NOT NULL,
      code_values JSONB DEFAULT '{}',   -- e.g. {"width_code":"19","radius_code":"25",...}
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(category, shape, name)
    );

    CREATE INDEX IF NOT EXISTS idx_specimen_types_cat_shape ON specimen_types(category, shape);

    -- Short code per Jenis Pengujian (e.g. "Chemical Composition Test" -> "CA"),
    -- used to build Marking Specimen on the Pengecekan Spesimen form:
    -- {Sample Marking WO}-{code}{qty}. Managed via Master Data.
    CREATE TABLE IF NOT EXISTS test_type_codes (
      id SERIAL PRIMARY KEY,
      test_name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Seed default welding processes (idempotent — only inserts what's missing).
  await pool.query(
    `INSERT INTO welding_processes (name) VALUES ($1),($2),($3),($4),($5),($6),($7)
     ON CONFLICT (name) DO NOTHING`,
    ['GTAW', 'SMAW', 'GMAW', 'FCAW', 'SAW', 'GTAW + SMAW', 'Brazing']
  );

  // Seed default welding positions (idempotent — only inserts what's missing).
  await pool.query(
    `INSERT INTO welding_positions (name)
     VALUES ($1),($2),($3),($4),($5),($6),($7),($8),($9),($10),($11),($12)
     ON CONFLICT (name) DO NOTHING`,
    ['1F', '2F', '3F', '4F', '5F', '1G', '2G', '3G', '4G', '5G', '6G', '6GR']
  );

  // Seed default ref codes (idempotent — only inserts what's missing).
  await pool.query(
    `INSERT INTO ref_codes (name) VALUES ($1),($2),($3),($4)
     ON CONFLICT (name) DO NOTHING`,
    ['ASME BPVC Sec. IX', 'AWS D1.1/D1.1M', 'AWS D.1.6/D1.6M', 'API 1104']
  );

  // Seed default coupon types (idempotent — only inserts what's missing).
  await pool.query(
    `INSERT INTO coupon_types (name)
     VALUES ($1),($2),($3),($4),($5),($6),($7),($8),($9),($10),($11),($12)
     ON CONFLICT (name) DO NOTHING`,
    [
      'Plate', 'Pipe', 'Bolt/Nut', 'Round Bar', 'H Beam', 'WF',
      'Joint Plate', 'Joint Pipe', 'Fillet Weld', 'Overlay', 'Angle', 'C Beam'
    ]
  );

  // Seed test methods imported from "List Test Method.xlsx" (idempotent).
  if (TEST_METHOD_SEED.length) {
    const placeholders = TEST_METHOD_SEED.map((_, i) => `($${i + 1})`).join(',');
    await pool.query(
      `INSERT INTO test_methods (name) VALUES ${placeholders} ON CONFLICT (name) DO NOTHING`,
      TEST_METHOD_SEED
    );
  }

  // Seed customers imported from "List COMPANY ID.xlsx" (idempotent).
  if (COMPANY_IDS.length) {
    const placeholders = COMPANY_IDS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(',');
    await pool.query(
      `INSERT INTO customers (customer_id, on_behalf_owner) VALUES ${placeholders}
       ON CONFLICT (customer_id, on_behalf_owner) DO NOTHING`,
      COMPANY_IDS.flat()
    );
  }

  // Dummy starter "Tipe Spesimen" data (placeholder Code values loosely based on
  // the sample forms) — meant to be reviewed/corrected via Master Data, not used
  // as authoritative standard dimensions.
  const SPECIMEN_TYPE_SEED = [
    ['tensile', 'flat', 'Joint Pipe/Joint Plate', { gauge_length_code: '19', width_code: '19', thickness_code: '-', radius_code: '25', reduce_section_code: '250', total_length_code: '300' }],
    ['tensile', 'flat', 'Reduced Section Tension', { gauge_length_code: '20', width_code: '20', thickness_code: '-', radius_code: '12', reduce_section_code: '60', total_length_code: '300' }],
    ['tensile', 'flat', 'Full Section Tensile', { gauge_length_code: '-', width_code: '25', thickness_code: '-', radius_code: '-', reduce_section_code: '230', total_length_code: '300' }],
    ['tensile', 'round', 'BjTP/BjTS', { gauge_length_code: '200', diameter_code: '10', radius_code: '-', reduce_section_code: '225', total_length_code: '500' }],
    ['tensile', 'round', 'Plate/Anchor/Round Bar', { gauge_length_code: '36', diameter_code: '9', radius_code: '8', reduce_section_code: '45', total_length_code: '300' }],
    ['tensile', 'round', 'Specimen 1 Round', { gauge_length_code: '50', diameter_code: '12.5', radius_code: '10', reduce_section_code: '56', total_length_code: '300' }],
    ['bending', 'flat', 'Face & Root Bend', { width_code: '38', thickness_code: '-', radius_code: '3', length_code: '150' }],
    ['bending', 'flat', 'Side Bend', { width_code: '10', thickness_code: '-', radius_code: '3', length_code: '150' }],
    ['bending', 'round', 'BjTP/BjTS', { diameter_code: '10', length_code: '350' }],
    ['charpy', '', 'Standard Specimen', { length_code: '55', width_code: '10', thickness_code: '10' }]
  ];
  for (const [category, shape, name, codeValues] of SPECIMEN_TYPE_SEED) {
    await pool.query(
      `INSERT INTO specimen_types (category, shape, name, code_values) VALUES ($1,$2,$3,$4)
       ON CONFLICT (category, shape, name) DO NOTHING`,
      [category, shape, name, JSON.stringify(codeValues)]
    );
  }

  // Dummy starter codes per Jenis Pengujian, used to build Marking Specimen —
  // review/adjust the actual letters via Master Data.
  const TEST_TYPE_CODE_SEED = [
    ['Tensile Test', 'TS'], ['Bend Root', 'BR'], ['Bend Face', 'BF'], ['Bend Side', 'BS'],
    ['Hardness Test', 'HD'], ['Nick Break Test', 'NB'], ['Charpy Impact Test', 'CI'],
    ['Macro-etching & Examination', 'MC'], ['Fillet Weld Break', 'FW'], ['Flattening Test', 'FT'],
    ['Chemical Composition Test', 'CA'], ['Microstructure / Metallography', 'MS'],
    ['Ferrite Point Count/ Ferrite Content', 'FP'], ['Intergranular / Pitting Corrosion', 'IC'],
    ['Bending Material', 'BM'], ['Intergranular Corrosion', 'IC'], ['Pitting Corrosion', 'PC'],
    ['Through Thickness', 'TT'], ['Compression Test', 'CP'], ['Flaring Test', 'FL'], ['Geser Las Test', 'GL'], ['Peel Test', 'PL'], ['Grain Size Test', 'GS'], ['SEM-EDX Test', 'SE'], ['Salt Spray Test', 'SP'], ['HIC Test', 'HC'], ['SCC Test', 'SC'], ['SSCC Test', 'SS']
  ];
  // Role bawaan: hanya dibuat saat tabel roles masih kosong, supaya role yang sengaja dihapus tidak muncul lagi.
  const roleCount = await pool.query('SELECT COUNT(*) AS n FROM roles');
  if (Number(roleCount.rows[0].n) === 0) {
    for (const r of DEFAULT_ROLES) {
      await pool.query(
        'INSERT INTO roles (name, description, permissions, is_system) VALUES ($1,$2,$3,$4) ON CONFLICT (name) DO NOTHING',
        [r.name, r.description, JSON.stringify(r.permissions), r.is_system]
      );
    }
  }
  // Role Machining ditambahkan sekali ke database lama; kalau kemudian sengaja dihapus, tidak dibuat lagi.
  const seeded = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'seed_role_machining'`);
  if (!seeded.rows.length) {
    await pool.query(
      'INSERT INTO roles (name, description, permissions, is_system) VALUES ($1,$2,$3,FALSE) ON CONFLICT (name) DO NOTHING',
      [MACHINING_ROLE.name, MACHINING_ROLE.description, JSON.stringify(MACHINING_ROLE.permissions)]
    );
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('seed_role_machining', '1') ON CONFLICT (key) DO NOTHING`);
  }
  // Modul Witness (baru): role yang sudah bisa mengisi Tasks diberi akses penuh sekali; setelah itu diatur di Role & Hak Akses
  const seededWitness = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'seed_witness_permission'`);
  if (!seededWitness.rows.length) {
    const { rows: roleRows } = await pool.query('SELECT id, permissions FROM roles WHERE is_system = FALSE');
    for (const r of roleRows) {
      const perms = r.permissions || {};
      if (Array.isArray(perms.tasks) && perms.tasks.includes('edit') && !(perms.witness || []).includes('create')) {
        await pool.query('UPDATE roles SET permissions = $1 WHERE id = $2', [JSON.stringify({ ...perms, witness: ['view', 'create', 'edit', 'delete'] }), r.id]);
      }
    }
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('seed_witness_permission', '1') ON CONFLICT (key) DO NOTHING`);
  }
  // Pola Hardness bawaan (susunan form resmi) ditambahkan sekali; boleh diubah atau dihapus di Master Data
  const seededHard = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'seed_hardness_patterns'`);
  if (!seededHard.rows.length) {
    for (const p of DEFAULT_PATTERNS) {
      await pool.query(
        `INSERT INTO hardness_patterns (name, kind, lines, zones, notes) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (name) DO NOTHING`,
        [p.name, p.kind, JSON.stringify(p.lines), JSON.stringify(p.zones), p.notes]
      );
    }
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('seed_hardness_patterns', '1') ON CONFLICT (key) DO NOTHING`);
  }
  // Pola Macro contoh (dari report klien) ditambahkan sekali; boleh diubah atau dihapus di Master Data
  const seededMacro = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'seed_macro_patterns'`);
  if (!seededMacro.rows.length) {
    for (const p of DEFAULT_MACRO_PATTERNS) {
      await pool.query(`INSERT INTO macro_patterns (name, groups, notes) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING`, [p.name, JSON.stringify(p.groups), p.notes]);
    }
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('seed_macro_patterns', '1') ON CONFLICT (key) DO NOTHING`);
  }
  // Acceptance Criteria bawaan (kalimat form resmi FWB / Peel) ditambahkan sekali; boleh diubah atau dihapus
  const seededCrit = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'seed_acceptance_criteria'`);
  if (!seededCrit.rows.length) {
    for (const s of require('../lib/acceptanceCriteria').defaultSets()) {
      await pool.query(
        `INSERT INTO acceptance_criteria_sets (name, criteria, notes) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING`,
        [s.name, JSON.stringify(s.criteria), s.notes]);
    }
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('seed_acceptance_criteria', '1') ON CONFLICT (key) DO NOTHING`);
  }

  for (const [testName, code] of TEST_TYPE_CODE_SEED) {
    await pool.query(
      `INSERT INTO test_type_codes (test_name, code) VALUES ($1,$2) ON CONFLICT (test_name) DO NOTHING`,
      [testName, code]
    );
  }

  // Work Order yang tahap Report Issued-nya sudah Final sebelum penomoran LHU otomatis ada (atau yang
  // nomornya belum sempat dibuat) tidak punya No. LHU, jadi tidak muncul di Hasil & Laporan. Beri nomor
  // dengan aturan yang sama dengan penomoran otomatis (LHU-{yy}-{urutan}); {yy} dari tanggal tahap itu
  // difinalkan, urutan melanjutkan nomor yang sudah ada. Aman diulang: hanya menyentuh yang belum bernomor.
  // Dibungkus try/catch: kegagalan di sini tidak boleh menggagalkan startup server.
  try {
    const r = await pool.query(`
      WITH missing AS (
        SELECT wo.id,
               to_char(COALESCE(t.updated_at, wo.updated_at, NOW()), 'YY') AS yy,
               ROW_NUMBER() OVER (
                 PARTITION BY to_char(COALESCE(t.updated_at, wo.updated_at, NOW()), 'YY')
                 ORDER BY COALESCE(t.updated_at, wo.updated_at, NOW()), wo.id
               ) AS rn
        FROM work_orders wo
        JOIN work_order_tasks t ON t.work_order_id = wo.id AND t.task_key = 'released' AND t.status = 'final'
        WHERE wo.lhu_number IS NULL
      )
      UPDATE work_orders w
      SET lhu_number = 'LHU-' || m.yy || '-' ||
            LPAD((m.rn + (SELECT COUNT(*) FROM work_orders x WHERE x.lhu_number LIKE 'LHU-' || m.yy || '-%'))::text, 5, '0')
      FROM missing m
      WHERE w.id = m.id
    `);
    if (r.rowCount) console.log(`Backfill No. LHU: ${r.rowCount} Work Order diberi nomor LHU`);
  } catch (err) {
    console.error('Backfill No. LHU gagal (dilewati):', err.message);
  }
}

module.exports = { pool, initSchema };
