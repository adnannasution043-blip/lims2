(function () {
  const contentEl = document.getElementById('content');
  const topbarActions = document.getElementById('topbarActions');
  const pageTitle = document.getElementById('pageTitle');
  const pageSubtitle = document.getElementById('pageSubtitle');
  // Skeleton loading: kotak abu-abu berkilau seukuran isi halaman selama data dimuat (pengganti teks "Memuat data...")
  function skeletonHtml(kind) {
    const b = (w, cls = '') => `<span class="skel ${cls}" style="width:${w}"></span>`;
    if (kind === 'dashboard') {
      return `<div aria-busy="true" aria-label="Memuat dashboard"><div class="skel-grid">${Array.from({ length: 4 }, () => '<span class="skel skel-tile"></span>').join('')}</div>
        <div class="skel-panels"><span class="skel skel-panel"></span><span class="skel skel-panel"></span></div>
        <div class="skel-panels" style="margin-top:16px"><span class="skel skel-panel" style="height:200px"></span><span class="skel skel-panel" style="height:200px"></span></div></div>`;
    }
    if (kind === 'form') {
      const field = () => `<div class="skel-field">${b('40%')}${b('100%')}</div>`;
      return `<div class="card" aria-busy="true" aria-label="Memuat data">${b('30%', 'skel-line')}<div class="skel-form" style="margin-top:14px">${Array.from({ length: 9 }, field).join('')}</div>
        <div style="margin-top:22px">${b('22%', 'skel-line')}${b('100%', 'skel-line')}${b('100%', 'skel-line')}${b('70%', 'skel-line')}</div></div>`;
    }
    const row = (head) => `<div class="skel-row${head ? ' skel-head' : ''}">${['70%', '85%', '60%', '75%', '50%'].map(w => b(w)).join('')}</div>`;
    return `<div class="card" aria-busy="true" aria-label="Memuat data"><div class="skel-toolbar">${b('260px')}${b('140px')}${b('120px')}</div>
      ${row(true)}${Array.from({ length: 7 }, () => row(false)).join('')}</div>`;
  }
  const toastEl = document.getElementById('toast');

  // Sembunyikan aplikasi sampai status login diketahui (boot() di bawah); sesi yang berakhir di tengah jalan (401) -> halaman login.
  const appShell0 = document.querySelector('.app-shell');
  if (appShell0) appShell0.style.visibility = 'hidden';
  let sessionDead = false;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await nativeFetch(input, init);
    const url = typeof input === 'string' ? input : ((input && input.url) || '');
    if (res.status === 401 && url.startsWith('/api/') && !url.startsWith('/api/auth/') && !sessionDead) {
      sessionDead = true;
      showLogin('Sesi Anda berakhir. Silakan login kembali.');
    }
    return res;
  };

  let TEST_TYPES = [];
  // Other Test: pola nama -> jenis pengujian yang form report-nya dipakai (aturan sama dengan server, dari /api/test-types)
  let FORM_ALIASES = [];
  let FORM_NAMES = [];
  function otherFormOf(name) {
    const n = String(name || '').trim();
    if (!n) return '';
    if (TEST_TYPES.includes(n)) return n;
    const hit = FORM_ALIASES.find(([re]) => re.test(n));
    if (hit) return hit[1];
    return /\bPMI\b/i.test(n) ? 'Chemical Composition Test (PMI)' : '';
  }
  function otherHintHtml(name, row) {
    const n = String(name || '').trim();
    if (!n) return '<span class="muted">Pilih dari daftar atau ketik nama pengujian</span>';
    const fixed = TEST_TYPES.find(t => t.toLowerCase() === n.toLowerCase());
    if (fixed) {
      const checked = ((row && row.test_items) || []).some(i => i.test_name === fixed && i.checked);
      return checked
        ? `<span style="color:#b00;">&ldquo;${esc(fixed)}&rdquo; sudah dicentang di atas &mdash; beri nama lain bila diuji dua kali (mis. &ldquo;${esc(fixed.replace(/ Test$/, ''))} Rockwell&rdquo;)</span>`
        : `<span style="color:#1f7a4d;">&#10003; Saat disimpan, &ldquo;${esc(fixed)}&rdquo; di daftar Jenis Pengujian otomatis dicentang (Qty &amp; metode ikut)</span>`;
    }
    const form = otherFormOf(n);
    return form ? `<span style="color:#1f7a4d;">&#10003; Form report: ${esc(form)}</span>`
      : '<span class="muted">Tanpa form report khusus &mdash; Lembar Hasil Uji memakai isian umum</span>';
  }
  let WELDING_PROCESSES = [];
  let WELDING_POSITIONS = [];
  let REF_CODES = [];
  let COUPON_TYPES = [];
  let WO_PICS = [];
  let TEST_METHODS = [];
  let CUSTOMERS = [];
  let EQUIPMENT = [];
  let HARDNESS_PATTERNS = [];
  let MACRO_PATTERNS = [];   // Master Data > Pola Macro (tabel ukur & sketsa report Macro)
  let ACCEPTANCE_SETS = [];   // Master Data > Acceptance Criteria (Fillet Weld Break / Peel)
  let state = { view: 'dashboard', editingId: null, couponRows: [], tableUI: {} };

  // ---------- utils ----------

  function toast(msg, type) {
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (type ? ' ' + type : '');
    setTimeout(() => { toastEl.className = 'toast'; }, 2600);
  }

  function esc(s) {
    return (s ?? '').toString().replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // Finalisasi ditolak server karena data belum lengkap: daftar kekurangannya ditampilkan di atas form
  // (toast terlalu singkat untuk dibaca). Mengembalikan true bila error itu memang jenis ini.
  function showIncomplete(err, formEl) {
    const old = document.getElementById('incompleteBox');
    if (old) old.remove();
    if (!err || err.code !== 'INCOMPLETE' || !formEl) return false;
    const box = document.createElement('div');
    box.id = 'incompleteBox';
    box.className = 'incomplete-box';
    box.setAttribute('role', 'alert');
    box.innerHTML = `<strong>Belum bisa Finalisasi — lengkapi data berikut dulu:</strong>
      <ul>${(err.problems || []).map(p => `<li>${esc(p)}</li>`).join('')}</ul>
      <span class="muted">Data tetap bisa disimpan sebagai Draft.</span>`;
    formEl.prepend(box);
    box.scrollIntoView({ block: 'start' });
    toast('Data belum lengkap untuk Finalisasi', 'error');
    return true;
  }

  async function api(path, opts) {
    const res = await fetch(path, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const e = new Error(err.error || `Request failed (${res.status})`);
      Object.assign(e, err);
      throw e;
    }
    // form berhasil disimpan -> cadangan isian di browser untuk form itu dihapus
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    if (method !== 'GET') draftOnSaved(method, String(path).split('?')[0]);
    return res.status === 204 ? null : res.json();
  }

  // ---------- reusable searchable + paginated table ----------
  // Client-side only: `allRows` is already fully loaded, this just filters by a
  // substring match across `searchFields` and slices a page out of the result.
  // Re-renders just its own container (search box + table + pager) on every
  // keystroke/page change, without touching the rest of the page or the API.

  function renderSearchablePaginatedTable(opts) {
    const {
      key, containerEl, allRows, searchFields, renderTableHtml,
      bindRowEvents, emptyHtml, searchPlaceholder, pageSize = 10
    } = opts;

    const ui = (state.tableUI[key] = state.tableUI[key] || { search: '', page: 1 });
    const term = ui.search.trim().toLowerCase();
    const filtered = term
      ? allRows.filter(r => searchFields.some(f => String(r[f] ?? '').toLowerCase().includes(term)))
      : allRows;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (ui.page > totalPages) ui.page = totalPages;
    if (ui.page < 1) ui.page = 1;
    const start = (ui.page - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const rerender = () => renderSearchablePaginatedTable(opts);

    const pagerHtml = filtered.length > pageSize ? `
      <div class="table-pager">
        <span class="muted">Halaman ${ui.page} dari ${totalPages} &mdash; ${filtered.length} data</span>
        <div class="table-pager-btns">
          <button type="button" class="btn btn-sm" data-pg="prev" ${ui.page <= 1 ? 'disabled' : ''}>&larr; Sebelumnya</button>
          <button type="button" class="btn btn-sm" data-pg="next" ${ui.page >= totalPages ? 'disabled' : ''}>Berikutnya &rarr;</button>
        </div>
      </div>` : '';

    containerEl.innerHTML = `
      <div class="table-search">
        <input type="text" id="${key}-search" placeholder="${esc(searchPlaceholder || 'Cari...')}" value="${esc(ui.search)}">
        ${term ? `<span class="muted">${filtered.length} dari ${allRows.length} data cocok</span>` : ''}
      </div>
      ${pageRows.length ? renderTableHtml(pageRows) : (emptyHtml || '<p class="muted" style="padding:16px 0;">Tidak ada data.</p>')}
      ${pagerHtml}
    `;

    // Kotak pencarian dipindah ke baris judul kartu, rata kanan sejajar dengan judul tabelnya (kartu yang header-nya
    // tidak dikenali dibiarkan seperti semula: pencarian di atas tabel).
    const headEl = containerEl.previousElementSibling;
    const searchEl = containerEl.querySelector(':scope > .table-search');
    if (headEl && searchEl) {
      headEl.querySelectorAll(':scope > .table-search').forEach(n => n.remove());   // sisa render sebelumnya
      const directTitle = headEl.querySelector(':scope > .card-title');
      const wrappedTitle = !directTitle && headEl.querySelector(':scope > * > .card-title');
      if (directTitle) {
        headEl.classList.add('ts-grid');
        headEl.appendChild(searchEl);
      } else if (wrappedTitle) {   // header flex berisi judul + kontrol lain (mis. filter status): semuanya rata kanan
        headEl.classList.add('ts-flex');
        headEl.appendChild(searchEl);
      }
    }

    const searchInput = document.getElementById(`${key}-search`);
    searchInput.addEventListener('input', (e) => {
      ui.search = e.target.value;
      ui.page = 1;
      rerender();
    });
    // keep focus + caret position across the re-render triggered by typing
    searchInput.focus();
    searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);

    containerEl.querySelectorAll('[data-pg]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.page += btn.dataset.pg === 'next' ? 1 : -1;
        rerender();
      });
    });

    if (pageRows.length && bindRowEvents) bindRowEvents(containerEl);
  }

  function blankCouponRow() {
    return {
      coupon_type: [],
      coupon_type_other: '',
      material_type_grade: '',
      material_size: '',
      outside_diameter: '',
      thickness: '',
      heat_number: '',
      pqr_no: '',
      welding_process: '',
      welding_position: '',
      ref_code: '',
      no_wps: '',
      welder_name: '',
      testing_purpose: '',
      note: '',
      charpy_temp: '', charpy_wm: '', charpy_bm: '', charpy_haz: '',
      charpy_fl: '', charpy_fl2: '', charpy_optional_label: '', charpy_optional: '', charpy_optionals: [],
      hardness_spot: '',
      test_items: TEST_TYPES.map(name => ({ test_name: name, checked: false, qty: '', method: '' })),
      other_tests: []
    };
  }

  // ---------- sidebar toggle ----------

  (function initSidebarToggle() {
    const appShell = document.querySelector('.app-shell');
    const toggleBtn = document.getElementById('sidebarToggle');
    if (!appShell || !toggleBtn) return;

    let collapsed = false;
    try { collapsed = localStorage.getItem('sidebarCollapsed') === 'true'; } catch (e) {}
    // Saat disembunyikan hanya ikon yang tampil: nama menu dipasang sebagai tooltip
    const applyTitles = () => document.querySelectorAll('#sidebar .nav-item').forEach(a => {
      const label = [...a.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      if (collapsed && label) a.title = label; else a.removeAttribute('title');
    });
    appShell.classList.toggle('sidebar-collapsed', collapsed);
    applyTitles();

    toggleBtn.addEventListener('click', () => {
      collapsed = !collapsed;
      appShell.classList.toggle('sidebar-collapsed', collapsed);
      applyTitles();
      try { localStorage.setItem('sidebarCollapsed', String(collapsed)); } catch (e) {}
    });
  })();

  // ---------- login, sesi, dan hak akses ----------

  let AUTH = { enforced: false, user: null };

  const NAV_MODULE = {
    dashboard: 'dashboard', 'permintaan-uji': 'permintaan-uji', 'work-order': 'work-order', tasks: 'tasks',
    'pengecekan-spesimen': 'pengecekan-spesimen', machining: 'machining', 'hasil-laporan': 'hasil-laporan', witness: 'witness', 'manajemen-data': 'master-data',
    pengguna: 'pengguna', pengaturan: 'pengaturan'
  };
  const navModule = key => (key.startsWith('q-') ? 'antrian-kerja' : NAV_MODULE[key]);
  // Hak akses menurut role (hanya berlaku bila penerapan login aktif; server tetap memeriksa di setiap permintaan)
  function can(module, action = 'view') {
    if (!AUTH.enforced) return true;
    const perms = (AUTH.user && AUTH.user.permissions) || {};
    return Array.isArray(perms[module]) && perms[module].includes(action);
  }

  const EYE_SVG = inner => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const EYE_ICON = EYE_SVG('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>');
  const EYE_OFF_ICON = EYE_SVG('<path d="M10.6 5.6A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.4 6.4C3.9 8 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.7 9.7 0 0 0 4.6-1.1"/><path d="M9.9 9.9a2.8 2.8 0 0 0 4.2 4.2"/><path d="m3 3 18 18"/>');

  // Ilustrasi panel kiri halaman login (tema teknis lab: Testing Report, kurva tegangan-regangan, spesimen tarik, dial kekerasan)
  const LOGIN_ART = `<svg viewBox="24 30 516 384" role="img" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="laMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef2f7"/><stop offset=".45" stop-color="#b9c3d1"/><stop offset=".55" stop-color="#9aa6b8"/><stop offset="1" stop-color="#d9dfe8"/></linearGradient>
      <linearGradient id="laBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b7fd1"/><stop offset="1" stop-color="#2b4c9b"/></linearGradient>
      <filter id="laSh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#06163a" flood-opacity=".35"/></filter>
    </defs>
    <circle cx="290" cy="215" r="190" fill="#ffffff" opacity=".05"/>
    <!-- Testing Report --><g class="la-f la-f1">
    <g transform="rotate(-8 170 230)" filter="url(#laSh)">
      <rect x="70" y="80" width="210" height="280" rx="12" fill="#fff"/>
      <path d="M70 92a12 12 0 0 1 12-12h186a12 12 0 0 1 12 12v40H70z" fill="#173a86"/>
      <text x="92" y="114" fill="#fff" font-family="Arial,sans-serif" font-size="15" font-weight="700" letter-spacing="2">TESTING REPORT</text>
      <rect x="92" y="150" width="70" height="6" rx="3" fill="#b8c6ea"/><rect x="92" y="164" width="120" height="6" rx="3" fill="#dfe5f2"/>
      <g fill="#e8ecf5"><rect x="92" y="190" width="166" height="16" rx="3"/><rect x="92" y="212" width="166" height="10" rx="2"/><rect x="92" y="228" width="166" height="10" rx="2"/><rect x="92" y="244" width="166" height="10" rx="2"/></g>
      <g fill="#c9d3ea"><rect x="96" y="194" width="40" height="8" rx="2"/><rect x="150" y="194" width="40" height="8" rx="2"/><rect x="204" y="194" width="44" height="8" rx="2"/></g>
      <rect x="92" y="300" width="64" height="6" rx="3" fill="#2b4c9b"/>
      <rect x="196" y="296" width="62" height="5" rx="2.5" fill="#b3001b"/>
      <g transform="rotate(-14 200 322)"><rect x="150" y="306" width="104" height="32" rx="6" fill="none" stroke="#2f9e6b" stroke-width="3"/>
        <text x="202" y="328" text-anchor="middle" fill="#2f9e6b" font-family="Arial,sans-serif" font-size="15" font-weight="800" letter-spacing="2">ACCEPTED</text></g>
    </g>
    </g>
    <!-- kurva tegangan-regangan --><g class="la-f la-f2">
    <g transform="rotate(4 400 140)" filter="url(#laSh)">
      <rect x="300" y="40" width="200" height="150" rx="12" fill="#fff"/>
      <text x="318" y="66" fill="#173a86" font-family="Arial,sans-serif" font-size="13" font-weight="700">Tensile Test</text>
      <text x="318" y="81" fill="#8a94a8" font-family="Arial,sans-serif" font-size="9">Kurva tegangan &#8211; regangan</text>
      <path d="M322 170h160M322 170V96" stroke="#d5dbe6" stroke-width="1.5"/>
      <g stroke="#eef1f6" stroke-width="1"><path d="M322 150h160M322 130h160M322 110h160"/></g>
      <path d="M324 168 L340 116 C344 104 352 100 366 99 C392 97 420 98 442 104 C456 108 464 120 470 142" fill="none" stroke="#2b4c9b" stroke-width="3" stroke-linecap="round"/>
      <circle cx="470" cy="142" r="4.5" fill="#fff" stroke="#b3001b" stroke-width="2.5"/>
      <circle cx="404" cy="98" r="3.5" fill="#b3001b"/>
    </g>
    </g>
    <!-- notifikasi --><g class="la-f la-f3">
    <g filter="url(#laSh)">
      <rect x="250" y="228" width="196" height="58" rx="12" fill="#fff"/>
      <circle cx="276" cy="257" r="13" fill="#e3f4ec"/><path d="m270 257 4.5 4.5 8-8.5" fill="none" stroke="#2f9e6b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="298" y="252" fill="#173a86" font-family="Arial,sans-serif" font-size="12" font-weight="700">Hasil uji tervalidasi</text>
      <text x="298" y="268" fill="#8a94a8" font-family="Arial,sans-serif" font-size="9.5">LHU siap diterbitkan</text>
    </g>
    </g>
    <!-- dial kekerasan --><g class="la-f la-f4">
    <g filter="url(#laSh)">
      <circle cx="470" cy="330" r="54" fill="#1d2b4f"/>
      <circle cx="470" cy="330" r="44" fill="#fff"/>
      <path d="M440 352a36 36 0 1 1 60 0" fill="none" stroke="#e1e6f0" stroke-width="6" stroke-linecap="round"/>
      <path d="M440 352a36 36 0 0 1 44-55" fill="none" stroke="url(#laBar)" stroke-width="6" stroke-linecap="round"/>
      <path d="M470 330 L488 304" stroke="#b3001b" stroke-width="3.5" stroke-linecap="round"/><circle cx="470" cy="330" r="5" fill="#1d2b4f"/>
      <text x="470" y="360" text-anchor="middle" fill="#173a86" font-family="Arial,sans-serif" font-size="12" font-weight="800">245 HV</text>
    </g>
    </g>
    <!-- spesimen tarik (dog-bone) --><g class="la-f la-f5">
    <g transform="rotate(-6 150 375)" filter="url(#laSh)">
      <path d="M40 352h62c10 0 14 10 24 10h70c10 0 14-10 24-10h62v46h-62c-10 0-14-10-24-10h-70c-10 0-14 10-24 10H40z" fill="url(#laMetal)" stroke="#8592a6" stroke-width="1.5"/>
      <path d="M140 362v26M180 362v26" stroke="#b3001b" stroke-width="2" stroke-dasharray="3 3"/>
    </g></g>
  </svg>`;

  // Ikon mata di dalam kolom kata sandi (login & Manajemen User)
  function setPasswordShown(input, eye, show) {
    input.type = show ? 'text' : 'password';
    eye.innerHTML = show ? EYE_OFF_ICON : EYE_ICON;
    const label = show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi';
    eye.title = label; eye.setAttribute('aria-label', label); eye.setAttribute('aria-pressed', String(show));
  }

  function showLogin(message) {
    const shell = document.querySelector('.app-shell');
    if (shell) shell.style.display = 'none';
    const old = document.getElementById('loginScreen');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'loginScreen';
    el.className = 'login-screen';
    const ok = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-4.9"/></svg>';
    el.innerHTML = `<div class="login-shell">
      <aside class="login-hero" aria-hidden="true">
        <span class="login-badge"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/></svg>DETECH &middot; Laboratory Information System</span>
        <div class="login-art">${LOGIN_ART}</div>
        <h2>Permintaan uji, pengujian, dan LHU dalam satu tempat.</h2>
        <p>Penerimaan sampel, preparation, pengujian di lab, hingga review &amp; penerbitan Laporan Hasil Uji.</p>
        <ul class="login-feats">
          <li>${ok}Form report sesuai standar lab</li>
          <li>${ok}Import hasil dari mesin uji</li>
          <li>${ok}Verifikasi keaslian LHU dengan QR</li>
        </ul>
      </aside>
      <form class="login-card" id="loginForm">
        <img class="login-logo" src="img/detech-logo.png" alt="DETECH Material Testing Laboratory">
        <h1>Selamat datang</h1>
        <p class="login-sub">Masuk ke DETECH LIMS dengan akun Anda.</p>
        <p class="login-msg" id="loginMsg" role="alert" ${message ? '' : 'hidden'}>${esc(message || '')}</p>
        <div class="field"><label for="loginUser">Username</label>
          <div class="login-in"><svg class="login-ico" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2"/></svg>
          <input type="text" id="loginUser" name="username" placeholder="mis. admin" autocomplete="username" autocapitalize="none" spellcheck="false" required></div></div>
        <div class="field"><label for="loginPass">Kata sandi</label>
          <div class="login-in login-pw pw-field"><svg class="login-ico" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4"/><path d="m10.5 12.5 9-9M16 7l2.5 2.5M18.5 4.5 21 7"/></svg>
            <input type="password" id="loginPass" name="password" placeholder="••••••••" autocomplete="current-password" required>
            <button type="button" class="login-eye" id="loginShow" title="Tampilkan kata sandi" aria-label="Tampilkan kata sandi" aria-pressed="false">${EYE_ICON}</button></div></div>
        <button type="submit" class="btn btn-primary login-btn" id="loginBtn">Masuk</button>
        <p class="login-foot">Lupa kata sandi? Hubungi Administrator.</p>
        <p class="login-copy">&copy; ${new Date().getFullYear()} PT DETECH Profesional Indonesia</p>
      </form>
    </div>`;
    document.body.appendChild(el);
    const msg = document.getElementById('loginMsg'), btn = document.getElementById('loginBtn');
    const pass = document.getElementById('loginPass'), user = document.getElementById('loginUser');
    document.getElementById('loginShow').addEventListener('click', e => {
      setPasswordShown(pass, e.currentTarget, pass.type === 'password');
      pass.focus();
    });
    document.getElementById('loginForm').addEventListener('submit', async e => {
      e.preventDefault();
      btn.disabled = true; btn.textContent = 'Memeriksa...'; msg.hidden = true;
      try {
        const res = await nativeFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.value.trim(), password: pass.value }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal login');
        location.reload();
      } catch (err) {
        msg.textContent = err.message; msg.hidden = false;
        btn.disabled = false; btn.textContent = 'Masuk';
        pass.value = ''; pass.focus();
      }
    });
    (message ? pass : user).focus();
  }

  async function doLogout() {
    try { await nativeFetch('/api/auth/logout', { method: 'POST' }); } catch (e) { /* tetap muat ulang */ }
    location.reload();
  }

  // Gambar tanda tangan / stempel diubah ke PNG di browser: diperkecil (sisi terpanjang maks. 900 px) dan, bila diminta,
  // latar putih/terang dibuat transparan supaya hasil scan atau foto di kertas putih menyatu dengan form.
  function imageToPng(file, removeWhite) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        if (removeWhite) {
          const d = ctx.getImageData(0, 0, c.width, c.height);
          for (let i = 0; i < d.data.length; i += 4) {
            const lum = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
            if (lum > 225) d.data[i + 3] = 0;
            else if (lum > 185) d.data[i + 3] = Math.round(d.data[i + 3] * (225 - lum) / 40);   // tepi halus
          }
          ctx.putImageData(d, 0, 0);
        }
        URL.revokeObjectURL(url);
        c.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal mengubah gambar'))), 'image/png');
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('File bukan gambar yang bisa dibaca')); };
      img.src = url;
    });
  }

  async function uploadPng(path, file, removeWhite) {
    if (!/^image\//.test(file.type)) throw new Error('Pilih file gambar (PNG atau JPG)');
    const blob = await imageToPng(file, removeWhite);
    if (blob.size > 1024 * 1024) throw new Error('Gambar terlalu besar setelah diproses (maks. 1 MB)');
    return api(path, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob });
  }

  function openAccountModal() {
    const u = AUTH.user;
    if (!u) return;
    const wrap = openUmModal({
      title: 'Akun Saya', subtitle: `@${u.username} · ${u.role_name || 'tanpa role'}`, saveLabel: 'Ganti Kata Sandi',
      bodyHtml: `<div class="um-form">
          <div class="field"><label>Nama</label><input type="text" value="${esc(u.name)}" disabled></div>
          <div class="field"><label>Kata sandi saat ini</label><input type="password" id="acCurrent" autocomplete="current-password"></div>
          <div class="field"><label>Kata sandi baru</label><input type="password" id="acNext" autocomplete="new-password" placeholder="Minimal 8 karakter"></div>
          <div class="field"><label>Ulangi kata sandi baru</label><input type="password" id="acConfirm" autocomplete="new-password"></div>
          <button type="button" class="btn btn-sm" id="acLogout" style="justify-self:start;">Keluar dari akun ini</button>
          <div class="ac-sig">
            <p class="ac-sig-title">Tanda tangan otomatis <span class="muted">untuk Review &amp; Approval dan LHU</span></p>
            <div class="field"><label>Jabatan <span class="en">tercetak di bawah nama pada LHU</span></label>
              <div class="ac-row"><input type="text" id="acTitle" value="${esc(u.job_title || '')}" placeholder="mis. Technical Manager"><button type="button" class="btn btn-sm" id="acTitleSave">Simpan jabatan</button></div></div>
            <div class="field"><label>Gambar tanda tangan</label>
              <div id="acSigBox">${u.has_signature ? `<img class="sig-preview" src="/api/auth/signature?v=${Date.now()}" alt="Tanda tangan saya">` : '<span class="muted">Belum ada.</span>'}</div>
              <label class="check-inline"><input type="checkbox" id="acSigWhite" checked> Buang latar putih (untuk hasil scan / foto di kertas)</label>
              <div class="ac-row">
                <input type="file" id="acSigFile" accept="image/png,image/jpeg,image/webp" hidden>
                <button type="button" class="btn btn-sm btn-primary" id="acSigUpload">Unggah gambar tanda tangan</button>
                ${u.has_signature ? '<button type="button" class="btn btn-sm btn-danger" id="acSigDelete">Hapus</button>' : ''}
              </div>
              <p class="um-help">Gunakan tanda tangan asli di kertas putih (scan atau foto lurus), atau PNG berlatar transparan. Hanya Anda yang bisa memakai tanda tangan ini.</p>
            </div>
          </div>
        </div>`,
      onSave: async (m) => {
        const cur = m.querySelector('#acCurrent').value, next = m.querySelector('#acNext').value, conf = m.querySelector('#acConfirm').value;
        if (!cur || !next) throw new Error('Isi kata sandi saat ini dan yang baru');
        if (next !== conf) throw new Error('Kata sandi baru dan pengulangannya tidak sama');
        await api('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current: cur, next }) });
        toast('Kata sandi diganti', 'success');
      }
    });
    wrap.querySelector('#acLogout').addEventListener('click', doLogout);
    const refreshAfter = r => { if (r && r.user) AUTH.user = { ...AUTH.user, ...r.user }; };
    wrap.querySelector('#acTitleSave').addEventListener('click', async () => {
      try { refreshAfter(await api('/api/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job_title: wrap.querySelector('#acTitle').value }) })); toast('Jabatan disimpan', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    });
    const sigFile = wrap.querySelector('#acSigFile');
    wrap.querySelector('#acSigUpload').addEventListener('click', () => sigFile.click());
    sigFile.addEventListener('change', async () => {
      const file = sigFile.files[0]; sigFile.value = '';
      if (!file) return;
      try {
        refreshAfter(await uploadPng('/api/auth/signature', file, wrap.querySelector('#acSigWhite').checked));
        wrap.querySelector('#acSigBox').innerHTML = `<img class="sig-preview" src="/api/auth/signature?v=${Date.now()}" alt="Tanda tangan saya">`;
        toast('Tanda tangan disimpan', 'success');
      } catch (err) { toast(err.message, 'error'); }
    });
    const sigDel = wrap.querySelector('#acSigDelete');
    if (sigDel) sigDel.addEventListener('click', async () => {
      try { refreshAfter(await api('/api/auth/signature', { method: 'DELETE' })); wrap.querySelector('#acSigBox').innerHTML = '<span class="muted">Belum ada.</span>'; sigDel.remove(); toast('Tanda tangan dihapus', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    });
  }

  // Menu yang tidak boleh dilihat role ini disembunyikan; kartu akun ditambahkan di atas tombol Keluar
  function setupAuthUi() {
    if (AUTH.enforced) {
      document.querySelectorAll('.nav-item[data-nav]').forEach(el => {
        const m = navModule(el.dataset.nav);
        if (m && !can(m)) el.hidden = true;
      });
      document.querySelectorAll('.nav-section').forEach(sec => {
        let n = sec.nextElementSibling, any = false;
        while (n && !n.classList.contains('nav-section')) { if (n.matches('.nav-item') && !n.hidden) any = true; n = n.nextElementSibling; }
        sec.hidden = !any;
      });
    }
    const exit = document.querySelector('.nav-exit');
    if (AUTH.user && exit && !document.getElementById('navUser')) {
      const chip = document.createElement('button');
      chip.type = 'button'; chip.id = 'navUser'; chip.className = 'nav-user'; chip.title = 'Akun saya (ganti kata sandi)';
      chip.innerHTML = `<span class="um-avatar">${esc(userInitials(AUTH.user.name))}</span><span class="nav-user-text"><strong>${esc(AUTH.user.name)}</strong><span>${esc(AUTH.user.role_name || '-')}</span></span>`;
      chip.addEventListener('click', openAccountModal);
      exit.parentNode.insertBefore(chip, exit);
    }
  }

  // ---------- nav ----------

  document.querySelectorAll('.nav-item[data-nav]').forEach(el => {
    el.addEventListener('click', () => {
      const key = el.dataset.nav;
      if (key === 'dashboard') {
        state.view = 'dashboard';
        render();
      } else if (key === 'permintaan-uji') {
        state.view = 'list';
        state.editingId = null;
        render();
      } else if (key === 'work-order') {
        state.view = 'wo-list';
        state.woEditingId = null;
        render();
      } else if (key === 'manajemen-data') {
        state.view = 'master-data';
        render();
      } else if (key === 'pengecekan-spesimen') {
        state.view = 'specimen-list';
        render();
      } else if (key === 'machining') {
        state.view = 'machining';
        render();
      } else if (key === 'hasil-laporan') {
        state.view = 'lhu-list';
        render();
      } else if (key === 'witness') {
        state.view = 'witness-list';
        render();
      } else if (key === 'timeline') {
        state.view = 'timeline';
        render();
      } else if (key === 'tasks') {
        state.view = 'wo-tasks';
        render();
      } else if (key === 'pengaturan') {
        state.view = 'settings';
        render();
      } else if (key === 'pengguna') {
        state.view = 'users';
        render();
      } else if (key.startsWith('q-')) {
        state.view = 'queue-' + key.slice(2);
        render();
      } else if (key === 'keluar') {
        if (AUTH.user) doLogout();
        else toast('Login sedang dimatikan (menu Pengaturan > Keamanan Login)', 'error');
      } else {
        toast('Modul ini akan tersedia di tahap berikutnya', 'error');
      }
    });
  });

  // ---------- dashboard ----------

  // ---------- dashboard (laporan manajemen) ----------
  // Data dari /api/dashboard (lib/dashboard.js). Grafik digambar sebagai SVG ringan tanpa library.
  const DASH_COLORS = { red: '#9B1B1B', navy: '#1E3A7A', pink: '#EFA3A3', sky: '#C6D2EE', grey: '#D7DBE2', blue: '#5B79C4' };
  const DASH_ICONS = {
    request: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h6"/>',
    wo: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6.2L4.6 18.4A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.7-3.1L14 9.2V3"/><path d="M7.5 15h9"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    alert: '<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
  };
  const dashIcon = (k, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DASH_ICONS[k]}</svg>`;
  const monthShort = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'short' }).replace('.', ''); };
  const monthLong = k => { const [y, m] = k.split('-').map(Number); return `${monthShort(k)} ${y}`; };
  const niceMax = v => { if (v <= 5) return 5; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const pctOf = (v, total) => (total ? Math.round((v / total) * 100) : 0);

  function dashKpi(icon, label, k, sub, alert) {
    const ch = k.change;
    const chip = k.change === undefined ? `<span class="d2-chip">saat ini</span>`
      : (ch === null ? `<span class="d2-chip up">baru</span>`
        : `<span class="d2-chip ${ch > 0 ? 'up' : ch < 0 ? 'down' : ''}">${ch > 0 ? '&#8593;' : ch < 0 ? '&#8595;' : ''} ${Math.abs(ch)}%</span>`);
    return `<div class="d2-kpi${alert ? ' alert' : ''}"${alert ? ' role="button" tabindex="0" id="d2FollowToggle"' : ''}>
      <span class="d2-kpi-ico">${dashIcon(icon)}</span>
      <div><p class="d2-kpi-label">${esc(label)}</p>
        <p class="d2-kpi-value">${k.value.toLocaleString('id-ID')} ${chip}</p>
        <p class="d2-kpi-sub">${sub}</p></div>
    </div>`;
  }

  // Batang (Permintaan Uji) + garis (LHU terbit) per bulan
  function dashTrendSvg(trend) {
    const W = 380, H = 250, L = 28, R = 6, T = 12, B = 36;
    const max = niceMax(Math.max(1, ...trend.map(t => Math.max(t.requests, t.lhu))));
    const step = (W - L - R) / trend.length, bw = Math.min(26, step * 0.5);
    const y = v => T + (H - T - B) * (1 - v / max);
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => { const v = Math.round(max * f), yy = y(v); return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="d2-grid"/><text x="${L - 6}" y="${yy + 3}" class="d2-axis" text-anchor="end">${v}</text>`; }).join('');
    const cx = i => L + step * i + step / 2;
    const bars = trend.map((t, i) => `<rect x="${cx(i) - bw / 2}" y="${y(t.requests)}" width="${bw}" height="${Math.max(0, H - B - y(t.requests))}" rx="2" fill="${DASH_COLORS.sky}"><title>${monthLong(t.month)}: ${t.requests} Permintaan Uji</title></rect>`).join('');
    const pts = trend.map((t, i) => `${cx(i)},${y(t.lhu)}`).join(' ');
    const dots = trend.map((t, i) => `<circle cx="${cx(i)}" cy="${y(t.lhu)}" r="${i === trend.length - 1 ? 4 : 3}" fill="${DASH_COLORS.red}"><title>${monthLong(t.month)}: ${t.lhu} LHU terbit</title></circle>`).join('');
    const labels = trend.map((t, i) => `<text x="${cx(i)}" y="${H - B + 15}" class="d2-axis" text-anchor="middle">${monthShort(t.month)}</text><text x="${cx(i)}" y="${H - B + 27}" class="d2-axis" text-anchor="middle">${t.month.slice(0, 4)}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="d2-svg" role="img" aria-label="Tren Permintaan Uji dan LHU terbit per bulan">${grid}${bars}<polyline points="${pts}" fill="none" stroke="${DASH_COLORS.red}" stroke-width="2"/>${dots}${labels}</svg>`;
  }

  // Donat: segmen [{label, value, color}]
  function dashDonut(segs, centerValue, centerLabel) {
    const total = segs.reduce((s, x) => s + x.value, 0);
    const r = 52, c = 2 * Math.PI * r;
    let off = 0;
    const arcs = total ? segs.filter(s => s.value).map(s => {
      const len = (s.value / total) * c;
      const el = `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${s.color}" stroke-width="22" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(s.label)}: ${s.value}</title></circle>`;
      off += len; return el;
    }).join('') : `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${DASH_COLORS.grey}" stroke-width="22"/>`;
    return `<div class="d2-donut">
      <svg viewBox="0 0 140 140" class="d2-donut-svg" role="img" aria-label="${esc(centerLabel)}">${arcs}
        <text x="70" y="70" text-anchor="middle" class="d2-donut-num">${centerValue.toLocaleString('id-ID')}</text>
        <text x="70" y="88" text-anchor="middle" class="d2-donut-cap">${esc(centerLabel)}</text></svg>
      <ul class="d2-legend">${segs.map(s => `<li><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${s.value.toLocaleString('id-ID')}</b><em>(${pctOf(s.value, total)}%)</em></li>`).join('')}</ul>
    </div>`;
  }

  // Batang vertikal TAT dengan garis target
  function dashTatSvg(tat) {
    const W = 360, H = 220, L = 26, R = 46, T = 18, B = 34;
    const vals = tat.months.map(m => m.days || 0);
    const max = niceMax(Math.max(tat.target * 1.6, ...vals, 1));
    const step = (W - L - R) / tat.months.length, bw = Math.min(30, step * 0.6);
    const y = v => T + (H - T - B) * (1 - v / max);
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => { const v = Math.round(max * f), yy = y(v); return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="d2-grid"/><text x="${L - 5}" y="${yy + 3}" class="d2-axis" text-anchor="end">${v}</text>`; }).join('');
    const cx = i => L + step * i + step / 2;
    const bars = tat.months.map((m, i) => m.days === null ? `<text x="${cx(i)}" y="${H - B - 4}" class="d2-axis" text-anchor="middle">-</text>` :
      `<rect x="${cx(i) - bw / 2}" y="${y(m.days)}" width="${bw}" height="${Math.max(0, H - B - y(m.days))}" rx="2" fill="url(#d2TatGrad)"><title>${monthLong(m.month)}: ${String(m.days).replace('.', ',')} hari (${m.count} WO)</title></rect>
       <text x="${cx(i)}" y="${y(m.days) - 5}" class="d2-val" text-anchor="middle">${String(m.days).replace('.', ',')}</text>`).join('');
    const ty = y(tat.target);
    const labels = tat.months.map((m, i) => `<text x="${cx(i)}" y="${H - B + 14}" class="d2-axis" text-anchor="middle">${monthShort(m.month)}</text><text x="${cx(i)}" y="${H - B + 25}" class="d2-axis" text-anchor="middle">${m.month.slice(0, 4)}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="d2-svg" role="img" aria-label="Turn Around Time per bulan">
      <defs><linearGradient id="d2TatGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${DASH_COLORS.navy}"/><stop offset="1" stop-color="${DASH_COLORS.blue}" stop-opacity=".55"/></linearGradient></defs>
      ${grid}${bars}<line x1="${L}" x2="${W - R}" y1="${ty}" y2="${ty}" stroke="${DASH_COLORS.red}" stroke-dasharray="5 4" stroke-width="1.5"/>
      <text x="${W - R + 4}" y="${ty - 2}" class="d2-target">Target</text><text x="${W - R + 4}" y="${ty + 10}" class="d2-target">${tat.target} hari</text>${labels}</svg>`;
  }

  // Batang bertumpuk aktivitas per tahap per bulan
  function dashActivitySvg(act) {
    const colors = [DASH_COLORS.grey, DASH_COLORS.pink, DASH_COLORS.navy, DASH_COLORS.red, DASH_COLORS.sky, '#E8C9C9'];
    const W = 560, H = 210, L = 30, R = 8, T = 10, B = 32;
    const totals = act.months.map((_, i) => act.series.reduce((s, se) => s + se.values[i], 0));
    const max = niceMax(Math.max(1, ...totals));
    const step = (W - L - R) / act.months.length, bw = Math.min(34, step * 0.55);
    const y = v => T + (H - T - B) * (1 - v / max);
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => { const v = Math.round(max * f), yy = y(v); return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="d2-grid"/><text x="${L - 5}" y="${yy + 3}" class="d2-axis" text-anchor="end">${v}</text>`; }).join('');
    const cx = i => L + step * i + step / 2;
    const bars = act.months.map((m, i) => {
      let acc = 0;
      return act.series.map((se, si) => {
        const v = se.values[i]; if (!v) return '';
        const y1 = y(acc + v), h = y(acc) - y1; acc += v;
        return `<rect x="${cx(i) - bw / 2}" y="${y1}" width="${bw}" height="${h}" fill="${colors[si]}"><title>${monthLong(m)} · ${esc(se.label)}: ${v}</title></rect>`;
      }).join('');
    }).join('');
    const labels = act.months.map((m, i) => `<text x="${cx(i)}" y="${H - B + 14}" class="d2-axis" text-anchor="middle">${monthShort(m)}</text><text x="${cx(i)}" y="${H - B + 25}" class="d2-axis" text-anchor="middle">${m.slice(0, 4)}</text>`).join('');
    const legend = act.series.map((se, si) => `<li><i style="background:${colors[si]}"></i>${esc(se.label)}</li>`).join('');
    return `<ul class="d2-legend-row">${legend}</ul><svg viewBox="0 0 ${W} ${H}" class="d2-svg" role="img" aria-label="Aktivitas laboratorium per tahap per bulan">${grid}${bars}${labels}</svg>`;
  }

  async function renderDashboard() {
    pageTitle.textContent = 'Dashboard';
    pageSubtitle.textContent = 'Ringkasan aktivitas laboratorium — DETECH LIMS';
    const months = state.dashMonths || 12;
    topbarActions.innerHTML = `<label class="d2-period">${dashIcon('calendar', 18)}
      <select id="d2Period" aria-label="Periode">${[3, 6, 12, 24].map(n => `<option value="${n}" ${n === months ? 'selected' : ''}>${n} bulan terakhir</option>`).join('')}</select></label>`;
    document.getElementById('d2Period').addEventListener('change', e => { state.dashMonths = Number(e.target.value); renderDashboard(); });

    contentEl.innerHTML = skeletonHtml('dashboard');
    let d;
    try {
      d = await api(`/api/dashboard?months=${months}`);
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat dashboard: ${esc(e.message)}</p></div>`;
      return;
    }
    if (state.view !== 'dashboard') return;

    const now = new Date();
    const dayName = now.toLocaleDateString('id-ID', { weekday: 'long' });
    const dateLabel = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const timeLabel = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).replace('.', ':');
    const periodLabel = `${monthLong(d.period.from)} &ndash; ${monthLong(d.period.to)}`;
    const vs = `<span title="Dibanding ${monthLong(d.period.prev_from)} &ndash; ${monthLong(d.period.prev_to)}">dari periode sebelumnya</span>`;
    const k = d.kpi;
    const ws = d.wo_status, ss = d.specimen_status;
    const woTotal = ws.running + ws.done + ws.waiting;
    const spTotal = ss.final + ss.draft + ss.waiting;
    const typeMax = Math.max(1, ...d.tests_by_type.map(t => t.value));
    const clientTotal = d.top_clients.reduce((s, c) => s + c.value, 0);
    const clientColors = [DASH_COLORS.red, DASH_COLORS.navy, DASH_COLORS.pink, DASH_COLORS.blue, DASH_COLORS.sky, DASH_COLORS.grey];
    const stageLabel = l => ({ receiving: 'Receiving', preparation: 'Preparation', testing: 'Testing', reporting: 'Reporting', review: 'Review & Approval' }[l] || l);

    contentEl.innerHTML = `
      <section class="d2-hero">
        <div>
          <p class="d2-hero-eyebrow">Laporan Manajemen &middot; ${periodLabel}</p>
          <h2 class="d2-hero-title">Dashboard Laboratorium DETECH</h2>
          <p class="d2-hero-sub">Ringkasan kinerja, produktivitas, dan status pekerjaan laboratorium material testing</p>
        </div>
        <div class="d2-hero-date"><span>${esc(dayName)}</span><strong>${esc(dateLabel)}</strong><span>${dashIcon('clock', 16)} ${esc(timeLabel)} WIB</span></div>
      </section>

      <section class="d2-kpis" aria-label="Indikator utama">
        ${dashKpi('request', 'Permintaan Uji', k.requests, vs)}
        ${dashKpi('wo', 'Work Order', k.work_orders, vs)}
        ${dashKpi('flask', 'Spesimen Diuji', k.specimens, vs)}
        ${dashKpi('doc', 'LHU Terbit', k.lhu, vs)}
        ${dashKpi('alert', 'Perlu Tindak Lanjut', k.follow_up, k.follow_up.value ? 'klik untuk melihat' : 'semua tertangani', true)}
      </section>
      <section class="card d2-follow" id="d2FollowList" hidden>
        <p class="d2-card-title">Perlu Tindak Lanjut</p>
        ${d.follow_ups.length ? `<ul class="d2-follow-list">${d.follow_ups.map((f, i) => `<li><div><strong>${esc(f.label)}</strong><span class="muted">${esc(f.note)}</span></div><button type="button" class="btn btn-sm" data-follow="${i}">Buka</button></li>`).join('')}</ul>` : '<p class="muted">Tidak ada yang perlu ditindaklanjuti.</p>'}
      </section>

      <section class="d2-row d2-row-3">
        <div class="card d2-card">
          <p class="d2-card-title">Tren Permintaan Uji</p>
          <ul class="d2-legend-row"><li><i style="background:${DASH_COLORS.sky}"></i>Permintaan Uji</li><li><i class="line" style="background:${DASH_COLORS.red}"></i>LHU Terbit</li></ul>
          ${dashTrendSvg(d.trend)}
        </div>
        <div class="card d2-card">
          <p class="d2-card-title">Status Work Order <span class="d2-card-sub">dibuat dalam periode</span></p>
          ${dashDonut([{ label: 'Berjalan', value: ws.running, color: DASH_COLORS.red }, { label: 'Selesai', value: ws.done, color: DASH_COLORS.navy }, { label: 'Menunggu Receiving', value: ws.waiting, color: DASH_COLORS.pink }], woTotal, 'Work Order')}
        </div>
        <div class="card d2-card">
          <p class="d2-card-title">Status Pengecekan Spesimen</p>
          ${dashDonut([{ label: 'Selesai (Final)', value: ss.final, color: DASH_COLORS.red }, { label: 'Dalam Proses', value: ss.draft, color: DASH_COLORS.navy }, { label: 'Belum dibuat', value: ss.waiting, color: DASH_COLORS.pink }], spTotal, 'Sheet')}
        </div>
      </section>

      <section class="d2-row d2-row-3">
        <div class="card d2-card">
          <p class="d2-card-title">Jumlah Pengujian per Jenis <span class="d2-card-sub">spesimen (Qty)</span></p>
          ${d.tests_by_type.length ? `<ul class="d2-hbars">${d.tests_by_type.map(t => `<li><span class="d2-hbar-label" title="${esc(t.label)}">${esc(t.label)}</span><span class="d2-hbar-track"><span class="d2-hbar-fill${t.rest ? ' rest' : ''}" style="width:${Math.max(2, Math.round(t.value / typeMax * 100))}%"></span></span><b>${t.value.toLocaleString('id-ID')}</b></li>`).join('')}</ul>` : '<p class="muted">Belum ada pengujian dalam periode ini.</p>'}
        </div>
        <div class="card d2-card">
          <p class="d2-card-title">Turn Around Time <span class="d2-card-sub">rata-rata hari, sampel diterima &rarr; LHU terbit &middot; 6 bulan terakhir</span></p>
          ${dashTatSvg(d.tat)}
        </div>
        <div class="card d2-card">
          <p class="d2-card-title">Top 5 Client <span class="d2-card-sub">jumlah Permintaan Uji</span></p>
          ${dashDonut(d.top_clients.map((c, i) => ({ label: c.label, value: c.value, color: clientColors[c.rest ? 5 : i] })), clientTotal, 'Permintaan Uji')}
        </div>
      </section>

      <section class="d2-row d2-row-2">
        <div class="card d2-card">
          <p class="d2-card-title">Work Order Berjalan dengan Durasi Terlama <a href="#" class="d2-link" id="d2AllWo">Lihat semua &rarr;</a></p>
          <div class="d2-table-wrap"><table class="d2-table">
            <thead><tr><th>No. Work Order</th><th>Client</th><th>Jenis Pengujian</th><th>Durasi (hari)</th><th>Tahap</th></tr></thead>
            <tbody>${d.longest.map(w => `<tr data-wo-open="${w.work_order_id}" data-wo-stage="${esc(w.stage_key || 'receiving')}" tabindex="0">
              <td><strong>${esc(w.job_number)}</strong></td><td class="d2-clip short" title="${esc(w.company)}">${esc(w.company) || '-'}</td><td class="d2-clip" title="${esc(w.tests)}">${esc(w.tests) || '-'}</td>
              <td><span class="d2-days${w.days > d.tat.target ? ' over' : ''}">${w.days}</span></td>
              <td><span class="st-pill ${w.stage_status === 'draft' ? 'st-draft' : 'st-pending'}">${esc(stageLabel(w.stage))}</span></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Tidak ada Work Order yang sedang berjalan.</td></tr>'}</tbody>
          </table></div>
        </div>
        <div class="card d2-card">
          <p class="d2-card-title">Aktivitas Laboratorium <span class="d2-card-sub">tahap / sheet yang selesai per bulan &middot; 6 bulan terakhir</span></p>
          ${dashActivitySvg(d.activity)}
        </div>
      </section>`;

    const toggle = document.getElementById('d2FollowToggle');
    const list = document.getElementById('d2FollowList');
    const flip = () => { list.hidden = !list.hidden; if (!list.hidden) list.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    toggle.addEventListener('click', flip);
    toggle.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    list.querySelectorAll('[data-follow]').forEach(btn => btn.addEventListener('click', () => {
      const f = d.follow_ups[Number(btn.dataset.follow)];
      if (f.kind === 'wo') createWorkOrder(f.request_id);
      else if (f.kind === 'specimen') { state.view = 'specimen-list'; state.specimenCreatorOpen = true; state.specimenCreatorPrefill = { requestId: f.request_id }; render(); }
      else openWoTask(f.work_order_id, f.stage);
    }));
    contentEl.querySelectorAll('[data-wo-open]').forEach(tr => tr.addEventListener('click', () => openWoTask(tr.dataset.woOpen, tr.dataset.woStage)));
    document.getElementById('d2AllWo').addEventListener('click', e => { e.preventDefault(); state.view = 'wo-tasks'; render(); });
  }

  // ---------- timeline ----------

  const TIMELINE_STAGES = {
    draft: 'Draft',
    'need-wo': 'Menunggu Work Order',
    'need-spec': 'Menunggu Pengecekan Spesimen',
    running: 'Pengecekan Berjalan',
    done: 'Selesai'
  };
  const TIMELINE_PAGE_SIZE = 8;

  function formatDateOnly(value) {
    if (!value) return '';
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatDateTimeID(value) {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function buildTimelineJobs(requests, workOrders, specimens) {
    const woByRequest = new Map(workOrders.map(w => [w.test_request_id, w]));
    const sheetsByRequest = new Map();
    [...specimens].sort((a, b) => a.id - b.id).forEach(s => {
      if (!sheetsByRequest.has(s.test_request_id)) sheetsByRequest.set(s.test_request_id, []);
      sheetsByRequest.get(s.test_request_id).push(s);
    });

    return requests.map(r => {
      const wo = woByRequest.get(r.id) || null;
      const sheets = sheetsByRequest.get(r.id) || [];
      const requestFinal = r.status === 'final';

      let stage;
      if (!requestFinal) stage = 'draft';
      else if (!wo) stage = 'need-wo';
      else if (!sheets.length) stage = 'need-spec';
      else if (wo.status === 'complete' && sheets.every(s => s.status === 'final')) stage = 'done';
      else stage = 'running';

      const steps = [];
      steps.push({
        done: true,
        title: 'Permintaan diterima',
        meta: r.received_date ? '' : 'Tanggal terima belum diisi',
        when: formatDateOnly(r.received_date)
      });
      steps.push({
        done: true,
        title: 'Permintaan Uji dibuat',
        meta: requestFinal ? '' : 'Belum difinalisasi',
        when: formatDateTimeID(r.created_at),
        status: r.status,
        open: { type: 'request', id: r.id }
      });
      if (wo) {
        steps.push({
          done: true,
          title: 'Work Order dibuat',
          meta: wo.testing_date ? `Tanggal pengujian: ${formatDateOnly(wo.testing_date)}` : '',
          when: formatDateTimeID(wo.created_at),
          status: wo.status,
          open: { type: 'wo', id: wo.id }
        });
      } else {
        steps.push({
          done: false,
          title: 'Work Order',
          meta: requestFinal ? 'Belum dibuat — siap dibuatkan Work Order' : 'Menunggu Permintaan Uji difinalisasi'
        });
      }
      if (sheets.length) {
        sheets.forEach(s => {
          const label = s.test_name || SPECIMEN_CATEGORY_LABELS[s.category] || s.category;
          const shape = s.shape ? ` - ${SPECIMEN_SHAPE_LABELS[s.shape] || s.shape}` : '';
          const metaParts = [];
          if (s.coupon_row_no) metaParts.push(`Coupon #${s.coupon_row_no}`);
          if (s.qty) metaParts.push(`Qty ${s.qty}`);
          if (s.inspection_date) metaParts.push(`Diperiksa ${formatDateOnly(s.inspection_date)}`);
          steps.push({
            done: true,
            title: `Pengecekan Spesimen — ${label}${shape}`,
            meta: metaParts.join(' · '),
            when: formatDateTimeID(s.created_at),
            status: s.status,
            open: { type: 'specimen', id: s.id }
          });
        });
      } else {
        steps.push({
          done: false,
          title: 'Pengecekan Spesimen',
          meta: wo ? 'Belum ada sheet Pengecekan Spesimen' : 'Menunggu Work Order'
        });
      }
      const nextIdx = steps.findIndex(st => !st.done);
      if (nextIdx !== -1) steps[nextIdx].next = true;

      return { request: r, stage, steps };
    });
  }

  async function renderTimeline() {
    pageTitle.textContent = 'Timeline';
    pageSubtitle.textContent = 'Jejak progres tiap pekerjaan — Permintaan Uji → Work Order → Pengecekan Spesimen';
    topbarActions.innerHTML = '';

    contentEl.innerHTML = skeletonHtml('table');

    let requests = [], workOrders = [], specimens = [];
    try {
      [requests, workOrders, specimens] = await Promise.all([
        api('/api/requests'),
        api('/api/work-orders'),
        api('/api/specimen-inspections')
      ]);
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    if (!requests.length) {
      contentEl.innerHTML = `
        <div class="card empty-state">
          <p class="card-title">Belum ada pekerjaan</p>
          <p class="card-desc">Timeline akan muncul setelah ada Permintaan Uji.</p>
        </div>`;
      return;
    }

    const jobs = buildTimelineJobs(requests, workOrders, specimens);
    const ui = { search: '', stage: 'all', shown: TIMELINE_PAGE_SIZE };
    const stageCount = key => jobs.filter(j => j.stage === key).length;

    contentEl.innerHTML = `
      <div class="card tl-toolbar">
        <input type="text" id="tlSearch" placeholder="Cari No. Pekerjaan, Perusahaan, atau Nama Projek..." autocomplete="off">
        <div class="tl-chips" id="tlChips">
          <button type="button" class="tl-chip active" data-tl-stage="all">Semua <span>${jobs.length}</span></button>
          ${Object.keys(TIMELINE_STAGES).map(key => `
            <button type="button" class="tl-chip" data-tl-stage="${key}">${esc(TIMELINE_STAGES[key])} <span>${stageCount(key)}</span></button>
          `).join('')}
        </div>
      </div>
      <div id="tlList"></div>
    `;

    const listEl = document.getElementById('tlList');

    const stepHtml = (st) => `
      <li class="tl-step ${st.done ? 'done' : 'pending'}${st.next ? ' next' : ''}">
        <span class="tl-dot"></span>
        <div class="tl-body">
          <div class="tl-title">${esc(st.title)}${st.status ? ` <span class="badge badge-${st.status === 'complete' ? 'complete' : st.status === 'final' ? 'final' : 'draft'}">${st.status === 'complete' ? 'Complete' : st.status === 'final' ? 'Final' : 'Draft'}</span>` : ''}</div>
          ${st.meta ? `<div class="tl-meta">${esc(st.meta)}</div>` : ''}
        </div>
        <div class="tl-when">${esc(st.when || '')}</div>
        ${st.open ? `<button type="button" class="btn btn-sm" data-tl-open="${st.open.type}:${st.open.id}">Buka</button>` : '<span class="tl-open-spacer"></span>'}
      </li>`;

    const renderList = () => {
      const term = ui.search.trim().toLowerCase();
      const filtered = jobs.filter(j => {
        if (ui.stage !== 'all' && j.stage !== ui.stage) return false;
        if (!term) return true;
        const r = j.request;
        return [r.job_number, r.company, r.project_name].some(v => String(v || '').toLowerCase().includes(term));
      });

      if (!filtered.length) {
        listEl.innerHTML = `<div class="card empty-state"><p class="card-desc">Tidak ada pekerjaan yang cocok.</p></div>`;
        return;
      }

      const visible = filtered.slice(0, ui.shown);
      listEl.innerHTML = visible.map(j => `
        <div class="card tl-job">
          <div class="tl-job-head">
            <div>
              <strong>${esc(j.request.job_number)}</strong>
              <span class="muted"> &middot; ${esc(j.request.company)}${j.request.project_name ? ' &middot; ' + esc(j.request.project_name) : ''}</span>
            </div>
            <span class="tl-stage tl-stage-${j.stage}">${esc(TIMELINE_STAGES[j.stage])}</span>
          </div>
          <ol class="tl-steps">${j.steps.map(stepHtml).join('')}</ol>
        </div>
      `).join('') + (filtered.length > visible.length ? `
        <div style="text-align:center; margin-bottom:20px;">
          <button type="button" class="btn" id="tlMore">Tampilkan lebih banyak (${filtered.length - visible.length} lagi)</button>
        </div>` : '');

      const more = document.getElementById('tlMore');
      if (more) more.addEventListener('click', () => { ui.shown += TIMELINE_PAGE_SIZE; renderList(); });

      listEl.querySelectorAll('[data-tl-open]').forEach(btn => btn.addEventListener('click', () => {
        const [type, id] = btn.dataset.tlOpen.split(':');
        if (type === 'request') openForm(id);
        else if (type === 'wo') openWorkOrderForm(id);
        else openSpecimenForm(id);
      }));
    };

    document.getElementById('tlSearch').addEventListener('input', (e) => {
      ui.search = e.target.value;
      ui.shown = TIMELINE_PAGE_SIZE;
      renderList();
    });
    document.querySelectorAll('#tlChips [data-tl-stage]').forEach(chip => chip.addEventListener('click', () => {
      ui.stage = chip.dataset.tlStage;
      ui.shown = TIMELINE_PAGE_SIZE;
      document.querySelectorAll('#tlChips [data-tl-stage]').forEach(c => c.classList.toggle('active', c === chip));
      renderList();
    }));

    renderList();
  }

  // ---------- list view ----------

  async function renderList() {
    pageTitle.textContent = 'Permintaan Uji';
    pageSubtitle.textContent = 'Tinjauan Permintaan Pengujian — Testing Requirements Review';
    topbarActions.innerHTML = `<button class="btn btn-primary" id="btnNew">+ Buat Permintaan Baru</button>`;
    document.getElementById('btnNew').addEventListener('click', () => openForm(null));

    contentEl.innerHTML = skeletonHtml('table');

    let rows = [];
    try {
      rows = await api('/api/requests');
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    if (!rows.length) {
      contentEl.innerHTML = `
        <div class="card empty-state">
          <p class="card-title">Belum ada Tinjauan Permintaan Pengujian</p>
          <p class="card-desc">Klik tombol di bawah untuk membuat form baru sesuai DPI-LP-FR-24.</p>
          <button class="btn btn-primary" id="btnNewEmpty">+ Buat Permintaan Baru</button>
        </div>`;
      document.getElementById('btnNewEmpty').addEventListener('click', () => openForm(null));
      return;
    }

    contentEl.innerHTML = `
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Tinjauan Permintaan Pengujian</p>
          <p class="card-desc">${rows.length} permintaan tersimpan</p>
        </div>
        <div id="reqTableArea"></div>
      </div>`;

    renderSearchablePaginatedTable({
      key: 'requests',
      containerEl: document.getElementById('reqTableArea'),
      allRows: rows,
      searchFields: ['job_number', 'company', 'project_name'],
      searchPlaceholder: 'Cari No. Pekerjaan, Perusahaan, atau Nama Projek...',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr>
            <th>No. Pekerjaan</th><th>Perusahaan</th><th>Nama Projek</th><th>Tgl. Diterima</th><th>Status</th><th></th>
          </tr></thead>
          <tbody>${pageRows.map(r => `
            <tr>
              <td><strong>${esc(r.job_number)}</strong></td>
              <td>${esc(r.company)}</td>
              <td>${esc(r.project_name)}</td>
              <td>${esc(r.received_date)}</td>
              <td><span class="badge badge-${r.status === 'final' ? 'final' : 'draft'}">${r.status === 'final' ? 'Final' : 'Draft'}</span></td>
              <td>
                <div class="row-icons">
                ${iconBtn('open', 'Buka', `data-edit="${r.id}"`)}
                ${iconBtn('pdf', 'Export PDF', `data-pdf="${r.id}"`)}
                ${r.status === 'final' ? (
                  r.work_order_id
                    ? iconBtn('wo', 'Buka Work Order', `data-open-wo="${r.work_order_id}"`)
                    : iconBtn('woNew', 'Buat Work Order', `data-create-wo="${r.id}"`)
                ) : ''}
                ${iconBtn('del', 'Hapus', `data-del="${r.id}"`, { danger: true })}
                </div>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-edit]').forEach(btn =>
          btn.addEventListener('click', () => openForm(btn.dataset.edit)));
        container.querySelectorAll('[data-pdf]').forEach(btn =>
          btn.addEventListener('click', () => window.open(`/requests/${btn.dataset.pdf}/print`, '_blank')));
        container.querySelectorAll('[data-open-wo]').forEach(btn =>
          btn.addEventListener('click', () => openWorkOrderForm(btn.dataset.openWo)));
        container.querySelectorAll('[data-create-wo]').forEach(btn =>
          btn.addEventListener('click', () => createWorkOrder(btn.dataset.createWo)));
        container.querySelectorAll('[data-del]').forEach(btn =>
          btn.addEventListener('click', () => deleteRequest(btn.dataset.del)));
      }
    });
  }

  async function createWorkOrder(testRequestId) {
    try {
      const wo = await api(`/api/requests/${testRequestId}/work-order`, { method: 'POST' });
      toast('Work Order dibuat', 'success');
      state.view = 'wo-form';
      state.woEditingId = wo.id;
      state.woData = wo;
      render();
    } catch (e) {
      if (e.workOrderId) {
        openWorkOrderForm(e.workOrderId);
      } else {
        toast(e.message, 'error');
      }
    }
  }

  async function deleteRequest(id) {
    if (!confirm('Hapus permintaan ini? Tindakan tidak dapat dibatalkan.')) return;
    try {
      await api(`/api/requests/${id}`, { method: 'DELETE' });
      toast('Permintaan dihapus', 'success');
      renderList();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------- form view ----------

  async function openForm(id) {
    state.view = 'form';
    state.editingId = id;
    state.requestHistoryOpen = false;

    if (id) {
      contentEl.innerHTML = skeletonHtml('form');
      try {
        const data = await api(`/api/requests/${id}`);
        state.formData = data;
        state.couponRows = data.coupon_tests && data.coupon_tests.length
          ? data.coupon_tests : [blankCouponRow()];
      } catch (e) {
        toast(e.message, 'error');
        state.view = 'list';
        renderList();
        return;
      }
    } else {
      let jobNumber = '';
      try { jobNumber = (await api('/api/next-job-number')).jobNumber; } catch (e) {}
      state.formData = { job_number: jobNumber, status: 'draft' };
      state.couponRows = [blankCouponRow()];
    }

    render();
  }

  function ynToggle(fieldKey, value) {
    return `
      <div class="yn-toggle" data-field="${fieldKey}">
        <button type="button" class="on-y ${value === 'Y' ? 'active' : ''}" data-val="Y">Y</button>
        <button type="button" class="on-n ${value === 'N' ? 'active' : ''}" data-val="N">N</button>
      </div>`;
  }

  async function renderForm() {
    const f = state.formData || {};
    pageTitle.textContent = state.editingId ? 'Edit Permintaan Uji' : 'Permintaan Uji Baru';
    pageSubtitle.textContent = 'Tinjauan Permintaan Pengujian — Testing Requirements Review';
    const canHaveHistory = state.editingId && f.status === 'final';
    topbarActions.innerHTML = `
      <button class="btn" id="btnBack">&larr; Kembali ke Daftar</button>
      ${state.editingId ? `<button type="button" class="btn" id="btnExportPdf">Export PDF</button>` : ''}
      ${canHaveHistory ? `<button type="button" class="btn" id="btnReqHistory">Riwayat Perubahan</button>` : ''}
    `;
    document.getElementById('btnBack').addEventListener('click', () => { state.view = 'list'; render(); });
    if (state.editingId) {
      document.getElementById('btnExportPdf').addEventListener('click', () =>
        window.open(`/requests/${state.editingId}/print`, '_blank'));
    }
    if (canHaveHistory) {
      document.getElementById('btnReqHistory').addEventListener('click', () => {
        state.requestHistoryOpen = !state.requestHistoryOpen;
        renderForm();
      });
    }

    let historyHtml = '';
    if (canHaveHistory && state.requestHistoryOpen) {
      let historyRows = [];
      try {
        historyRows = await api(`/api/requests/${state.editingId}/history`);
      } catch (e) {
        historyRows = [];
      }
      historyHtml = `
        <div class="card">
          <p class="section-title">Riwayat Perubahan <span class="en">(versi sebelum tiap amandemen setelah Finalisasi)</span></p>
          ${historyRows.length ? `
          <table class="data-table">
            <thead><tr><th>Tanggal Amandemen</th><th></th></tr></thead>
            <tbody>
              ${historyRows.map(h => `
                <tr>
                  <td>${esc(new Date(h.amended_at).toLocaleString('id-ID'))}</td>
                  <td><button type="button" class="btn btn-sm" data-view-history="${h.id}">Lihat Versi Ini</button></td>
                </tr>`).join('')}
            </tbody>
          </table>` : `<p class="muted">Belum ada amandemen sejak difinalisasi.</p>`}
        </div>
      `;
    }

    contentEl.innerHTML = `
      ${historyHtml}
      <datalist id="weldingProcessList">
        ${WELDING_PROCESSES.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <datalist id="weldingPositionList">
        ${WELDING_POSITIONS.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <datalist id="refCodeList">
        ${REF_CODES.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <datalist id="testMethodList">
        ${TEST_METHODS.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <datalist id="otherTestNameList">
        ${FORM_NAMES.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <form id="reqForm">

        <div class="card">
          <p class="section-title">Informasi Umum</p>
          <div class="form-grid">
            <div class="field">
              <label>Nomor Pekerjaan <span class="en">Job Number</span></label>
              <input type="text" name="job_number" value="${esc(f.job_number)}">
            </div>
            <div class="field">
              <label>Perusahaan <span class="en">Company &middot; pilih dari Master Customer</span></label>
              ${companySelectHtml(f)}
              <input type="hidden" name="company" id="companyInput" value="${esc(f.company)}">
            </div>
            <div class="field">
              <label>Tgl. Diterima <span class="en">Received Date</span></label>
              <input type="date" name="received_date" value="${esc(f.received_date)}">
            </div>
            <div class="field">
              <label>No. PO <span class="en">PO No.</span></label>
              <input type="text" name="po_number" value="${esc(f.po_number)}">
            </div>
            <div class="field">
              <label>ID Perusahaan <span class="en">Cust. ID</span></label>
              <input type="text" id="customerIdInput" name="customer_id" value="${esc(f.customer_id)}" readonly title="Terisi dari Atas Nama Perusahaan yang dipilih">
            </div>
            <div class="field">
              <label>Atas Nama Perusahaan <span class="en">On Behalf Owner</span></label>
              ${ownerSelectHtml(f)}
              <input type="hidden" id="onBehalfOwnerInput" name="on_behalf_owner" value="${esc(f.on_behalf_owner)}">
            </div>
            <div class="field">
              <label>Nama Projek <span class="en">Project Name</span></label>
              <input type="text" name="project_name" value="${esc(f.project_name)}">
            </div>
            <div class="field">
              <label>No. Telepon <span class="en">Phone No.</span></label>
              <input type="text" name="phone" id="phoneInput" value="${esc(f.phone)}">
            </div>
            <div class="field full">
              <label>Alamat <span class="en">Address</span></label>
              <textarea name="address" id="addressInput">${esc(f.address)}</textarea>
            </div>
          </div>
        </div>

        <div class="card">
          <p class="section-title">Tinjauan &amp; Deskripsi</p>

          <div class="review-row">
            <div class="review-label">Nilai ketidakpastian perlu diklarifikasi <span class="en">Uncertainties need for clarifications</span></div>
            ${ynToggle('uncertainty_clarification', f.uncertainty_clarification)}
          </div>
          <div class="review-row">
            <div class="review-label">Kemampuan metode uji yang tersedia <span class="en">Capability test methods used</span></div>
            ${ynToggle('capability_test_methods', f.capability_test_methods)}
          </div>
          <div class="review-row">
            <div class="review-label">Perbedaan kontrak yang perlu diselesaikan <span class="en">Differences to be resolved</span></div>
            ${ynToggle('contract_differences', f.contract_differences)}
          </div>
          <div class="review-row">
            <div class="review-label">Ketersediaan peralatan dan fasilitas <span class="en">Availability of equipment and facilities</span></div>
            ${ynToggle('equipment_availability', f.equipment_availability)}
          </div>
          <div class="review-row">
            <div class="review-label">Pelaksanaan pengujian <span class="en">Test execution</span></div>
            <div class="review-inline">
              <select name="witness_status">
                <option value="" ${!f.witness_status ? 'selected' : ''}>-</option>
                <option value="Witness" ${f.witness_status === 'Witness' ? 'selected' : ''}>Witness</option>
                <option value="Not Witness" ${f.witness_status === 'Not Witness' ? 'selected' : ''}>Not Witness</option>
              </select>
              <input type="date" name="witness_date" value="${esc(f.witness_date)}">
            </div>
          </div>
          <div class="review-row">
            <div class="review-label">Benda uji <span class="en">Specimen</span></div>
            <div class="review-inline">
              <select name="specimen_status">
                <option value="" ${!f.specimen_status ? 'selected' : ''}>-</option>
                <option value="Taken" ${f.specimen_status === 'Taken' ? 'selected' : ''}>Taken</option>
                <option value="Not Taken" ${f.specimen_status === 'Not Taken' ? 'selected' : ''}>Not Taken</option>
              </select>
            </div>
          </div>
          <div class="review-row">
            <div class="review-label">Target penyelesaian LHU <span class="en">LHU completion target</span></div>
            <div class="review-inline">
              <input type="date" name="lhu_target_date" value="${esc(f.lhu_target_date)}">
            </div>
          </div>
          <div class="review-row">
            <div class="review-label">Penanganan LHU <span class="en">LHU handling</span></div>
            <div class="review-inline">
              <select name="lhu_handling">
                <option value="" ${!f.lhu_handling ? 'selected' : ''}>-</option>
                <option value="Taken by customer" ${f.lhu_handling === 'Taken by customer' ? 'selected' : ''}>Taken by customer</option>
                <option value="sent by PT Detech" ${f.lhu_handling === 'sent by PT Detech' ? 'selected' : ''}>sent by PT Detech</option>
              </select>
            </div>
          </div>
        </div>

        <div class="card">
          <p class="section-title">Coupon Test</p>
          <div id="couponRows"></div>
          <button type="button" class="btn" id="btnAddRow">+ Tambah Coupon Test</button>
        </div>

        <div class="card">
          <p class="section-title">Tanda Tangan</p>
          <div class="signature-columns">
            <div class="signature-column">
              <div class="field">
                <label>Nama Pelanggan <span class="en">Customer Name</span></label>
                <input type="text" name="customer_name" value="${esc(f.customer_name)}">
              </div>
              <div class="field">
                <label>Tanggal <span class="en">Customer Date</span></label>
                <input type="date" name="customer_date" value="${esc(f.customer_date)}">
              </div>
              <div class="field">
                ${signaturePadHtml('customer_signature', 'Tanda Tangan Pelanggan', 'Customer Signature', f.customer_signature)}
              </div>
            </div>
            <div class="signature-column">
              <div class="field">
                <label>Diterima Oleh <span class="en">Received By</span></label>
                <input type="text" name="received_by_name" value="${esc(f.received_by_name)}">
              </div>
              <div class="field">
                <label>Tanggal <span class="en">Received Date</span></label>
                <input type="date" name="received_by_date" value="${esc(f.received_by_date)}">
              </div>
              <div class="field">
                ${signaturePadHtml('received_by_signature', 'Tanda Tangan Penerima', 'Received By Signature', f.received_by_signature)}
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <p class="section-title">Konfirmasi Persetujuan</p>
          <label class="confirm-checkbox">
            <input type="checkbox" id="confirmationAgreed" ${f.confirmation_agreed ? 'checked' : ''}>
            <span>
              Saya menyatakan bahwa seluruh data pada formulir Tinjauan Permintaan Pengujian ini telah saya periksa dengan benar dan saya <strong>menyetujui</strong> pengajuan permintaan pengujian ini sesuai dengan persyaratan yang berlaku. Saya juga memahami bahwa laboratorium <strong>hanya menyimpan sampel/benda uji selama 14 (empat belas) hari</strong> setelah pengujian selesai, dan tidak bertanggung jawab atas sampel yang tidak diambil setelah periode tersebut.
              <span class="en">I confirm that all information on this Testing Requirements Review form has been checked and is correct, and I agree to submit this testing request in accordance with the applicable requirements. I also understand that the laboratory only retains samples/test specimens for 14 (fourteen) days after testing is completed, and is not responsible for samples not collected after that period.</span>
            </span>
          </label>
        </div>

        <div class="form-actions">
          <div>
            ${state.editingId ? `<button type="button" class="btn btn-danger" id="btnDelete">Hapus Permintaan</button>` : ''}
          </div>
          <div class="right">
            <button type="submit" class="btn" data-status="draft">Simpan sebagai Draft</button>
            <button type="submit" class="btn btn-primary" data-status="final">Simpan &amp; Finalisasi</button>
          </div>
        </div>
      </form>
    `;

    renderCouponRows();
    bindFormEvents();
    initSignaturePads();

    contentEl.querySelectorAll('[data-view-history]').forEach(btn =>
      btn.addEventListener('click', () => window.open(`/requests/history/${btn.dataset.viewHistory}/print`, '_blank')));
  }

  function signaturePadHtml(fieldKey, labelId, labelEn, dataUrl) {
    return `
      <label>${labelId} <span class="en">${labelEn}</span></label>
      <div class="signature-pad-wrap">
        <canvas class="signature-pad" data-sig="${fieldKey}" data-existing="${esc(dataUrl || '')}" width="600" height="180"></canvas>
        <button type="button" class="btn btn-sm" data-sig-clear="${fieldKey}">Hapus Tanda Tangan</button>
      </div>
    `;
  }

  function initSignaturePads() {
    contentEl.querySelectorAll('canvas.signature-pad').forEach(canvas => {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#1a1a2e';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      canvas.dataset.hasSignature = 'false';

      const existing = canvas.dataset.existing;
      if (existing) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.dataset.hasSignature = 'true';
        };
        img.src = existing;
      }

      function posFromEvent(e) {
        const rect = canvas.getBoundingClientRect();
        return {
          x: (e.clientX - rect.left) * (canvas.width / rect.width),
          y: (e.clientY - rect.top) * (canvas.height / rect.height)
        };
      }

      let drawing = false;
      canvas.addEventListener('pointerdown', e => {
        drawing = true;
        canvas.setPointerCapture(e.pointerId);
        const p = posFromEvent(e);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      });
      canvas.addEventListener('pointermove', e => {
        if (!drawing) return;
        const p = posFromEvent(e);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        canvas.dataset.hasSignature = 'true';
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(evt =>
        canvas.addEventListener(evt, () => { drawing = false; }));
    });

    contentEl.querySelectorAll('[data-sig-clear]').forEach(btn => {
      btn.addEventListener('click', () => {
        const canvas = contentEl.querySelector(`canvas[data-sig="${btn.dataset.sigClear}"]`);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        canvas.dataset.hasSignature = 'false';
        canvas.dataset.existing = '';
      });
    });
  }

  function renderCouponRows() {
    const wrap = document.getElementById('couponRows');
    wrap.innerHTML = state.couponRows.map((row, idx) => couponRowHtml(row, idx)).join('');

    wrap.querySelectorAll('[data-remove-row]').forEach(btn =>
      btn.addEventListener('click', () => {
        if (state.couponRows.length <= 1) { toast('Minimal harus ada 1 baris coupon test', 'error'); return; }
        state.couponRows.splice(Number(btn.dataset.removeRow), 1);
        renderCouponRows();
      }));

    // Baris Opsional/Lainnya Charpy tambahan (baris pertama tetap di charpy_optional_label/charpy_optional)
    wrap.querySelectorAll('[data-add-charpy-opt]').forEach(btn =>
      btn.addEventListener('click', () => {
        const rowIdx = btn.dataset.addCharpyOpt;
        const row = state.couponRows[Number(rowIdx)];
        row.charpy_optionals = [...charpyOptList(row), { label: '', value: '' }];
        renderCouponRows();
        const added = wrap.querySelectorAll(`[data-row="${rowIdx}"][data-charpy-opt-field="label"]`);
        if (added.length) added[added.length - 1].focus();
      }));
    wrap.querySelectorAll('[data-del-charpy-opt]').forEach(btn =>
      btn.addEventListener('click', () => {
        const [rowIdx, oi] = btn.dataset.delCharpyOpt.split(':').map(Number);
        const row = state.couponRows[rowIdx];
        row.charpy_optionals = charpyOptList(row).filter((_, i) => i !== oi);
        renderCouponRows();
      }));

    wrap.querySelectorAll('[data-add-other]').forEach(btn =>
      btn.addEventListener('click', () => {
        state.couponRows[Number(btn.dataset.addOther)].other_tests.push({ test_name: '', qty: '', method: '' });
        renderCouponRows();
      }));

    wrap.querySelectorAll('[data-remove-other]').forEach(btn =>
      btn.addEventListener('click', () => {
        const [rowIdx, otherIdx] = btn.dataset.removeOther.split(':').map(Number);
        state.couponRows[rowIdx].other_tests.splice(otherIdx, 1);
        renderCouponRows();
      }));
  }

  // Baris Opsional/Lainnya Charpy tambahan milik satu coupon (selalu array, aman untuk data lama)
  function charpyOptList(row) {
    return (Array.isArray(row.charpy_optionals) ? row.charpy_optionals : []).map(o => ({ label: (o && o.label) || '', value: (o && o.value) || '' }));
  }

  function couponRowHtml(row, idx) {
    const typeBoxes = COUPON_TYPES.map(t => `
      <label><input type="checkbox" data-row="${idx}" data-coupon-type="${t}" ${row.coupon_type.includes(t) ? 'checked' : ''}> ${t}</label>
    `).join('');

    const itemRows = row.test_items.map((ti, tIdx) => {
      const isCharpy = ti.test_name === 'Charpy Impact Test';
      const isHardness = ti.test_name === 'Hardness Test';
      return `
        <tr>
          <td><input type="checkbox" data-row="${idx}" data-item="${tIdx}" data-item-field="checked" ${ti.checked ? 'checked' : ''}></td>
          <td class="test-item-name">${esc(ti.test_name)}</td>
          <td style="width:48px;"><input type="text" data-row="${idx}" data-item="${tIdx}" data-item-field="qty" value="${esc(ti.qty)}" placeholder="Qty"></td>
          <td><input type="text" list="testMethodList" autocomplete="off" data-row="${idx}" data-item="${tIdx}" data-item-field="method" value="${esc(ti.method)}" placeholder="Metode tes"></td>
        </tr>
        ${isCharpy ? `
        <tr>
          <td></td>
          <td colspan="3">
            <div class="charpy-extra">
              <span>T&deg;</span><input type="text" data-row="${idx}" data-charpy="charpy_temp" value="${esc(row.charpy_temp)}">
              <span>WM</span><input type="text" data-row="${idx}" data-charpy="charpy_wm" value="${esc(row.charpy_wm)}">
              <span>BM</span><input type="text" data-row="${idx}" data-charpy="charpy_bm" value="${esc(row.charpy_bm)}">
              <span>HAZ</span><input type="text" data-row="${idx}" data-charpy="charpy_haz" value="${esc(row.charpy_haz)}">
              <span>FL</span><input type="text" data-row="${idx}" data-charpy="charpy_fl" value="${esc(row.charpy_fl)}">
              <span>FL+2</span><input type="text" data-row="${idx}" data-charpy="charpy_fl2" value="${esc(row.charpy_fl2)}">
              <input type="text" class="charpy-optional-label" data-row="${idx}" data-charpy="charpy_optional_label" value="${esc(row.charpy_optional_label)}" placeholder="Opsional/Lainnya"><input type="text" data-row="${idx}" data-charpy="charpy_optional" value="${esc(row.charpy_optional)}">
              ${charpyOptList(row).map((o, oi) => `<span class="charpy-opt-extra"><input type="text" class="charpy-optional-label" data-row="${idx}" data-charpy-opt="${oi}" data-charpy-opt-field="label" value="${esc(o.label)}" placeholder="Opsional/Lainnya"><input type="text" data-row="${idx}" data-charpy-opt="${oi}" data-charpy-opt-field="value" value="${esc(o.value)}"><button type="button" class="charpy-opt-del" data-del-charpy-opt="${idx}:${oi}" title="Hapus baris ini" aria-label="Hapus baris">&times;</button></span>`).join('')}
              <button type="button" class="btn btn-sm charpy-opt-add" data-add-charpy-opt="${idx}" title="Tambah baris Opsional/Lainnya">+ baris</button>
            </div>
          </td>
        </tr>` : ''}
        ${isHardness ? `
        <tr>
          <td></td>
          <td colspan="3">
            <div class="charpy-extra">
              <span>Jumlah Spot</span><input type="text" data-row="${idx}" data-charpy="hardness_spot" value="${esc(row.hardness_spot)}">
            </div>
          </td>
        </tr>` : ''}
      `;
    }).join('');

    const otherTestRows = row.other_tests.map((ot, oIdx) => `
      <tr>
        <td>${oIdx + 1}</td>
        <td><input type="text" list="otherTestNameList" autocomplete="off" data-row="${idx}" data-other="${oIdx}" data-other-field="test_name" value="${esc(ot.test_name)}" placeholder="Pilih / ketik nama pengujian">
          <div data-other-hint style="font-size:12px;margin-top:3px;">${otherHintHtml(ot.test_name, row)}</div></td>
        <td style="width:48px;"><input type="text" data-row="${idx}" data-other="${oIdx}" data-other-field="qty" value="${esc(ot.qty)}" placeholder="Qty"></td>
        <td><input type="text" list="testMethodList" autocomplete="off" data-row="${idx}" data-other="${oIdx}" data-other-field="method" value="${esc(ot.method)}" placeholder="Metode tes"></td>
        <td><button type="button" class="btn btn-sm btn-danger" data-remove-other="${idx}:${oIdx}">&#128465;</button></td>
      </tr>`).join('');

    return `
      <div class="coupon-row">
        <div class="coupon-row-header">
          <strong>Coupon Test #${idx + 1}</strong>
          ${row.row_no && state.formData && state.formData.work_order_id
            ? '<span class="muted" style="font-size:12px;" title="Hasil uji dan marking menempel pada nomor coupon">Terkunci: Work Order sudah dibuat</span>'
            : `<button type="button" class="btn btn-sm btn-danger" data-remove-row="${idx}">Hapus baris</button>`}
        </div>
        <div class="coupon-row-body">

          <div class="subcard">
            <p class="subcard-title">Jenis Coupon</p>
            <div class="checkbox-group">
              ${typeBoxes}
              <input type="text" style="width:140px;" placeholder="Lainnya (mis. Joint Pipe)" data-row="${idx}" data-coupon-type-other value="${esc(row.coupon_type_other)}">
            </div>
          </div>

          <div class="subcard-pair">
            <div class="subcard">
              <p class="subcard-title">Spesifikasi Material</p>
              <div class="field-grid">
                <div class="field">
                  <label>Material Type / Grade</label>
                  <input type="text" data-row="${idx}" data-field="material_type_grade" value="${esc(row.material_type_grade)}">
                </div>
                <div class="field">
                  <label>Material Size</label>
                  <input type="text" data-row="${idx}" data-field="material_size" value="${esc(row.material_size)}">
                </div>
                <div class="field">
                  <label>Outside Diameter (mm)</label>
                  <input type="text" data-row="${idx}" data-field="outside_diameter" value="${esc(row.outside_diameter)}">
                </div>
                <div class="field">
                  <label>Thickness (mm)</label>
                  <input type="text" data-row="${idx}" data-field="thickness" value="${esc(row.thickness)}">
                </div>
                <div class="field">
                  <label>Heat Number</label>
                  <input type="text" data-row="${idx}" data-field="heat_number" value="${esc(row.heat_number)}">
                </div>
              </div>
            </div>

            <div class="subcard">
              <p class="subcard-title">Data Pengelasan</p>
              <div class="field-grid">
                <div class="field">
                  <label>Welding Process</label>
                  <input type="text" list="weldingProcessList" autocomplete="off" placeholder="Pilih atau ketik baru..." data-row="${idx}" data-field="welding_process" value="${esc(row.welding_process)}">
                </div>
                <div class="field">
                  <label>Welding Position</label>
                  <input type="text" list="weldingPositionList" autocomplete="off" placeholder="Pilih atau ketik baru..." data-row="${idx}" data-field="welding_position" value="${esc(row.welding_position)}">
                </div>
                <div class="field">
                  <label>Ref. Code</label>
                  <input type="text" list="refCodeList" autocomplete="off" placeholder="Pilih atau ketik baru..." data-row="${idx}" data-field="ref_code" value="${esc(row.ref_code)}">
                </div>
                <div class="field">
                  <label>No WPS</label>
                  <input type="text" data-row="${idx}" data-field="no_wps" value="${esc(row.no_wps)}">
                </div>
                <div class="field">
                  <label>No PQR <span class="en">tercetak di Lembar Hasil Uji (form Weld)</span></label>
                  <input type="text" data-row="${idx}" data-field="pqr_no" value="${esc(row.pqr_no)}">
                </div>
                <div class="field">
                  <label>Welder's Name <span class="en">opsional, tercetak di Lembar Hasil Uji</span></label>
                  <input type="text" data-row="${idx}" data-field="welder_name" value="${esc(row.welder_name)}">
                </div>
              </div>
            </div>
          </div>

          <div class="subcard">
            <p class="subcard-title">Catatan</p>
            <div class="field-grid" style="grid-template-columns: 1fr; gap: 12px;">
              <div class="field">
                <label>Testing Purpose</label>
                <input type="text" data-row="${idx}" data-field="testing_purpose" value="${esc(row.testing_purpose)}">
              </div>
              <div class="field">
                <label>Note <span class="en">tercetak sebagai Remarks di Lembar Hasil Uji &amp; Berita Acara</span></label>
                <textarea data-row="${idx}" data-field="note">${esc(row.note)}</textarea>
              </div>
            </div>
          </div>

          <div class="subcard">
            <p class="subcard-title">Jenis Pengujian</p>
            <table class="test-items-table">
              <thead><tr><th></th><th>Jenis Pengujian</th><th>Jumlah</th><th>Metode Tes</th></tr></thead>
              <tbody>${itemRows}</tbody>
            </table>
          </div>

          <div class="subcard">
            <p class="subcard-title">Other Test <span class="en">(Tulis Manual)</span></p>
            <table class="test-items-table other-tests-table">
              <thead><tr><th>No.</th><th>Nama Pengujian</th><th>Qty</th><th>Metode Test</th><th>Aksi</th></tr></thead>
              <tbody>${otherTestRows}</tbody>
            </table>
            <button type="button" class="btn btn-sm" data-add-other="${idx}">+ Tambah Other Test</button>
          </div>

        </div>
      </div>
    `;
  }

  function bindFormEvents() {
    document.getElementById('btnAddRow').addEventListener('click', () => {
      state.couponRows.push(blankCouponRow());
      renderCouponRows();
    });

    contentEl.querySelectorAll('.yn-toggle button').forEach(btn => {
      btn.addEventListener('click', () => {
        const group = btn.closest('.yn-toggle');
        group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        group.dataset.value = btn.dataset.val;
      });
    });

    // delegated listeners for coupon row inputs
    document.getElementById('couponRows').addEventListener('input', handleCouponInput);
    document.getElementById('couponRows').addEventListener('change', handleCouponInput);

    // Perusahaan dan Atas Nama Perusahaan dipilih terpisah dari Master Customer (keduanya tidak bisa diketik):
    // Perusahaan mengisi telepon; Atas Nama Perusahaan mengisi ID Perusahaan dan alamat (keduanya tercetak di LHU).
    // Selama alamat Atas Nama belum ada di master, dipakai alamat Perusahaan. Alamat tetap bisa disesuaikan.
    document.getElementById('companyPick').addEventListener('change', e => {
      const name = e.target.value;
      if (!name) return;
      document.getElementById('companyInput').value = name;
      const c = CUSTOMERS.find(x => customerCompany(x) === name && (x.address || x.phone)) || CUSTOMERS.find(x => customerCompany(x) === name);
      const address = customerAddress(CUSTOMERS, document.getElementById('onBehalfOwnerInput').value) || customerAddress(CUSTOMERS, name);
      if (address) document.getElementById('addressInput').value = address;
      if (c && c.phone) document.getElementById('phoneInput').value = c.phone;
    });
    document.getElementById('ownerPick').addEventListener('change', e => {
      const c = CUSTOMERS.find(x => String(x.id) === e.target.value);
      if (!c) return;
      document.getElementById('customerIdInput').value = c.customer_id || '';
      document.getElementById('onBehalfOwnerInput').value = c.on_behalf_owner || '';
      const company = document.getElementById('companyInput').value;
      const own = customerAddress(CUSTOMERS, c.on_behalf_owner);
      const address = own || customerAddress(CUSTOMERS, company);
      if (address) document.getElementById('addressInput').value = address;
      if (!own && customerKey(c.on_behalf_owner) !== customerKey(company)) {
        toast(`Alamat ${c.on_behalf_owner} belum ada di Master Customer. Periksa isian Alamat, karena tercetak di LHU.`, 'error');
      }
    });

    const delBtn = document.getElementById('btnDelete');
    if (delBtn) delBtn.addEventListener('click', () => deleteRequest(state.editingId));

    document.getElementById('reqForm').addEventListener('submit', onSubmit);
    contentEl.querySelectorAll('button[type="submit"]').forEach(b => {
      b.addEventListener('click', () => { state.pendingStatus = b.dataset.status; });
    });
  }

  function handleCouponInput(e) {
    const t = e.target;
    const rowIdx = t.dataset.row;
    if (rowIdx === undefined) return;
    const row = state.couponRows[Number(rowIdx)];
    if (!row) return;

    if (t.dataset.couponType) {
      const val = t.dataset.couponType;
      if (t.checked) { if (!row.coupon_type.includes(val)) row.coupon_type.push(val); }
      else { row.coupon_type = row.coupon_type.filter(v => v !== val); }
    } else if (t.dataset.couponTypeOther !== undefined) {
      row.coupon_type_other = t.value;
    } else if (t.dataset.field) {
      row[t.dataset.field] = t.value;
    } else if (t.dataset.charpy) {
      row[t.dataset.charpy] = t.value;
    } else if (t.dataset.charpyOpt !== undefined) {
      row.charpy_optionals = charpyOptList(row);
      row.charpy_optionals[Number(t.dataset.charpyOpt)][t.dataset.charpyOptField] = t.value;
    } else if (t.dataset.item !== undefined) {
      const item = row.test_items[Number(t.dataset.item)];
      if (t.dataset.itemField === 'checked') item.checked = t.checked;
      else item[t.dataset.itemField] = t.value;
    } else if (t.dataset.other !== undefined) {
      row.other_tests[Number(t.dataset.other)][t.dataset.otherField] = t.value;
      const hint = t.dataset.otherField === 'test_name' && t.closest('td') && t.closest('td').querySelector('[data-other-hint]');
      if (hint) hint.innerHTML = otherHintHtml(t.value, row);
    }
  }

  function collectYN(form, name) {
    const group = form.querySelector(`.yn-toggle[data-field="${name}"]`);
    return group ? (group.dataset.value || '') : '';
  }

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());

    payload.uncertainty_clarification = collectYN(form, 'uncertainty_clarification');
    payload.capability_test_methods = collectYN(form, 'capability_test_methods');
    payload.contract_differences = collectYN(form, 'contract_differences');
    payload.equipment_availability = collectYN(form, 'equipment_availability');
    payload.status = state.pendingStatus || 'draft';
    payload.coupon_tests = state.couponRows;
    payload.confirmation_agreed = document.getElementById('confirmationAgreed').checked;

    if (payload.status === 'final' && !String(payload.company || '').trim()) {
      toast('Pilih Perusahaan dari Master Customer terlebih dahulu sebelum Finalisasi', 'error');
      return;
    }
    if (payload.status === 'final' && !String(payload.on_behalf_owner || '').trim()) {
      toast('Pilih Atas Nama Perusahaan dari Master Customer terlebih dahulu sebelum Finalisasi', 'error');
      return;
    }
    if (payload.status === 'final' && !payload.confirmation_agreed) {
      toast('Centang konfirmasi persetujuan terlebih dahulu sebelum Finalisasi', 'error');
      return;
    }

    contentEl.querySelectorAll('canvas.signature-pad').forEach(canvas => {
      payload[canvas.dataset.sig] = canvas.dataset.hasSignature === 'true' ? canvas.toDataURL('image/png') : '';
    });

    try {
      let saved;
      if (state.editingId) {
        saved = await api(`/api/requests/${state.editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        saved = await api('/api/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
      if (payload.status === 'final') {
        await loadWeldingProcesses();
        await loadWeldingPositions();
        await loadRefCodes();
        await loadCouponTypes();
        await loadTestMethods();
        await loadCustomers();
      }
      toast('Permintaan tersimpan', 'success');
      state.view = 'list';
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ---------- work order: list view ----------

  async function renderWorkOrderList() {
    pageTitle.textContent = 'Work Order';
    pageSubtitle.textContent = 'Work Order — DPI-LP-FR-25';
    topbarActions.innerHTML = '';

    contentEl.innerHTML = skeletonHtml('table');

    let rows = [];
    try {
      rows = await api('/api/work-orders');
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    if (!rows.length) {
      contentEl.innerHTML = `
        <div class="card empty-state">
          <p class="card-title">Belum ada Work Order</p>
          <p class="card-desc">Work Order dibuat dari Permintaan Uji yang sudah berstatus Final — buka menu
            Permintaan Uji lalu klik &ldquo;+ Work Order&rdquo; pada baris yang diinginkan.</p>
          <button class="btn btn-primary" id="btnGotoRequests">Buka Permintaan Uji</button>
        </div>`;
      document.getElementById('btnGotoRequests').addEventListener('click', () => {
        state.view = 'list'; state.editingId = null; render();
      });
      return;
    }

    contentEl.innerHTML = `
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Work Order</p>
          <p class="card-desc">${rows.length} Work Order tersimpan</p>
        </div>
        <div id="woTableArea"></div>
      </div>`;

    renderSearchablePaginatedTable({
      key: 'work-orders',
      containerEl: document.getElementById('woTableArea'),
      allRows: rows,
      searchFields: ['job_number', 'company', 'project_name'],
      searchPlaceholder: 'Cari No. Pekerjaan, Perusahaan, atau Nama Projek...',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr>
            <th>No. Pekerjaan</th><th>Perusahaan</th><th>Nama Projek</th><th>Tgl. Testing</th><th>Status</th><th></th>
          </tr></thead>
          <tbody>${pageRows.map(r => `
            <tr>
              <td><strong>${esc(r.job_number)}</strong></td>
              <td>${esc(r.company)}</td>
              <td>${esc(r.project_name)}</td>
              <td>${r.testing_date ? esc(r.testing_date) : '-'}</td>
              <td>${r.stage ? `${stageBadgeHtml(r.stage.label, r.stage.status)}<span class="muted stage-count">${r.stage.done_count}/${r.stage.total}</span>` : '<span class="muted">-</span>'}</td>
              <td>
                <div class="row-icons">
                ${iconBtn('open', 'Buka', `data-wo-edit="${r.id}"`)}
                ${iconBtn('pdf', 'Export PDF', `data-wo-pdf="${r.id}"`)}
                ${iconBtn('del', 'Hapus', `data-wo-del="${r.id}"`, { danger: true })}
                </div>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-wo-edit]').forEach(btn =>
          btn.addEventListener('click', () => openWorkOrderForm(btn.dataset.woEdit)));
        container.querySelectorAll('[data-wo-pdf]').forEach(btn =>
          btn.addEventListener('click', () => window.open(`/work-orders/${btn.dataset.woPdf}/print`, '_blank')));
        container.querySelectorAll('[data-wo-del]').forEach(btn =>
          btn.addEventListener('click', () => deleteWorkOrder(btn.dataset.woDel)));
      }
    });
  }

  async function deleteWorkOrder(id) {
    if (!confirm('Hapus Work Order ini? Tindakan tidak dapat dibatalkan.\n\nBerita Acara Witness pekerjaan ini tidak ikut terhapus.')) return;
    try {
      await api(`/api/work-orders/${id}`, { method: 'DELETE' });
      toast('Work Order dihapus', 'success');
      state.view = 'wo-list';
      render();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---------- work order: form view ----------

  async function openWorkOrderForm(id) {
    state.view = 'wo-form';
    state.woEditingId = id;
    contentEl.innerHTML = skeletonHtml('form');
    try {
      state.woData = await api(`/api/work-orders/${id}`);
    } catch (e) {
      toast(e.message, 'error');
      state.view = 'wo-list';
      render();
      return;
    }
    render();
  }

  // ---------- work order: detail view ----------
  // Urutan halaman: header projek -> progress bar -> informasi projek & work order ->
  // informasi sample/coupon -> informasi proses (detail tiap tahap) -> approval.
  // Tanggal testing dan info projek dibaca dari Permintaan Uji, tidak diisi ulang di sini.

  function fmtDateCell(value) {
    return value ? esc(formatDateOnly(value)) : '-';
  }

  function infoFactHtml(label, valueHtml) {
    return `<div class="info-fact"><span>${esc(label)}</span><strong>${valueHtml}</strong></div>`;
  }

  function stageBadgeHtml(label, status, id) {
    return `<span ${id ? `id="${id}"` : ''} class="stage-badge sb-${status}" title="${esc(label)} — ${esc(STAGE_STATUS_LABELS[status] || '')}"><i class="sb-dot"></i>${esc(label)}</span>`;
  }

  function currentStageInfo(stages) {
    const idx = stages.findIndex(s => !isStageDone(s.status));
    return stages[idx === -1 ? stages.length - 1 : idx];
  }

  function woHeroHtml(tr) {
    return `
      <div class="wo-hero">
        <div class="wo-hero-main">
          <div class="wo-hero-badges">
            <span id="woStageBadge" class="stage-badge sb-pending"><i class="sb-dot"></i>Memuat status...</span>
            ${tr.witness_status ? `<span class="wo-hero-tag">${esc(tr.witness_status)}</span>` : ''}
          </div>
          <h2 class="wo-hero-title">${esc(tr.project_name) || 'Projek tanpa nama'}</h2>
          <p class="wo-hero-company"><span aria-hidden="true">&#127970;</span> ${esc(tr.company) || '-'}</p>
        </div>
        <div class="wo-hero-tile">
          <span>No. Permintaan Uji</span>
          <strong>${esc(tr.job_number) || '-'}</strong>
        </div>
      </div>`;
  }

  // Keterangan tambahan untuk baris Jenis Pengujian tertentu (data dari form Permintaan Uji).
  function testExtraText(row, testName) {
    if (testName === 'Hardness Test' && row.hardness_spot) return `Jumlah spot: ${row.hardness_spot}`;
    if (testName === 'Charpy Impact Test') {
      const parts = [];
      if (row.charpy_temp) parts.push(`Suhu ${row.charpy_temp}`);
      [['WM', row.charpy_wm], ['BM', row.charpy_bm], ['HAZ', row.charpy_haz], ['FL', row.charpy_fl],
        ['FL+2', row.charpy_fl2], [row.charpy_optional_label || 'Opsional', row.charpy_optional],
        ...charpyOptList(row).map(o => [o.label || 'Opsional', o.value])]
        .forEach(([label, value]) => { if (value) parts.push(`${label} ${value}`); });
      return parts.join(' · ');
    }
    return '';
  }

  function couponTestsOf(row) {
    return [
      ...(row.test_items || []).filter(t => t.checked),
      ...(row.other_tests || []).filter(t => t.test_name)
    ];
  }

  const qtyNumber = q => parseInt(q, 10) || 0;

  // Ringkasan sekilas: berapa coupon, jenis pengujian, total qty, dan matriks
  // jenis pengujian x coupon (angka = qty) lengkap dengan total.
  function woSampleSummaryHtml(couponRows) {
    const names = [];
    TEST_TYPES.forEach(n => { if (couponRows.some(r => couponTestsOf(r).some(t => t.test_name === n))) names.push(n); });
    couponRows.forEach(r => couponTestsOf(r).forEach(t => { if (!names.includes(t.test_name)) names.push(t.test_name); }));
    if (!names.length) return '';

    const totalByCoupon = couponRows.map(r => couponTestsOf(r).reduce((sum, t) => sum + qtyNumber(t.qty), 0));
    const grandTotal = totalByCoupon.reduce((a, b) => a + b, 0);

    return `
      <div class="task-stats">
        <div class="task-stat">${statIcon('layers')}<b>${couponRows.length}</b><span>Coupon</span></div>
        <div class="task-stat">${statIcon('flask')}<b>${names.length}</b><span>Jenis pengujian</span></div>
        <div class="task-stat ok">${statIcon('beaker')}<b>${grandTotal}</b><span>Total qty spesimen</span></div>
      </div>
      <p class="matrix-title">Ringkasan Jenis Pengujian &times; Coupon <span class="en">(angka = qty)</span></p>
      <div class="task-table-wrap matrix-wrap"><table class="task-table info-table matrix-table">
        <thead><tr>
          <th>Jenis Pengujian</th>
          ${couponRows.map(r => `<th class="mx-col">Coupon #${esc(r.row_no)}<small>${esc(r.sample_marking) || '-'}</small></th>`).join('')}
          <th class="mx-col">Total</th>
        </tr></thead>
        <tbody>${names.map(name => {
          const cells = couponRows.map(r => couponTestsOf(r).find(t => t.test_name === name) || null);
          const total = cells.reduce((sum, t) => sum + (t ? qtyNumber(t.qty) : 0), 0);
          return `<tr>
            <td><strong>${esc(name)}</strong></td>
            ${cells.map(t => `<td class="mx-cell">${t ? `<span class="qty-pill">${esc(t.qty) || '&#10003;'}</span>` : '<span class="mx-empty">&ndash;</span>'}</td>`).join('')}
            <td class="mx-cell mx-total">${total}</td>
          </tr>`;
        }).join('')}</tbody>
        <tfoot><tr>
          <td>Total qty per coupon</td>
          ${totalByCoupon.map(n => `<td class="mx-cell">${n}</td>`).join('')}
          <td class="mx-cell mx-total">${grandTotal}</td>
        </tr></tfoot>
      </table></div>
      <p class="matrix-title" style="margin-top:22px;">Detail per Coupon</p>`;
  }

  function woCouponCardHtml(row) {
    const types = [...(row.coupon_type || [])];
    if (row.coupon_type_other) types.push(row.coupon_type_other);
    const specs = [
      ['Material / Grade', row.material_type_grade], ['Ukuran Material', row.material_size],
      ['Outside Diameter', row.outside_diameter], ['Tebal', row.thickness], ['Heat Number', row.heat_number],
      ['Proses Pengelasan', row.welding_process], ['Posisi Pengelasan', row.welding_position],
      ['Ref. Code', row.ref_code], ['No. WPS', row.no_wps], ['No. PQR', row.pqr_no], ['Tujuan Pengujian', row.testing_purpose]
    ].filter(([, value]) => value);
    const tests = couponTestsOf(row);
    const totalQty = tests.reduce((sum, t) => sum + qtyNumber(t.qty), 0);

    return `
      <div class="coupon-card">
        <div class="coupon-card-head">
          <span class="coupon-no">#${esc(row.row_no)}</span>
          <div class="coupon-title">
            <div class="coupon-types">${types.length
              ? types.map(t => `<span class="type-chip">${esc(t)}</span>`).join('')
              : '<span class="muted">Jenis coupon belum diisi</span>'}</div>
            <span class="muted">${tests.length} jenis pengujian &middot; total qty ${totalQty}</span>
          </div>
          <div class="field coupon-mark">
            <label>Sample Marking</label>
            <input type="text" data-row-no="${esc(row.row_no)}" data-sample-marking value="${esc(row.sample_marking)}">
          </div>
        </div>
        ${specs.length ? `<div class="info-facts coupon-specs">${specs.map(([label, value]) => infoFactHtml(label, esc(value))).join('')}</div>` : ''}
        ${row.note ? `<p class="coupon-note"><span>Catatan:</span> ${esc(row.note)}</p>` : ''}
        <div class="task-table-wrap coupon-tests"><table class="task-table info-table">
          <thead><tr><th>Jenis Pengujian</th><th>Qty</th><th>Metode / Standar</th><th>Keterangan</th></tr></thead>
          <tbody>${tests.map(t => `
            <tr>
              <td><strong>${esc(t.test_name)}</strong></td>
              <td><span class="qty-pill">${esc(t.qty) || '-'}</span></td>
              <td>${esc(t.method) || '-'}</td>
              <td>${esc(testExtraText(row, t.test_name)) || '-'}</td>
            </tr>`).join('') || '<tr><td colspan="4" class="muted">Belum ada Jenis Pengujian yang dipilih.</td></tr>'}
          </tbody>
          ${tests.length ? `<tfoot><tr><td>Total qty</td><td><span class="qty-pill qty-total">${totalQty}</span></td><td colspan="2"></td></tr></tfoot>` : ''}
        </table></div>
      </div>`;
  }

  function renderWorkOrderForm() {
    const wo = state.woData || {};
    const tr = wo.test_request || {};

    pageTitle.textContent = 'Work Order';
    pageSubtitle.textContent = `Work Order — ${tr.job_number || ''}`;
    topbarActions.innerHTML = `
      <button class="btn" id="btnWoBack">&larr; Kembali ke Daftar</button>
      <button type="button" class="btn" id="btnWoCouponLabels" title="Kertas penanda material per coupon; isi bisa diubah sebelum dicetak">Label Coupon</button>
      <button type="button" class="btn" id="btnWoExportPdf">Export PDF</button>
    `;
    document.getElementById('btnWoBack').addEventListener('click', () => { state.view = 'wo-list'; render(); });
    document.getElementById('btnWoCouponLabels').addEventListener('click', () =>
      window.open(`/work-orders/${state.woEditingId}/coupon-labels`, '_blank'));
    document.getElementById('btnWoExportPdf').addEventListener('click', () =>
      window.open(`/work-orders/${state.woEditingId}/print`, '_blank'));

    const couponRows = wo.coupon_tests || [];

    contentEl.innerHTML = `
      ${woHeroHtml(tr)}
      <div id="woBarSlot"></div>
      <form id="woForm">

        <div class="card">
          <p class="section-title">Informasi Projek &amp; Work Order <span class="en">(diambil dari Permintaan Uji)</span></p>
          <div class="info-facts info-facts-lg">
            ${infoFactHtml('Tgl. Request', fmtDateCell(tr.received_date))}
            ${infoFactHtml('Atas Nama Perusahaan', esc(tr.on_behalf_owner) || '-')}
            ${infoFactHtml('ID Perusahaan', esc(tr.customer_id) || '-')}
            ${infoFactHtml('Nomor PO', esc(tr.po_number) || '-')}
            ${infoFactHtml('Pelaksanaan Pengujian', esc(tr.witness_status) || '-')}
            ${infoFactHtml('Tgl. Testing', fmtDateCell(wo.testing_date))}
            ${infoFactHtml('Benda Uji', esc(tr.specimen_status) || '-')}
            ${infoFactHtml('Target Penyelesaian LHU', fmtDateCell(tr.lhu_target_date))}
            ${infoFactHtml('Penanganan LHU', esc(tr.lhu_handling) || '-')}
          </div>
          <div class="form-grid" style="margin-top:16px;">
            <div class="field">
              <label>Our Reference</label>
              <input type="text" name="our_reference" value="${esc(wo.our_reference)}">
            </div>
            <div class="field">
              <label>Contact Person</label>
              <input type="text" name="contact_person" value="${esc(wo.contact_person)}">
            </div>
          </div>
        </div>

        <div class="card">
          <p class="section-title">Informasi Sample / Coupon <span class="en">${couponRows.length} coupon &mdash; Sample Marking bisa diubah</span></p>
          ${woSampleSummaryHtml(couponRows)}
          ${couponRows.map(woCouponCardHtml).join('') || '<p class="muted">Tidak ada coupon test pada permintaan ini.</p>'}
        </div>

        <div id="woProgressSlot" data-wo-id="${esc(wo.id)}"></div>

        <div class="card">
          <p class="section-title">Approval <span class="en">untuk approval manual &mdash; Work Order otomatis Final setelah semua tahap proses selesai</span></p>
          <div class="signature-columns cols-3">
            <div class="signature-column">
              <div class="field">
                <label>Prepared by <span class="en">QA/QC Admin</span></label>
                <input type="text" name="prepared_by_name" value="${esc(wo.prepared_by_name)}">
              </div>
              <div class="field">
                ${signaturePadHtml('prepared_by_signature', 'Tanda Tangan', 'Signature', wo.prepared_by_signature)}
              </div>
            </div>
            <div class="signature-column">
              <div class="field">
                <label>Checked by <span class="en">QA/QC Manager</span></label>
                <input type="text" name="checked_by_name" value="${esc(wo.checked_by_name)}">
              </div>
              <div class="field">
                ${signaturePadHtml('checked_by_signature', 'Tanda Tangan', 'Signature', wo.checked_by_signature)}
              </div>
            </div>
            <div class="signature-column">
              <div class="field">
                <label>Approved by <span class="en">Technical Manager</span></label>
                <input type="text" name="approved_by_name" value="${esc(wo.approved_by_name)}">
              </div>
              <div class="field">
                ${signaturePadHtml('approved_by_signature', 'Tanda Tangan', 'Signature', wo.approved_by_signature)}
              </div>
            </div>
          </div>
          <div class="field" style="max-width: 260px; margin-top: 14px;">
            <label>Tanggal Approval <span class="en">Date</span></label>
            <input type="date" name="approval_date" value="${esc(wo.approval_date)}">
          </div>
        </div>

        <div class="form-actions">
          <div>
            <button type="button" class="btn btn-danger" id="btnWoDelete">Hapus Work Order</button>
          </div>
          <div class="right">
            <button type="submit" class="btn btn-primary">Simpan</button>
          </div>
        </div>
      </form>
    `;

    bindWorkOrderFormEvents();
    initSignaturePads();
    loadWoProgressInto(wo.id);
  }

  function bindWorkOrderFormEvents() {
    document.getElementById('btnWoDelete').addEventListener('click', () => deleteWorkOrder(state.woEditingId));
    document.getElementById('woForm').addEventListener('submit', onWorkOrderSubmit);
  }

  async function onWorkOrderSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());

    payload.sample_marks = Array.from(contentEl.querySelectorAll('[data-sample-marking]')).map(input => ({
      row_no: Number(input.dataset.rowNo),
      sample_marking: input.value
    }));

    contentEl.querySelectorAll('canvas.signature-pad').forEach(canvas => {
      payload[canvas.dataset.sig] = canvas.dataset.hasSignature === 'true' ? canvas.toDataURL('image/png') : '';
    });

    try {
      state.woData = await api(`/api/work-orders/${state.woEditingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      toast('Work Order tersimpan', 'success');
      state.view = 'wo-list';
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ---------- work order: tasks (Receiving .. Review & Approval) ----------
  // Enam tahap per Work Order. Baris kerja (coupon, jenis pengujian, qty, sample marking)
  // datang dari server yang menurunkannya dari Permintaan Uji — form tahap hanya mengisi
  // hasil di atasnya, jadi tidak ada data yang diketik ulang. Detail Work Order hanya
  // MENAMPILKAN progress; semua form pengisian ada di menu Tasks.

  const WO_STAGE_ICONS = {
    receiving: '&#128229;', preparation: '&#9879;', testing: '&#128202;',
    reporting: '&#128196;', review: '&#9989;', released: '&#128220;'
  };
  const STAGE_STATUS_LABELS = {
    pending: 'Belum Dimulai', draft: 'Berjalan', final: 'Selesai', rejected: 'Perlu Revisi', na: 'Tidak Berlaku'
  };
  const STAGE_STATUS_GLYPH = { pending: '&#9675;', draft: '&#9679;', final: '&#10003;', rejected: '!', na: '&ndash;' };
  const RECEIVE_CONDITIONS = ['Baik', 'Cacat / Rusak', 'Perlu Klarifikasi'];
  const TEST_STATUS_OPTIONS = [['', 'Belum'], ['proses', 'Sedang Diuji'], ['selesai', 'Selesai'], ['na', 'Tidak Perlu']];
  const TEST_EQUIPMENT = [
    'Universal Testing Machine (UTM)', 'Charpy Impact Machine', 'Hardness Tester',
    'Bend Test Machine', 'Optical Emission Spectrometer (OES)', 'PMI Analyzer', 'Metallurgical Microscope'
  ];
  const TEST_RESULT_OPTIONS = [['', 'Belum ada hasil'], ['accepted', 'Accepted'], ['rejected', 'Rejected'], ['na', 'Tanpa kriteria (N/A)']];

  const isStageDone = status => status === 'final' || status === 'na';

  function firstOpenStageKey(stages) {
    const open = stages.find(s => !isStageDone(s.status));
    return (open || stages[stages.length - 1]).key;
  }

  function stageDot(status, index) {
    return status === 'final' ? '&#10003;' : status === 'na' ? '&ndash;' : status === 'rejected' ? '!' : String(index + 1);
  }

  function stagePill(status) {
    return `<span class="st-pill st-${status}">${esc(STAGE_STATUS_LABELS[status] || status)}</span>`;
  }

  // ----- Detail Work Order: progress + info tiap tahap (hanya baca) -----

  function woInfoTableHtml(info) {
    if (!info.rows.length) return '';
    return `<div class="task-table-wrap"><table class="task-table info-table">
      <thead><tr>${info.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${info.rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  // Progress bar ringkas (tanpa info detail) di bawah header.
  function woProgressBarHtml(p) {
    return `
      <div class="card wo-bar-card">
        <div class="wo-bar-head">
          <div>
            <p class="card-title">Progress Pengerjaan</p>
            <p class="card-desc" style="margin:0;">${p.done_count} dari ${p.total} tahap selesai</p>
          </div>
          <div class="wo-progress-pct">${p.percent}%</div>
        </div>
        <div class="wo-seg-bar">
          ${p.stages.map((s, i) => `
            <div class="wo-seg st-${s.status}" title="${esc(s.label)} — ${esc(STAGE_STATUS_LABELS[s.status])}">
              <span class="wo-seg-fill"></span>
              <span class="wo-seg-label"><b>${i + 1}</b>${esc(s.label)}</span>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // Informasi proses secara detail (hanya baca), ditaruh di bawah informasi sample.
  function woProgressInfoHtml(p) {
    return `
      <div class="card wo-progress">
        <div class="wo-progress-head">
          <div>
            <p class="card-title">Informasi Proses</p>
            <p class="card-desc" style="margin-bottom:6px;">Rincian tiap tahap pengerjaan &mdash; hanya info, pengisian form ada di menu Tasks</p>
          </div>
          <button type="button" class="btn btn-sm btn-primary" data-wo-stage="${firstOpenStageKey(p.stages)}">Kerjakan di Tasks &rarr;</button>
        </div>
        <ol class="wo-flow">
          ${p.stages.map((s, i) => `
            <li class="wo-flow-item st-${s.status}">
              <span class="wo-flow-dot">${stageDot(s.status, i)}</span>
              <div class="wo-flow-body">
                <div class="wo-flow-top"><strong>${esc(s.label)}</strong>${stagePill(s.status)}</div>
                <p class="wo-flow-hint">${esc(s.hint)}</p>
                <p class="wo-flow-meta">PIC: <strong>${esc(s.pic) || '-'}</strong>${s.date ? ` &middot; ${esc(formatDateOnly(s.date))}` : ''} &middot; ${esc(s.summary)}</p>
                <details class="wo-flow-more">
                  <summary>Lihat detail</summary>
                  <div class="info-facts">${s.info.facts.map(f =>
                    `<div class="info-fact"><span>${esc(f.label)}</span><strong>${esc(f.value)}</strong></div>`).join('')}</div>
                  ${woInfoTableHtml(s.info)}
                </details>
              </div>
              <button type="button" class="btn btn-sm" data-wo-stage="${s.key}">Buka di Tasks</button>
            </li>`).join('')}
        </ol>
      </div>`;
  }

  async function loadWoProgressInto(woId) {
    const flowSlot = document.getElementById('woProgressSlot');
    const barSlot = document.getElementById('woBarSlot');
    if (!flowSlot) return;
    if (barSlot) barSlot.innerHTML = `<div class="card"><p class="muted">Memuat progress pengerjaan...</p></div>`;
    let progress = null;
    try {
      progress = await api(`/api/work-orders/${woId}/progress`);
    } catch (e) { /* progress adalah tambahan; form Work Order tetap bisa dipakai */ }

    const flow = document.getElementById('woProgressSlot');
    if (!flow || flow.dataset.woId !== String(woId)) return;   // halaman sudah berganti
    const bar = document.getElementById('woBarSlot');
    if (!progress) { if (bar) bar.innerHTML = ''; return; }

    if (bar) bar.innerHTML = woProgressBarHtml(progress);
    flow.innerHTML = woProgressInfoHtml(progress);
    const badge = document.getElementById('woStageBadge');
    if (badge) {
      const current = currentStageInfo(progress.stages);
      badge.outerHTML = stageBadgeHtml(current.label, current.status, 'woStageBadge');
    }
    flow.querySelectorAll('[data-wo-stage]').forEach(btn =>
      btn.addEventListener('click', () => openWoTask(woId, btn.dataset.woStage)));
  }

  // ----- Tasks: ruang kerja per Work Order (form tiap tahap) -----

  async function openWoTask(woId, key) {
    state.view = 'wo-task';
    contentEl.innerHTML = skeletonHtml('form');
    try {
      state.woTask = await api(`/api/work-orders/${woId}/tasks/${key}`);
    } catch (e) {
      toast(e.message, 'error');
      openWorkOrderForm(woId);
      return;
    }
    render();
  }

  function confirmLeaveTask() {
    return !state.woTaskDirty || confirm('Perubahan pada halaman ini belum disimpan. Tetap pindah halaman?');
  }

  function woPicSelect(current) {
    const names = WO_PICS.map(p => p.name);
    if (current && !names.includes(current)) names.push(current);
    return `<select name="pic"><option value="">-</option>${names.map(n =>
      `<option value="${esc(n)}" ${n === current ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  }

  // Pilihan segmented (radio). `attr` = atribut mentah, mis. data-f="received".
  function woSeg(name, attr, value, options) {
    return `<div class="seg">${options.map(([v, label]) => `
      <label class="seg-opt seg-${v || 'none'}"><input type="radio" name="${esc(name)}" ${attr} value="${esc(v)}" ${value === v ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</div>`;
  }

  function woSelectOptions(options, current) {
    return options.map(([v, label]) => `<option value="${esc(v)}" ${current === v ? 'selected' : ''}>${esc(label)}</option>`).join('');
  }

  function couponCellHtml(it) {
    return `<div class="task-id-cell"><strong>${esc(it.coupon_label)}</strong><span class="marking-chip">${esc(it.sample_marking) || 'belum ada marking'}</span></div>`;
  }

  function sheetBadge(status) {
    return status ? `<span class="badge badge-${status === 'final' ? 'final' : 'draft'}">Sheet ${status === 'final' ? 'Final' : 'Draft'}</span>` : '';
  }

  // Tombol menuju Lembar Hasil Uji tahap Testing (test_reports) — berbeda dari sheetActionHtml
  // yang menuju Pengecekan Spesimen (tahap Preparation). Selalu bisa dibuat asal baris punya Qty;
  // tidak digantung pada template PDF resmi seperti sheet Pengecekan Spesimen.
  function reportActionHtml(it) {
    if (it.report_id) return `<button type="button" class="btn btn-sm" data-open-report="${it.report_id}">Buka</button>`;
    if (!it.qty) return '<span class="muted">Qty belum diisi</span>';
    return `<button type="button" class="btn btn-sm btn-primary" data-create-report data-coupon="${esc(it.coupon_row_no)}" data-test="${esc(it.test_name)}">+ Buat Sheet</button>`;
  }

  function resultBadge(result) {
    if (result === 'accepted') return '<span class="badge badge-final">Accepted</span>';
    if (result === 'rejected') return '<span class="badge badge-draft">Rejected</span>';
    if (result === 'na') return '<span class="st-pill st-na">N/A</span>';
    return '<span class="st-pill st-pending">Belum</span>';
  }

  function receivingBodyHtml(t) {
    return `
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Penerimaan Sampel per Coupon <span class="en">(daftar otomatis dari Permintaan Uji)</span></p>
          <button type="button" class="btn btn-sm" id="btnMarkAllReceived">Tandai semua diterima (Baik)</button>
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon / Sample Marking</th><th>Diterima?</th><th>Kondisi</th><th>Catatan</th></tr></thead>
          <tbody>${t.items.map(it => `
            <tr data-task-row data-key="${esc(it.key)}">
              <td>${couponCellHtml(it)}</td>
              <td>${woSeg(`received-${it.key}`, 'data-f="received"', it.received, [['Y', 'Diterima'], ['N', 'Tidak']])}</td>
              <td><select data-f="condition"><option value="">-</option>${RECEIVE_CONDITIONS.map(c =>
                `<option ${it.condition === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
              <td><input type="text" data-f="note" value="${esc(it.note)}" placeholder="Catatan"></td>
            </tr>`).join('') || '<tr><td colspan="4" class="muted">Belum ada Coupon Test pada Permintaan Uji.</td></tr>'}
          </tbody>
        </table></div>
      </div>`;
  }

  // ---------- ikon kartu ringkasan (task-stat) ----------
  const STAT_ICONS = {
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5" opacity=".55"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6.2L4.6 18.4A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.7-3.1L14 9.2V3"/><path d="M7.5 15h9"/>',
    beaker: '<path d="M6 3h12"/><path d="M8 3v5l-3 9.5A3 3 0 0 0 7.9 21h8.2a3 3 0 0 0 2.9-3.5L16 8V3"/><path d="M6.2 14h11.6" /><circle cx="10.5" cy="17.2" r=".8"/><circle cx="14" cy="16.2" r=".8"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h4"/>',
    clipboardData: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 17v-3M12 17v-6M15 17v-4"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/>',
    fileCheck: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="m9 14.5 2 2 4-4"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 12h6M9 15h6M9 18h3"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.8"/>',
    xCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    play: '<circle cx="12" cy="12" r="9"/><path d="m10.2 8.6 5 3.4-5 3.4z"/>',
    hourglass: '<path d="M7 3h10M7 21h10"/><path d="M8 3v3.5L12 12l-4 5.5V21M16 3v3.5L12 12l4 5.5V21"/>',
    send: '<path d="m21 3-9.5 18-2.5-7.5L1.5 11z"/><path d="m21 3-12 10.5"/>',
    inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>'
  };
  function statIcon(key) {
    return `<i class="stat-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${STAT_ICONS[key] || STAT_ICONS.layers}</svg></i>`;
  }

  // ---------- tombol aksi berupa ikon ----------
  // Tombol di kolom aksi tabel hanya ikon (tooltip + aria-label berisi nama aksinya), supaya satu baris tidak
  // membengkak jadi dua-tiga baris tombol bertulisan. Atribut data-* tetap sama, jadi penangan klik tidak berubah.
  const ICON_PATHS = {
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-2 8a2 2 0 0 1-2 1.5H5A2 2 0 0 1 3 18z"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6"/><path d="m9.5 14.5 2.5 2.5 2.5-2.5"/>',
    wo: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="m9 13 2 2 4-4"/>',
    woNew: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M12 10v7M8.5 13.5h7"/>',
    del: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
    sheet: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/>',
    sheetNew: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6M9 14h6"/>',
    wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    detail: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    receive: '<path d="M4 13h4l1.5 3h5L16 13h4"/><path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7"/><path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="m9.5 9 2 2 3.5-3.5"/>',
    test: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
    review: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'
  };

  // kind: kunci ikon; label: nama aksi (tooltip); attrs: atribut tambahan mentah (mis. data-edit="5");
  // opts: { primary, danger, disabled }
  function iconBtn(kind, label, attrs, opts = {}) {
    const cls = ['icon-btn', opts.primary ? 'is-primary' : '', opts.danger ? 'is-danger' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" ${attrs || ''} title="${esc(label)}" aria-label="${esc(label)}"${opts.disabled ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[kind] || ''}</svg></button>`;
  }

  // ---------- modal daftar lengkap ----------
  function openListModal(title, subtitle, items) {
    closeListModal();
    const wrap = document.createElement('div');
    wrap.className = 'list-modal-backdrop';
    wrap.id = 'listModal';
    wrap.innerHTML = `<div class="list-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="list-modal-head"><div><strong>${esc(title)}</strong>${subtitle ? `<div class="muted" style="font-size:12px;">${esc(subtitle)}</div>` : ''}</div>
          <button type="button" class="list-modal-x" aria-label="Tutup" data-lm-close>&times;</button></div>
        <div class="list-modal-body"><div class="mk-list mk-list-full">${items.map(m => `<span class="mk-chip">${esc(m)}</span>`).join('')}</div></div>
        <div class="list-modal-foot"><span class="muted">${items.length} item</span>
          <span><button type="button" class="btn btn-sm" data-lm-copy>Salin semua</button> <button type="button" class="btn btn-sm btn-primary" data-lm-close>Tutup</button></span></div>
      </div>`;
    wrap.addEventListener('click', e => {
      if (e.target === wrap || e.target.closest('[data-lm-close]')) closeListModal();
      else if (e.target.closest('[data-lm-copy]')) {
        const btn = e.target.closest('[data-lm-copy]');
        const text = items.join('\n');
        const done = () => { btn.textContent = 'Tersalin'; setTimeout(() => { btn.textContent = 'Salin semua'; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => toast('Gagal menyalin', 'error'));
        else toast('Browser tidak mendukung salin otomatis', 'error');
      }
    });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', listModalKey);
    const first = wrap.querySelector('[data-lm-close]');
    if (first) first.focus();
  }
  function listModalKey(e) { if (e.key === 'Escape') closeListModal(); }
  function closeListModal() {
    const el = document.getElementById('listModal');
    if (el) el.remove();
    document.removeEventListener('keydown', listModalKey);
  }

  // satu pendengar untuk semua chip "+N lagi" (tabel dirender ulang sesering halaman berpindah)
  document.addEventListener('click', e => {
    const more = e.target.closest('[data-mk-more]');
    if (!more) return;
    let items = [];
    try { items = JSON.parse(more.getAttribute('data-mk-more')); } catch (err) { items = []; }
    openListModal(more.getAttribute('data-mk-title') || 'Specimen Marking', more.getAttribute('data-mk-sub') || '', items);
  });

  // Specimen Marking = Sample Marking + kode jenis pengujian + nomor urut (sama dengan Marking
  // Specimen di sheet Pengecekan Spesimen, jadi otomatis diteruskan ke sana).
  // Lebih dari MK_INLINE_MAX spesimen: tampil beberapa chip + tombol "+N lagi" yang membuka modal berisi semuanya,
  // supaya kolom tidak memanjang puluhan baris (mis. Qty 23).
  const MK_INLINE_MAX = 3;
  function markingChipsHtml(it) {
    if (it.markings && it.markings.length) {
      const all = it.markings;
      if (all.length <= MK_INLINE_MAX) return `<div class="mk-list">${all.map(m => `<span class="mk-chip">${esc(m)}</span>`).join('')}</div>`;
      const title = 'Specimen Marking' + (it.test_name ? ' — ' + it.test_name : '');
      const sub = [it.job_number, it.sample_marking].filter(Boolean).join(' · ');
      return `<div class="mk-list">${all.slice(0, MK_INLINE_MAX).map(m => `<span class="mk-chip">${esc(m)}</span>`).join('')}
        <button type="button" class="mk-chip mk-more" data-mk-more="${esc(JSON.stringify(all))}" data-mk-title="${esc(title)}" data-mk-sub="${esc(sub)}" title="Lihat semua ${all.length} Specimen Marking">+${all.length - MK_INLINE_MAX} lagi</button></div>`;
    }
    return it.qty
      ? '<span class="muted" title="Kode jenis pengujian ini belum diatur di Master Data > Kode Jenis Pengujian">Kode belum diatur</span>'
      : '<span class="muted">-</span>';
  }

  // Durasi antara dua waktu ("2 hari 3 jam 15 menit"); tanpa waktu selesai dihitung sampai sekarang.
  function fmtDurationID(startedAt, finishedAt) {
    if (!startedAt) return '-';
    const start = new Date(startedAt).getTime();
    const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '-';
    const min = Math.floor((end - start) / 60000);
    const parts = [];
    if (Math.floor(min / 1440)) parts.push(`${Math.floor(min / 1440)} hari`);
    if (Math.floor((min % 1440) / 60)) parts.push(`${Math.floor((min % 1440) / 60)} jam`);
    if (min % 60 || !parts.length) parts.push(`${min % 60} menit`);
    return parts.join(' ');
  }

  const MACHINING_LABELS = { belum: 'Belum machining', proses: 'Sedang machining', selesai: 'Machining selesai' };
  const MACHINING_PILL = { belum: 'st-pending', proses: 'st-draft', selesai: 'st-final' };
  const machiningPillHtml = status => `<span class="st-pill ${MACHINING_PILL[status] || 'st-pending'}">${esc(MACHINING_LABELS[status] || status)}</span>`;

  // Tombol menuju sheet untuk satu baris: Buka (sudah ada) / Buat Sheet (punya template) / -.
  // Sheet baru hanya bisa dibuat setelah machining selesai (item.machining_done === false = belum).
  function sheetActionHtml(it) {
    if (it.sheet_id) return `<button type="button" class="btn btn-sm" data-open-sheet="${it.sheet_id}">Buka Sheet</button>`;
    if (it.has_template && it.machining_done === false) {
      return '<button type="button" class="btn btn-sm" disabled title="Tim machining perlu menekan Selesai Machining dulu">Menunggu machining</button>';
    }
    if (it.has_template) {
      return `<button type="button" class="btn btn-sm btn-primary" data-create-sheet data-coupon="${esc(it.coupon_row_no)}" data-test="${esc(it.test_name)}">+ Buat Sheet</button>`;
    }
    return '<span class="muted" title="Isi Qty jenis pengujian ini di Permintaan Uji dulu">Qty belum diisi</span>';
  }

  // Preparation = Pengecekan Spesimen (marking, cutting, machining specimen): tidak ada form
  // di sini, statusnya mengikuti sheet. Semua coupon & jenis pengujian ditampilkan, termasuk yang
  // tidak punya template sheet (tetap di-marking, dipotong, dan di-machining).
  function preparationBodyHtml(t) {
    const { stage, items, stats } = t;
    const mc = t.extra.machining;
    const mcButtons = mc.status === 'belum'
      ? '<button type="button" class="btn btn-primary" data-machining="start">Mulai Machining</button>'
      : mc.status === 'proses'
        ? '<button type="button" class="btn btn-primary" data-machining="finish">Selesai Machining</button>'
        : (stats.created ? '' : '<button type="button" class="btn btn-sm" data-machining="reopen">Buka Kembali</button>');
    const mcHint = {
      belum: 'Tim machining menekan &ldquo;Mulai Machining&rdquo; saat pembuatan spesimen dimulai. Receiving harus sudah selesai.',
      proses: 'Pembuatan spesimen sedang dikerjakan. Tekan &ldquo;Selesai Machining&rdquo; bila semua spesimen sudah jadi.',
      selesai: 'Machining selesai — tim inspeksi sekarang dapat membuat dan mengisi sheet Pengecekan Spesimen.'
    }[mc.status];
    return `
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Machining Spesimen <span class="en">(pembuatan spesimen oleh tim machining)</span></p>
          <div>${mcButtons}</div>
        </div>
        <div class="info-facts">
          <div class="info-fact"><span>Status</span><strong>${machiningPillHtml(mc.status)}</strong></div>
          <div class="info-fact"><span>Dimulai</span><strong>${mc.started_at ? esc(formatDateTimeID(mc.started_at)) : '-'}</strong></div>
          <div class="info-fact"><span>Selesai</span><strong>${mc.finished_at ? esc(formatDateTimeID(mc.finished_at)) : '-'}</strong></div>
          <div class="info-fact"><span>${mc.status === 'proses' ? 'Berjalan selama' : 'Durasi pengerjaan'}</span><strong>${mc.started_at ? esc(fmtDurationID(mc.started_at, mc.finished_at)) : '-'}</strong></div>
          <div class="info-fact"><span>PIC Machining</span><strong>${esc(stage.pic) || '-'}</strong></div>
        </div>
        <p class="muted" style="margin:10px 0 0;">${mcHint}</p>
      </div>
      <div class="task-stats">
        <div class="task-stat">${statIcon('layers')}<b>${stats.coupons}</b><span>Coupon</span></div>
        <div class="task-stat">${statIcon('beaker')}<b>${stats.specimens}</b><span>Total spesimen</span></div>
        <div class="task-stat">${statIcon('file')}<b>${stats.required}</b><span>Sheet dibutuhkan</span></div>
        <div class="task-stat ok">${statIcon('fileCheck')}<b>${stats.finals}</b><span>Sheet Final</span></div>
      </div>
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Spesimen &amp; Marking <span class="en">(otomatis dari Permintaan Uji, diteruskan ke Pengecekan Spesimen)</span></p>
          <button type="button" class="btn btn-sm" id="btnGotoSpecimenList">Buka Pengecekan Spesimen</button>
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon / Sample Marking</th><th>Jenis Pengujian</th><th>Specimen Marking</th><th>Status Sheet</th><th></th></tr></thead>
          <tbody>${items.map(it => `
            <tr>
              <td>${couponCellHtml(it)}</td>
              <td><strong>${esc(it.test_name)}</strong><br><span class="muted">Qty ${esc(it.qty) || '-'}${it.method ? ' &middot; ' + esc(it.method) : ''}</span></td>
              <td>${markingChipsHtml(it)}</td>
              <td>${it.sheet_status
                ? `<span class="badge badge-${it.sheet_status === 'final' ? 'final' : 'draft'}">${it.sheet_status === 'final' ? 'Final' : 'Draft'}</span>`
                : (it.has_template ? '<span class="st-pill st-pending">Belum dibuat</span>' : '<span class="muted">-</span>')}</td>
              <td>${sheetActionHtml(it)}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada Jenis Pengujian yang dicentang pada Permintaan Uji.</td></tr>'}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <p class="section-title">Info Tahap Preparation</p>
        <form id="woPrepForm" class="form-grid">
          <div class="field"><label>PIC Preparation</label>${woPicSelect(stage.pic)}</div>
          <div class="field" style="justify-content:flex-end; align-items:flex-start;"><button type="submit" class="btn">Simpan PIC</button></div>
        </form>
        <p class="muted" style="margin-top:12px;">Status tahap ini otomatis: Berjalan begitu machining dimulai, dan Selesai bila semua sheet Pengecekan Spesimen yang dibutuhkan sudah dibuat dan berstatus Final.</p>
      </div>`;
  }

  // Status uji: dari Lembar Hasil Uji bila sudah ada (tidak bisa diubah di sini). Jenis pengujian yang punya Lembar
  // tapi belum dibuat hanya bisa ditandai Tidak Perlu; yang belum bisa dibuatkan Lembar (Qty kosong) tetap dipilih manual.
  function testStatusCellHtml(it) {
    const label = (TEST_STATUS_OPTIONS.find(o => o[0] === it.status) || TEST_STATUS_OPTIONS[0])[1];
    const pill = { selesai: 'st-final', proses: 'st-draft', na: 'st-pending' }[it.status] || 'st-pending';
    if (it.from_sheet) return `<span class="st-pill ${pill}" title="Mengikuti status Lembar Hasil Uji">${esc(label)}</span><input type="hidden" data-f="status" value="${esc(it.status)}">`;
    const opts = it.has_template ? TEST_STATUS_OPTIONS.filter(o => o[0] === '' || o[0] === 'na' || o[0] === it.status) : TEST_STATUS_OPTIONS;
    return `<select data-f="status">${woSelectOptions(opts, it.status)}</select>`;
  }

  function testingBodyHtml(t) {
    const s = t.stats;
    const manualRows = t.items.some(it => !it.from_sheet && !it.has_template);
    return `
      <datalist id="testEquipmentList">${[...new Set([...EQUIPMENT.map(eq => eq.name), ...TEST_EQUIPMENT])].map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      <div class="task-stats">
        <div class="task-stat">${statIcon('flask')}<b>${s.total}</b><span>Total pengujian</span></div>
        <div class="task-stat ok">${statIcon('checkCircle')}<b>${s.done}</b><span>Selesai</span></div>
        <div class="task-stat">${statIcon('play')}<b>${s.running}</b><span>Sedang diuji</span></div>
        <div class="task-stat">${statIcon('hourglass')}<b>${s.total - s.done - s.running}</b><span>Belum dimulai</span></div>
      </div>
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Pelaksanaan Pengujian <span class="en">(tanggal &amp; status uji otomatis dari Lembar Hasil Uji)</span></p>
          <div class="task-head-actions">
            <button type="button" class="btn btn-sm" id="btnGotoSpecimenList">Lihat Pengecekan Spesimen</button>
            ${manualRows ? '<button type="button" class="btn btn-sm" id="btnMarkAllTested">Tandai semua selesai</button>' : ''}
          </div>
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon / Sample Marking</th><th>Jenis Pengujian &amp; Specimen Marking</th><th>Tgl. Uji</th><th>Status</th><th>Lembar Hasil Uji</th></tr></thead>
          <tbody>${t.items.map(it => `
            <tr data-task-row data-key="${esc(it.key)}">
              <td>${couponCellHtml(it)}</td>
              <td class="test-cell">
                <strong>${esc(it.test_name)}</strong><br><span class="muted">Qty ${esc(it.qty) || '-'}${it.method ? ' &middot; ' + esc(it.method) : ''}</span>
                <div class="test-cell-mk">${markingChipsHtml(it)}</div>
                ${it.sheet_status ? `<div class="test-cell-sheet muted">Spesimen: ${it.sheet_status === 'final' ? 'Final' : 'Draft'}</div>` : ''}
              </td>
              <td>${it.tested_date ? esc(formatDateOnly(it.tested_date)) : '<span class="muted">-</span>'}
                <input type="hidden" data-f="tested_date" value="${esc(it.tested_date)}"></td>
              <td>${testStatusCellHtml(it)}
                <input type="hidden" data-f="equipment" value="${esc(it.equipment)}"><input type="hidden" data-f="note" value="${esc(it.note)}"></td>
              <td class="test-cell-report">${it.report_status ? `<div>${sheetBadge(it.report_status)}</div>` : ''}${reportActionHtml(it)}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada Jenis Pengujian yang dicentang pada Permintaan Uji.</td></tr>'}
          </tbody>
        </table></div>
      </div>`;
  }

  // Unduh banyak dokumen sekaligus (permintaan klien 2026-12): centang coupon, lalu satu dokumen gabungan dibuka di tab
  // baru (tiap coupon mulai di halaman baru, nomor halaman per dokumen) untuk dicetak / disimpan sebagai satu PDF.
  // Semua tercentang di awal, jadi "unduh semua" cukup satu klik. Nilai centang = No. baris coupon; untuk LHU "woId-rowNo".
  function bulkPickHtml(key, value) {
    return `<input type="checkbox" class="bulk-pick" data-bulk="${esc(key)}" value="${esc(value)}" checked aria-label="Pilih untuk diunduh">`;
  }
  function bulkAllHtml(key) {
    return `<input type="checkbox" class="bulk-pick" data-bulk-all="${esc(key)}" checked title="Pilih semua" aria-label="Pilih semua">`;
  }
  function bulkGoHtml(key, url) {
    return `<button type="button" class="btn btn-sm btn-primary" data-bulk-go="${esc(key)}" data-url="${esc(url)}">&#8681; Unduh Terpilih (<span data-bulk-count>0</span>)</button>`;
  }
  function bindBulkPick(root) {
    root.querySelectorAll('[data-bulk-go]').forEach(btn => {
      const key = btn.dataset.bulkGo;
      const picks = () => [...root.querySelectorAll(`input[data-bulk="${key}"]`)];
      const all = root.querySelector(`input[data-bulk-all="${key}"]`);
      const sync = () => {
        const on = picks().filter(c => c.checked).length;
        btn.querySelector('[data-bulk-count]').textContent = on;
        btn.disabled = !on;
        if (all) { all.checked = on === picks().length; all.indeterminate = on > 0 && on < picks().length; }
      };
      picks().forEach(c => c.addEventListener('change', sync));
      if (all) all.addEventListener('change', () => { picks().forEach(c => { c.checked = all.checked; }); sync(); });
      [btn, ...picks(), all].forEach(el => el && el.addEventListener('click', e => e.stopPropagation()));
      btn.addEventListener('click', () => {
        const vals = picks().filter(c => c.checked).map(c => c.value);
        if (!vals.length) return;
        if (btn.dataset.url) { window.open(btn.dataset.url + vals.join(','), '_blank', 'noopener'); return; }
        // LHU: nilai "woId-rowNo"; satu dokumen per Work Order (normalnya satu kelompok = satu Work Order)
        const byWo = new Map();
        vals.forEach(v => { const [wo, row] = v.split('-'); if (!byWo.has(wo)) byWo.set(wo, []); byWo.get(wo).push(row); });
        byWo.forEach((rows, wo) => window.open(`/work-orders/${wo}/lhu-print?rows=${rows.join(',')}`, '_blank', 'noopener'));
      });
      sync();
    });
  }

  // Reporting = Preliminary Report untuk customer (permintaan klien): unduh per coupon, catat tanggapan customer.
  // Hanya "Diterima" yang membuat tahap ini bisa diselesaikan dan lanjut ke Review & Approval internal.
  function reportingBodyHtml(t) {
    const s = t.stats;
    const cust = t.extra.customer || {};
    const nos = t.extra.report_nos || [];
    // Kartu unduhan di luar fieldset tahap: tetap bisa dicentang & diunduh walau tahap sudah terkunci
    return `</fieldset>
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Preliminary Report <span class="en">(untuk ditinjau customer &middot; tanpa logo KAN, ada watermark, tanpa tanda tangan approval)</span></p>
          ${nos.length > 1 ? bulkGoHtml('prelim', `/work-orders/${t.work_order.id}/preliminary?rows=`) : ''}
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr>${nos.length > 1 ? `<th class="bulk-col">${bulkAllHtml('prelim')}</th>` : ''}<th>No. Laporan</th><th>Coupon / Sample Marking</th><th></th></tr></thead>
          <tbody>${nos.map(r => `
            <tr>
              ${nos.length > 1 ? `<td class="bulk-col">${bulkPickHtml('prelim', r.coupon_row_no)}</td>` : ''}
              <td><strong>${esc(r.report_no) || '-'}</strong></td>
              <td>${esc(r.coupon_label)} <span class="marking-chip">${esc(r.sample_marking) || '-'}</span></td>
              <td style="text-align:right;"><a class="btn btn-sm btn-primary" href="${esc(r.preliminary_url)}" target="_blank" rel="noopener">Unduh Preliminary Report</a></td>
            </tr>`).join('') || '<tr><td colspan="3" class="muted">Belum ada coupon.</td></tr>'}
          </tbody>
        </table></div>
      </div>
      <fieldset class="task-fieldset"${t.locked || t.blocked_by ? ' disabled' : ''}>
      <div class="card">
        <p class="section-title">Tanggapan Customer <span class="en">atas Preliminary Report</span></p>
        <div class="field"><label>Status</label>
          ${woSeg('customer_status', '', cust.status || '', [['', 'Menunggu'], ['accepted', 'Diterima'], ['revision', 'Revisi'], ['rejected', 'Ditolak']])}
        </div>
        <div class="form-grid" style="margin-top:14px;">
          <div class="field"><label>Tanggal Tanggapan</label><input type="date" name="customer_date" value="${esc(cust.date)}"></div>
          <div class="field full"><label>Catatan Customer <span class="en">mis. bagian yang diminta direvisi / alasan ditolak</span></label><textarea name="customer_note">${esc(cust.note)}</textarea></div>
        </div>
        <p class="muted" style="margin:10px 0 0;">Revisi / Ditolak: perbaiki Lembar Hasil Uji di tahap Testing, unduh ulang Preliminary Report, lalu catat tanggapan customer yang baru. Hanya <strong>Diterima</strong> yang bisa lanjut ke Review &amp; Approval.</p>
      </div>` + `
      <div class="task-stats">
        <div class="task-stat">${statIcon('flask')}<b>${s.total}</b><span>Total pengujian</span></div>
        <div class="task-stat">${statIcon('clipboardData')}<b>${s.with_result}</b><span>Hasil terisi</span></div>
        <div class="task-stat ok">${statIcon('checkCircle')}<b>${s.accepted}</b><span>Accepted</span></div>
        <div class="task-stat bad">${statIcon('xCircle')}<b>${s.rejected}</b><span>Rejected</span></div>
      </div>
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Hasil Pengujian <span class="en">(hanya baca, dari Lembar Hasil Uji)</span></p>
          <button type="button" class="btn btn-sm" id="btnGotoTesting">Buka halaman Testing</button>
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon / Sample Marking</th><th>Jenis Pengujian</th><th>Tgl. Uji</th><th>Lembar Hasil Uji</th><th>Hasil</th></tr></thead>
          <tbody>${t.items.map(it => `
            <tr data-task-row data-key="${esc(it.key)}">
              <td>${couponCellHtml(it)}</td>
              <td><strong>${esc(it.test_name)}</strong><br><span class="muted">Qty ${esc(it.qty) || '-'}</span></td>
              <td>${it.tested_date ? esc(formatDateOnly(it.tested_date)) : '<span class="muted">-</span>'}</td>
              <td>${it.report_status ? sheetBadge(it.report_status) : '<span class="muted">-</span>'}</td>
              <td>${it.result ? resultBadge(it.result) : '<span class="muted">lihat Lembar</span>'}
                <input type="hidden" data-f="result" value="${esc(it.result)}"><input type="hidden" data-f="result_value" value="${esc(it.result_value)}"><input type="hidden" data-f="note" value="${esc(it.note)}"></td>
            </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada Jenis Pengujian yang dicentang pada Permintaan Uji.</td></tr>'}
          </tbody>
        </table></div>
      </div>`;
  }

  function reviewBodyHtml(t) {
    const s = t.extra.results_stats;
    const auto = t.extra.auto.map(a => `
      <div class="check-row ${a.ok ? 'ok' : 'bad'}">
        <span class="check-icon">${a.ok ? '&#10003;' : '&#10007;'}</span>
        <div class="check-text">${esc(a.label)}<span class="en">Otomatis dari data tahap sebelumnya</span></div>
        ${a.ok ? '<span class="st-pill st-final">Terpenuhi</span>' : '<span class="st-pill st-pending">Belum</span>'}
      </div>`).join('');
    const manual = t.extra.manual.map(m => `
      <div class="check-row ${m.value === 'Y' ? 'ok' : m.value === 'N' ? 'bad' : ''}">
        <span class="check-icon">${m.value === 'Y' ? '&#10003;' : m.value === 'N' ? '&#10007;' : '&#8226;'}</span>
        <div class="check-text">${esc(m.label)}<span class="en">Dicek manual oleh reviewer</span></div>
        ${woSeg(`check-${m.key}`, `data-check="${esc(m.key)}"`, m.value, [['Y', 'Ya'], ['N', 'Tidak']])}
      </div>`).join('');
    return `
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Laporan yang Diperiksa <span class="en">(hanya baca, dari tahap Reporting)</span></p>
          <span class="muted">No. Laporan: <strong>${esc(t.extra.report_no) || '-'}</strong></span>
        </div>
        <p class="muted" style="margin:0 0 10px;">Accepted ${s.accepted} &middot; Rejected ${s.rejected} &middot; Belum ada hasil ${s.total - s.with_result} &middot; dari ${s.total} pengujian</p>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon / Sample Marking</th><th>Jenis Pengujian</th><th>Tgl. Uji</th><th>Hasil</th><th>Nilai / Ringkasan</th></tr></thead>
          <tbody>${t.extra.results.map(it => `
            <tr>
              <td>${couponCellHtml(it)}</td>
              <td><strong>${esc(it.test_name)}</strong><br><span class="muted">Qty ${esc(it.qty) || '-'}</span></td>
              <td>${it.tested_date ? esc(formatDateOnly(it.tested_date)) : '-'}</td>
              <td>${resultBadge(it.result)}</td>
              <td>${esc(it.result_value) || '-'}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada pengujian.</td></tr>'}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <p class="section-title">Checklist Pemeriksaan <span class="en">${t.stats.ok} dari ${t.stats.total} butir terpenuhi</span></p>
        ${auto}${manual}
      </div>`;
  }

  // Tanda tangan otomatis: gambar, nama & jabatan dari akun yang sedang login (diunggah di Akun Saya)
  function autoSigPanelHtml(a, mode) {
    const u = AUTH.user;
    if (!u) return '<p class="muted" style="margin-top:10px;">Tanda tangan otomatis hanya bisa dipakai setelah login.</p>';
    const saved = mode === 'auto' && a.signature;
    const img = saved ? a.signature : (u.has_signature ? '/api/auth/signature?v=' + Date.now() : '');
    return `<div class="auto-sig">
      ${img ? `<img class="sig-preview" src="${img}" alt="Tanda tangan ${esc(u.name)}">` : '<p class="muted">Akun Anda belum punya gambar tanda tangan.</p>'}
      <div><strong>${esc(saved ? a.name : u.name)}</strong><br><span class="muted">${esc((saved ? a.title : u.job_title) || 'Jabatan belum diisi')}</span></div>
      <button type="button" class="btn btn-sm" data-open-account>Atur tanda tangan &amp; jabatan di Akun Saya</button>
    </div>`;
  }

  function approvalCardHtml(t) {
    const a = t.approval || {};
    const mode = a.sig_mode === 'auto' ? 'auto' : 'manual';
    // belum pernah disimpan: stempel aktif secara bawaan
    const stampOn = (a.status || a.name || a.signature) ? !!a.stamp : true;
    return `
      <div class="card">
        <p class="section-title">Approval <span class="en">— keputusan atas laporan</span></p>
        <div class="field"><label>Keputusan</label>
          ${woSeg('approval_status', '', a.status || '', [['', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak / Revisi']])}
        </div>
        <div class="field" style="margin-top:14px;"><label>Tanggal Approval <span class="en">Date</span></label><input type="date" name="approval_date" value="${esc(a.date)}" style="max-width:260px;"></div>
        <div class="field" style="margin-top:14px;"><label>Cara Tanda Tangan</label>
          ${woSeg('approval_sig_mode', 'data-sig-mode', mode, [['manual', 'Manual (digambar)'], ['auto', 'Otomatis (dari akun saya)']])}
        </div>
        <div data-sig-panel="manual" ${mode === 'manual' ? '' : 'hidden'}>
          <div class="form-grid" style="margin-top:14px;">
            <div class="field"><label>Nama Approver</label><input type="text" name="approver_name" value="${esc(a.name)}"></div>
            <div class="field"><label>Jabatan <span class="en">tercetak di bawah nama</span></label><input type="text" name="approver_title" value="${esc(a.title)}" placeholder="mis. Technical Manager"></div>
          </div>
          <div class="field" style="margin-top:14px;">${signaturePadHtml('approver_signature', 'Tanda Tangan', 'Signature', mode === 'manual' ? a.signature : '')}</div>
        </div>
        <div data-sig-panel="auto" ${mode === 'auto' ? '' : 'hidden'}>
          ${autoSigPanelHtml(a, mode)}
        </div>
        <div class="field" style="margin-top:14px;">
          <label class="check-inline"><input type="checkbox" name="approval_stamp" value="1" ${stampOn ? 'checked' : ''} ${AUTH.company_stamp || a.stamp_image ? '' : 'disabled'}> Bubuhkan stempel perusahaan pada LHU</label>
          ${AUTH.company_stamp || a.stamp_image
            ? `<img class="stamp-preview" src="${a.stamp && a.stamp_image ? a.stamp_image : '/api/company-stamp?v=' + Date.now()}" alt="Stempel perusahaan">`
            : '<span class="muted">Stempel perusahaan belum diunggah. Administrator mengunggahnya di Pengaturan &rsaquo; Stempel Perusahaan.</span>'}
        </div>
        <div class="field" style="margin-top:14px;"><label>Catatan Approval</label><textarea name="approval_notes">${esc(a.notes)}</textarea></div>
      </div>`;
  }

  // ----- Receiving: upload foto / dokumen evidence sample (belum / sudah dimarking) -----

  const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

  function fmtFileSize(bytes) {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  // Foto dari kamera bisa 5-12 MB; dikecilkan dulu supaya database tidak cepat penuh.
  // Foto unggahan dikecilkan di browser sebelum dikirim: sisi terpanjang maks. 2400 px, JPEG kualitas 88%. Cukup untuk
  // cetak tajam (~300 dpi) sampai selebar halaman A4, tapi file turun 70-90% dari foto HP (4000-8000 px, 3-8 MB).
  // Foto yang sudah kecil tidak diubah dan tidak pernah diperbesar; PDF/dokumen/lampiran mesin uji tidak disentuh.
  const PHOTO_MAX_SIDE = 2400;
  const PHOTO_QUALITY = 0.88;
  const PHOTO_KEEP_BYTES = 1.2 * 1024 * 1024;

  async function prepareEvidenceFile(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < PHOTO_KEEP_BYTES) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY));
      if (blob && blob.size < file.size) {
        return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
      }
    } catch (e) { /* pakai file asli */ }
    return file;
  }

  function evidenceTileHtml(f) {
    const url = `/api/work-order-files/${f.id}`;
    const isImage = f.mime_type.startsWith('image/');
    return `
      <div class="ev-tile">
        <a href="${url}" target="_blank" rel="noopener" class="ev-thumb" title="Buka ${esc(f.filename)}">
          ${isImage ? `<img src="${url}" alt="${esc(f.filename)}" loading="lazy">` : '<span class="ev-doc">PDF</span>'}
        </a>
        <div class="ev-meta"><span class="ev-name" title="${esc(f.filename)}">${esc(f.filename)}</span><small>${fmtFileSize(f.size_bytes)}</small></div>
        <button type="button" class="ev-del" data-ev-del="${f.id}" title="Hapus file" aria-label="Hapus file">&times;</button>
      </div>`;
  }

  function evidenceListHtml(label, files) {
    return `
      <div class="ev-list">
        <p class="ev-list-title">${esc(label)} <span>${files.length}</span></p>
        ${files.length ? `<div class="ev-tiles">${files.map(evidenceTileHtml).join('')}</div>` : '<p class="ev-empty">Belum ada file</p>'}
      </div>`;
  }

  function receivingEvidenceCardHtml() {
    return `
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Evidence Sample <span class="en">(foto / dokumen kondisi sampel, sebelum &amp; sesudah marking)</span></p>
          <button type="button" class="btn btn-sm" id="btnEvidencePrint">Cetak Lampiran Foto</button>
        </div>
        <input type="file" id="evFileInput" accept="image/*,application/pdf" multiple hidden>
        <div id="woEvidence"><p class="muted">Memuat evidence...</p></div>
        <p class="muted" style="margin-top:12px;">Format JPG / PNG / WEBP / GIF atau PDF, maksimal 10 MB per file. File langsung tersimpan saat diunggah (tidak perlu menekan Simpan).</p>
      </div>`;
  }

  function initReceivingEvidence(t) {
    const woId = t.work_order.id;
    const box = document.getElementById('woEvidence');
    const input = document.getElementById('evFileInput');
    if (!box || !input) return;
    const printBtn = document.getElementById('btnEvidencePrint');
    if (printBtn) printBtn.addEventListener('click', () => window.open(`/work-orders/${woId}/evidence/print`, '_blank'));
    let files = [];
    let target = null;

    const draw = () => {
      const forCoupon = (rowNo, state) => files.filter(f => f.coupon_row_no === rowNo && f.marking_state === state);
      const general = files.filter(f => f.coupon_row_no == null || !['before', 'after'].includes(f.marking_state));
      const couponGroups = t.items.map(it => `
        <div class="ev-group">
          <div class="ev-group-head">
            ${couponCellHtml(it)}
            <div class="ev-actions">
              <button type="button" class="btn btn-sm" data-ev-upload="${it.coupon_row_no}|before">+ Belum dimarking</button>
              <button type="button" class="btn btn-sm" data-ev-upload="${it.coupon_row_no}|after">+ Sudah dimarking</button>
            </div>
          </div>
          <div class="ev-lists">
            ${evidenceListHtml('Belum dimarking', forCoupon(it.coupon_row_no, 'before'))}
            ${evidenceListHtml('Sudah dimarking', forCoupon(it.coupon_row_no, 'after'))}
          </div>
        </div>`).join('');
      box.innerHTML = `
        ${couponGroups}
        <div class="ev-group">
          <div class="ev-group-head">
            <div class="task-id-cell"><strong>Dokumen umum</strong><span class="muted">Surat pengantar, berita acara, dll</span></div>
            <div class="ev-actions"><button type="button" class="btn btn-sm" data-ev-upload="|">+ Foto / Dokumen</button></div>
          </div>
          <div class="ev-lists">${evidenceListHtml('Dokumen umum', general)}</div>
        </div>`;

      box.querySelectorAll('[data-ev-upload]').forEach(btn => btn.addEventListener('click', () => {
        const [coupon, marking] = btn.dataset.evUpload.split('|');
        target = { coupon, marking };
        input.click();
      }));
      box.querySelectorAll('[data-ev-del]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Hapus file ini?')) return;
        try {
          await api(`/api/work-order-files/${btn.dataset.evDel}`, { method: 'DELETE' });
          files = files.filter(f => String(f.id) !== btn.dataset.evDel);
          draw();
        } catch (err) {
          toast(err.message, 'error');
        }
      }));
    };

    const load = async () => {
      try {
        files = (await api(`/api/work-orders/${woId}/files?task=receiving`)).files;
        draw();
      } catch (err) {
        box.innerHTML = `<p class="muted">Gagal memuat evidence: ${esc(err.message)}</p>`;
      }
    };

    // Upload langsung dikirim; jangan ikut menandai form tahap sebagai "belum disimpan".
    ['change', 'input'].forEach(evt => input.addEventListener(evt, e => e.stopPropagation()));
    input.addEventListener('change', async () => {
      const chosen = Array.from(input.files);
      input.value = '';
      if (!target || !chosen.length) return;
      const { coupon, marking } = target;
      box.classList.add('is-uploading');
      let uploaded = 0;
      for (const original of chosen) {
        const file = await prepareEvidenceFile(original);
        if (file.size > EVIDENCE_MAX_BYTES) { toast(`${original.name}: ukuran maksimal 10 MB`, 'error'); continue; }
        const qs = new URLSearchParams({ task: 'receiving', marking });
        if (coupon !== '') qs.set('coupon', coupon);
        try {
          await api(`/api/work-orders/${woId}/files?${qs}`, {
            method: 'POST',
            headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name) },
            body: file
          });
          uploaded += 1;
        } catch (err) {
          toast(`${original.name}: ${err.message}`, 'error');
        }
      }
      box.classList.remove('is-uploading');
      if (uploaded) toast(`${uploaded} file diunggah`, 'success');
      await load();
    });

    load();
  }

  function woTaskFormHtml(t) {
    const { stage, extra } = t;
    const canRevoke = t.lhu_issued && (!AUTH.enforced || (AUTH.user && AUTH.user.is_admin));
    const lockedBanner = t.locked
      ? `<div class="locked-banner"><span aria-hidden="true">&#128274;</span> <span>LHU sudah <strong>terbit</strong> (otomatis setelah Review &amp; Approval disetujui) &mdash; data Work Order terkunci. Dokumen LHU per coupon ada di menu Hasil &amp; Laporan.</span>
          ${canRevoke ? '<button type="button" class="btn btn-sm btn-danger" id="btnRevokeLhu" style="margin-left:auto;">Cabut LHU untuk revisi</button>' : '<span class="muted" style="margin-left:auto;">Revisi: minta Administrator mencabut LHU</span>'}</div>`
      : (t.blocked_by
        ? `<div class="locked-banner"><span aria-hidden="true">&#128274;</span> Tahap <strong>${esc(t.blocked_by)}</strong> belum selesai &mdash; tahap ${esc(stage.label)} baru bisa diisi setelah tahap sebelumnya diselesaikan.</div>`
        : '');
    const fieldsetOpen = `<fieldset class="task-fieldset"${t.locked || t.blocked_by ? ' disabled' : ''}>`;

    let extraFields = '';
    if (stage.key === 'receiving') {
      extraFields = `<div class="field"><label>Diserahkan oleh <span class="en">Delivered by</span></label><input type="text" name="delivered_by" value="${esc(extra.delivered_by)}" placeholder="Nama pengirim / kurir"></div>`;
    } else if (stage.key === 'reporting') {
      extraFields = `<div class="field full"><label>No. Laporan <span class="en">diketik di Lembar Hasil Uji, satu per coupon &middot; juga No. LHU</span></label>
        <div class="report-no-list">${(extra.report_nos || []).map(r => `<span class="report-no-chip"><strong>${esc(r.report_no) || '-'}</strong> <span class="muted">${esc(r.sample_marking) || 'Coupon #' + r.coupon_row_no}</span></span>`).join('') || '<span class="muted">-</span>'}</div></div>`;
    }
    const body = { receiving: receivingBodyHtml, testing: testingBodyHtml, reporting: reportingBodyHtml,
      review: reviewBodyHtml }[stage.key](t)
      + (stage.key === 'receiving' ? receivingEvidenceCardHtml() : '');

    return `
      ${lockedBanner}
      <form id="woTaskForm">
        ${fieldsetOpen}
          <div class="card">
            <p class="section-title">Info Tahap ${esc(stage.label)}</p>
            <div class="form-grid">
              <div class="field"><label>PIC ${esc(stage.label)}</label>${woPicSelect(stage.pic)}</div>
              <div class="field"><label>${esc(stage.date_label)}</label><input type="date" name="task_date" value="${esc(stage.task_date)}"></div>
              ${extraFields}
              <div class="field full"><label>Catatan Tahap</label><textarea name="notes">${esc(stage.notes)}</textarea></div>
            </div>
          </div>
          ${body}
          ${stage.kind === 'approval' ? approvalCardHtml(t) : ''}
          <div id="woTaskProblems"></div>
          <div class="form-actions">
            <div><span class="muted">${stage.updated_at ? 'Terakhir disimpan: ' + esc(formatDateTimeID(stage.updated_at)) : 'Belum pernah disimpan'}</span></div>
            <div class="right">
              <button type="submit" class="btn" data-status="draft">Simpan sebagai Draft</button>
              <button type="submit" class="btn btn-primary" data-status="final">Simpan &amp; Selesaikan Tahap</button>
            </div>
          </div>
        </fieldset>
      </form>`;
  }

  function woTaskRailHtml(t) {
    const { work_order: wo, stages, stage } = t;
    const done = stages.filter(s => isStageDone(s.status)).length;
    const pct = Math.round((done / stages.length) * 100);
    return `
      <aside class="card tw-rail">
        <div class="tw-rail-head">
          <span class="wo-task-eyebrow">Work Order</span>
          <strong>${esc(wo.job_number)}</strong>
          <span class="muted">${esc(wo.company) || '-'}</span>
          <span class="muted">${esc(wo.project_name) || '-'}</span>
          <div class="wo-progress-bar" style="margin-top:12px;"><div style="width:${pct}%"></div></div>
          <span class="muted">${done} dari ${stages.length} tahap selesai</span>
        </div>
        <nav class="tw-stages">
          ${stages.map((s, i) => `
            <button type="button" class="tw-stage st-${s.status}${s.key === stage.key ? ' active' : ''}" data-wo-stage="${s.key}">
              <span class="tw-stage-dot">${stageDot(s.status, i)}</span>
              <span class="tw-stage-text"><strong>${esc(s.label)}</strong><small>${esc(s.hint)}</small></span>
            </button>`).join('')}
        </nav>
      </aside>`;
  }

  function renderWoTask() {
    const t = state.woTask;
    if (!t) { state.view = 'wo-list'; render(); return; }
    state.woTaskDirty = false;
    const { work_order: wo, stage } = t;

    pageTitle.textContent = `Task ${stage.label}`;
    pageSubtitle.textContent = `Work Order ${wo.job_number}${wo.company ? ' · ' + wo.company : ''}`;
    topbarActions.innerHTML = `
      <button class="btn" id="btnTaskAll">Semua Tasks</button>
      <button class="btn" id="btnTaskBack">Detail Work Order</button>
    `;
    document.getElementById('btnTaskAll').addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      state.view = 'wo-tasks'; render();
    });
    document.getElementById('btnTaskBack').addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      openWorkOrderForm(wo.id);
    });

    contentEl.innerHTML = `
      <div class="tw">
        ${woTaskRailHtml(t)}
        <section class="tw-main">
          <div class="tw-stage-head">
            <span class="wo-stage-icon">${WO_STAGE_ICONS[stage.key]}</span>
            <div><h2>${esc(stage.label)}</h2><p class="muted">${esc(stage.hint)}</p></div>
            ${stagePill(stage.status)}
          </div>
          ${stage.kind === 'derived' ? preparationBodyHtml(t) : woTaskFormHtml(t)}
        </section>
      </div>
    `;

    contentEl.querySelectorAll('.tw-rail [data-wo-stage]').forEach(btn => btn.addEventListener('click', () => {
      if (btn.dataset.woStage === stage.key || !confirmLeaveTask()) return;
      openWoTask(wo.id, btn.dataset.woStage);
    }));
    contentEl.querySelectorAll('[data-open-sheet]').forEach(btn => btn.addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      openSpecimenForm(btn.dataset.openSheet);
    }));
    contentEl.querySelectorAll('[data-open-report]').forEach(btn => btn.addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      openTestReportForm(btn.dataset.openReport, wo.id, stage.key);
    }));
    contentEl.querySelectorAll('[data-create-report]').forEach(btn => btn.addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      createTestReportForRow(wo.id, btn.dataset.coupon, btn.dataset.test, stage.key);
    }));

    if (stage.kind === 'derived') bindWoPreparationEvents(t);
    else bindWoTaskFormEvents(t);
    bindSheetShortcuts(t);
    if (stage.key === 'receiving') initReceivingEvidence(t);
  }

  // ---------- Menu Witness (Berita Acara & Daftar Hadir Witness client) ----------
  // Modul sendiri di luar tahapan teknis (usul klien), tetap tertaut ke Job No.: pilih pekerjaan, data coupon & pengujian
  // terisi dari Permintaan Uji, lalu isi daftar hadir dan tanda tangan di layar. Nomor BA otomatis; nama peserta mengisi
  // Witnessed By di Lembar Hasil Uji; BA & Daftar Hadir ikut menjadi lampiran LHU coupon yang disaksikan.
  const WITNESS_DEFAULT_PLACE = 'Laboratorium Pengujian Material PT Detech Profesional Indonesia';
  const WITNESS_DEFAULT_SIGNER = { name: 'Fajar Pangestu, S.Tr.T.', title: 'Manager Teknis' };

  async function renderWitnessList() {
    pageTitle.textContent = 'Witness';
    pageSubtitle.textContent = 'Berita Acara & Daftar Hadir Witness client, tertaut ke Job No.';
    topbarActions.innerHTML = can('witness', 'create') ? '<button class="btn btn-primary" id="btnWitnessNew">+ Berita Acara Witness</button>' : '';
    const nb = document.getElementById('btnWitnessNew');
    if (nb) nb.addEventListener('click', () => openWitnessForm(null));
    contentEl.innerHTML = skeletonHtml('table');
    let sessions = [];
    try { sessions = (await api('/api/witness-sessions')).sessions || []; }
    catch (err) { contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat: ${esc(err.message)}</p></div>`; return; }
    sessions.forEach(x => { x._people = x.attendees.map(a => a.name + ' ' + a.company).join(' '); });
    contentEl.innerHTML = `
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Berita Acara Witness</p>
          <p class="card-desc">${sessions.length} sesi witness &mdash; BA &amp; Daftar Hadir ikut menjadi lampiran LHU coupon yang disaksikan</p>
        </div>
        <div id="witnessTableArea"></div>
      </div>`;
    renderSearchablePaginatedTable({
      key: 'witness',
      containerEl: document.getElementById('witnessTableArea'),
      allRows: sessions,
      searchFields: ['ba_no', 'job_number', 'company', 'project_name', '_people'],
      searchPlaceholder: 'Cari No. BA, Job No., perusahaan, proyek, atau nama saksi...',
      emptyHtml: '<p class="muted" style="padding:0 24px 16px;">Belum ada Berita Acara Witness.</p>',
      renderTableHtml: rows => `
        <table class="data-table witness-table">
          <thead><tr><th>No. Berita Acara</th><th>Tanggal</th><th>Job No. / Perusahaan</th><th>Peserta</th><th></th></tr></thead>
          <tbody>${rows.map(x => `<tr>
            <td><strong>${esc(x.ba_no)}</strong>${x.work_order_id ? (x.frozen ? '<br><span class="muted">Data sebelum Work Order dibuat ulang</span>' : '') : '<br><span class="muted">Work Order dihapus, data tetap tersimpan</span>'}</td>
            <td>${esc(formatDateOnly(x.session_date))}${x.session_time ? '<br><span class="muted">' + esc(x.session_time) + '</span>' : ''}</td>
            <td><strong>${esc(x.job_number)}</strong><br><span class="muted">${esc(x.company)}${x.project_name ? ' &middot; ' + esc(x.project_name) : ''}</span></td>
            <td>${x.attendees.length} orang<br><span class="muted">${esc(x.attendees.map(a => a.name).filter(Boolean).slice(0, 3).join(', '))}${x.attendees.length > 3 ? ', …' : ''}</span></td>
            <td class="witness-actions">
              <a class="btn btn-sm btn-primary" href="/witness-sessions/${x.id}/print" target="_blank" rel="noopener">Cetak BA + Daftar Hadir</a>
              <a class="btn btn-sm" href="/witness-sessions/${x.id}/print?doc=ba" target="_blank" rel="noopener">BA</a>
              <a class="btn btn-sm" href="/witness-sessions/${x.id}/print?doc=dh" target="_blank" rel="noopener">Daftar Hadir</a>
              ${can('witness', 'edit') ? `<button type="button" class="btn btn-sm" data-witness-edit="${x.id}">Edit</button>` : ''}
              ${can('witness', 'delete') ? `<button type="button" class="btn btn-sm btn-danger" data-witness-del="${x.id}">Hapus</button>` : ''}
            </td></tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: container => {
        container.querySelectorAll('[data-witness-edit]').forEach(b => b.addEventListener('click', () => openWitnessForm(Number(b.dataset.witnessEdit))));
        container.querySelectorAll('[data-witness-del]').forEach(b => b.addEventListener('click', async () => {
          if (!confirm('Hapus Berita Acara Witness ini beserta Daftar Hadirnya?')) return;
          try {
            await api(`/api/witness-sessions/${b.dataset.witnessDel}`, { method: 'DELETE' });
            toast('Berita Acara Witness dihapus', 'success');
            renderWitnessList();
          } catch (err) { toast(err.message, 'error'); }
        }));
      }
    });
  }

  // id = sesi yang diedit, atau null untuk BA baru (pilih Job No. dulu)
  async function openWitnessForm(id) {
    state.view = 'witness-form';
    syncNavActive();
    contentEl.innerHTML = skeletonHtml('form');
    try {
      if (id) {
        const sess = await api(`/api/witness-sessions/${id}`);
        state.witnessJob = sess.job;
        delete sess.job;
        state.witnessEdit = sess;
      } else {
        state.witnessJobs = (await api('/api/witness-jobs')).jobs || [];
        state.witnessJob = null;
        state.witnessEdit = null;
      }
    } catch (err) { toast(err.message, 'error'); state.view = 'witness-list'; render(); return; }
    renderWitnessForm();
  }

  function newWitnessSession(job) {
    return {
      id: null, ba_no: '', work_order_id: job.id, session_date: todayISODate(), session_time: '', place: WITNESS_DEFAULT_PLACE,
      agenda: 'Witness Pengujian Material ' + (job.company || ''), coupon_rows: [], test_keys: [], notes: '',
      detech_signer: { ...WITNESS_DEFAULT_SIGNER, signature: '' }, attendees: [{ name: '', company: job.company || '', phone: '', email: '', signature: '' }]
    };
  }

  // Pilihan yang disaksikan per jenis pengujian (klien 2026-12-17). Disimpan sebagai coupon_rows (coupon yang
  // disaksikan) + test_keys "row|Nama Uji" khusus coupon yang hanya sebagian jenis ujinya disaksikan; coupon tercentang
  // tanpa test_keys = semua jenis ujinya; tidak ada yang dicentang sama sekali = semua coupon & semua jenis uji.
  const wKey = (row, name) => row + '|' + name;
  function wTestChecked(ed, c, t) {
    if (!(ed.coupon_rows || []).includes(c.row) && !(ed.test_keys || []).some(k => k.startsWith(c.row + '|'))) return false;
    const own = (ed.test_keys || []).filter(k => k.startsWith(c.row + '|'));
    return !own.length || own.includes(wKey(c.row, t.test_name));
  }
  function wSetCoupon(ed, c, names) {
    ed.test_keys = (ed.test_keys || []).filter(k => !k.startsWith(c.row + '|'));
    ed.coupon_rows = (ed.coupon_rows || []).filter(r => r !== c.row);
    if (!names.length) return;
    ed.coupon_rows.push(c.row);
    ed.coupon_rows.sort((a, b) => a - b);
    if (names.length < c.tests.length) ed.test_keys.push(...names.map(n => wKey(c.row, n)));
  }

  function witnessJobHtml(job, ed, locked) {
    const any = (ed.coupon_rows || []).length || (ed.test_keys || []).length;
    const allOn = job.coupons.every(c => c.tests.every(t => wTestChecked(ed, c, t)));
    const box = (c, t, i) => `<td class="witness-chk"><input type="checkbox" data-wtest="${c.row}:${i}" ${wTestChecked(ed, c, t) ? 'checked' : ''} ${locked ? 'disabled' : ''} aria-label="Disaksikan: ${esc(c.label)} ${esc(t.test_name)}"></td>`;
    return `<div class="witness-job">
      <div class="witness-job-facts">
        <div><span>Job No.</span><b>${esc(job.job_number) || '-'}</b></div>
        <div><span>Perusahaan</span><b>${esc(job.company) || '-'}</b></div>
        <div><span>Atas Nama Perusahaan</span><b>${esc(job.on_behalf_owner) || '-'}</b></div>
        <div><span>PO No.</span><b>${esc(job.po_number) || '-'}</b></div>
        <div><span>Project Name</span><b>${esc(job.project_name) || '-'}</b></div>
      </div>
      <table class="data-table witness-job-table">
        <thead><tr><th>Report No.</th><th>Coupon &amp; Material</th><th>Jenis Pengujian</th><th>Jumlah Spesimen</th>
          <th class="witness-chk"><label title="Centang / kosongkan semua"><input type="checkbox" data-wtest-all ${any && allOn ? 'checked' : ''} ${locked ? 'disabled' : ''}><br>Disaksikan</label></th></tr></thead>
        <tbody>${job.coupons.map(c => (c.tests.length ? c.tests : [{ test_name: '-', qty: '' }]).map((t, i) => `<tr class="${any && c.tests.length && !wTestChecked(ed, c, t) ? 'witness-off' : ''}">
          ${i === 0 ? `<td rowspan="${c.tests.length || 1}">${esc(c.report_no) || '-'}</td><td rowspan="${c.tests.length || 1}"><strong>${esc(c.label)}</strong><br><span class="muted">${esc(c.material) || '-'}</span></td>` : ''}
          <td>${esc(t.test_name)}</td><td>${esc(t.qty) || '-'}</td>${c.tests.length ? box(c, t, i) : '<td></td>'}</tr>`).join('')).join('') || '<tr><td colspan="5" class="muted">Belum ada pengujian.</td></tr>'}</tbody>
      </table>
      <p class="muted" style="margin-top:6px;">Centang jenis pengujian yang disaksikan pada Berita Acara ini. Tidak dicentang satu pun = semua coupon &amp; jenis pengujian.</p>
    </div>`;
  }

  function renderWitnessForm() {
    const ed = state.witnessEdit, job = state.witnessJob;
    pageTitle.textContent = ed && ed.id ? 'Edit Berita Acara Witness' : 'Berita Acara Witness Baru';
    pageSubtitle.textContent = job ? `${job.job_number} · ${job.company}` : 'Pilih Job No. untuk memulai';
    topbarActions.innerHTML = '<button class="btn" id="btnWitnessBack">Kembali ke daftar</button>';
    document.getElementById('btnWitnessBack').addEventListener('click', () => {
      if (state.witnessEdit && !confirm('Tinggalkan halaman ini? Isian yang belum disimpan akan hilang.')) return;
      state.view = 'witness-list'; render();
    });
    if (!job) {
      contentEl.innerHTML = `<div class="card">
        <p class="section-title">Pilih Pekerjaan</p>
        <div class="field" style="max-width:640px;"><label>Job No. / Perusahaan / Proyek</label>
          <select id="witnessJobSel"><option value="">— Pilih Job No. —</option>${(state.witnessJobs || []).map(j => `<option value="${j.id}">${esc(j.job_number)} — ${esc(j.company)}${j.project_name ? ' · ' + esc(j.project_name) : ''}</option>`).join('')}</select></div>
        <p class="muted" style="margin-top:8px;">Data perusahaan, coupon, Report No., dan pengujian diambil dari Permintaan Uji pekerjaan itu.</p>
      </div>`;
      document.getElementById('witnessJobSel').addEventListener('change', async e => {
        if (!e.target.value) return;
        try {
          state.witnessJob = await api(`/api/witness-jobs/${e.target.value}`);
          state.witnessEdit = newWitnessSession(state.witnessJob);
          renderWitnessForm();
        } catch (err) { toast(err.message, 'error'); }
      });
      return;
    }
    contentEl.innerHTML = `
      <div class="card">
        <p class="section-title">Data Pekerjaan <span class="en">dari Permintaan Uji &amp; Work Order; tercetak di Berita Acara</span></p>
        ${ed.frozen && !job.locked ? `<div class="witness-frozen">Data di bawah adalah data sebelum Work Order-nya dihapus. Berita Acara tetap bisa diedit dan dicetak apa adanya.
          ${ed.work_order_id ? '<br><button type="button" class="btn btn-sm" id="btnWitnessRefresh">Pakai data coupon terbaru</button>' : '<br>Untuk memakai data coupon terbaru, buat dulu Work Order baru dari Permintaan Uji ini.'}</div>` : ''}
        <div id="witnessJobInfo">${witnessJobHtml(job, ed, job.locked)}</div>
      </div>
      <div class="card" id="witnessWrap"></div>`;
    renderWitnessEditor();
    // Berita Acara beku -> data Permintaan Uji sekarang. Nomor coupon bisa bergeser, jadi pilihan yang disaksikan dicentang ulang.
    const refresh = document.getElementById('btnWitnessRefresh');
    if (refresh) refresh.addEventListener('click', async () => {
      if (!confirm('Ganti data Berita Acara ini dengan data coupon terbaru? Pilihan yang disaksikan perlu dicentang ulang.')) return;
      try {
        state.witnessJob = await api(`/api/witness-jobs/${ed.work_order_id}`);
        Object.assign(ed, { frozen: false, refresh: true, coupon_rows: [], test_keys: [] });
        renderWitnessForm();
        toast('Data coupon terbaru dipakai. Centang yang disaksikan, lalu Simpan.', 'success');
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  function witnessPadHtml(key, dataUrl) {
    return `<div class="witness-pad"><canvas data-wpad="${key}" width="360" height="110"></canvas>
      <button type="button" class="btn btn-sm" data-wpad-clear="${key}">Ulang</button>${dataUrl ? '<span class="muted">tersimpan</span>' : ''}</div>`;
  }

  // Kanvas tanda tangan witness: isi tersimpan digambar ulang; coretan baru langsung disimpan ke state (PNG)
  function bindWitnessPads(get, set) {
    document.querySelectorAll('#witnessWrap canvas[data-wpad]').forEach(cv => {
      const key = cv.dataset.wpad;
      const ctx = cv.getContext('2d');
      const blank = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); };
      blank();
      ctx.strokeStyle = '#1a1a2e'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const existing = get(key);
      if (existing) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, cv.width, cv.height); img.src = existing; }
      const pos = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
      let drawing = false, drawn = false;
      cv.addEventListener('pointerdown', e => { drawing = true; cv.setPointerCapture(e.pointerId); const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
      cv.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); drawn = true; });
      const end = () => { if (drawing && drawn) set(key, cv.toDataURL('image/png')); drawing = false; };
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => cv.addEventListener(ev, end));
      const clr = document.querySelector(`#witnessWrap [data-wpad-clear="${key}"]`);
      if (clr) clr.addEventListener('click', () => { blank(); drawn = false; set(key, ''); });
    });
  }

  function renderWitnessEditor() {
    const wrap = document.getElementById('witnessWrap');
    const ed = state.witnessEdit, job = state.witnessJob;
    const coupons = job.coupons;
    const locked = job.locked;
    const companies = [...new Set([job.company, ...CUSTOMERS.map(customerCompany)].filter(Boolean))];
    wrap.innerHTML = `
      ${locked ? '<p class="witness-locked">LHU pekerjaan ini sudah terbit, jadi data witness terkunci (hanya bisa dilihat dan dicetak).</p>' : ''}
      <form id="witnessForm">
        <fieldset class="task-fieldset" ${locked ? 'disabled' : ''}>
        <div class="form-grid">
          <div class="field"><label>No. Berita Acara <span class="en">otomatis</span></label><input type="text" name="ba_no" value="${esc(ed.ba_no)}" ${ed.id ? '' : 'disabled placeholder="dibuat otomatis saat disimpan"'}></div>
          <div class="field"><label>Tanggal Witness</label><input type="date" name="session_date" value="${esc(ed.session_date)}"></div>
          <div class="field"><label>Waktu</label><input type="text" name="session_time" value="${esc(ed.session_time)}" placeholder="mis. 10.00 WIB"></div>
          <div class="field"><label>Tempat</label><input type="text" name="place" value="${esc(ed.place)}"></div>
          <div class="field full"><label>Agenda</label><input type="text" name="agenda" value="${esc(ed.agenda)}"></div>
        </div>
        <p class="subcard-title" style="margin-top:14px;">Coupon yang disaksikan <span class="en">centang coupon = semua jenis pengujiannya; pilih per jenis pengujian di tabel Data Pekerjaan</span></p>
        <div class="witness-coupons">${coupons.map(c => `<label class="chk"><input type="checkbox" data-wcoupon="${c.row}"> ${esc(c.label)}${c.report_no ? ' <span class="muted">(' + esc(c.report_no) + ')</span>' : ''}<span class="muted witness-coupon-count" data-wcount="${c.row}"></span></label>`).join('') || '<span class="muted">Belum ada coupon pada pekerjaan ini.</span>'}</div>

        <p class="subcard-title" style="margin-top:14px;">Daftar Hadir <span class="en">nama &amp; perusahaan juga mengisi Witnessed By di Lembar Hasil Uji yang masih kosong</span></p>
        <div class="witness-people">${ed.attendees.map((a, i) => `
          <div class="witness-person">
            <div class="witness-person-no">${i + 1}</div>
            <div class="form-grid">
              <div class="field"><label>Nama</label><input type="text" data-watt="${i}" data-f="name" value="${esc(a.name)}"></div>
              <div class="field"><label>Perusahaan</label><input type="text" data-watt="${i}" data-f="company" value="${esc(a.company)}" list="witnessCompanyList"></div>
              <div class="field"><label>No. HP</label><input type="tel" data-watt="${i}" data-f="phone" value="${esc(a.phone)}"></div>
              <div class="field"><label>Email</label><input type="email" data-watt="${i}" data-f="email" value="${esc(a.email)}"></div>
            </div>
            <div class="witness-sign"><label>Tanda Tangan</label>${witnessPadHtml('a' + i, a.signature)}</div>
            <button type="button" class="btn btn-sm btn-danger witness-person-del" data-watt-del="${i}" aria-label="Hapus peserta">&times;</button>
          </div>`).join('')}</div>
        <button type="button" class="btn btn-sm" id="btnWitnessPerson">+ Tambah peserta</button>

        <p class="subcard-title" style="margin-top:16px;">Penanda tangan PT Detech Profesional Indonesia <span class="en">di Berita Acara</span></p>
        <div class="witness-person witness-signer">
          <div class="form-grid">
            <div class="field"><label>Nama</label><input type="text" data-wsigner="name" value="${esc(ed.detech_signer.name)}"></div>
            <div class="field"><label>Jabatan</label><input type="text" data-wsigner="title" value="${esc(ed.detech_signer.title)}"></div>
          </div>
          <div class="witness-sign"><label>Tanda Tangan <span class="en">opsional</span></label>${witnessPadHtml('signer', ed.detech_signer.signature)}</div>
        </div>
        </fieldset>
        <div class="form-actions">
          <div>${ed.id ? `<a class="btn" href="/witness-sessions/${ed.id}/print" target="_blank" rel="noopener">Cetak BA + Daftar Hadir</a>` : ''}</div>
          <div class="right">${locked ? '' : '<button type="submit" class="btn btn-primary">Simpan Berita Acara Witness</button>'}</div>
        </div>
      </form>
      <datalist id="witnessCompanyList">${companies.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;

    const form = document.getElementById('witnessForm');
    const syncHead = () => ['ba_no', 'session_date', 'session_time', 'place', 'agenda'].forEach(k => { if (!form.elements[k].disabled) ed[k] = form.elements[k].value; });
    form.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.watt !== undefined) ed.attendees[Number(el.dataset.watt)][el.dataset.f] = el.value;
      else if (el.dataset.wsigner) ed.detech_signer[el.dataset.wsigner] = el.value;
      else if (el.dataset.wcoupon) {
        const c = coupons.find(x => x.row === Number(el.dataset.wcoupon));
        if (c) wSetCoupon(ed, c, el.checked ? c.tests.map(t => t.test_name) : []);
        if (c && el.checked && !c.tests.length && !ed.coupon_rows.includes(c.row)) { ed.coupon_rows.push(c.row); ed.coupon_rows.sort((a, b) => a - b); }
        syncWitnessSel();
      } else syncHead();
    });
    // centang per jenis pengujian di tabel Data Pekerjaan (di luar form); onchange supaya tidak terpasang ganda
    document.getElementById('witnessJobInfo').onchange = e => {
      const el = e.target;
      if (locked || el.type !== 'checkbox') return;
      if (el.dataset.wtestAll !== undefined) {
        coupons.forEach(c => wSetCoupon(ed, c, el.checked ? c.tests.map(t => t.test_name) : []));
      } else if (el.dataset.wtest) {
        const [row, idx] = el.dataset.wtest.split(':').map(Number);
        const c = coupons.find(x => x.row === row);
        if (!c) return;
        const names = c.tests.filter((t, i) => (i === idx ? el.checked : wTestChecked(ed, c, t))).map(t => t.test_name);
        wSetCoupon(ed, c, names);
      } else return;
      syncWitnessSel();
    };
    function syncWitnessSel() {
      document.getElementById('witnessJobInfo').innerHTML = witnessJobHtml(job, ed, locked);
      coupons.forEach(c => {
        const box = form.querySelector(`[data-wcoupon="${c.row}"]`);
        if (!box) return;
        const on = c.tests.filter(t => wTestChecked(ed, c, t)).length;
        box.checked = c.tests.length ? on > 0 : ed.coupon_rows.includes(c.row);
        box.indeterminate = on > 0 && on < c.tests.length;
        const cnt = form.querySelector(`[data-wcount="${c.row}"]`);
        if (cnt) cnt.textContent = on > 0 && on < c.tests.length ? ` · ${on} dari ${c.tests.length} jenis uji` : '';
      });
    }
    syncWitnessSel();
    if (locked) return;
    bindWitnessPads(
      key => (key === 'signer' ? ed.detech_signer.signature : (ed.attendees[Number(key.slice(1))] || {}).signature),
      (key, val) => { if (key === 'signer') ed.detech_signer.signature = val; else ed.attendees[Number(key.slice(1))].signature = val; });
    document.getElementById('btnWitnessPerson').addEventListener('click', () => {
      syncHead();
      ed.attendees.push({ name: '', company: (ed.attendees[ed.attendees.length - 1] || {}).company || '', phone: '', email: '', signature: '' });
      renderWitnessEditor();
    });
    form.querySelectorAll('[data-watt-del]').forEach(b => b.addEventListener('click', () => {
      syncHead();
      ed.attendees.splice(Number(b.dataset.wattDel), 1);
      if (!ed.attendees.length) ed.attendees.push({ name: '', company: '', phone: '', email: '', signature: '' });
      renderWitnessEditor();
    }));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      syncHead();
      const people = ed.attendees.filter(a => a.name.trim() || a.company.trim());
      if (!people.length) { toast('Isi minimal satu peserta', 'error'); return; }
      if (people.some(a => !a.name.trim())) { toast('Nama peserta wajib diisi', 'error'); return; }
      try {
        const saved = await api(ed.id ? `/api/witness-sessions/${ed.id}` : `/api/work-orders/${job.id}/witness`, {
          method: ed.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...ed, attendees: people })
        });
        toast(`Berita Acara ${saved.ba_no} tersimpan${saved.filled_reports ? ` · Witnessed By terisi di ${saved.filled_reports} Lembar` : ''}`, 'success');
        state.witnessEdit = null;
        state.view = 'witness-list';
        render();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  // Pintasan ke modul Pengecekan Spesimen dari Preparation & Testing. "Buat Sheet" membawa
  // Permintaan Uji + coupon + jenis pengujian ke wizard pembuat sheet.
  function bindSheetShortcuts(t) {
    const go = (prefill) => {
      if (!confirmLeaveTask()) return;
      state.view = 'specimen-list';
      if (prefill) {
        state.specimenCreatorOpen = true;
        state.specimenCreatorPrefill = { requestId: t.work_order.test_request_id, ...prefill };
      }
      render();
    };
    const list = document.getElementById('btnGotoSpecimenList');
    if (list) list.addEventListener('click', () => go(null));
    contentEl.querySelectorAll('[data-create-sheet]').forEach(btn => btn.addEventListener('click', () =>
      go({ couponRowNo: btn.dataset.coupon, testName: btn.dataset.test })));
  }

  // ---------- Lembar Hasil Uji (tahap Testing) ----------
  // Beda dari Pengecekan Spesimen (marking/cutting/machining, milik tahap Preparation): sheet ini
  // langsung berfungsi sebagai Laporan Hasil Uji — sekali diisi & difinalisasi, halaman yang sama
  // yang diekspor jadi PDF. category='bending' memakai isian sesuai form resmi Detech
  // (DE.1/TR/02/BEND.SEC); kategori lain memakai isian umum sampai form resminya ada.

  const RESULT_OPTIONS = [['', 'Belum ada hasil'], ['accepted', 'Accepted'], ['rejected', 'Rejected']];

  async function createTestReportForRow(woId, couponRowNo, testName, stageKey) {
    try {
      const created = await api(`/api/work-orders/${woId}/test-reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coupon_row_no: Number(couponRowNo), test_name: testName })
      });
      toast('Lembar Hasil Uji dibuat', 'success');
      openTestReportLoaded(created, woId, stageKey);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function openTestReportForm(id, woId, stageKey) {
    state.view = 'test-report-form';
    contentEl.innerHTML = skeletonHtml('form');
    try {
      const data = await api(`/api/test-reports/${id}`);
      openTestReportLoaded(data, woId, stageKey);
    } catch (e) {
      toast(e.message, 'error');
      openWoTask(woId, stageKey);
    }
  }

  function openTestReportLoaded(data, woId, stageKey) {
    state.view = 'test-report-form';
    state.testReport = data;
    state.testReportElements = { ...((data.fields || {}).elements || {}) };
    state.testReportElExtra = [...((data.fields || {}).extra_elements || [])];
    state.testReportElOrder = [...((data.fields || {}).element_order || [])];
    ferriteStateOf(data.fields);
    state.testReportHard = hardStateOf(data.fields);
    specStateOf(data);
    fwbCritStateOf(data.fields);
    macroPatStateOf(data.fields);
    state.testReportCorr = JSON.parse(JSON.stringify((data.fields || {}).corr || {})); state.testReportCorrIdx = 0;
    state.testReportHicLog = JSON.parse(JSON.stringify((data.fields || {}).hic_log || []));
    state.testReportPhotoSlots = new Set(data.photos || []);
    state.testReportPhotoVer = {};
    state.testReportRows = (data.rows && data.rows.length) ? data.rows.map(r => ({ ...r })) : [{ marking_specimen: '', observation: '', result: '' }];
    state.testReportDirty = false;
    state.testReportReturn = { woId, stageKey };
    render();
  }

  function confirmLeaveTestReport() {
    return !state.testReportDirty || confirm('Perubahan pada Lembar Hasil Uji ini belum disimpan. Tetap pindah halaman?');
  }

  // HIC / SSCC: info form aktif (peta per template dari server); kind: 'hic' | 'sscc-fpb' | 'sscc-pr'
  function hicInfoNow() {
    const r = state.testReport;
    if (!r || !r.template_hic) return null;
    const sel = document.getElementById('testReportTemplate');
    return r.template_hic[(sel && sel.value) || r.template] || null;
  }
  // isian kondisi uji (nilai bawaan form sebagai placeholder); nilai yang sedang diketik dibawa saat form berganti
  function hicCondGridHtml(info, values) {
    return info.fields.map(f => `<div class="field"><label>${esc(f.label)}</label><input type="text" name="field_${f.key}" value="${esc(values[f.key])}" placeholder="${esc(f.def)}"></div>`).join('');
  }
  // SSCC PR: luas penampang dan beban target (rumus form klien: 0.25 x 3.14 x D^2; beban = stress x luas)
  function prCalcText(r) {
    const d = parseFloat(String(r.d || '').replace(',', '.')), st = parseFloat(String(r.stress || '').replace(',', '.'));
    if (!Number.isFinite(d)) return '-';
    const area = 0.25 * 3.14 * d * d;
    return 'A = ' + area.toFixed(2) + ' mm²' + (Number.isFinite(st) ? ' · P = ' + (st * area).toFixed(2) + ' N' : '');
  }

  // HIC: hitung per section untuk layar input (rumus & pembulatan sama dengan cetakan)
  function hicNums(v) { return String(v == null ? '' : v).split(/[ ,;]+/).map(x => parseFloat(String(x).replace(',', '.'))).filter(n => Number.isFinite(n)); }
  function hicCalcText(r) {
    const sum = v => hicNums(v).reduce((a, b) => a + b, 0);
    const secs = [1, 2, 3].map(k => {
      const W = parseFloat(String(r['w' + k] || '').replace(',', '.')), T = parseFloat(String(r['t' + k] || '').replace(',', '.'));
      if (!(W > 0) || !(T > 0)) return null;
      const a = sum(r['a' + k]), b = sum(r['b' + k]), q = n => Math.round(n * 100) / 100;
      return { csr: q((a * b) / (W * T) * 100), clr: q(a / W * 100), ctr: q(b / T * 100) };
    });
    const ok = secs.filter(Boolean);
    if (!ok.length) return '-';
    const m = k => (ok.reduce((x, y) => x + y[k], 0) / ok.length).toFixed(2);
    return 'CSR ' + m('csr') + ' · CLR ' + m('clr') + ' · CTR ' + m('ctr');
  }

  // Ringkasan hitung Grain Size per field untuk layar input (sama dengan yang dicetak)
  function grainCalcText(r) {
    const ns = ['l1', 'l2', 'l3'].map(k => parseFloat(String(r[k] || '').replace(',', '.'))).filter(n => Number.isFinite(n));
    const len = parseFloat(String(r.len || '').replace(',', '.'));
    if (!ns.length) return '-';
    const n = ns.reduce((a, b) => a + b, 0);
    return 'N = ' + (Math.round(n * 100) / 100) + (len > 0 ? ' · ' + (n / len).toFixed(2) + ' /mm' : '');
  }

  function blankTestReportRow() {
    if (state.testReport && state.testReport.template_grain) return { l1: '', l2: '', l3: '', len: '' };
    if (state.testReport && state.testReport.template_hic && hicInfoNow() && hicInfoNow().kind !== 'hic') return { marking_specimen: '', orient: 'Longitudinal', stress: '', modulus: '', dim: '', h: '', a: '', strain: '', d: '', obs: '' };
    if (state.testReport && state.testReport.template_hic) return { marking_specimen: '', orient: 'Longitudinal', w1: '', t1: '', a1: '', b1: '', w2: '', t2: '', a2: '', b2: '', w3: '', t3: '', a3: '', b3: '' };
    if (state.testReport && state.testReport.template_pset) return { marking_specimen: '' };
    if (state.testReport && state.testReport.template_tn) return { marking_specimen: '', kind: 'Tensile', dia: '', thickness: '', width: '', area: '', load: '', strength: '', gauge: '', l1: '', elong: '', ra: '', yield: '', tensile: '', location: '', failure: '' };
    if (state.testReport && state.testReport.template === 'nickbreak') return { marking_specimen: '', defect: 'No Discontinuity was Observed', depth: '', length: '', distance: '', result: '' };
    if (state.testReport && state.testReport.template_micro) return { marking_specimen: '', t1: '', t2: '', t3: '', t4: '', t5: '', remarks: '' };
    if (state.testReport && state.testReport.template_macro) return { marking_specimen: '', thickness: '', width: '', mag: '', result: '', remarks: '' };
    if (state.testReport && state.testReport.template === 'flat') return { marking_specimen: '', length: '', od: '', wt: '', e: '', h: '', first: '', second: '' };
    if (state.testReport && state.testReport.template_fwb) return { marking_specimen: '', remarks: [], result: '' };
    if (state.testReport && state.testReport.category === 'charpy') {
      const last = state.testReportRows[state.testReportRows.length - 1];
      return { marking_specimen: '', notch_position: last ? last.notch_position : '', impact: '', lateral: '', remarks: '' };
    }
    return { marking_specimen: '', observation: '', result: '' };
  }

  const CHARPY_NOTCH_POSITIONS = ['Weld Center Line', 'Base Metal', 'HAZ', 'Fusion Line', 'Fusion Line + 2 mm'];

  // Foto tambahan per spesimen (Micro, HIC, SSCC): satu spesimen (Qty tetap) bisa diberi beberapa foto sesuai permintaan
  // klien. Disimpan di baris spesimennya (more_photos [{ n, caption }]); fotonya di slot tetap "<form>/s<n>", n = 51..99.
  const MORE_PHOTO_FROM = 51, MORE_PHOTO_TO = 99;
  function morePhotoKey() {
    const h = hicInfoNow();
    if (h) return h.kind;
    const sel = document.getElementById('testReportTemplate');
    return (sel && sel.value) || state.testReport.template;
  }
  const morePhotoKinds = () => !!(state.testReport && (state.testReport.template_micro || state.testReport.template_hic));
  // opts.noCaption: keterangan foto tambahan diisi di kolom Remarks (Micro), bukan di bawah fotonya
  function morePhotosHtml(r, idx, opts = {}) {
    const key = morePhotoKey();
    const list = Array.isArray(r.more_photos) ? r.more_photos : [];
    const items = list.map((e, j) => {
      const slot = key + '/s' + e.n;
      const has = state.testReportPhotoSlots.has(slot);
      return `<div data-more-item="${idx}:${j}" style="border-top:1px dashed #c9ced8;margin-top:6px;padding-top:5px;">
        <div style="font-size:11px;font-weight:600;">Foto tambahan ${j + 1}</div>
        ${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:110px;height:56px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">belum ada foto</span>'}
        <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:3px;">
        ${opts.noCaption ? '' : `<input type="text" data-more-cap="${idx}:${j}" value="${esc(e.caption || '')}" maxlength="1000" placeholder="Keterangan (opsional), mis. 500X" style="width:150px;font-size:12px;margin-top:3px;display:block;">`}
        <button type="button" class="btn btn-sm btn-danger" data-more-del="${idx}:${j}" style="margin-top:3px;">Hapus foto tambahan</button></div>`;
    }).join('');
    return `${items}<button type="button" class="btn btn-sm" data-more-add="${idx}" style="margin-top:6px;display:block;" title="Tambah foto untuk spesimen ini tanpa menambah Qty">+ Foto</button>`;
  }
  function deleteMorePhotoSlot(slot) {
    if (!state.testReportPhotoSlots.has(slot)) return;
    state.testReportPhotoSlots.delete(slot);
    fetch('/api/test-reports/' + state.testReport.id + '/photo?slot=' + encodeURIComponent(slot), { method: 'DELETE' });
  }
  function handleMorePhotoClick(e) {
    const t = e.target;
    if (!t.dataset || (t.dataset.moreAdd === undefined && t.dataset.moreDel === undefined)) return;
    const key = morePhotoKey();
    if (t.dataset.moreAdd !== undefined) {
      const row = state.testReportRows[Number(t.dataset.moreAdd)];
      if (!row) return;
      const used = new Set(state.testReportRows.flatMap(x => (x.more_photos || []).map(m => Number(m.n))));
      let n = MORE_PHOTO_FROM;
      while (n <= MORE_PHOTO_TO && used.has(n)) n++;
      if (n > MORE_PHOTO_TO) { toast('Foto tambahan maksimal ' + (MORE_PHOTO_TO - MORE_PHOTO_FROM + 1) + ' per Lembar', 'error'); return; }
      deleteMorePhotoSlot(key + '/s' + n);   // sisa foto lama yang tidak lagi terpakai di slot ini
      row.more_photos = (row.more_photos || []).concat([{ n, caption: '' }]);
    } else {
      const [i, j] = t.dataset.moreDel.split(':').map(Number);
      const row = state.testReportRows[i];
      const m = row && (row.more_photos || [])[j];
      if (!m) return;
      if (state.testReportPhotoSlots.has(key + '/s' + m.n) && !confirm('Hapus foto tambahan ini?')) return;
      deleteMorePhotoSlot(key + '/s' + m.n);
      row.more_photos.splice(j, 1);
    }
    state.testReportDirty = true;
    rerenderTestReportRows();
  }

  function testReportRowsHtml() {
    if (state.testReport && state.testReport.template_tn) {
      const sel = document.getElementById('testReportTemplate');
      const key = (sel && sel.value) || state.testReport.template;
      const info = state.testReport.template_tn[key] || { cols: [], bolt: false };
      const listFor = k => (k === 'location' ? 'tnLocList' : (k === 'failure' ? 'tnFailList' : ''));
      // Bolt / Nut: Proof Load + Tensile per spesimen (baris PL di atas baris TS spesimen yang sama)
      const hasPl = state.testReportRows.some(r => r.kind === 'Proof Load');
      const boltBar = info.bolt ? `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">
        <span class="muted">Tensile + Proof Load:</span>
        <button type="button" class="btn btn-sm" data-bolt-pl="add">+ Baris Proof Load tiap spesimen</button>
        ${hasPl ? '<button type="button" class="btn btn-sm btn-danger" data-bolt-pl="del">Hapus semua baris Proof Load</button>' : ''}</div>` : '';
      return `${boltBar}<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr>${info.bolt ? '<th>Jenis</th>' : ''}<th>Specimen No.</th>${info.cols.map(c => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            ${info.bolt ? `<td><select data-tfield="kind"><option value="Tensile" ${r.kind !== 'Proof Load' ? 'selected' : ''}>Tensile</option><option value="Proof Load" ${r.kind === 'Proof Load' ? 'selected' : ''}>Proof Load</option></select></td>` : ''}
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            ${info.cols.map(c => `<td><input type="text" ${['location', 'failure'].includes(c.key) ? '' : 'inputmode="decimal"'} ${listFor(c.key) ? 'list="' + listFor(c.key) + '"' : ''} data-tfield="${c.key}" value="${esc(r[c.key] || '')}" style="width:${['location', 'failure'].includes(c.key) ? 130 : 85}px"></td>`).join('')}
            <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
          </tr>`).join('')}</tbody>
      </table></div>
      <datalist id="tnLocList"><option value="Base Metal"><option value="Weld Metal"><option value="HAZ"><option value="Base Metal/Weld Interface"><option value="BBGM"><option value="BOGM"><option value="Thread"></datalist>
      <datalist id="tnFailList"><option value="Ductile"><option value="Brittle"><option value="Fracture"></datalist>
      `;
    }
    if (state.testReport && state.testReport.template === 'nickbreak') {
      return `<table class="task-table">
        <thead><tr><th>Specimen No.</th><th>Kind of Discontinuities/Defect</th><th>Depth (mm)</th><th>Length (mm)</th><th>Distance between slag inclusions</th><th>Result</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            <td><input type="text" data-tfield="defect" value="${esc(r.defect || '')}" style="min-width:200px"></td>
            <td><input type="text" inputmode="decimal" data-tfield="depth" value="${esc(r.depth || '')}" placeholder="-" style="width:70px"></td>
            <td><input type="text" inputmode="decimal" data-tfield="length" value="${esc(r.length || '')}" placeholder="-" style="width:70px"></td>
            <td><input type="text" data-tfield="distance" value="${esc(r.distance || '')}" placeholder="-" style="width:110px"></td>
            <td><input type="text" list="nbResultList" data-tfield="result" value="${esc(r.result || '')}" style="width:100px"></td>
            <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
          </tr>`).join('')}</tbody>
      </table>
      <datalist id="nbResultList"><option value="Accepted"><option value="Rejected"></datalist>
      `;
    }
    if (state.testReport && state.testReport.template_hic && hicInfoNow() && hicInfoNow().kind !== 'hic') {
      // SSCC (FPB / PR): satu baris per spesimen = kolom tabel pembebanan + observasi + foto 20X
      const info = hicInfoNow(), pr = info.kind === 'sscc-pr';
      const last = state.testReportRows.length - 1;
      const cell = (idx, r, k, w, ph) => `<td><input type="text" data-tfield="${k}" value="${esc(r[k] || '')}" placeholder="${esc(ph || '')}" style="width:${w}px"></td>`;
      return `<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr><th>Specimen No.</th><th>Orientation</th><th>Target Stress (MPa)</th><th>Young's Modulus (GPa)</th>${pr ? '<th>D (mm)</th><th>A (mm)</th><th>Hasil hitung</th>' : '<th>Dimension (L x W x T)</th><th>H</th><th>A</th><th>Target Strain</th>'}<th>Observation</th><th>Foto 20X</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => {
          const slot = info.kind + '/s' + (idx + 1);
          const has = state.testReportPhotoSlots.has(slot);
          return `
          <tr data-trow="${idx}">
            ${cell(idx, r, 'marking_specimen', 90, 'CT' + (idx + 1))}${cell(idx, r, 'orient', 100, 'Longitudinal')}${cell(idx, r, 'stress', 70)}${cell(idx, r, 'modulus', 70)}
            ${pr ? cell(idx, r, 'd', 60) + cell(idx, r, 'a', 60) + `<td class="muted" data-hcalc style="white-space:nowrap;">${prCalcText(r)}</td>` : cell(idx, r, 'dim', 150, 'mis. 110.12 x 19.87 x 5.02') + cell(idx, r, 'h', 55) + cell(idx, r, 'a', 55) + cell(idx, r, 'strain', 70)}
            ${cell(idx, r, 'obs', 150, 'No Crack was Observed')}
            <td style="min-width:150px;">${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:120px;height:60px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">Belum ada foto</span>'}
              <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:4px;">
              ${has ? `<button type="button" class="btn btn-sm btn-danger" data-mphoto-del="${esc(slot)}" style="margin-top:4px;">Hapus foto</button>` : ''}
              ${morePhotosHtml(r, idx)}</td>
            <td>${idx === last && state.testReportRows.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      <p class="muted" style="font-size:12px;margin-top:6px;">+ Foto: tambah foto untuk spesimen yang sama tanpa menambah Qty; foto tambahan tercetak di halaman hasil setelah foto utamanya. Klik Simpan setelah menambah.</p>
      `;
    }
    if (state.testReport && state.testReport.template_hic) {
      // HIC: satu baris per spesimen; tiap section (3) berisi W, T, daftar a (panjang retak) dan b (tebal retak)
      const last = state.testReportRows.length - 1;
      const inp = (idx, r, k, w, ph) => `<td><input type="text" inputmode="decimal" data-tfield="${k}" value="${esc(r[k] || '')}" placeholder="${ph || ''}" style="width:${w}px"></td>`;
      return `<div style="overflow-x:auto;"><table class="task-table">
        <thead>
          <tr><th rowspan="2">Specimen No.</th><th rowspan="2">Orientation</th><th colspan="4">Section 1</th><th colspan="4">Section 2</th><th colspan="4">Section 3</th><th rowspan="2">Hasil (rata-rata 3 section)</th><th rowspan="2">Foto spesimen <span class="en" style="font-weight:400">tidak menambah Qty</span></th><th rowspan="2"></th></tr>
          <tr>${[1, 2, 3].map(() => '<th>W (mm)</th><th>T (mm)</th><th>a (mm)</th><th>b (mm)</th>').join('')}</tr>
        </thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen || '')}" style="width:120px"></td>
            <td><input type="text" data-tfield="orient" value="${esc(r.orient || '')}" placeholder="Longitudinal" style="width:100px"></td>
            ${[1, 2, 3].map(k => inp(idx, r, 'w' + k, 62) + inp(idx, r, 't' + k, 62) + inp(idx, r, 'a' + k, 96, 'mis. 1.02 0.5') + inp(idx, r, 'b' + k, 96, 'mis. 0.4')).join('')}
            <td class="muted" data-hcalc style="white-space:nowrap;">${hicCalcText(r)}</td>
            <td style="min-width:160px;">${morePhotosHtml(r, idx)}</td>
            <td>${idx === last && state.testReportRows.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button>` : ''}</td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="muted" style="font-size:12px;margin-top:6px;">+ Foto: foto spesimen tercetak di halaman "Specimen Photograph" (2 foto per halaman) setelah tabel hasil. Klik Simpan setelah menambah.</p>
      `;
    }
    if (state.testReport && state.testReport.template_pset) {
      // Foto per spesimen (SEM-EDX, Salt Spray): satu baris per spesimen; jumlah & nama slot gambar dari info form
      const key = state.testReport.template;
      const last = state.testReportRows.length - 1;
      const labels = state.testReport.template_pset.labels;
      const per = labels.length;
      const photoCell = (idx, p) => {
        const slot = key + '/s' + (idx * per + p + 1);
        const has = state.testReportPhotoSlots.has(slot);
        return `<td style="min-width:150px;"><div style="font-size:11px;font-weight:600;">${labels[p]}</div>
          ${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:120px;height:60px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">Belum ada gambar</span>'}
          <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:4px;">
          ${has ? `<button type="button" class="btn btn-sm btn-danger" data-mphoto-del="${esc(slot)}" style="margin-top:4px;">Hapus</button>` : ''}</td>`;
      };
      return `<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr><th>Specimen No.</th>${labels.map(l => `<th>${esc(l)}</th>`).join('')}<th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen || '')}" placeholder="mis. ABN.9.1-SE1"></td>
            ${labels.map((_, p) => photoCell(idx, p)).join('')}
            <td>${idx === last && state.testReportRows.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button>` : ''}</td>
          </tr>`).join('')}</tbody>
      </table></div>
      `;
    }
    if (state.testReport && state.testReport.template_grain) {
      // Grain Size: 5 field pengamatan tetap; tiap field punya foto (Lampiran) dan tiga garis ukur
      const key = state.testReport.template;
      return `<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr><th>Field</th><th>Intercept garis 1</th><th>Intercept garis 2</th><th>Intercept garis 3</th><th>Total panjang garis (mm)</th><th>Hasil hitung</th><th>Foto mikrostruktur</th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => {
          const slot = key + '/s' + (idx + 1);
          const has = state.testReportPhotoSlots.has(slot);
          return `
          <tr data-trow="${idx}">
            <td><strong>${idx + 1}</strong></td>
            ${['l1', 'l2', 'l3'].map(k => `<td><input type="text" inputmode="decimal" data-tfield="${k}" value="${esc(r[k] || '')}" style="width:80px"></td>`).join('')}
            <td><input type="text" inputmode="decimal" data-tfield="len" value="${esc(r.len || '')}" style="width:90px"></td>
            <td class="muted" data-gcalc style="white-space:nowrap;">${grainCalcText(r)}</td>
            <td style="min-width:150px;">${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:120px;height:60px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">Belum ada foto</span>'}
              <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:4px;">
              ${has ? `<button type="button" class="btn btn-sm btn-danger" data-mphoto-del="${esc(slot)}" style="margin-top:4px;">Hapus foto</button>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      `;
    }
    if (state.testReport && state.testReport.template_micro) {
      // Microstructure: satu baris per spesimen (satu halaman cetak); foto 1 atau 2 per baris menurut form
      const sel = document.getElementById('testReportTemplate');
      const key = (sel && sel.value) || state.testReport.template;
      const info = state.testReport.template_micro[key] || { thick: false, photosPerRow: 2, photoLabels: [], showPhotos: [1] };
      const last = state.testReportRows.length - 1;
      const avg = r => { const ns = [1, 2, 3, 4, 5].map(k => parseFloat(String(r['t' + k] || '').replace(',', '.'))).filter(n => Number.isFinite(n)); return ns.length ? String(Math.round(ns.reduce((a, b) => a + b, 0) / ns.length * 100) / 100) : '-'; };
      const photoCell = (idx) => (info.showPhotos || Array.from({ length: info.photosPerRow }, (_, p) => p)).map(p => {
        const slotNo = idx * info.photosPerRow + p + 1;
        const slot = key + '/s' + slotNo;
        const has = state.testReportPhotoSlots.has(slot);
        if (slotNo > 20) return '<div class="muted" style="font-size:12px;">maks. 20 foto</div>';
        return `<div style="margin-bottom:6px;"><div style="font-size:11px;font-weight:600;">${esc(info.photoLabels[p] || 'Foto ' + (p + 1))}</div>
          ${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:110px;height:56px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">belum ada foto</span>'}
          <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:3px;">
          ${has ? `<button type="button" class="btn btn-sm btn-danger" data-mphoto-del="${esc(slot)}" style="margin-top:3px;">Hapus foto</button>` : ''}</div>`;
      }).join('');
      // Remarks tiap halaman cetak spesimen ini: foto utama lalu tiap foto tambahan (permintaan klien: keterangan foto tambahan
      // diisi seperti Remarks, satu kotak isian lebar per foto). Foto tambahan yang dikosongkan memakai Remarks foto utama.
      const microRemarksCell = (r, idx) => {
        const extra = Array.isArray(r.more_photos) ? r.more_photos : [];
        const box = (label, inner) => `<div style="margin-bottom:8px;">${extra.length ? `<div style="font-size:11px;font-weight:600;margin-bottom:2px;">${label}</div>` : ''}${inner}</div>`;
        return box(esc(info.photoLabels[(info.showPhotos || [0])[0]] || 'Foto utama'), `<input type="text" data-tfield="remarks" value="${esc(r.remarks || '')}" maxlength="1000" placeholder="mis. Base Metal Cap" style="min-width:170px;width:100%">`)
          + extra.map((e, j) => box(`Foto tambahan ${j + 1}`, `<input type="text" data-more-cap="${idx}:${j}" value="${esc(e.caption || '')}" maxlength="1000" placeholder="kosong = sama dengan Remarks foto utama" style="min-width:170px;width:100%">`)).join('');
      };
      return `<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr><th>Specimen No.</th>${info.thick ? [1, 2, 3, 4, 5].map(k => `<th>Spot ${k} (&micro;m)</th>`).join('') + '<th>Average (&micro;m)</th>' : ''}<th>Remarks <span class="en" style="font-weight:400">dicetak di baris Remarks halaman ini, mis. Base Metal Cap</span></th><th>Foto</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            ${info.thick ? [1, 2, 3, 4, 5].map(k => `<td><input type="text" inputmode="decimal" data-tfield="t${k}" value="${esc(r['t' + k] || '')}" style="width:70px"></td>`).join('') + `<td class="muted">${avg(r)}</td>` : ''}
            <td>${microRemarksCell(r, idx)}</td>
            <td style="min-width:160px;">${photoCell(idx)}${morePhotosHtml(r, idx, { noCaption: true })}</td>
            <td>${idx === last && state.testReportRows.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button>` : ''}</td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="muted" style="font-size:12px;margin-top:6px;">+ Foto: tambah foto untuk spesimen yang sama tanpa menambah Qty; tiap foto tambahan dicetak di halaman sendiri setelah halaman spesimennya (Remarks foto tambahan diisi di kolom Remarks; kosong = sama dengan Remarks foto utama). Klik Simpan setelah menambah.</p>
      `;
    }
    if (state.testReport && state.testReport.template_macro) {
      // Macro-Etching: satu baris per spesimen (satu halaman cetak + satu foto makro per baris)
      const sel = document.getElementById('testReportTemplate');
      const key = (sel && sel.value) || state.testReport.template;
      const info0 = state.testReport.template_macro[key] || { kv: [], magDef: '10X' };
      const mp = state.testReportMacroPat;
      // Pola Macro aktif: kolom keterangan bawaan form diganti isian tabel ukur pola
      const info = mp ? { ...info0, kv: [] } : info0;
      const mcell = r => mp ? `<td style="min-width:${Math.max(160, Math.max(...mp.groups.map(g => g.points.length || 2)) * 70)}px;">${mp.groups.map((g, gi) => `<div style="margin-bottom:6px;"><div style="font-size:11px;font-weight:600;">${esc(g.label || 'Baris ' + (gi + 1))}</div>
          <div style="display:flex;gap:4px;flex-wrap:nowrap;">${(g.points.length ? g.points : ['']).map((n, pi) => `<label style="display:flex;flex-direction:column;font-size:11px;">${esc(n) || '&nbsp;'}<input type="text" data-mval="${gi}:${pi}" value="${esc(((r.mvals || [])[gi] || [])[pi] || '')}" style="width:${g.points.length ? 64 : 134}px;min-width:0"></label>`).join('')}</div></div>`).join('')}</td>` : '';
      const last = state.testReportRows.length - 1;
      return `${macroPatternEditorHtml()}<div style="overflow-x:auto;"><table class="task-table">
        <thead><tr><th>Specimen No.</th><th>Thickness (mm)</th><th>Width (mm)</th><th>Magnification</th><th>Result</th>${info.kv.map(f => `<th>${esc(f.label)}</th>`).join('')}${mp ? '<th>Tabel Ukur <span class="en" style="font-weight:400">menurut Pola Macro</span></th>' : ''}<th>Remarks <span class="en" style="font-weight:400">dicetak di baris Remarks halaman ini</span></th><th>Foto makro</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => {
          const slot = key + '/s' + (idx + 1);
          const has = state.testReportPhotoSlots.has(slot);
          return `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            <td><input type="text" inputmode="decimal" data-tfield="thickness" value="${esc(r.thickness || '')}" style="width:80px"></td>
            <td><input type="text" inputmode="decimal" data-tfield="width" value="${esc(r.width || '')}" style="width:80px"></td>
            <td><input type="text" data-tfield="mag" value="${esc(r.mag || '')}" placeholder="${esc(info.magDef)}" style="width:80px"></td>
            <td><input type="text" list="macroResultList" data-tfield="result" value="${esc(r.result || '')}" style="width:100px"></td>
            ${info.kv.map(f => `<td><input type="text" data-tfield="${f.key}" value="${esc(r[f.key] || '')}" placeholder="${esc(f.def || '')}" style="width:110px"></td>`).join('')}
            ${mcell(r)}
            <td><input type="text" data-tfield="remarks" value="${esc(r.remarks || '')}" maxlength="1000" placeholder="mis. Weld Metal Cap" style="min-width:170px"></td>
            <td style="min-width:150px;">${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}&v=${state.testReportPhotoVer[slot] || 0}" alt="" style="width:120px;height:60px;object-fit:contain;background:#111;border-radius:4px;display:block;">` : '<span class="muted" style="font-size:12px;">belum ada foto</span>'}
              <label style="display:block;font-size:11px;margin-top:4px;">Posisi label di foto
                <select data-tfield="label_pos" style="width:150px;font-size:12px;">${[['', 'Bawaan form'], ['tl', 'Kiri atas'], ['tc', 'Tengah atas'], ['tr', 'Kanan atas'], ['bl', 'Kiri bawah'], ['bc', 'Tengah bawah'], ['br', 'Kanan bawah'], ['none', 'Tanpa label']].map(([v, t]) => `<option value="${v}"${(r.label_pos || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
              <input type="file" accept="image/*" data-mphoto="${esc(slot)}" style="width:150px;font-size:11px;margin-top:4px;">
              ${has ? `<button type="button" class="btn btn-sm btn-danger" data-mphoto-del="${esc(slot)}" style="margin-top:4px;">Hapus foto</button>` : ''}</td>
            <td>${idx === last && state.testReportRows.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      <datalist id="macroResultList"><option value="Accepted"><option value="Rejected"></datalist>
      `;
    }
    if (state.testReport && state.testReport.template === 'flat') {
      const cols = [['length', 'Length of Pipe (mm)'], ['od', 'Outside Diameter D (mm)'], ['wt', 'Wall Thickness t (mm)'], ['e', 'Deformation e'], ['h', 'H (mm) — kosong = dihitung'], ['first', 'First Step Test Result'], ['second', 'Second Step Test Result']];
      return `<table class="task-table">
        <thead><tr><th>Specimen No.</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            ${cols.map(c => `<td><input type="text" ${['first', 'second'].includes(c[0]) ? '' : 'inputmode="decimal"'} data-tfield="${c[0]}" value="${esc(r[c[0]] || '')}"></td>`).join('')}
            <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
          </tr>`).join('')}</tbody>
      </table>
      `;
    }
    if (state.testReport && state.testReport.template_fwb) {
      const sel = document.getElementById('testReportTemplate');
      const key = (sel && sel.value) || state.testReport.template;
      const own = state.testReportFwbCrit;
      const crit = own ? own.criteria.map(c => c.remark) : (state.testReport.template_fwb[key] || []);
      return `${fwbCriteriaEditorHtml(key)}<table class="task-table">
        <thead><tr><th>Specimen No.</th>${crit.map((c, i) => `<th>Remarks ${i + 1}</th>`).join('')}<th>Test Result</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            ${crit.map((c, i) => `<td><input type="text" data-tremark="${i}" value="${esc((r.remarks || [])[i] || '')}" placeholder="${esc(c)}"></td>`).join('')}
            <td><select data-tfield="result">${woSelectOptions(RESULT_OPTIONS, r.result)}</select></td>
            <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
          </tr>`).join('')}</tbody>
      </table>
      `;
    }
    if (state.testReport && state.testReport.category === 'charpy') {
      return `<datalist id="charpyNotchList">${CHARPY_NOTCH_POSITIONS.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <table class="task-table">
        <thead><tr><th>Specimen No.</th><th>V-Notch Position</th><th>Impact Value (J)</th><th>Lateral Expansion (mm)</th><th>Remarks</th><th></th></tr></thead>
        <tbody>${state.testReportRows.map((r, idx) => `
          <tr data-trow="${idx}">
            <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}"></td>
            <td><input type="text" list="charpyNotchList" data-tfield="notch_position" value="${esc(r.notch_position)}"></td>
            <td><input type="text" inputmode="decimal" data-tfield="impact" value="${esc(r.impact)}"></td>
            <td><input type="text" inputmode="decimal" data-tfield="lateral" value="${esc(r.lateral)}"></td>
            <td><input type="text" data-tfield="remarks" value="${esc(r.remarks)}" placeholder="-"></td>
            <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
          </tr>`).join('')}</tbody>
      </table>
      `;
    }
    return `<table class="task-table">
      <thead><tr><th>Specimen No.</th><th>Observation</th><th>Result</th><th></th></tr></thead>
      <tbody>${state.testReportRows.map((r, idx) => `
        <tr data-trow="${idx}">
          <td><input type="text" data-tfield="marking_specimen" value="${esc(r.marking_specimen)}" placeholder="mis. ABN.9.1-BR1"></td>
          <td><input type="text" data-tfield="observation" value="${esc(r.observation)}" placeholder="Observation"></td>
          <td><select data-tfield="result">${woSelectOptions(RESULT_OPTIONS, r.result)}</select></td>
          <td><button type="button" class="btn btn-sm btn-danger" data-trow-remove="${idx}">&#128465;</button></td>
        </tr>`).join('')}</tbody>
    </table>`;
  }

  function rerenderTestReportRows() {
    document.getElementById('testReportRowsWrap').innerHTML = testReportRowsHtml();
    bindTestReportRowEvents();
    refreshTsys();
  }

  // ---- Remarks otomatis Tensile (BjTS/BjTP dll.): Material Manufactured by + TS/YS Ratio ----
  // Hanya untuk form yang punya kolom Yield & Tensile strength. Rasio = Tensile ÷ Yield per spesimen, 2 desimal dipotong
  // (bukan dibulatkan); hitungan sama dengan server (lib/testReportTemplatePrint.js tsysRemarkLines).
  function tsysRatio(ts, ys) {
    const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) && String(v).trim() !== '' ? x : null; };
    const t = n(ts), y = n(ys);
    if (t === null || y === null || y <= 0) return '-';
    return (Math.floor((t / y) * 100 + 1e-9) / 100).toFixed(2);
  }
  function tsysLines(f, rows) {
    const lines = [];
    if (f.tsys_mfr_on) lines.push(('Material Manufactured by ' + String(f.tsys_mfr || '').trim()).trim());
    if (f.tsys_ratio_on) {
      const list = (rows || []).filter(row => row && row.kind !== 'Proof Load');
      if (list.length <= 1) lines.push('TS/YS Ratio : ' + tsysRatio((list[0] || {}).tensile, (list[0] || {}).yield));
      else lines.push('TS/YS Ratio :', ...list.map((row, i) => `TS-${i + 1} : ${tsysRatio(row.tensile, row.yield)}`));
    }
    return lines;
  }
  function tsysFieldHtml(r) {
    const f = r.fields || {};
    return `<div class="field full tsys-wrap" id="tsysWrap">
      <label>Remarks otomatis <span class="en">dicentang = tercetak di baris teratas Remarks; catatan yang diketik di bawah tetap ikut</span></label>
      <div class="tsys-opts">
        <label class="chk"><input type="checkbox" name="field_tsys_mfr_on" value="1" ${f.tsys_mfr_on ? 'checked' : ''}> Material Manufactured by</label>
        <input type="text" name="field_tsys_mfr" id="tsysMfr" value="${esc(f.tsys_mfr)}" placeholder="Nama perusahaan manufaktur, mis. PT Baja Perkasa Sentosa">
        <label class="chk"><input type="checkbox" name="field_tsys_ratio_on" value="1" ${f.tsys_ratio_on ? 'checked' : ''}> TS/YS Ratio <span class="en">Tensile ÷ Yield per spesimen, 2 desimal tanpa pembulatan</span></label>
      </div>
      <pre class="tsys-preview" id="tsysPreview"></pre>
    </div>`;
  }
  function refreshTsys() {
    const wrap = document.getElementById('tsysWrap');
    const r = state.testReport;
    if (!wrap || !r || !r.template_tn) return;
    const sel = document.getElementById('testReportTemplate');
    const info = r.template_tn[(sel && sel.value) || r.template] || { cols: [] };
    const keys = info.cols.map(c => c.key);
    wrap.hidden = !(keys.includes('yield') && keys.includes('tensile'));
    const val = n => { const el = wrap.querySelector(`[name="${n}"]`); return el.type === 'checkbox' ? el.checked : el.value; };
    const f = { tsys_mfr_on: val('field_tsys_mfr_on'), tsys_mfr: val('field_tsys_mfr'), tsys_ratio_on: val('field_tsys_ratio_on') };
    document.getElementById('tsysMfr').hidden = !f.tsys_mfr_on;
    const lines = tsysLines(f, state.testReportRows);
    const pre = document.getElementById('tsysPreview');
    pre.hidden = !lines.length;
    pre.textContent = lines.join('\n');
  }

  // Foto makro per baris (slot "<template>/s<n>"): unggah/hapus langsung ke server, di luar tombol Simpan.
  async function handleMacroPhotoChange(e) {
    const slot = e.target.dataset && e.target.dataset.mphoto;
    if (!slot || !e.target.files[0]) return;
    try {
      const blob = await shrinkImageToBlob(e.target.files[0], PHOTO_MAX_SIDE);
      const res = await fetch('/api/test-reports/' + state.testReport.id + '/photos?slot=' + encodeURIComponent(slot), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Gagal mengunggah foto');
      state.testReportPhotoSlots.add(slot);
      state.testReportPhotoVer[slot] = Date.now();
      rerenderTestReportRows();
      toast('Foto tersimpan', 'success');
    } catch (err) { toast(err.message, 'error'); e.target.value = ''; }
  }

  async function handleMacroPhotoClick(e) {
    const slot = e.target.dataset && e.target.dataset.mphotoDel;
    if (!slot || !confirm('Hapus foto ini?')) return;
    try {
      const res = await fetch('/api/test-reports/' + state.testReport.id + '/photo?slot=' + encodeURIComponent(slot), { method: 'DELETE' });
      if (!res.ok) throw new Error('Gagal menghapus foto');
      state.testReportPhotoSlots.delete(slot);
      rerenderTestReportRows();
    } catch (err) { toast(err.message, 'error'); }
  }

  function bindTestReportRowEvents() {
    const wrap = document.getElementById('testReportRowsWrap');
    // baris spesimen mengikuti Qty pengujian: baris yang dihapus di bawah Qty akan ditambahkan lagi, jadi tombol hapus
    // hanya tampil untuk baris di atas Qty
    const qty = Number(state.testReport && state.testReport.qty) || 0;
    if (qty && state.testReportRows.length <= qty) wrap.querySelectorAll('[data-trow-remove]').forEach(b => { b.style.display = 'none'; });
    wrap.querySelectorAll('[data-bolt-pl]').forEach(btn => btn.addEventListener('click', () => {
      const rows = state.testReportRows;
      if (btn.dataset.boltPl === 'del') {
        state.testReportRows = rows.filter(r => r.kind !== 'Proof Load');
      } else {
        const have = new Set(rows.filter(r => r.kind === 'Proof Load').map(r => r.marking_specimen));
        const out = [];
        rows.forEach(r => {
          const pl = String(r.marking_specimen || '').replace(/[A-Za-z]+(\d+)$/, 'PL$1');
          if (r.kind !== 'Proof Load' && !have.has(pl)) out.push({ ...blankTestReportRow(), dia: r.dia || '', kind: 'Proof Load', marking_specimen: pl });
          out.push(r);
        });
        state.testReportRows = out;
      }
      state.testReportDirty = true;
      rerenderTestReportRows();
    }));
    wrap.addEventListener('input', handleTestReportRowInput);
    wrap.addEventListener('change', handleTestReportRowInput);
    wrap.addEventListener('change', handleMacroPhotoChange);
    wrap.addEventListener('click', handleMacroPhotoClick);
    wrap.addEventListener('click', handleMorePhotoClick);
    wrap.querySelectorAll('[data-trow-remove]').forEach(btn => btn.addEventListener('click', () => {
      if (state.testReportRows.length <= 1) { toast('Minimal harus ada 1 baris', 'error'); return; }
      if (state.testReport.template_macro || state.testReport.template_micro || state.testReport.template_pset || (hicInfoNow() && hicInfoNow().kind !== 'hic')) {
        const sel = document.getElementById('testReportTemplate');
        const key = (sel && sel.value) || state.testReport.template;
        const per = state.testReport.template_micro ? ((state.testReport.template_micro[key] || {}).photosPerRow || 1) : (state.testReport.template_pset ? state.testReport.template_pset.labels.length : 1);
        for (let p = 0; p < per; p++) {
          const slot = key + '/s' + (Number(btn.dataset.trowRemove) * per + p + 1);
          if (state.testReportPhotoSlots.has(slot)) { state.testReportPhotoSlots.delete(slot); fetch('/api/test-reports/' + state.testReport.id + '/photo?slot=' + encodeURIComponent(slot), { method: 'DELETE' }); }
        }
      }
      const gone = state.testReportRows[Number(btn.dataset.trowRemove)];
      if (gone && morePhotoKinds()) (gone.more_photos || []).forEach(e => deleteMorePhotoSlot(morePhotoKey() + '/s' + e.n));
      state.testReportRows.splice(Number(btn.dataset.trowRemove), 1);
      state.testReportDirty = true;
      rerenderTestReportRows();
    }));
  }

  function handleTestReportRowInput(e) {
    const idx = e.target.dataset.trow !== undefined ? e.target.dataset.trow : e.target.closest('[data-trow]')?.dataset.trow;
    if (idx === undefined) return;
    const row = state.testReportRows[Number(idx)];
    if (row && e.target.dataset.tremark !== undefined) {
      row.remarks = row.remarks || [];
      row.remarks[Number(e.target.dataset.tremark)] = e.target.value;
      state.testReportDirty = true;
      return;
    }
    if (row && e.target.dataset.mval !== undefined) {
      const [gi, pi] = e.target.dataset.mval.split(':').map(Number);
      row.mvals = Array.isArray(row.mvals) ? row.mvals : [];
      for (let k = 0; k <= gi; k++) row.mvals[k] = Array.isArray(row.mvals[k]) ? row.mvals[k] : [];
      row.mvals[gi][pi] = e.target.value;
      state.testReportDirty = true;
      return;
    }
    if (row && e.target.dataset.moreCap !== undefined) {
      const m = (row.more_photos || [])[Number(e.target.dataset.moreCap.split(':')[1])];
      if (m) { m.caption = e.target.value; state.testReportDirty = true; }
      return;
    }
    if (!row || !e.target.dataset.tfield) return;
    row[e.target.dataset.tfield] = e.target.value;
    state.testReportDirty = true;
    const gc = state.testReport && state.testReport.template_grain && e.target.closest('tr') ? e.target.closest('tr').querySelector('[data-gcalc]') : null;
    if (gc) gc.textContent = grainCalcText(row);
    const hc = state.testReport && state.testReport.template_hic && e.target.closest('tr') ? e.target.closest('tr').querySelector('[data-hcalc]') : null;
    if (hc) hc.textContent = (hicInfoNow() && hicInfoNow().kind === 'sscc-pr') ? prCalcText(row) : hicCalcText(row);
  }

  function testReportBendFieldsHtml(r) {
    // Satu isian per dimensi (isian "Actual" dihapus atas permintaan klien). Nilai Actual lama dipindah ke isian ini
    // (isian tampil diawali nilai Actual bila Code kosong), lalu kolom Actual dikosongkan saat disimpan.
    const pair = (label, codeName, actualName, codeVal, actualVal, placeholder) => `
      <div class="field"><label>${esc(label)}</label><input type="text" name="${codeName}" value="${esc(codeVal || actualVal)}" placeholder="${esc(placeholder || '')}">
        <input type="hidden" name="${actualName}" value=""></div>`;
    return `
      <div class="card">
        <p class="section-title">Dimensi Pengujian Bend <span class="en">sesuai form DE.1/TR/02/BEND.SEC</span></p>
        <div class="form-grid">
          <div class="field"><label>Ukuran uji <span class="en">nama baris di laporan: Test Thickness / Test Diameter</span></label>
            <select name="field_test_size_kind">${['Thickness', 'Diameter'].map(k => `<option ${((r.fields || {}).test_size_kind || 'Thickness') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
          <div class="field"><label>Test Thickness / Diameter (mm) <span class="en">kosong = thickness coupon</span></label>
            <input type="text" name="field_test_size" value="${esc((r.fields || {}).test_size)}" placeholder="${esc(((r.coupon || {}).thickness) || '')}"></div>
          ${pair('Test Specimen Width (mm)', 'specimen_width_code', 'specimen_width_actual', r.specimen_width_code, r.specimen_width_actual)}
          ${pair('Former Diameter (mm)', 'former_diameter_code', 'former_diameter_actual', r.former_diameter_code, r.former_diameter_actual)}
          ${pair('Bend Angle (Degree)', 'bend_angle_code', 'bend_angle_actual', r.bend_angle_code, r.bend_angle_actual, '180')}
          ${pair('Shoulder Distance (mm)', 'shoulder_distance_code', 'shoulder_distance_actual', r.shoulder_distance_code, r.shoulder_distance_actual)}
        </div>
      </div>`;
  }

  function testReportCharpyFieldsHtml(r) {
    const f = r.fields || {};
    return `
      <div class="card">
        <p class="section-title">Spesimen Charpy <span class="en">sesuai form DE.1/TR/05 &amp; 06 CHARPY</span></p>
        <div class="form-grid">
          <div class="field"><label>Specimen Size (mm)</label><input type="text" name="field_specimen_size" value="${esc(f.specimen_size)}"></div>
          <div class="field"><label>Test Temp (&deg;C)</label><input type="text" name="field_test_temp" value="${esc(f.test_temp)}" placeholder="mis. -20"></div>
          <div class="field"><label>Sample Orientation</label><input type="text" name="field_orientation" list="charpyOrientList" value="${esc(f.orientation)}">
            <datalist id="charpyOrientList"><option value="Transversal"><option value="Longitudinal"></datalist></div>
        </div>
      </div>`;
  }

  // Form Chemical: satu isian per elemen (daftar elemen mengikuti varian form yang dipilih).
  // Unsur form + unsur tambahan yang diketik di Lembar (mis. PMI: hasil uji tidak baku, unsurnya berbeda-beda)
  function testReportElementsHtml(templateKey) {
    const formLabels = ((state.testReport || {}).template_elements || {})[templateKey] || [];
    const own = state.testReportElOrder || [];
    // susunan sendiri: kotak & urutan cetak persis mengikuti daftar (mis. PMI: Al Fe Ni Cu Mn)
    const labels = own.length ? own : formLabels;
    const extra = own.length ? [] : (state.testReportElExtra || []).filter(l => !formLabels.includes(l));
    const orderRow = `
      <div style="display:flex;gap:8px;align-items:flex-end;margin:0 0 12px;flex-wrap:wrap;padding:10px 12px;border:1px solid #d6dbe4;border-radius:8px;background:#f8f9fb;">
        <div class="field" style="margin:0;flex:1;min-width:240px;"><label>Susunan unsur <span class="en">urutan kotak &amp; urutan cetak; pisahkan dengan spasi, mis. Al Fe Ni Cu Mn</span></label>
          <input type="text" id="elOrderText" value="${esc((own.length ? own : formLabels).join(' '))}"></div>
        <button type="button" class="btn btn-sm" data-el-order-apply>Terapkan</button>
        ${own.length ? '<button type="button" class="btn btn-sm" data-el-order-reset>Pakai unsur form</button>' : ''}
        <span class="muted" style="font-size:12px;flex-basis:100%;">${own.length ? 'Memakai susunan sendiri: hanya unsur di daftar ini yang tampil dan tercetak, sesuai urutannya.' : 'Terisi unsur bawaan form. Bila unsur hasil uji berbeda (mis. PMI), ubah daftarnya lalu klik Terapkan.'}</span>
      </div>`;
    const boxes = labels.map(l => box(l, own.length > 0)).join('') + extra.map(l => box(l, true)).join('');
    return `${orderRow}<div class="form-grid" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr));">${boxes}</div>
      <div style="display:flex;gap:8px;align-items:flex-end;margin-top:10px;flex-wrap:wrap;">
        <div class="field" style="margin:0;width:160px;"><label>Unsur tambahan <span class="en">mis. Mo, Nb, W</span></label><input type="text" id="elAddName" maxlength="12" placeholder="Simbol unsur"></div>
        <button type="button" class="btn btn-sm" data-el-add>+ Unsur</button>
        <span class="muted" style="font-size:12px;">${own.length ? 'Unsur baru ditambahkan di akhir susunan.' : 'Unsur tambahan ikut tercetak bila diisi; tabel unsur di report menyesuaikan.'}</span>
      </div>`;
    function box(l, removable) {
      return `
      <div class="field"><label style="display:flex;justify-content:space-between;align-items:center;gap:4px;">${esc(l)}${removable ? `<button type="button" class="btn btn-sm btn-danger" data-el-del="${esc(l)}" title="Hapus unsur ${esc(l)}" style="padding:0 6px;line-height:1.4;">&times;</button>` : ''}</label>
        <input type="text" inputmode="decimal" data-element="${esc(l)}" value="${esc(state.testReportElements[l] || '')}" placeholder="%"></div>`;
    }
  }

  // Form Corrosion (Pitting / Intergranular): berat sebelum & sesudah uji (5 penimbangan), luas, jam uji, teks ringkasan
  // dan foto sampel. Hasil hitung (rata-rata, weight loss, rate) dibuat otomatis saat cetak.
  function corrFive(arr) { const a = Array.isArray(arr) ? arr.slice(0, 5) : []; while (a.length < 5) a.push(''); return a; }
  // Banyak spesimen (Qty > 1): spesimen ke-2 dst. ada di corr.more; jam uji, volume, density & summary dipakai bersama
  const CORR_SHARED = ['hours', 'volume', 'density', 'summary'];
  function corrSpecimen() {
    const c = state.testReportCorr, i = state.testReportCorrIdx || 0;
    if (!i) return c;
    c.more = c.more || [];
    return (c.more[i - 1] = c.more[i - 1] || {});
  }
  const corrSlotOf = slot => ((state.testReportCorrIdx || 0) ? slot.replace('/', '/n' + (state.testReportCorrIdx + 1) + '-') : slot);

  function testReportCorrHtml(templateKey) {
    const info = ((state.testReport || {}).template_corr || {})[templateKey];
    if (!info) return '';
    const all = state.testReportCorr;
    const count = 1 + ((all.more || []).length);
    if ((state.testReportCorrIdx || 0) >= count) state.testReportCorrIdx = 0;
    const c = corrSpecimen();
    const inp = (key, label, ph) => `<div class="field"><label>${label}</label><input type="text" data-corr="${key}" value="${esc((CORR_SHARED.includes(key) ? all : c)[key] || '')}" placeholder="${esc(ph || '')}"></div>`;
    const tabs = count > 1 ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">${Array.from({ length: count }, (_, i) => {
      const sp = i ? all.more[i - 1] || {} : all;
      return `<button type="button" class="btn btn-sm${i === (state.testReportCorrIdx || 0) ? ' btn-primary' : ''}" data-corr-spec="${i}">Spesimen ${i + 1}${sp.sample_id ? ' — ' + esc(sp.sample_id) : ''}</button>`;
    }).join('')}</div><p class="muted" style="margin:0 0 8px;">Jam uji, volume, density dan Summary of Test dipakai bersama semua spesimen; tiap spesimen dicetak di halamannya sendiri.</p>` : '';
    const rowW = (name, arr, attr) => `<div style="display:flex;gap:6px;align-items:flex-end;margin-bottom:6px;flex-wrap:wrap;"><span style="width:150px;font-size:12px;">${name}</span>${corrFive(arr).map((v, i) => `<div class="field" style="margin:0;width:92px;"><label style="font-size:11px;">${i + 1}</label><input type="text" inputmode="decimal" ${attr} data-ci="${i}" value="${esc(v)}"></div>`).join('')}</div>`;
    let weights = '';
    if (info.weights) {
      if (info.periods === 3) {
        weights = [0, 1, 2].map(p => {
          const per = (c.periods || [])[p] || {};
          return `<div style="margin-bottom:10px;"><label style="display:block;margin:6px 0;font-weight:600;">Periode ${p + 1}</label>${rowW('Weight before test (g)', per.before, `data-cw="before" data-cp="${p}"`)}${rowW('Weight after test (g)', per.after, `data-cw="after" data-cp="${p}"`)}</div>`;
        }).join('');
      } else {
        weights = rowW('Weight before test (g)', c.before, 'data-cw="before"') + rowW('Weight after test (g)', c.after, 'data-cw="after"');
      }
    }
    const unit = info.areaUnit;
    const dims = info.weights ? `
      <div class="form-grid">
        <div class="field"><label>Panjang L (mm)</label><input type="text" inputmode="decimal" data-corr="l" value="${esc(c.l || '')}"></div>
        <div class="field"><label>Lebar W (mm)</label><input type="text" inputmode="decimal" data-corr="w" value="${esc(c.w || '')}"></div>
        <div class="field"><label>Tebal T (mm)</label><input type="text" inputmode="decimal" data-corr="t" value="${esc(c.t || '')}"></div>
        <div class="field"><label>Surface Area (${esc(unit)}) <span class="en">kosong = dihitung 2(LW+LT+WT)</span></label><input type="text" inputmode="decimal" data-corr="area" value="${esc(c.area || '')}"></div>
        ${info.density ? `<div class="field"><label>Density (g/cm&sup3;) <span class="en">untuk mpy; kosong = 8.14</span></label><input type="text" inputmode="decimal" data-corr="density" value="${esc(all.density || '')}" placeholder="8.14"></div>` : ''}
      </div>` : '';
    const texts = `
      <div class="form-grid">
        <div class="field full"><label>Summary of Test <span class="en">teks form, bisa diubah; xxx = jam uji</span></label><textarea data-corr="summary" rows="3" data-form-text="${esc(info.summary)}">${esc(all.summary || info.summary)}</textarea></div>
        ${info.observation ? `<div class="field full"><label>${info.kind === 'e' ? 'Examination Result' : 'Observation'} <span class="en">teks form, bisa diubah</span></label><textarea data-corr="observation" rows="2" data-form-text="${esc(info.observation)}">${esc(c.observation || info.observation)}</textarea></div>` : ''}
        ${info.periodObservation ? [1, 2].map(i => `<div class="field full"><label>Observation halaman Periode ${i + 1}</label><textarea data-cobs="${i - 1}" rows="2">${esc(((c.obs || [])[i - 1]) || '')}</textarea></div>`).join('') : ''}
      </div>${info.kind === 'c' ? '<p class="muted" style="margin:4px 0 0;">Teks bawaan form menyebut "E308L-16 weld metal specimen" — sesuaikan dengan spesimen yang diuji.</p>' : ''}`;
    const photoHtml = (info.photos || []).map(pg => `
      <div style="margin-top:12px;"><p class="muted" style="margin:0 0 6px;">${esc(pg.label)} — foto disimpan langsung saat dipilih (tidak perlu menekan Simpan)</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;">${pg.slots.map(sl0 => {
          const sl = { ...sl0, slot: corrSlotOf(sl0.slot) };
          const has = state.testReportPhotoSlots.has(sl.slot);
          return `<div style="border:1px solid #ccc;border-radius:6px;padding:8px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:4px;">${esc(sl.label)}</div>
            ${has ? `<img src="/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(sl.slot)}&v=${state.testReportPhotoVer[sl.slot] || 0}" alt="" style="width:100%;height:110px;object-fit:contain;background:#111;border-radius:4px;">` : '<div class="muted" style="height:110px;display:flex;align-items:center;justify-content:center;background:#f4f4f4;border-radius:4px;font-size:12px;">belum ada foto</div>'}
            <input type="file" accept="image/*" data-cphoto="${esc(sl.slot)}" style="margin-top:6px;width:100%;font-size:11px;">
            ${has ? `<button type="button" class="btn btn-sm btn-danger" data-cphoto-del="${esc(sl.slot)}" style="margin-top:4px;">Hapus foto</button>` : ''}
          </div>`;
        }).join('')}</div></div>`).join('');
    return `${tabs}<div class="form-grid">${inp('sample_id', 'Sample Identification')}${inp('hours', info.periods === 3 ? 'Jam per periode (Period of Test)' : 'Period of Test (jam)', info.kind === 'e' ? '15' : '')}${inp('volume', 'Volume Test Solution (ml)')}</div>${dims}${weights}${texts}${photoHtml}`;
  }

  // Foto diperkecil di sisi klien (maks. 1600 px, JPEG) lalu diunggah mentah ke server.
  function shrinkImageToBlob(file, maxSide) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('Gagal membaca gambar'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('File bukan gambar yang valid'));
        img.onload = () => {
          const k = Math.min(1, maxSide / Math.max(img.width, img.height));
          // JPEG yang sudah kecil dikirim apa adanya (tidak dikompres ulang)
          if (k === 1 && file.type === 'image/jpeg' && file.size < PHOTO_KEEP_BYTES) { resolve(file); return; }
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal memproses gambar'))), 'image/jpeg', PHOTO_QUALITY);
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function rerenderTestReportCorr() {
    const sel = document.getElementById('testReportTemplate');
    document.getElementById('testReportCorrWrap').innerHTML = testReportCorrHtml((sel && sel.value) || state.testReport.template);
  }

  function bindTestReportCorrEvents() {
    const wrap = document.getElementById('testReportCorrWrap');
    if (!wrap) return;
    wrap.addEventListener('input', e => {
      const t = e.target, c = corrSpecimen();
      if (t.dataset.corr) {
        // teks form yang tidak diubah disimpan kosong, jadi tetap mengikuti teks form saat form diganti
        const same = t.dataset.formText !== undefined && t.value.trim() === t.dataset.formText.trim();
        (CORR_SHARED.includes(t.dataset.corr) ? state.testReportCorr : c)[t.dataset.corr] = same ? '' : t.value;
        state.testReportDirty = true; return;
      }
      if (t.dataset.cw) {
        const target = t.dataset.cp !== undefined ? ((c.periods = c.periods || [{}, {}, {}])[Number(t.dataset.cp)] = c.periods[Number(t.dataset.cp)] || {}) : c;
        target[t.dataset.cw] = corrFive(target[t.dataset.cw]);
        target[t.dataset.cw][Number(t.dataset.ci)] = t.value;
        state.testReportDirty = true; return;
      }
      if (t.dataset.cobs !== undefined) { c.obs = c.obs || ['', '']; c.obs[Number(t.dataset.cobs)] = t.value; state.testReportDirty = true; }
    });
    wrap.addEventListener('change', async e => {
      const slot = e.target.dataset.cphoto;
      if (!slot || !e.target.files[0]) return;
      try {
        const blob = await shrinkImageToBlob(e.target.files[0], PHOTO_MAX_SIDE);
        const res = await fetch(`/api/test-reports/${state.testReport.id}/photos?slot=${encodeURIComponent(slot)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Gagal mengunggah foto');
        state.testReportPhotoSlots.add(slot);
        state.testReportPhotoVer[slot] = Date.now();
        rerenderTestReportCorr();
        toast('Foto tersimpan', 'success');
      } catch (err) { toast(err.message, 'error'); e.target.value = ''; }
    });
    wrap.addEventListener('click', async e => {
      if (e.target.dataset.corrSpec !== undefined) { state.testReportCorrIdx = Number(e.target.dataset.corrSpec); rerenderTestReportCorr(); return; }
      const slot = e.target.dataset.cphotoDel;
      if (!slot) return;
      if (!confirm('Hapus foto ini?')) return;
      try {
        const res = await fetch(`/api/test-reports/${state.testReport.id}/photo?slot=${encodeURIComponent(slot)}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Gagal menghapus foto');
        state.testReportPhotoSlots.delete(slot);
        rerenderTestReportCorr();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  // Form Hardness: hasil HV per titik (Weld: Line 1 & 2 x 9 titik; Material: 5 titik + sketsa unggahan).
  const HARD_GROUPS = [['Base Metal', 3], ['HAZ', 3], ['Weld Metal', 3]];
  // Type of Test Hardness yang dipakai lab (permintaan klien); isian tetap bisa diketik bebas sesuai permintaan pelanggan
  const HARD_TYPES = [
    'Hardness Micro Vickers (HV) Load Test, 0.1 Kgf',
    'Vickers Hardness Number (HV) Load Test, 10 Kgf',
    'Hardness Rockwell A (HRA) Load Test, 60 Kgf',
    'Hardness Rockwell B (HRB) Load Test, 100 Kgf',
    'Hardness Rockwell C (HRC) Load Test, 150 Kgf',
    'Hardness Rockwell D (HRD) Load Test, 100 Kgf',
    'Hardness Rockwell F (HRF) Load Test, 60 Kgf',
    'Hardness Rockwell G (HRG) Load Test, 150 Kgf'
  ];
  function hardStateOf(fields) {
    const f = fields || {};
    return {
      lines: JSON.parse(JSON.stringify((f.hardness || {}).lines || [[], []])),
      // spesimen ke-2 dst. (Qty > 1): set hasil sendiri, susunan line/titik sama
      more: JSON.parse(JSON.stringify((f.hardness || {}).more || [])).map(m => ({ lines: (m && m.lines) || [] })),
      sketch: f.sketch || '', pattern: f.pattern ? JSON.parse(JSON.stringify(f.pattern)) : null
    };
  }
  // set hasil spesimen ke-si (0 = spesimen pertama)
  function hardSet(si) {
    const h = state.testReportHard;
    if (!si) return h.lines;
    while (h.more.length < si) h.more.push({ lines: [] });
    return h.more[si - 1].lines;
  }
  const hardKindOf = templateKey => (templateKey === 'hard-mat' ? 'material' : 'weld');
  // pola yang berlaku untuk bentuk form terpilih (pola Weld tidak dipakai di form Material, dan sebaliknya)
  function hardActivePattern(templateKey) {
    const p = state.testReportHard.pattern;
    return p && p.kind === hardKindOf(templateKey) ? p : null;
  }

  // teks bawaan form yang bisa diubah di Lembar (Type of Test, catatan metode); isian Lembar terisi teks ini lebih dulu
  const formDefault = (key, field) => (((state.testReport || {}).template_defaults || {})[key] || {})[field] || '';

  function testReportHardHtml(templateKey) {
    const info = ((state.testReport || {}).template_hard || {})[templateKey];
    if (!info) return '';
    const kind = hardKindOf(templateKey);
    const pat = hardActivePattern(templateKey);
    const custName = (state.testReport.test_request || {}).company || '';
    const choices = HARDNESS_PATTERNS.filter(p => p.kind === kind)
      .sort((a, b) => (b.customer === custName) - (a.customer === custName) || a.name.localeCompare(b.name, 'id'));
    const custom = !!(pat && !pat.id);
    const known = pat && !custom && choices.some(p => p.id === pat.id);
    const typeTest = (state.testReport.fields || {}).type_test || formDefault(templateKey, 'type_test');
    const typeSel = `
      <div class="form-grid" style="margin-bottom:12px;">
        <div class="field"><label>Jenis Hardness <span class="en">pilih, lalu beban bisa diubah di isian sebelahnya</span></label>
          <select id="hardTypeSel">
            <option value="">— Pilih jenis hardness —</option>
            ${HARD_TYPES.map(t => `<option ${t === typeTest ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select></div>
        <div class="field"><label>Type of Test <span class="en">tercetak di report; kosong = ${esc(HARD_TYPES[1])}</span></label>
          <input type="text" name="field_type_test" id="hardTypeText" value="${esc(typeTest)}" maxlength="150"></div>
      </div>`;
    const patternSel = typeSel + `
      <div class="form-grid" style="margin-bottom:12px;"><div class="field full">
        <label>Pola Hardness <span class="en">dari Master Data &rarr; Pola Hardness, atau susunan khusus sesuai permintaan pelanggan</span></label>
        <select id="hardPatternSel">
          <option value="">— Susunan bawaan form (${info.lines} line × ${info.points} titik) —</option>
          <option value="custom" ${custom ? 'selected' : ''}>Susunan khusus — atur jumlah line, area &amp; titik di Lembar ini</option>
          ${pat && !known && !custom ? `<option value="snapshot" selected>${esc(pat.name)} (tersimpan di Lembar ini)</option>` : ''}
          ${choices.map(p => `<option value="${p.id}" ${pat && known && pat.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.customer ? ' — ' + esc(p.customer) : ''} · ${esc(hardLayoutText(p))}</option>`).join('')}
        </select>
      </div></div>${custom ? hardCustomEditorHtml(pat) : ''}`;
    const layoutLines = pat ? pat.lines : Array.from({ length: info.lines }, (_, i) => info.lines > 1 ? 'Line ' + (i + 1) : 'Result (HV)');
    const layoutZones = pat ? pat.zones.map(z => [z.name || 'Titik uji', Number(z.points)]) : (info.points === 9 ? HARD_GROUPS : [['Titik uji', 5]]);
    const boxW = layoutZones.reduce((n, z) => n + z[1], 0) > 9 ? 60 : 78;   // pola banyak titik: kotak lebih ramping
    const lines = [];
    // satu set hasil per spesimen sesuai Qty (X-HD1, X-HD2, ...); tiap spesimen dicetak di halaman hasilnya sendiri
    const marks = (state.testReport.hard_markings || []).filter(Boolean);
    const nSpec = Math.max(1, marks.length);
    for (let si = 0; si < nSpec; si++) {
      if (nSpec > 1) lines.push(`<p class="section-title" style="margin:${si ? '18px' : '4px'} 0 8px;">Spesimen ${si + 1} &mdash; ${esc(marks[si])} <span class="en">halaman hasil sendiri</span></p>`);
      const set = si ? ((state.testReportHard.more[si - 1] || {}).lines || []) : state.testReportHard.lines;
      for (let li = 0; li < layoutLines.length; li++) {
        const vals = set[li] || [];
        let n = 0;
        const cells = layoutZones.map(([g, c]) => `
          <div><p class="muted" style="margin:0 0 4px;">${esc(g)}</p><div style="display:flex;gap:6px;">${Array.from({ length: c }, () => {
            const i = n++;
            return `<div class="field" style="margin:0;width:${boxW}px;"><label style="font-size:11px;">${i + 1}</label><input type="text" inputmode="decimal" data-hspec="${si}" data-hline="${li}" data-hpt="${i}" value="${esc(vals[i] || '')}"></div>`;
          }).join('')}</div></div>`).join('');
        lines.push(`<div style="margin-bottom:12px;"><label style="display:block;margin-bottom:4px;">${esc(layoutLines[li])}</label><div style="display:flex;gap:18px;flex-wrap:wrap;">${cells}</div></div>`);
      }
    }
    const fallback = pat && pat.sketch ? 'sketsa dari pola dipakai'
      : (custom ? 'area sketsa tercetak kosong (sketsa bawaan form tidak dipakai untuk susunan khusus)'
        : (kind === 'weld' ? 'sketsa bawaan form Weld dipakai' : 'area sketsa tercetak kosong'));
    const sketch = `
      <div style="margin-top:8px;">
        <label style="display:block;margin-bottom:4px;">Sketch Hardness <span class="en">dicetak di halaman 1; unggahan di sini menggantikan sketsa pola/form untuk Lembar ini saja</span></label>
        ${pat && pat.sketch && !state.testReportHard.sketch ? `<div style="margin:0 0 8px;"><img src="${pat.sketch}" alt="Sketsa pola" style="max-width:360px;max-height:200px;border:1px solid #ccc;"><br><span class="muted" style="font-size:12px;">Sketsa dari pola ${esc(pat.name)}</span></div>` : ''}
        <input type="file" id="hardSketchFile" accept="image/*">
        ${state.testReportHard.sketch ? `<div style="margin-top:8px;"><img src="${state.testReportHard.sketch}" alt="Sketsa" style="max-width:360px;max-height:200px;border:1px solid #ccc;"><br><button type="button" class="btn btn-sm btn-danger" id="btnHardSketchRemove" style="margin-top:6px;">Hapus sketsa</button></div>` : `<p class="muted" style="margin:6px 0 0;">Belum ada sketsa khusus; ${fallback}.</p>`}
      </div>`;
    return `${patternSel}<div class="form-grid"><div class="field full"><label>Material Specification</label><input type="text" name="field_spec" value="${esc((state.testReport.fields || {}).spec)}"></div></div>${lines.join('')}${sketch}`;
  }

  // Susunan khusus (permintaan klien): line (1-3) dan area/zona berurutan dengan jumlah titiknya, maks. 30 titik per line,
  // diatur langsung di Lembar tanpa membuat pola di Master Data. Disimpan sebagai pola tanpa id di isian Lembar.
  const HARD_MAX_LINES = 3, HARD_MAX_POINTS = 30;
  function hardCustomEditorHtml(pat) {
    const total = pat.zones.reduce((n, z) => n + (Number(z.points) || 0), 0);
    const over = total > HARD_MAX_POINTS;
    return `<div style="margin:0 0 14px;padding:12px;border:1px solid #d6dbe4;border-radius:8px;background:#f8f9fb;">
      <p class="section-title" style="margin-top:0;">Susunan khusus <span class="en">urutan area dari kiri ke kanan; susunan sama untuk setiap line</span></p>
      <div class="form-grid">
        <div class="field"><label>Jumlah line</label><select data-hc="count">${[1, 2, 3].map(n => `<option ${pat.lines.length === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        ${pat.lines.map((l, i) => `<div class="field"><label>Nama line ${i + 1}</label><input type="text" data-hc="line" data-i="${i}" value="${esc(l)}" maxlength="40"></div>`).join('')}
      </div>
      <datalist id="hardZoneNames"><option value="Base Metal"><option value="HAZ"><option value="Weld Metal"><option value="Fusion Line"><option value="Cap"><option value="Root"></datalist>
      <table class="task-table" style="max-width:520px;margin-top:6px;"><thead><tr><th>Area / Zona</th><th style="width:110px;">Jumlah titik</th><th style="width:50px;"></th></tr></thead><tbody>
        ${pat.zones.map((z, i) => `<tr><td><input type="text" list="hardZoneNames" data-hc="zname" data-i="${i}" value="${esc(z.name)}" maxlength="40"></td>
          <td><input type="number" min="1" max="${HARD_MAX_POINTS}" data-hc="zpts" data-i="${i}" value="${esc(z.points)}"></td>
          <td>${pat.zones.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-hc="zdel" data-i="${i}">&#128465;</button>` : ''}</td></tr>`).join('')}
      </tbody></table>
      <div style="display:flex;gap:10px;align-items:center;margin-top:6px;">
        <button type="button" class="btn btn-sm" data-hc="zadd">+ Area</button>
        <span class="${over ? '' : 'muted'}" style="${over ? 'color:#b00;font-weight:600;' : ''}">${total} titik per line (maks. ${HARD_MAX_POINTS})${over ? ' — kurangi jumlah titik' : ''}</span>
      </div>
      <p class="muted" style="margin:8px 0 0;">Sketsa posisi titik bisa diunggah di bagian Sketch Hardness di bawah.</p>
    </div>`;
  }

  // Perkecil gambar sketsa di sisi klien (maks. 2000 px, JPEG 90%) agar muat di batas ukuran simpan.
  function readSketchFile(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('Gagal membaca gambar'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('File bukan gambar yang valid'));
        img.onload = () => {
          const k = Math.min(1, 2000 / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', 0.9));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function rerenderTestReportHard() {
    const sel = document.getElementById('testReportTemplate');
    document.getElementById('testReportHardWrap').innerHTML = testReportHardHtml((sel && sel.value) || state.testReport.template);
    bindTestReportHardSketch();
  }

  function bindTestReportHardSketch() {
    const typeSel = document.getElementById('hardTypeSel'), typeText = document.getElementById('hardTypeText');
    if (typeSel && typeText) {
      typeSel.addEventListener('change', () => {
        if (typeSel.value) typeText.value = typeSel.value;
        state.testReport.fields = { ...(state.testReport.fields || {}), type_test: typeText.value };
      });
      typeText.addEventListener('input', () => {
        state.testReport.fields = { ...(state.testReport.fields || {}), type_test: typeText.value };
        typeSel.value = HARD_TYPES.includes(typeText.value) ? typeText.value : '';
      });
    }
    const sel = document.getElementById('hardPatternSel');
    if (sel) sel.addEventListener('change', async () => {
      if (sel.value === 'snapshot') return;
      if (!sel.value) state.testReportHard.pattern = null;
      else if (sel.value === 'custom') {
        // mulai dari susunan yang sedang tampil (pola terpilih atau bawaan form), lalu diubah sesuai permintaan
        const tk = (document.getElementById('testReportTemplate') || {}).value || state.testReport.template;
        const info = ((state.testReport || {}).template_hard || {})[tk] || { lines: 2, points: 9 };
        const cur = hardActivePattern(tk);
        state.testReportHard.pattern = {
          id: null, name: 'Susunan khusus', kind: hardKindOf(tk), sketch: '',
          lines: cur ? cur.lines.slice() : Array.from({ length: info.lines }, (_, i) => 'Line ' + (i + 1)),
          zones: cur ? cur.zones.map(z => ({ name: z.name, points: z.points }))
            : (info.points === 9 ? HARD_GROUPS : [['Titik uji', 5]]).map(([name, points]) => ({ name, points }))
        };
      } else {
        try {
          const p = await api(`/api/hardness-patterns/${sel.value}`);
          state.testReportHard.pattern = { id: p.id, name: p.name, kind: p.kind, lines: p.lines, zones: p.zones, sketch: p.sketch || '' };
        } catch (err) { toast(err.message, 'error'); return; }
      }
      state.testReportDirty = true;
      rerenderTestReportHard();
    });
    const file = document.getElementById('hardSketchFile');
    if (file) file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      try {
        state.testReportHard.sketch = await readSketchFile(file.files[0]);
        state.testReportDirty = true;
        rerenderTestReportHard();
      } catch (err) { toast(err.message, 'error'); }
    });
    const rm = document.getElementById('btnHardSketchRemove');
    if (rm) rm.addEventListener('click', () => { state.testReportHard.sketch = ''; state.testReportDirty = true; rerenderTestReportHard(); });
    // editor susunan khusus: nama diketik tanpa menggambar ulang (fokus tetap); jumlah line/titik & tambah/hapus area digambar ulang
    const p = state.testReportHard.pattern;
    if (p && !p.id) document.querySelectorAll('#testReportHardWrap [data-hc]').forEach(el => {
      const i = Number(el.dataset.i);
      const redraw = () => { state.testReportDirty = true; rerenderTestReportHard(); };
      const kind = el.dataset.hc;
      if (kind === 'line') el.addEventListener('input', () => { p.lines[i] = el.value; state.testReportDirty = true; });
      if (kind === 'zname') el.addEventListener('input', () => { p.zones[i].name = el.value; state.testReportDirty = true; });
      if (kind === 'zpts') el.addEventListener('change', () => { p.zones[i].points = Math.max(1, Math.min(HARD_MAX_POINTS, Math.floor(Number(el.value)) || 1)); redraw(); });
      if (kind === 'count') el.addEventListener('change', () => {
        const n = Math.max(1, Math.min(HARD_MAX_LINES, Number(el.value) || 1));
        while (p.lines.length < n) p.lines.push('Line ' + (p.lines.length + 1));
        p.lines.length = n;
        redraw();
      });
      if (kind === 'zdel') el.addEventListener('click', () => { p.zones.splice(i, 1); redraw(); });
      if (kind === 'zadd') el.addEventListener('click', () => { p.zones.push({ name: '', points: 1 }); redraw(); });
    });
  }

  function bindTestReportHardEvents() {
    const wrap = document.getElementById('testReportHardWrap');
    if (!wrap) return;
    wrap.addEventListener('input', e => {
      if (e.target.dataset.hline === undefined) return;
      const li = Number(e.target.dataset.hline);
      const set = hardSet(Number(e.target.dataset.hspec) || 0);
      set[li] = set[li] || [];
      set[li][Number(e.target.dataset.hpt)] = e.target.value;
      state.testReportDirty = true;
    });
    bindTestReportHardSketch();
  }

  // Fillet Weld Break / Peel: Acceptance Criteria dipilih dari Master Data (per standar) atau diketik di Lembar.
  // Kosong = kalimat bawaan form. Set yang dipilih disalin ke Lembar (snapshot), jadi bisa diubah khusus Lembar ini.
  async function loadAcceptanceSets() {
    try { ACCEPTANCE_SETS = (await api('/api/acceptance-criteria')).items; } catch (e) { ACCEPTANCE_SETS = []; }
  }
  const FWB_MAX_CRIT = 8;
  // Pola Macro: tabel ukur & sketsa khusus report Macro (permintaan klien: report macro bisa custom seperti hardness).
  // Dipilih dari Master Data > Pola Macro atau diatur sendiri di Lembar; isi pola disalin ke Lembar (fields.macro_pattern).
  const MACRO_MAX_GROUPS = 10, MACRO_MAX_POINTS = 8;
  function macroPatStateOf(fields) {
    const p = (fields || {}).macro_pattern;
    state.testReportMacroPat = p && Array.isArray(p.groups) && p.groups.length ? JSON.parse(JSON.stringify(p)) : null;
  }
  const macroPoints = v => String(v || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).slice(0, MACRO_MAX_POINTS);
  function macroPatternEditorHtml() {
    const own = state.testReportMacroPat;
    const known = own && own.id && MACRO_PATTERNS.some(x => x.id === own.id);
    return `<div style="margin:0 0 14px;padding:12px;border:1px solid #d6dbe4;border-radius:8px;background:#f8f9fb;">
      <div class="field" style="margin:0 0 10px;"><label>Pola Macro <span class="en">dari Master Data &rarr; Pola Macro, atau susunan khusus sesuai report pelanggan (tabel ukur &amp; sketsa)</span></label>
        <select id="macroPatSel">
          <option value="">&mdash; Bawaan form (keterangan &amp; sketsa form resmi) &mdash;</option>
          <option value="custom" ${own && !own.id ? 'selected' : ''}>Susunan khusus &mdash; atur tabel ukur &amp; sketsa di Lembar ini</option>
          ${own && own.id && !known ? `<option value="snapshot" selected>${esc(own.name)} (tersimpan di Lembar ini)</option>` : ''}
          ${MACRO_PATTERNS.map(x => `<option value="${x.id}" ${own && own.id === x.id ? 'selected' : ''}>${esc(x.name)}${x.customer ? ' &mdash; ' + esc(x.customer) : ''} (${(x.groups || []).length} baris ukur)</option>`).join('')}
        </select></div>
      ${own ? `<table class="task-table"><thead><tr><th style="width:36px;">No</th><th>Label baris <span class="en" style="font-weight:400">mis. Weld Size (mm)</span></th><th>Nama titik ukur <span class="en" style="font-weight:400">pisah koma, mis. A1, A2, A3 &middot; P_A1 = P subskrip A1 &middot; kosong = satu nilai</span></th><th style="width:50px;"></th></tr></thead><tbody>
        ${own.groups.map((g, i) => `<tr><td>${i + 1}</td>
          <td><input type="text" data-mgl="${i}" value="${esc(g.label)}" maxlength="60"></td>
          <td><input type="text" data-mgp="${i}" value="${esc((g.points || []).join(', '))}" placeholder="mis. A1, A2, A3"></td>
          <td><button type="button" class="btn btn-sm btn-danger" data-mg-del="${i}" title="Hapus baris">&#128465;</button></td></tr>`).join('')}
      </tbody></table>
      ${own.groups.length < MACRO_MAX_GROUPS ? '<button type="button" class="btn btn-sm" data-mg-add style="margin-top:6px;">+ Baris ukur</button>' : ''}
      <div style="margin-top:12px;"><label style="font-weight:600;font-size:13px;">Sketsa <span class="en">dicetak di atas tabel ukur</span></label><br>
        <input type="file" id="macroSketchFile" accept="image/png,image/jpeg,image/webp" style="margin-top:4px;">
        ${own.sketch ? `<div style="margin-top:6px;display:flex;gap:10px;align-items:flex-start;"><img src="${own.sketch}" alt="Sketsa" style="max-width:260px;max-height:140px;border:1px solid #d6dbe4;border-radius:4px;background:#fff;"><button type="button" class="btn btn-sm btn-danger" data-mg-sketch-del>Hapus sketsa</button></div>` : '<p class="muted" style="margin:4px 0 0;">Belum ada sketsa.</p>'}</div>
      <p class="muted" style="margin:8px 0 0;">Perubahan di sini hanya untuk Lembar ini; pola di Master Data tidak berubah. Saat dicetak, blok hasil form diganti tata letak: tabel spesimen + foto di kiri, sketsa + tabel ukur di kanan.</p>`
      : '<p class="muted" style="margin:0;">Memakai keterangan &amp; sketsa bawaan form. Pilih pola atau Susunan khusus bila report pelanggan memakai tabel ukur sendiri (mis. Weld Size A1 A2 A3, Weld Penetration).</p>'}
    </div>`;
  }
  // pola dari Master Data yang mulai diubah menjadi Susunan khusus Lembar ini
  function macroOwnPattern() {
    const p = state.testReportMacroPat;
    if (p && p.id) { p.id = null; p.name = 'Susunan khusus'; const sel = document.getElementById('macroPatSel'); if (sel) sel.value = 'custom'; }
    return p;
  }
  document.addEventListener('change', async e => {
    if (!state.testReport || !state.testReport.template_macro) return;
    const t = e.target;
    if (t.id === 'macroPatSel') {
      const v = t.value;
      if (v === 'snapshot') return;
      if (!v) state.testReportMacroPat = null;
      else if (v === 'custom') {
        const cur = state.testReportMacroPat;
        state.testReportMacroPat = cur ? { ...JSON.parse(JSON.stringify(cur)), id: null, name: 'Susunan khusus' }
          : { id: null, name: 'Susunan khusus', sketch: '', groups: [{ label: 'Weld Size (mm)', points: ['A1', 'A2', 'A3'] }] };
      } else {
        try {
          const x = await api(`/api/macro-patterns/${v}`);
          state.testReportMacroPat = { id: x.id, name: x.name, groups: x.groups, sketch: x.sketch || '' };
        } catch (err) { toast(err.message, 'error'); return; }
      }
    } else if (t.dataset && t.dataset.mgp !== undefined) {
      macroOwnPattern().groups[Number(t.dataset.mgp)].points = macroPoints(t.value);
    } else if (t.id === 'macroSketchFile') {
      if (!t.files[0]) return;
      try { macroOwnPattern().sketch = await readSketchFile(t.files[0]); } catch (err) { toast(err.message, 'error'); return; }
    } else return;
    state.testReportDirty = true;
    rerenderTestReportRows();
  });
  document.addEventListener('input', e => {
    if (!state.testReport || !state.testReport.template_macro || !e.target.dataset || e.target.dataset.mgl === undefined) return;
    macroOwnPattern().groups[Number(e.target.dataset.mgl)].label = e.target.value;
    state.testReportDirty = true;
  });
  document.addEventListener('click', e => {
    if (!state.testReport || !state.testReport.template_macro || !e.target.closest) return;
    const add = e.target.closest('[data-mg-add]'), del = e.target.closest('[data-mg-del]'), sk = e.target.closest('[data-mg-sketch-del]');
    if (!add && !del && !sk) return;
    const own = macroOwnPattern();
    if (add) own.groups.push({ label: '', points: [] });
    else if (sk) own.sketch = '';
    else {
      const i = Number(del.dataset.mgDel);
      own.groups.splice(i, 1);
      state.testReportRows.forEach(r => { if (Array.isArray(r.mvals)) r.mvals.splice(i, 1); });   // nilai ukur ikut bergeser
      if (!own.groups.length) state.testReportMacroPat = null;
    }
    state.testReportDirty = true;
    rerenderTestReportRows();
  });

  function fwbCritStateOf(fields) {
    const s = (fields || {}).fwb_criteria;
    state.testReportFwbCrit = s && Array.isArray(s.criteria) && s.criteria.length ? JSON.parse(JSON.stringify(s)) : null;
  }
  function fwbCriteriaEditorHtml(key) {
    const own = state.testReportFwbCrit;
    const defaults = ((state.testReport.template_fwb_crit || {})[key]) || [];
    const known = own && own.id && ACCEPTANCE_SETS.some(s => s.id === own.id);
    const list = own ? own.criteria : defaults;
    return `<div style="margin:0 0 14px;padding:12px;border:1px solid #d6dbe4;border-radius:8px;background:#f8f9fb;">
      <div class="field" style="margin:0 0 10px;"><label>Acceptance Criteria <span class="en">pilih standar dari Master Data &rarr; Acceptance Criteria, atau ketik khusus untuk Lembar ini</span></label>
        <select id="fwbCritSel">
          <option value="">&mdash; Kalimat bawaan form (${defaults.length} kriteria) &mdash;</option>
          <option value="custom" ${own && !own.id ? 'selected' : ''}>Susunan khusus &mdash; ketik kalimat di Lembar ini</option>
          ${own && own.id && !known ? `<option value="snapshot" selected>${esc(own.name)} (tersimpan di Lembar ini)</option>` : ''}
          ${ACCEPTANCE_SETS.map(s => `<option value="${s.id}" ${own && own.id === s.id ? 'selected' : ''}>${esc(s.name)}${s.customer ? ' &mdash; ' + esc(s.customer) : ''} (${(s.criteria || []).length} kriteria)</option>`).join('')}
        </select></div>
      <table class="task-table"><thead><tr><th style="width:36px;">No</th><th>Kalimat Acceptance Criteria</th><th style="width:220px;">Remarks bawaan</th><th style="width:50px;"></th></tr></thead><tbody>
        ${list.map((c, i) => `<tr><td>${i + 1}</td>
          <td><textarea rows="2" data-fcrit="${i}" style="width:100%;">${esc(c.text)}</textarea></td>
          <td><input type="text" data-fcrit-remark="${i}" value="${esc(c.remark)}" placeholder="mis. Showing complete fusion"></td>
          <td><button type="button" class="btn btn-sm btn-danger" data-fcrit-del="${i}" title="Hapus kriteria">&#128465;</button></td></tr>`).join('')}
      </tbody></table>
      ${list.length < FWB_MAX_CRIT ? '<button type="button" class="btn btn-sm" data-fcrit-add style="margin-top:6px;">+ Kriteria</button>' : ''}
      <p class="muted" style="margin:6px 0 0;">${own ? 'Perubahan di sini hanya untuk Lembar ini; set di Master Data tidak berubah.' : 'Terisi kalimat bawaan form; ubah langsung bila standar berbeda (otomatis menjadi Susunan khusus Lembar ini).'} Kolom Remarks di bawah mengikuti daftar ini.</p>
    </div>`;
  }
  document.addEventListener('change', e => {
    if (e.target.id !== 'fwbCritSel' || !state.testReport) return;
    const v = e.target.value;
    if (v === 'snapshot') return;
    const key = (document.getElementById('testReportTemplate') || {}).value || state.testReport.template;
    if (!v) state.testReportFwbCrit = null;
    else if (v === 'custom') {
      const from = state.testReportFwbCrit ? state.testReportFwbCrit.criteria : ((state.testReport.template_fwb_crit || {})[key] || []);
      state.testReportFwbCrit = { id: null, name: 'Susunan khusus', criteria: JSON.parse(JSON.stringify(from)) };
    } else {
      const s = ACCEPTANCE_SETS.find(x => String(x.id) === v);
      if (s) state.testReportFwbCrit = { id: s.id, name: s.name, criteria: JSON.parse(JSON.stringify(s.criteria || [])) };
    }
    state.testReportDirty = true;
    rerenderTestReportRows();
  });
  // kalimat bawaan form yang mulai diubah / ditambah / dihapus menjadi Susunan khusus Lembar ini
  function fwbOwnCriteria() {
    if (state.testReportFwbCrit) return state.testReportFwbCrit;
    const key = (document.getElementById('testReportTemplate') || {}).value || state.testReport.template;
    state.testReportFwbCrit = { id: null, name: 'Susunan khusus', criteria: JSON.parse(JSON.stringify((state.testReport.template_fwb_crit || {})[key] || [])) };
    const sel = document.getElementById('fwbCritSel');
    if (sel) sel.value = 'custom';
    return state.testReportFwbCrit;
  }
  document.addEventListener('input', e => {
    if (!state.testReport || !state.testReport.template_fwb) return;
    if (e.target.dataset.fcrit === undefined && e.target.dataset.fcritRemark === undefined) return;
    const own = fwbOwnCriteria();
    if (e.target.dataset.fcrit !== undefined) own.criteria[Number(e.target.dataset.fcrit)].text = e.target.value;
    else if (e.target.dataset.fcritRemark !== undefined) {
      own.criteria[Number(e.target.dataset.fcritRemark)].remark = e.target.value;
      const ph = document.querySelectorAll(`[data-tremark="${e.target.dataset.fcritRemark}"]`);
      ph.forEach(i => { i.placeholder = e.target.value; });
    } else return;
    state.testReportDirty = true;
  });
  document.addEventListener('click', e => {
    if (!state.testReport || !state.testReport.template_fwb || !e.target.closest) return;
    const add = e.target.closest('[data-fcrit-add]'), del = e.target.closest('[data-fcrit-del]');
    if (!add && !del) return;
    const own = fwbOwnCriteria();
    if (add) own.criteria.push({ text: '', remark: '' });
    else if (del) {
      const i = Number(del.dataset.fcritDel);
      own.criteria.splice(i, 1);
      state.testReportRows.forEach(r => { if (Array.isArray(r.remarks)) r.remarks.splice(i, 1); });   // Remarks ikut bergeser
      if (!own.criteria.length) state.testReportFwbCrit = null;
    } else return;
    state.testReportDirty = true;
    rerenderTestReportRows();
  });

  // Chemical / Ferrite / Grain dengan Qty > 1: hasil per spesimen. Tombol "Spesimen n" menukar isian di editor;
  // spesimen ke-1 disimpan di tempat lama (Lembar lama tetap), spesimen ke-2 dst. di fields.more.
  const GRAIN_SUM_KEYS = ['grain_g', 'grain_mm2', 'grain_dia', 'grain_area'];
  function specStateOf(data) {
    const marks = (data.spec_markings || []).filter(Boolean);
    const more = (data.fields || {}).more || [];
    state.testReportSpec = {
      kind: data.spec_kind || '', marks, cur: 0,
      snaps: marks.map((m, i) => (i ? JSON.parse(JSON.stringify(more[i - 1] || (data.spec_kind === 'ferrite' ? { sample_id: m } : {}))) : null))
    };
  }
  const specInput = n => document.querySelector(`[name="${n}"]`);
  // Chemical/PMI: susunan unsur tiap spesimen boleh berbeda; yang belum diatur mengikuti spesimen ke-1
  function specElOrder(j) {
    const sp = state.testReportSpec;
    if (j === sp.cur) return state.testReportElOrder || [];
    const own = (sp.snaps[j] || {}).element_order || [];
    return own.length || !j ? own : specElOrder(0);
  }
  function specCapture() {
    const k = (state.testReportSpec || {}).kind;
    if (k === 'chem') {
      const sp = state.testReportSpec, own = state.testReportElOrder || [];
      // spesimen lain memakai "unsur form" padahal spesimen ke-1 punya susunan sendiri: ditulis lengkap supaya tidak ikut spesimen ke-1
      const pin = !own.length && sp.cur && specElOrder(0).length;
      return { elements: { ...state.testReportElements }, element_order: pin ? miChemLabels() : [...own] };
    }
    if (k === 'ferrite') return { sample_id: (specInput('field_sample_id') || {}).value || '', ...ferritePayload() };
    if (k === 'grain') {
      const o = { rows: JSON.parse(JSON.stringify(state.testReportRows)) };
      GRAIN_SUM_KEYS.forEach(f => { o[f] = (specInput('field_' + f) || {}).value || ''; });
      return o;
    }
    return {};
  }
  function specLoad(snap, order = []) {
    const k = state.testReportSpec.kind, s = snap || {};
    const setInput = (n, v) => { const el = specInput(n); if (el) el.value = v || ''; };
    if (k === 'chem') {
      state.testReportElements = { ...(s.elements || {}) };
      state.testReportElOrder = [...order];
      const w = document.getElementById('testReportElementsWrap');
      if (w) w.innerHTML = testReportElementsHtml((document.getElementById('testReportTemplate') || {}).value || state.testReport.template);
    } else if (k === 'ferrite') {
      ferriteStateOf(s);
      setInput('field_sample_id', s.sample_id);
      rerenderTestReportFerrite();
    } else if (k === 'grain') {
      state.testReportRows = (s.rows && s.rows.length) ? JSON.parse(JSON.stringify(s.rows)) : Array.from({ length: 5 }, () => ({ l1: '', l2: '', l3: '', len: '' }));
      GRAIN_SUM_KEYS.forEach(f => setInput('field_' + f, s[f]));
      rerenderTestReportRows();
    }
  }
  function specBarHtml() {
    const sp = state.testReportSpec;
    if (!sp || sp.marks.length < 2) return '';
    return `<div class="spec-bar" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px;">${sp.marks.map((m, i) =>
      `<button type="button" class="btn btn-sm${i === sp.cur ? ' btn-primary' : ''}" data-spec-go="${i}">Spesimen ${i + 1} &mdash; ${esc(m)}</button>`).join('')}
      <span class="muted" style="font-size:12px;">isian di bawah untuk spesimen terpilih; tiap spesimen dicetak di halaman sendiri</span></div>`;
  }
  function specGo(j) {
    const sp = state.testReportSpec;
    if (!sp || j === sp.cur) return;
    const order = sp.kind === 'chem' ? specElOrder(j) : [];
    sp.snaps[sp.cur] = specCapture();
    sp.cur = j;
    specLoad(sp.snaps[j], order);
    document.querySelectorAll('.spec-bar').forEach(b => { b.outerHTML = specBarHtml(); });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-spec-go]');
    if (b) specGo(Number(b.dataset.specGo));
  });
  // isian siap simpan: spesimen ke-1 di tempat lama, sisanya di fields.more
  function specApplyPayload(payload) {
    const sp = state.testReportSpec;
    if (!sp || sp.marks.length < 2) return;
    sp.snaps[sp.cur] = specCapture();
    const s0 = sp.snaps[0] || {};
    if (sp.kind === 'chem') { payload.fields.elements = s0.elements || {}; payload.fields.element_order = s0.element_order || []; }
    if (sp.kind === 'ferrite') { payload.fields.ferrite = s0.ferrite; payload.fields.ferrite_locs = s0.ferrite_locs; payload.fields.sample_id = s0.sample_id; }
    if (sp.kind === 'grain') { payload.rows = s0.rows; GRAIN_SUM_KEYS.forEach(f => { payload.fields[f] = s0[f]; }); }
    payload.fields.more = sp.snaps.slice(1).map(s => s || {});
  }

  // Form Ferrite: tiap lokasi punya n, PT dan hitungan titik Pi per medan. Lokasi bawaan form (Base Metal / HAZ /
  // Weld Metal) bisa diganti namanya, ditambah satu per satu atau dihapus (permintaan klien, mis. Base Metal Cap / Root);
  // begitu diubah, daftar lokasi disimpan sendiri di Lembar (ferrite_locs).
  const FERRITE_MAX_LOCS = 10;
  function ferriteLocsFor(templateKey) {
    if (!state.testReportFerriteOwn) {
      const names = ((state.testReport || {}).template_locations || {})[templateKey] || [];
      state.testReportFerriteLocs = names.map(name => ({ name, n: '30', pt: '16', pi: [], ...(state.testReportFerrite[name] || {}) }));
    }
    return state.testReportFerriteLocs;
  }
  function ferriteStateOf(fields) {
    const f = fields || {};
    state.testReportFerrite = JSON.parse(JSON.stringify(f.ferrite || {}));
    state.testReportFerriteOwn = Array.isArray(f.ferrite_locs) && f.ferrite_locs.length > 0;
    state.testReportFerriteLocs = state.testReportFerriteOwn ? JSON.parse(JSON.stringify(f.ferrite_locs)) : [];
  }
  // isian disimpan: data per nama lokasi (Lembar lama / lokasi bawaan) dan, bila lokasi diubah, daftar lokasinya
  function ferritePayload() {
    const tk = (document.getElementById('testReportTemplate') || {}).value || state.testReport.template;
    const locs = ferriteLocsFor(tk);
    const ferrite = { ...state.testReportFerrite };
    locs.forEach(l => { if (l.name) ferrite[l.name] = { n: l.n, pt: l.pt, pi: l.pi || [] }; });
    return { ferrite, ferrite_locs: state.testReportFerriteOwn ? locs : [] };
  }
  function rerenderTestReportFerrite() {
    const wrap = document.getElementById('testReportFerriteWrap');
    const sel = document.getElementById('testReportTemplate');
    if (wrap) wrap.innerHTML = testReportFerriteHtml((sel && sel.value) || state.testReport.template);
  }

  function testReportFerriteHtml(templateKey) {
    const locs = ferriteLocsFor(templateKey);
    return locs.map((d, li) => {
      const pi = d.pi || [];
      return `<div class="ferrite-loc" data-floc="${li}" style="margin-bottom:16px;">
        <div style="display:flex;gap:8px;align-items:flex-end;margin-bottom:6px;">
          <div class="field" style="margin:0;flex:1;max-width:340px;"><label>Nama lokasi ${li + 1} <span class="en">mis. Base Metal Cap, Base Metal Root, HAZ, Weld Metal</span></label>
            <input type="text" list="ferriteLocNames" data-fname value="${esc(d.name)}" maxlength="60"></div>
          ${locs.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-floc-del="${li}" title="Hapus lokasi ini">&#128465; Hapus lokasi</button>` : ''}
        </div>
        <div class="form-grid">
          <div class="field"><label>n <span class="en">jumlah medan (maks. 30)</span></label><input type="text" inputmode="numeric" data-ffield="n" value="${esc(d.n || '30')}"></div>
          <div class="field"><label>PT <span class="en">jumlah titik pada grid</span></label><input type="text" inputmode="numeric" data-ffield="pt" value="${esc(d.pt || '16')}"></div>
        </div>
        <label style="display:block;margin:8px 0 4px;">Pi per medan <span class="en">(hitungan titik yang kena ferrit, medan 1&ndash;30)</span></label>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:6px;">${Array.from({ length: 30 }, (_, i) => `
          <div class="field" style="margin:0;"><label style="font-size:11px;">${i + 1}</label><input type="text" inputmode="decimal" data-fpi="${i}" value="${esc(pi[i] || '')}"></div>`).join('')}</div>
      </div>`;
    }).join('') + `
      <datalist id="ferriteLocNames"><option value="Base Metal"><option value="Base Metal Cap"><option value="Base Metal Root"><option value="HAZ"><option value="HAZ Cap"><option value="HAZ Root"><option value="Weld Metal"><option value="Weld Metal Cap"><option value="Weld Metal Root"></datalist>
      ${locs.length < FERRITE_MAX_LOCS ? '<button type="button" class="btn btn-sm" data-floc-add>+ Tambah lokasi</button>' : ''}
      <p class="muted" style="margin:6px 0 0;">Tiap lokasi dicetak sebagai satu baris di tabel halaman utama dan satu halaman Lampiran #16 (maks. ${FERRITE_MAX_LOCS} lokasi).</p>`;
  }

  function bindTestReportFerriteEvents() {
    const wrap = document.getElementById('testReportFerriteWrap');
    if (!wrap) return;
    wrap.addEventListener('input', e => {
      const loc = e.target.closest('[data-floc]');
      if (!loc) return;
      const d = state.testReportFerriteLocs[Number(loc.dataset.floc)];
      if (!d) return;
      if (e.target.dataset.fname !== undefined) { d.name = e.target.value; state.testReportFerriteOwn = true; }
      else if (e.target.dataset.ffield) d[e.target.dataset.ffield] = e.target.value;
      else if (e.target.dataset.fpi !== undefined) { d.pi = d.pi || []; d.pi[Number(e.target.dataset.fpi)] = e.target.value; }
      if (!state.testReportFerriteOwn) state.testReportFerrite[d.name] = { n: d.n, pt: d.pt, pi: d.pi || [] };   // lokasi bawaan: data per nama
      state.testReportDirty = true;
    });
    wrap.addEventListener('click', e => {
      const t = e.target.closest('[data-floc-add],[data-floc-del]');
      if (!t) return;
      const list = state.testReportFerriteLocs;
      if (t.dataset.flocDel !== undefined) {
        const d = list[Number(t.dataset.flocDel)];
        if (!confirm(`Hapus lokasi "${d.name || 'tanpa nama'}" beserta isiannya?`)) return;
        list.splice(Number(t.dataset.flocDel), 1);
      } else {
        // lokasi baru meneruskan n & PT lokasi terakhir; nama diketik sendiri
        const last = list[list.length - 1] || {};
        list.push({ name: '', n: last.n || '30', pt: last.pt || '16', pi: [] });
      }
      state.testReportFerriteOwn = true;
      state.testReportDirty = true;
      rerenderTestReportFerrite();
    });
  }

  function testReportHicLogHtml() {
    const log = state.testReportHicLog || [];
    return `<table class="task-table">
      <thead><tr><th>Date</th><th>H2S Concentration</th><th>pH Value</th><th>Temperature</th><th></th></tr></thead>
      <tbody>${log.map((l, i) => `
        <tr data-hlog="${i}">
          <td><input type="date" data-hl="date" value="${esc(l.date || '')}"></td>
          <td><input type="text" data-hl="h2s" value="${esc(l.h2s || '')}" placeholder="-" style="width:110px"></td>
          <td><input type="text" inputmode="decimal" data-hl="ph" value="${esc(l.ph || '')}" placeholder="-" style="width:80px"></td>
          <td><input type="text" inputmode="decimal" data-hl="temp" value="${esc(l.temp || '')}" placeholder="-" style="width:80px"></td>
          <td><button type="button" class="btn btn-sm btn-danger" data-hlog-del="${i}">&#128465;</button></td>
        </tr>`).join('')}</tbody>
    </table>
    ${log.length ? '' : '<p class="muted" style="margin:6px 0;">Belum ada data log.</p>'}
    <button type="button" class="btn btn-sm" data-hlog-add style="margin-top:8px;">+ Tambah Hari</button>
    `;
  }

  // Lampiran hasil pengukuran mesin uji pada Lembar Hasil Uji (unggah, unduh, hapus)
  function initMachineFiles(reportId) {
    const listEl = document.getElementById('machineFileList');
    const input = document.getElementById('machineFileInput');
    const btn = document.getElementById('btnMachineFileUpload');
    if (!listEl || !input || !btn) return;
    const fmt = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    const draw = items => {
      listEl.innerHTML = items.length
        ? `<ul class="lhu-att-list">${items.map(f => `
            <li>
              <span class="lhu-att-icon" aria-hidden="true">&#128206;</span>
              <div class="lhu-att-meta"><strong>${esc(f.filename)}</strong><span class="muted">${fmt(f.size_bytes)} &middot; ${esc(formatDateTimeID(f.created_at))}</span></div>
              <a href="/api/test-report-files/${f.id}" class="btn btn-sm" download>Unduh</a>
              <button type="button" class="btn btn-sm btn-danger" data-mf-del="${f.id}">Hapus</button>
            </li>`).join('')}</ul>`
        : '<p class="muted">Belum ada lampiran.</p>';
      listEl.querySelectorAll('[data-mf-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Hapus lampiran ini?')) return;
        try { await api(`/api/test-report-files/${b.dataset.mfDel}`, { method: 'DELETE' }); load(); } catch (err) { toast(err.message, 'error'); }
      }));
    };
    const load = async () => {
      try { draw((await api(`/api/test-reports/${reportId}/files`)).items); }
      catch (err) { listEl.innerHTML = `<p class="muted">Gagal memuat lampiran: ${esc(err.message)}</p>`; }
    };
    state.machineFilesReload = load;   // dipakai Import & Ekstract dari File Alat setelah file ikut disimpan sebagai lampiran
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.value = '';
      let ok = 0;
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) { toast(`${file.name}: ukuran maksimal 8 MB`, 'error'); continue; }
        try {
          await api(`/api/test-reports/${reportId}/files`, {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
            body: file
          });
          ok++;
        } catch (err) { toast(`${file.name}: ${err.message}`, 'error'); }
      }
      if (ok) toast(`${ok} lampiran diunggah`, 'success');
      load();
    });
    load();
  }

  // ---------- Import & Ekstract dari File Alat ----------
  // File hasil mesin uji (PDF / Excel / CSV) dibaca server -> pratinjau per spesimen -> Terapkan mengisi kolom Lembar.
  // Lembar baru tersimpan saat petugas klik Simpan seperti biasa; nilai tetap bisa diubah manual.
  const MI_LABELS = {
    tn: { dia: 'Diameter', thickness: 'Thickness', width: 'Width', area: 'Area', gauge: 'L0', elong: 'Elong. %', ra: 'RA %', yield: 'Yield', load: 'Fmax (N)', tensile: 'UTS' },
    charpy: { impact: 'Impact (J)', lateral: 'Lateral Exp.' }
  };
  function machineImportKind() {
    const r = state.testReport || {};
    if (r.template_tn) return 'tn';
    if (r.category === 'charpy') return 'charpy';
    if (r.template_elements) return 'chem';
    return '';
  }
  function machineImportBarHtml() {
    if (!machineImportKind()) return '';
    return `<div class="mi-bar">
        <button type="button" class="btn btn-sm btn-primary" data-mi-pick>&#8679; Import &amp; Ekstract dari File Alat</button>
        <span class="muted" style="font-size:12px;">PDF, Excel (.xlsx) atau CSV langsung dari mesin uji &middot; nilai terisi otomatis setelah dicek di pratinjau</span>
        <input type="file" id="machineImportInput" accept=".pdf,.xlsx,.csv,.txt" multiple hidden>
      </div>`;
  }
  const miTemplate = () => (document.getElementById('testReportTemplate') || {}).value || state.testReport.template;
  // kolom Lembar Tensile untuk tiap nilai file: UTS -> Tensile strength (form Material/Weld) atau Tensile strength N/mm² (form lain)
  function miTnFieldMap() {
    const info = (state.testReport.template_tn || {})[miTemplate()] || { cols: [] };
    const cols = info.cols.map(c => c.key);
    const map = {};
    ['dia', 'thickness', 'width', 'area', 'gauge', 'elong', 'ra', 'yield', 'load'].forEach(k => { if (cols.includes(k)) map[k] = k; });
    if (cols.includes('tensile')) map.tensile = 'tensile'; else if (cols.includes('strength')) map.tensile = 'strength';
    return map;
  }
  // daftar tujuan pengisian: baris spesimen (Tensile / Charpy) atau spesimen Chemical
  function miTargets(kind) {
    if (kind === 'chem') {
      const sp = state.testReportSpec;
      const filled = i => Object.values((i === sp.cur ? state.testReportElements : (sp.snaps[i] || {}).elements) || {}).some(v => String(v || '').trim());
      if (sp && sp.marks.length > 1) return sp.marks.map((m, i) => ({ label: m || 'Spesimen ' + (i + 1), idx: i, filled: filled(i) }));
      return [{ label: state.testReport.sample_marking || 'Spesimen 1', idx: 0 }];
    }
    return state.testReportRows.map((r, i) => ({ label: (r.kind === 'Proof Load' ? 'Proof Load ' : '') + (r.marking_specimen || 'Baris ' + (i + 1)), idx: i, pl: r.kind === 'Proof Load' }));
  }
  // cocokkan penanda spesimen di file dengan penanda di Lembar: sama persis, lalu akhiran sama, lalu urutan
  function miAutoMatch(specs, targets) {
    const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const used = new Set();
    const out = specs.map(() => -1);
    // Bolt/Nut: file Proof Load (penanda ...PL1) ke baris Proof Load, file Tensile ke baris Tensile
    const isPl = s => /PL\d*$/i.test(norm(s.id));
    const pass = test => specs.forEach((s, i) => {
      if (out[i] >= 0) return;
      const t = targets.find(t => !used.has(t.idx) && test(norm(s.id), norm(t.label), s, t));
      if (t) { out[i] = t.idx; used.add(t.idx); }
    });
    // label baris Proof Load diawali "Proof Load " di daftar tujuan; dibandingkan tanpa awalan itu
    const bare = (l, t) => (t.pl ? l.replace(/^PROOFLOAD/, '') : l);
    pass((a, b, s, t) => a && a === bare(b, t));
    pass((a, b, s, t) => a.length >= 2 && bare(b, t) && (bare(b, t).endsWith(a) || a.endsWith(bare(b, t))) && !!t.pl === isPl(s));
    if (specs.length === 1 && targets.length === 1) out[0] = targets[0].idx;   // satu spesimen: langsung ke satu-satunya tujuan
    else {
      pass((a, b, s, t) => !!t.pl === isPl(s) && !t.filled);   // Chemical/PMI: spesimen yang masih kosong didahulukan
      pass((a, b, s, t) => !!t.pl === isPl(s));
    }
    return out;
  }
  // unsur yang ada di Lembar sekarang (susunan sendiri, atau unsur form + unsur tambahan)
  function miChemLabels() {
    const own = state.testReportElOrder || [];
    if (own.length) return own.slice();
    return (((state.testReport.template_elements || {})[miTemplate()]) || []).concat(state.testReportElExtra || []);
  }
  const miChemLabelFor = (sym, labels) => labels.find(l => l === sym) || labels.find(l => new RegExp('^' + sym + '(?![a-z])').test(l));

  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('[data-mi-pick]')) return;
    const input = document.getElementById('machineImportInput');
    if (input) input.click();
  });
  document.addEventListener('change', async e => {
    if (!e.target || e.target.id !== 'machineImportInput' || !e.target.files.length) return;
    // beberapa file sekaligus (mis. alat yang membuat satu PDF per spesimen: TS1, TS2, PL1): digabung dalam satu pratinjau
    const files = [...e.target.files].slice(0, 30);
    e.target.value = '';
    const btn = document.querySelector('[data-mi-pick]');
    const old = btn ? btn.innerHTML : '';
    if (btn) btn.disabled = true;
    const results = [];
    for (const [i, file] of files.entries()) {
      if (btn) btn.textContent = files.length > 1 ? `Membaca file ${i + 1}/${files.length}...` : 'Membaca file...';
      if (file.size > 8 * 1024 * 1024) { toast(`${file.name}: ukuran maksimal 8 MB`, 'error'); continue; }
      try {
        const res = await api(`/api/test-reports/${state.testReport.id}/machine-import`, {
          method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) }, body: file
        });
        results.push({ res, file });
      } catch (err) { toast(files.length > 1 ? `${file.name}: ${err.message}` : err.message, 'error'); }
    }
    if (btn) { btn.disabled = false; btn.innerHTML = old; }
    if (results.length) openMachineImportModal(results);
  });

  function openMachineImportModal(results) {
    closeListModal();
    const kind = machineImportKind();
    const specs = results.flatMap(r => (r.res.specimens || []).map(s => ({ ...s, file: r.file.name })));
    const files = results.map(r => r.file);
    const tools = [...new Set(results.map(r => r.res.tool).filter(Boolean))].join(', ');
    const res = results[0].res;
    const targets = miTargets(kind);
    const match = miAutoMatch(specs, targets);
    const tnMap = kind === 'tn' ? miTnFieldMap() : null;
    const labels = kind === 'chem' ? miChemLabels() : [];
    const missingEls = kind === 'chem' ? [...new Set(specs.flatMap(s => Object.keys(s.values)).filter(sym => !miChemLabelFor(sym, labels)))] : [];
    // PMI: base material tiap sampel berbeda, jadi daftar unsur Lembar mengikuti unsur di file (bisa dimatikan)
    const ownDefault = kind === 'chem' && /-pmi$/.test(miTemplate() || '');
    const hasZero = kind === 'chem' && specs.some(s => Object.values(s.values).some(miIsZero));
    const warnings = specs.flatMap(s => (s.warnings || []).map(w => `${s.id || s.file}: ${w}`));
    const chip = (k, v, off) => `<span class="mi-chip${off ? ' off' : ''}${kind === 'chem' && miIsZero(v) ? ' zero' : ''}" title="${off ? 'tidak ada kolomnya di form ini' : ''}"><b>${esc(k)}</b> ${esc(v)}</span>`;
    const valuesHtml = s => Object.entries(s.values).map(([k, v]) => {
      if (kind === 'chem') return chip(k, v, !miChemLabelFor(k, labels));
      if (kind === 'tn') return chip(MI_LABELS.tn[k] || k, v, !tnMap[k]);
      return chip(MI_LABELS.charpy[k] || k, v, false);
    }).join(' ');
    const opts = sel => `<option value="-1">&mdash; tidak diisi &mdash;</option>` + targets.map(t => `<option value="${t.idx}" ${t.idx === sel ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
    const wrap = document.createElement('div');
    wrap.className = 'list-modal-backdrop';
    wrap.id = 'listModal';
    wrap.innerHTML = `<div class="list-modal mi-modal${ownDefault ? ' mi-own' : ''}${hasZero ? ' mi-skipzero' : ''}" role="dialog" aria-modal="true" aria-label="Import &amp; Ekstract dari File Alat">
        <div class="list-modal-head"><div><strong>Import &amp; Ekstract dari File Alat &mdash; ${esc(res.label || '')}${ownDefault ? ' / PMI' : ''}</strong>
          <div class="muted" style="font-size:12px;">${files.length > 1 ? files.length + ' file' : esc(files[0].name)} &middot; ${esc(tools)} &middot; ${specs.length} spesimen terbaca</div></div>
          <button type="button" class="list-modal-x" aria-label="Tutup" data-lm-close>&times;</button></div>
        <div class="list-modal-body">
          <p class="muted" style="margin:0 0 10px;font-size:13px;">Periksa nilai dari file dan pilih spesimen Lembar yang akan diisi. Kolom yang terisi dari file akan <b>mengganti</b> isian lama; kolom lain tidak berubah.</p>
          <div style="overflow-x:auto;"><table class="task-table mi-table">
            <thead><tr><th>Spesimen di file</th><th>Nilai terbaca</th><th>Isi ke spesimen Lembar</th></tr></thead>
            <tbody>${specs.map((s, i) => `<tr><td style="white-space:nowrap;"><b>${esc(s.id || '-')}</b>${files.length > 1 ? `<div class="muted" style="font-size:11px;">${esc(s.file)}</div>` : ''}</td><td>${valuesHtml(s)}</td>
              <td><select data-mi-target="${i}">${opts(match[i])}</select></td></tr>`).join('')}</tbody>
          </table></div>
          ${warnings.length ? `<div class="mi-warn"><b>Periksa dan isi manual bila perlu:</b><br>${warnings.map(esc).join('<br>')}</div>` : ''}
          ${kind === 'chem' ? `<label class="mi-check"><input type="checkbox" id="miOwnEls" ${ownDefault ? 'checked' : ''}> Sesuaikan daftar unsur spesimen dengan unsur di file <span class="muted">(untuk PMI / base material berbeda; isian unsur lama spesimen itu diganti)</span></label>` : ''}
          ${hasZero ? '<label class="mi-check"><input type="checkbox" id="miSkipZero" checked> Lewati unsur bernilai 0 <span class="muted">(tidak terdeteksi alat, tidak tercetak di report)</span></label>' : ''}
          ${missingEls.length ? `<label class="mi-check mi-addels"><input type="checkbox" id="miAddEls"> Tambahkan juga ${missingEls.length} unsur yang belum ada di form: <b>${esc(missingEls.join(' '))}</b></label>` : ''}
          ${kind === 'tn' && specs.some(s => Object.keys(s.values).some(k => !tnMap[k])) ? '<p class="muted" style="font-size:12px;margin:8px 0 0;">Nilai abu-abu tidak punya kolom di form ini, jadi tidak diisikan.</p>' : ''}
          <label class="mi-check"><input type="checkbox" id="miSaveFile" checked> Simpan juga ${files.length > 1 ? files.length + ' file ini' : 'file ini'} di Lampiran Hasil Mesin Uji <span class="muted">(PDF ikut terlampir di akhir LHU)</span></label>
        </div>
        <div class="list-modal-foot"><span class="muted" style="font-size:12px;">Setelah diterapkan, klik Simpan pada Lembar.</span>
          <span><button type="button" class="btn btn-sm" data-lm-close>Batal</button> <button type="button" class="btn btn-sm btn-primary" data-mi-apply>Terapkan</button></span></div>
      </div>`;
    wrap.addEventListener('change', e => {
      if (e.target.id === 'miOwnEls') wrap.querySelector('.mi-modal').classList.toggle('mi-own', e.target.checked);
      if (e.target.id === 'miSkipZero') wrap.querySelector('.mi-modal').classList.toggle('mi-skipzero', e.target.checked);
    });
    wrap.addEventListener('click', async e => {
      if (e.target === wrap || e.target.closest('[data-lm-close]')) { closeListModal(); return; }
      if (!e.target.closest('[data-mi-apply]')) return;
      const chosen = specs.map((s, i) => Number((wrap.querySelector(`[data-mi-target="${i}"]`) || {}).value));
      const dup = chosen.filter(j => j >= 0).find((j, k, arr) => arr.indexOf(j) !== k);
      if (dup !== undefined) { toast('Dua data file diarahkan ke spesimen Lembar yang sama. Pilih spesimen yang berbeda.', 'error'); return; }
      const addEls = !!(wrap.querySelector('#miAddEls') || {}).checked;
      const saveFile = !!(wrap.querySelector('#miSaveFile') || {}).checked;
      const ownEls = !!(wrap.querySelector('#miOwnEls') || {}).checked;
      const skipZero = !!(wrap.querySelector('#miSkipZero') || {}).checked;
      const n = applyMachineImport(kind, specs, chosen, { tnMap, addEls, ownEls, skipZero });
      closeListModal();
      if (!n) { toast('Tidak ada spesimen yang dipilih untuk diisi', 'error'); return; }
      toast(`Nilai ${n} spesimen terisi dari file. Periksa lalu klik Simpan.`, 'success');
      if (saveFile) {
        for (const file of files) {
          try {
            await api(`/api/test-reports/${state.testReport.id}/files`, {
              method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) }, body: file
            });
          } catch (err) { toast(`${file.name} tidak tersimpan sebagai lampiran: ${err.message}`, 'error'); }
        }
        if (state.machineFilesReload) state.machineFilesReload();
      }
    });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', listModalKey);
  }

  const miIsZero = v => /^0*[.,]?0*$/.test(String(v).trim()) && /0/.test(String(v));
  // isi state Lembar dari data file; kembalikan jumlah spesimen yang terisi
  function applyMachineImport(kind, specs, chosen, opt) {
    let n = 0;
    if (kind === 'chem') {
      const sp = state.testReportSpec;
      const multi = sp && sp.marks.length > 1;
      let labels = miChemLabels();
      const formLabels = ((state.testReport.template_elements || {})[miTemplate()] || []).concat(state.testReportElExtra || []);
      if (opt.skipZero) specs = specs.map(s => ({ ...s, values: Object.fromEntries(Object.entries(s.values).filter(([, v]) => !miIsZero(v))) }));
      // Susunan unsur spesimen tujuan = unsur di file, sesuai urutannya. Spesimen lain yang sudah terisi dan masih mengikuti
      // spesimen ke-1 dikunci dulu ke susunannya sekarang supaya tidak ikut berubah.
      if (opt.ownEls && multi) {
        const now = sp.marks.map((m, j) => { const o = specElOrder(j); return o.length ? o : formLabels; });
        sp.marks.forEach((m, j) => {
          const snap = sp.snaps[j];
          if (j !== sp.cur && snap && Object.keys(snap.elements || {}).length && !(snap.element_order || []).length) snap.element_order = [...now[j]];
        });
      }
      specs.forEach((s, i) => {
        const j = chosen[i];
        if (j < 0) return;
        if (opt.ownEls) {
          const order = Object.keys(s.values), elements = { ...s.values };
          if (!multi || j === sp.cur) { state.testReportElements = elements; state.testReportElOrder = order; }
          else sp.snaps[j] = { ...(sp.snaps[j] || {}), elements, element_order: order };
          n++;
          return;
        }
        const other = multi && j !== sp.cur;
        if (other) labels = specElOrder(j).length ? specElOrder(j) : (state.testReport.template_elements[miTemplate()] || []).concat(state.testReportElExtra || []);
        else labels = miChemLabels();
        const vals = {};
        Object.entries(s.values).forEach(([sym, v]) => {
          let l = miChemLabelFor(sym, labels);
          if (!l && opt.addEls && other && specElOrder(j).length) {
            sp.snaps[j] = { ...(sp.snaps[j] || {}), element_order: [...labels, sym] };
            labels = [...labels, sym];
            l = sym;
          } else if (!l && opt.addEls) {
            if (!other && (state.testReportElOrder || []).length) state.testReportElOrder = state.testReportElOrder.concat([sym]);
            else state.testReportElExtra = (state.testReportElExtra || []).concat([sym]);
            labels = [...labels, sym];
            l = sym;
          }
          if (l) vals[l] = v;
        });
        if (!multi || j === sp.cur) state.testReportElements = { ...state.testReportElements, ...vals };
        else sp.snaps[j] = { ...(sp.snaps[j] || {}), elements: { ...((sp.snaps[j] || {}).elements || {}), ...vals } };
        n++;
      });
      const w = document.getElementById('testReportElementsWrap');
      if (w) w.innerHTML = testReportElementsHtml(miTemplate());
    } else {
      specs.forEach((s, i) => {
        const row = state.testReportRows[chosen[i]];
        if (!row) return;
        Object.entries(s.values).forEach(([k, v]) => {
          const field = kind === 'tn' ? opt.tnMap[k] : ({ impact: 'impact', lateral: 'lateral' })[k];
          if (field) row[field] = v;
        });
        n++;
      });
      rerenderTestReportRows();
    }
    if (n) state.testReportDirty = true;
    return n;
  }

  // Testing Machine Used: alat dipilih dari Master Data Equipment (tidak diketik). Teks yang tersimpan & tercetak di
  // laporan = "Nama Model, S/N : nomor seri", beberapa alat dipisah "; ". Teks lama yang tidak cocok dengan master tetap
  // tampil sebagai "data lama" sampai diganti.
  const equipmentText = eq => `${eq.name}${eq.model ? ' ' + eq.model : ''}${eq.serial_number ? ', S/N : ' + eq.serial_number : ''}`;
  function machinePartsOf(v) {
    const parts = String(v || '').split(';').map(x => x.trim()).filter(Boolean);
    return parts.length ? parts : [''];
  }
  function machineRowHtml(text) {
    const match = EQUIPMENT.find(eq => equipmentText(eq) === text);
    const legacy = text && !match ? `<option value="legacy" data-text="${esc(text)}" selected>${esc(text)} (data lama, belum ada di Master Equipment)</option>` : '';
    const opts = EQUIPMENT.map(eq => {
      const off = eq.status === 'out_of_service';
      const note = off ? ' — Out of Service' : (eq.status === 'maintenance' ? ' — Under Maintenance' : '');
      return `<option value="${eq.id}" ${match === eq ? 'selected' : ''} ${off ? 'disabled' : ''}>${esc(equipmentText(eq))}${eq.equipment_id ? ' [' + esc(eq.equipment_id) + ']' : ''}${note}</option>`;
    }).join('');
    return `<div class="machine-row"><select data-machine aria-label="Alat uji">${legacy || `<option value="" ${match ? '' : 'selected'}>— Pilih alat —</option>`}${opts}</select><button type="button" class="btn btn-sm btn-danger" data-machine-del aria-label="Hapus alat">&times;</button></div>`;
  }
  function bindMachineEvents() {
    const list = document.getElementById('machineList'), hidden = document.getElementById('testingMachineValue');
    if (!list || !hidden) return;
    const warnEl = document.getElementById('machineWarn');
    const dateEl = document.querySelector('#testReportForm [name="date_tested"]');
    const sync = () => {
      const picked = [...list.querySelectorAll('select[data-machine]')].map(sel => {
        if (sel.value === 'legacy') return { text: sel.selectedOptions[0].dataset.text };
        const eq = EQUIPMENT.find(x => String(x.id) === sel.value);
        return eq ? { text: equipmentText(eq), eq } : null;
      }).filter(Boolean);
      hidden.value = picked.map(p => p.text).join('; ');
      // peringatan (tidak memblokir): alat dalam perawatan atau kalibrasinya lewat jatuh tempo pada tanggal uji
      const day = (dateEl && dateEl.value) || todayISODate();
      const warns = picked.filter(p => p.eq).map(p => {
        if (p.eq.status === 'maintenance') return `${p.eq.name}: sedang Under Maintenance`;
        if (p.eq.next_calibration_due && p.eq.next_calibration_due < day) return `${p.eq.name}: kalibrasi lewat jatuh tempo (${formatDateOnly(p.eq.next_calibration_due)})`;
        if (p.eq.status === 'calibration_due') return `${p.eq.name}: status Calibration Due`;
        return '';
      }).filter(Boolean);
      warnEl.hidden = !warns.length;
      warnEl.innerHTML = warns.length ? '&#9888; ' + warns.map(esc).join('<br>&#9888; ') : '';
    };
    list.addEventListener('change', () => { sync(); state.testReportDirty = true; });
    list.addEventListener('click', e => {
      if (!e.target.closest('[data-machine-del]')) return;
      const rows = list.querySelectorAll('.machine-row');
      if (rows.length > 1) e.target.closest('.machine-row').remove(); else rows[0].querySelector('select').value = '';
      sync(); state.testReportDirty = true;
    });
    document.getElementById('btnAddMachine').addEventListener('click', () => {
      list.insertAdjacentHTML('beforeend', machineRowHtml(''));
      list.lastElementChild.querySelector('select').focus();
    });
    if (dateEl) dateEl.addEventListener('change', sync);
    sync();
  }

  // Witnessed By: beberapa nama, disimpan digabung koma pada kolom yang sama (data lama satu nama tetap terbaca)
  function witnessNames(v) {
    const list = String(v || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
    return list.length ? list : [''];
  }
  function witnessRowHtml(name) {
    return `<div class="witness-row"><input type="text" data-witness value="${esc(name)}" placeholder="Nama / instansi" list="witnessSuggest"><button type="button" class="btn btn-sm btn-danger" data-witness-del aria-label="Hapus saksi">&times;</button></div>`;
  }
  function bindWitnessEvents() {
    const list = document.getElementById('witnessList'), hidden = document.getElementById('witnessedByValue');
    if (!list || !hidden) return;
    const sync = () => { hidden.value = [...list.querySelectorAll('[data-witness]')].map(i => i.value.trim()).filter(Boolean).join(', '); state.testReportDirty = true; };
    list.addEventListener('input', sync);
    list.addEventListener('click', e => {
      if (!e.target.closest('[data-witness-del]')) return;
      const rows = list.querySelectorAll('.witness-row');
      if (rows.length > 1) e.target.closest('.witness-row').remove(); else rows[0].querySelector('input').value = '';
      sync();
    });
    document.getElementById('btnAddWitness').addEventListener('click', () => {
      list.insertAdjacentHTML('beforeend', witnessRowHtml(''));
      list.lastElementChild.querySelector('input').focus();
    });
  }

  function bindTestReportHicLogEvents() {
    const wrap = document.getElementById('testReportHicLogWrap');
    if (!wrap) return;
    const redraw = () => { wrap.innerHTML = testReportHicLogHtml(); };
    wrap.addEventListener('input', e => {
      const tr = e.target.closest('[data-hlog]');
      if (!tr || !e.target.dataset.hl) return;
      state.testReportHicLog[Number(tr.dataset.hlog)][e.target.dataset.hl] = e.target.value;
      state.testReportDirty = true;
    });
    wrap.addEventListener('click', e => {
      const del = e.target.closest('[data-hlog-del]');
      if (del) { state.testReportHicLog.splice(Number(del.dataset.hlogDel), 1); state.testReportDirty = true; redraw(); return; }
      if (e.target.closest('[data-hlog-add]')) {
        const log = state.testReportHicLog;
        let date = '';
        const prev = log.length ? log[log.length - 1].date : '';
        if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(prev)) { const d = new Date(prev + 'T00:00:00'); d.setDate(d.getDate() + 1); date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
        if (log.length >= 120) { toast('Maksimal 120 baris log', 'error'); return; }
        log.push({ date, h2s: '', ph: '', temp: '' });
        state.testReportDirty = true;
        redraw();
      }
    });
  }

  function bindTestReportElementEvents() {
    const wrap = document.getElementById('testReportElementsWrap');
    if (!wrap) return;
    wrap.addEventListener('input', e => {
      if (!e.target.dataset.element) return;
      state.testReportElements[e.target.dataset.element] = e.target.value;
      state.testReportDirty = true;
    });
    const rerender = () => { wrap.innerHTML = testReportElementsHtml((document.getElementById('testReportTemplate') || {}).value || state.testReport.template); };
    const addOne = () => {
      const inp = document.getElementById('elAddName');
      const name = (inp.value || '').trim().slice(0, 12);
      if (!name) return;
      const own = state.testReportElOrder || [];
      const labels = own.length ? own : ((state.testReport.template_elements || {})[(document.getElementById('testReportTemplate') || {}).value || state.testReport.template] || []);
      if (labels.includes(name) || (!own.length && (state.testReportElExtra || []).includes(name))) { toast(`Unsur ${name} sudah ada`, 'error'); return; }
      if (own.length) state.testReportElOrder = [...own, name];   // susunan sendiri: unsur baru di akhir
      else state.testReportElExtra = [...(state.testReportElExtra || []), name];
      state.testReportDirty = true;
      rerender();
      const box = wrap.querySelector(`[data-element="${CSS.escape(name)}"]`);
      if (box) box.focus();
    };
    // Susunan unsur sendiri: daftar diketik (spasi / koma), unsur di luar daftar beserta nilainya dibuang
    const applyOrder = () => {
      const list = [...new Set(String((document.getElementById('elOrderText') || {}).value || '').split(/[\s,;]+/).map(x => x.trim().slice(0, 12)).filter(Boolean))].slice(0, 40);
      if (!list.length) { toast('Ketik daftar unsur, mis. Al Fe Ni Cu Mn', 'error'); return; }
      const formLabels = (state.testReport.template_elements || {})[(document.getElementById('testReportTemplate') || {}).value || state.testReport.template] || [];
      if (list.join(' ') === formLabels.join(' ')) {   // daftar tidak diubah: tetap memakai unsur form
        state.testReportElOrder = [];
        rerender();
        return;
      }
      Object.keys(state.testReportElements).forEach(k => { if (!list.includes(k)) delete state.testReportElements[k]; });
      state.testReportElOrder = list;
      state.testReportElExtra = [];
      state.testReportDirty = true;
      rerender();
    };
    wrap.addEventListener('click', e => {
      if (e.target.closest('[data-el-add]')) addOne();
      if (e.target.closest('[data-el-order-apply]')) applyOrder();
      if (e.target.closest('[data-el-order-reset]')) {
        state.testReportElOrder = [];
        state.testReportDirty = true;
        rerender();
      }
      const del = e.target.closest('[data-el-del]');
      if (del) {
        const name = del.dataset.elDel;
        state.testReportElOrder = (state.testReportElOrder || []).filter(l => l !== name);
        state.testReportElExtra = (state.testReportElExtra || []).filter(l => l !== name);
        delete state.testReportElements[name];
        state.testReportDirty = true;
        rerender();
      }
    });
    wrap.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      if (e.target.id === 'elAddName') { e.preventDefault(); addOne(); }
      if (e.target.id === 'elOrderText') { e.preventDefault(); applyOrder(); }
    });
  }

  function renderTestReportForm() {
    const r = state.testReport || {};
    const tr = r.test_request || {};
    const coupon = r.coupon || {};
    const sig = r.approved_signatory;

    pageTitle.textContent = 'Lembar Hasil Uji';
    pageSubtitle.textContent = `${r.title || ''} — ${esc(tr.job_number || '')}`;
    topbarActions.innerHTML = `
      <button class="btn" id="btnReportBack">&larr; Kembali ke Testing</button>
      <button type="button" class="btn" id="btnReportExportPdf">Export PDF</button>
    `;
    document.getElementById('btnReportBack').addEventListener('click', () => {
      if (!confirmLeaveTestReport()) return;
      openWoTask(state.testReportReturn.woId, state.testReportReturn.stageKey);
    });
    document.getElementById('btnReportExportPdf').addEventListener('click', () =>
      window.open(`/test-reports/${r.id}/print`, '_blank'));

    contentEl.innerHTML = `
      <form id="testReportForm">
        <div class="card">
          <p class="section-title">Info Pengujian <span class="en">(hanya baca, dari Permintaan Uji &amp; Work Order)</span></p>
          <div class="info-facts">
            ${infoFactHtml('No. Pekerjaan', esc(tr.job_number) || '-')}
            ${infoFactHtml('Perusahaan', esc(tr.company) || '-')}
            ${infoFactHtml('Nama Projek', esc(tr.project_name) || '-')}
            ${infoFactHtml('Coupon', esc(coupon.label) || '-')}
            ${infoFactHtml('Sample Marking', esc(r.sample_marking) || '-')}
            ${infoFactHtml('Jenis Pengujian', esc(r.test_name) || '-')}
            ${infoFactHtml('Qty', esc(r.qty) || '-')}
            ${infoFactHtml('WPS No', esc(coupon.no_wps) || '-')}
            ${infoFactHtml('PQR No', esc(coupon.pqr_no) || '-')}
            ${infoFactHtml('Material Type/Grade', esc(coupon.material_type_grade) || '-')}
            ${infoFactHtml('Material Size', esc(coupon.material_size) || '-')}
            ${infoFactHtml('Test Weldment Thickness', esc(coupon.thickness) || '-')}
            ${infoFactHtml('Welding Position', esc(coupon.welding_position) || '-')}
            ${infoFactHtml('Welding Process', esc(coupon.welding_process) || '-')}
          </div>
        </div>

        ${(r.template_options || []).length ? `
        <div class="card">
          <p class="section-title">Form Laporan <span class="en">format cetak mengikuti form resmi Detech</span></p>
          <div class="form-grid">
            <div class="field full"><label>Jenis Form</label>
              <select name="template" id="testReportTemplate">${r.template_options.map(o => `<option value="${esc(o.key)}" ${o.key === r.template ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
              <small class="muted">Default dipilih dari data coupon: ada WPS / proses las &rarr; Weld, selain itu Material.</small></div>
          </div>
        </div>` : ''}

        <div class="card">
          <p class="section-title">Info Laporan</p>
          <div class="form-grid">
            <div class="field"><label>No. Laporan <span class="en">diketik manual; berlaku untuk semua Lembar coupon ini (sekaligus No. LHU)</span></label><input type="text" name="report_no" value="${esc(r.report_no)}" maxlength="80" placeholder="mis. DE.1/1126/0046"></div>
            <div class="field"><label>Tanggal Diuji <span class="en">Date of Tested</span></label><input type="date" name="date_tested" value="${esc(r.date_tested)}"></div>
            <div class="field"><label>Environment Temp</label><input type="text" name="environment_temp" value="${esc(r.environment_temp)}" placeholder="25 &plusmn; 2 &deg;C"></div>
            <div class="field"><label>Test Method</label><input type="text" name="test_method" value="${esc(r.test_method) || esc(r.method)}"></div>
            ${!r.template_hard && formDefault(r.template, 'type_test') ? `<div class="field"><label>Type of Test <span class="en">terisi teks form; ubah bila perlu</span></label><input type="text" name="field_type_test" id="typeTestText" value="${esc((r.fields || {}).type_test || formDefault(r.template, 'type_test'))}" maxlength="150"></div>` : ''}
            <div class="field"><label>Reference Code</label><input type="text" name="reference_code" value="${esc(r.reference_code)}"></div>
            <div class="field"><label>Testing Purpose</label><input type="text" name="testing_purpose" value="${esc(r.testing_purpose)}"></div>
            ${(r.template_options || []).length ? `
            <div class="field"><label>PQR No <span class="en">dari coupon di Permintaan Uji</span></label><input type="text" value="${esc(r.pqr_no) || '-'}" disabled>
              <input type="hidden" name="pqr_no" value="${esc(r.pqr_no)}"></div>
            <div class="field"><label>Heat No <span class="en">dari coupon di Permintaan Uji</span></label><input type="text" value="${esc(r.heat_no) || '-'}" disabled>
              <input type="hidden" name="heat_no" value="${esc(r.heat_no)}"></div>` : ''}
          </div>
        </div>

        ${r.category === 'bending' && r.template !== 'nickbreak' ? testReportBendFieldsHtml(r) : ''}
        ${r.category === 'charpy' ? testReportCharpyFieldsHtml(r) : ''}

        ${r.template_tn ? `
        <div class="card">
          <p class="section-title">Test Parameter <span class="en">dicetak pada form bila ada kolomnya</span></p>
          <div class="form-grid">
            <div class="field"><label>Type Specimen</label><input type="text" name="field_type_specimen" value="${esc((r.fields || {}).type_specimen)}" placeholder="mis. Round / Flat"></div>
            <div class="field"><label>Test Speed</label><input type="text" name="field_test_speed" value="${esc((r.fields || {}).test_speed)}" placeholder="mis. 12 MPa/s"></div>
          </div>
        </div>` : ''}
        ${r.template_hic ? `
        <div class="card">
          <p class="section-title">Test Condition <span class="en">kosong = nilai bawaan form (abu-abu)</span></p>
          <div class="form-grid">
            <div id="testReportHicCondWrap" style="display:contents;">${hicCondGridHtml(r.template_hic[r.template] || Object.values(r.template_hic)[0], r.fields || {})}</div>
          </div>
        </div>
        <div class="card">
          <p class="section-title">Monitoring Lingkungan <span class="en">lampiran (halaman terakhir) hanya dicetak bila diisi</span></p>
          <div id="testReportHicLogWrap">${testReportHicLogHtml()}</div>
        </div>` : ''}
        ${(r.template_pset && r.template_pset.fields) ? `
        <div class="card">
          <p class="section-title">Isian Form <span class="en">kosong = nilai bawaan form (abu-abu); teks bawaan yang menyebut lama uji ikut lama yang Anda isi</span></p>
          <div class="form-grid">
            ${r.template_pset.fields.map(f => `<div class="field"${f.long ? ' style="grid-column:1/-1;"' : ''}><label>${esc(f.label)}</label>${f.long ? `<textarea name="field_${f.key}" rows="3" placeholder="${esc(f.def)}">${esc((r.fields || {})[f.key])}</textarea>` : `<input type="text" name="field_${f.key}" value="${esc((r.fields || {})[f.key])}" placeholder="${esc(f.def)}">`}</div>`).join('')}
          </div>
        </div>` : ''}
        ${r.template_grain ? `
        <div class="card">
          <p class="section-title">Ringkasan Grain Size <span class="en">diketik; belum dihitung otomatis (rumus klien belum dikonfirmasi)</span></p>
          ${specBarHtml()}
          <div class="form-grid">
            <div class="field"><label>Grain Size Indices (G)</label><input type="text" name="field_grain_g" value="${esc((r.fields || {}).grain_g)}" placeholder="mis. 7.5"></div>
            <div class="field"><label>Grain / mm²</label><input type="text" name="field_grain_mm2" value="${esc((r.fields || {}).grain_mm2)}"></div>
            <div class="field"><label>Mean Dia. of Grain (mm)</label><input type="text" name="field_grain_dia" value="${esc((r.fields || {}).grain_dia)}"></div>
            <div class="field"><label>Mean Area of Grain (mm²)</label><input type="text" name="field_grain_area" value="${esc((r.fields || {}).grain_area)}"></div>
          </div>
        </div>` : ''}
        ${r.template_corr ? `
        <div class="card">
          <p class="section-title">Hasil Uji Korosi <span class="en">tabel berat + foto sampel; rata-rata, weight loss dan rate dihitung otomatis saat cetak</span></p>
          <div id="testReportCorrWrap">${testReportCorrHtml(r.template)}</div>
        </div>` : ''}
        ${r.template_hard ? `
        <div class="card">
          <p class="section-title">Hasil Hardness <span class="en">dicetak sebagai halaman Sketch Hardness + halaman hasil</span></p>
          <div id="testReportHardWrap">${testReportHardHtml(r.template)}</div>
        </div>` : ''}
        ${r.template_locations ? `
        <div class="card">
          <p class="section-title">Ferrite Content <span class="en">dicetak sebagai halaman utama + Lampiran #16 per lokasi; rata-rata, s, 95% CI &amp; % RA dihitung otomatis</span></p>
          ${specBarHtml()}
          <div class="form-grid"><div class="field"><label>Sample Identification</label><input type="text" name="field_sample_id" value="${esc((r.fields || {}).sample_id)}"></div></div>
          ${formDefault(r.template, 'method_note') ? `<div class="field" style="margin-top:10px;"><label>Catatan metode <span class="en">terisi teks form (cara etsa, mikroskop, grid); ubah bila metode berbeda</span></label><textarea name="field_method_note" id="methodNoteText" rows="3" maxlength="800">${esc((r.fields || {}).method_note || formDefault(r.template, 'method_note'))}</textarea></div>` : ''}
          <div id="testReportFerriteWrap" style="margin-top:12px;">${testReportFerriteHtml(r.template)}</div>
        </div>` : ''}
        ${r.template_elements ? `
        <div class="card">
          <p class="section-title">Elements Analyzed (%) <span class="en">isi hanya elemen yang terukur; kolom kosong tercetak kosong</span></p>
          ${machineImportBarHtml()}
          ${specBarHtml()}
          <div id="testReportElementsWrap">${testReportElementsHtml(r.template)}</div>
        </div>` : ((r.template_locations || r.template_hard || r.template_corr) ? '' : `
        <div class="card">
          <p class="section-title">${r.template_grain ? 'Hasil per Field Pengamatan' : 'Hasil per Spesimen'}</p>
          ${r.template_grain ? specBarHtml() : ''}
          ${machineImportBarHtml()}
          <div id="testReportRowsWrap">${testReportRowsHtml()}</div>
          <button type="button" class="btn btn-sm" id="btnAddReportRow" style="display:none;">+ Tambah Baris</button>
        </div>`)}

        <div class="card">
          <p class="section-title">Info Tambahan</p>
          <div class="form-grid">
            <div class="field"><label>Testing Machine Used <span class="en">pilih dari Master Data Equipment &middot; bisa lebih dari 1 alat</span></label>
              <div id="machineList">${machinePartsOf(r.testing_machine).map(machineRowHtml).join('')}</div>
              <button type="button" class="btn btn-sm" id="btnAddMachine" style="align-self:flex-start;margin-top:4px;">+ Tambah alat</button>
              ${EQUIPMENT.length ? '' : '<span class="muted" style="font-size:12px;">Master Equipment masih kosong. Tambahkan alat di Master Data &rsaquo; Equipment.</span>'}
              <div id="machineWarn" class="machine-warn" hidden></div>
              <input type="hidden" name="testing_machine" id="testingMachineValue" value="${esc(r.testing_machine)}"></div>
            <div class="field"><label>Welder's Name <span class="en">dari coupon di Permintaan Uji</span></label><input type="text" value="${esc(((r.coupon || {}).welder_name) || r.welder_name) || '-'}" disabled>
              <input type="hidden" name="welder_name" value="${esc(r.welder_name)}"></div>
            <div class="field"><label>Witnessed By <span class="en">bisa lebih dari 1 orang</span></label>
              <div id="witnessList">${witnessNames(r.witnessed_by).map(witnessRowHtml).join('')}</div>
              <datalist id="witnessSuggest">${(r.witness_suggestions || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
              <button type="button" class="btn btn-sm" id="btnAddWitness" style="align-self:flex-start;margin-top:4px;">+ Tambah saksi</button>
              <input type="hidden" name="witnessed_by" id="witnessedByValue" value="${esc(r.witnessed_by)}"></div>
            <div class="field"><label>Test Conducted by</label><input type="text" name="test_conducted_by" value="${esc(r.test_conducted_by) || esc(r.testing_pic)}"></div>
            ${r.template_tn ? tsysFieldHtml(r) : ''}
            <div class="field full"><label>Remarks <span class="en">bila kosong terisi dari Note coupon di Permintaan Uji</span></label><textarea name="remarks">${esc(r.remarks)}</textarea></div>
            ${specMetaHtml(r)}
          </div>
        </div>

        <div class="card">
          <div class="task-card-head">
            <p class="section-title">Lampiran Hasil Mesin Uji <span class="en">(file langsung dari mesin, mis. grafik uji &middot; PDF &amp; gambar ikut terlampir di akhir LHU; CSV/Excel/ZIP hanya disimpan)</span></p>
            <button type="button" class="btn btn-sm" id="btnMachineFileUpload">+ Unggah file</button>
          </div>
          <input type="file" id="machineFileInput" accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.txt,.xls,.xlsx,.zip" multiple hidden>
          <div id="machineFileList"><p class="muted">Memuat lampiran...</p></div>
          <p class="muted" style="margin:8px 0 0;">PDF, gambar, CSV/TXT, Excel, atau ZIP, maks. 8 MB per file. File langsung tersimpan saat dipilih.</p>
        </div>

        <div class="card">
          <p class="section-title">Approval <span class="en">diisi otomatis dari tahap Review &amp; Approval</span></p>
          ${sig ? `
            <div class="info-facts">
              ${infoFactHtml('Approved Signatory', esc(sig.name) || '-')}
              ${infoFactHtml('Status', sig.status === 'approved' ? 'Disetujui' : (sig.status === 'rejected' ? 'Ditolak' : 'Menunggu'))}
            </div>
            ${sig.signature ? `<img src="${sig.signature}" alt="Tanda tangan" style="max-height:70px; margin-top:8px;">` : ''}
          ` : '<p class="muted">Belum ada approval dari tahap Review &amp; Approval.</p>'}
        </div>

        <div class="form-actions">
          <div><button type="button" class="btn btn-danger" id="btnReportDelete">Hapus</button></div>
          <div class="right">
            <button type="submit" class="btn" data-status="draft">Simpan sebagai Draft</button>
            <button type="submit" class="btn btn-primary" data-status="final">Simpan &amp; Finalisasi</button>
          </div>
        </div>
      </form>`;

    bindTestReportFormEvents();
  }

  function bindTestReportFormEvents() {
    const form = document.getElementById('testReportForm');
    const markDirty = () => { state.testReportDirty = true; };
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    form.querySelectorAll('button[type="submit"]').forEach(b => {
      b.addEventListener('click', () => { state.testReportPendingStatus = b.dataset.status; });
    });
    form.addEventListener('submit', onTestReportSubmit);

    const addRowBtn = document.getElementById('btnAddReportRow');
    if (addRowBtn) {
      addRowBtn.addEventListener('click', () => {
        const hiMax = hicInfoNow();
        if (hiMax && hiMax.kind !== 'hic' && state.testReportRows.length >= hiMax.max) { toast('Maksimal ' + hiMax.max + ' spesimen per laporan', 'error'); return; }
        if (state.testReport.template_pset && state.testReportRows.length >= state.testReport.template_pset.max) { toast('Maksimal ' + state.testReport.template_pset.max + ' spesimen per laporan', 'error'); return; }
        state.testReportRows.push(blankTestReportRow());
        state.testReportDirty = true;
        rerenderTestReportRows();
      });
      bindTestReportRowEvents();
    }
    bindTestReportElementEvents();
    bindTestReportHicLogEvents();
    bindWitnessEvents();
    bindMachineEvents();
    initMachineFiles(state.testReport.id);
    bindTestReportFerriteEvents();
    bindTestReportHardEvents();
    bindTestReportCorrEvents();
    // pratinjau Remarks otomatis Tensile ikut berubah saat ceklist, nama manufaktur, atau Yield/Tensile diubah
    const trForm = document.getElementById('testReportForm');
    if (trForm && document.getElementById('tsysWrap')) {
      ['input', 'change'].forEach(ev => trForm.addEventListener(ev, refreshTsys));
      refreshTsys();
    }

    // Ganti varian form (Weld <-> Material): observasi bawaan ikut berganti selama belum diubah manual.
    const tplSel = document.getElementById('testReportTemplate');
    if (tplSel) {
      const DEFAULT_OBS = { 'bend-sec': 'No Open Discontinuity was Observed', 'bend-mat': 'No Crack was Observed' };
      let prev = tplSel.value;
      tplSel.addEventListener('change', () => {
        const hicCond = document.getElementById('testReportHicCondWrap');
        if (hicCond && state.testReport.template_hic) {   // nilai bawaan (placeholder) beda per form; nilai yang sudah diketik dibawa
          const cur = {};
          hicCond.querySelectorAll('input').forEach(i => { cur[i.name.replace(/^field_/, '')] = i.value; });
          hicCond.innerHTML = hicCondGridHtml(state.testReport.template_hic[tplSel.value] || Object.values(state.testReport.template_hic)[0], cur);
          rerenderTestReportRows();
        }
        const elWrap = document.getElementById('testReportElementsWrap');
        if (elWrap) elWrap.innerHTML = testReportElementsHtml(tplSel.value);
        const ferWrap = document.getElementById('testReportFerriteWrap');
        if (ferWrap) ferWrap.innerHTML = testReportFerriteHtml(tplSel.value);   // data tersimpan per nama lokasi
        if (document.getElementById('testReportHardWrap')) rerenderTestReportHard();
        if (document.getElementById('testReportCorrWrap')) rerenderTestReportCorr();   // nilai tersimpan per label elemen, jadi ikut terbawa
        if (state.testReport.template_fwb || state.testReport.template_macro || state.testReport.template_micro || state.testReport.template_tn) rerenderTestReportRows();
        const oldObs = DEFAULT_OBS[prev], newObs = DEFAULT_OBS[tplSel.value];
        if (oldObs && newObs) {
          state.testReportRows.forEach(row => { if (row.observation === oldObs) row.observation = newObs; });
          rerenderTestReportRows();
        }
        // Type of Test / catatan metode yang belum diubah (masih teks form lama) ikut berganti ke teks form baru
        [['typeTestText', 'type_test'], ['methodNoteText', 'method_note']].forEach(([id, k]) => {
          const el = document.getElementById(id);
          if (el && (!el.value.trim() || el.value.trim() === formDefault(prev, k))) el.value = formDefault(tplSel.value, k);
        });
        prev = tplSel.value;
      });
    }

    document.getElementById('btnReportDelete').addEventListener('click', () => deleteTestReport(state.testReport.id));
  }

  // Qty > 1 pada form yang mencetak satu halaman per spesimen: No. Laporan & Remarks bisa diisi berbeda per spesimen
  // (permintaan klien, mis. Spesimen 1 "Cap", Spesimen 2 "Root"). Spesimen 1 memakai isian umum di atas; kosong = ikut isian umum.
  function specMetaHtml(r) {
    const marks = r.spec_pages || [];
    if (marks.length < 2) return '';
    const meta = (r.fields || {}).spec_meta || [];
    const cell = 'padding:6px 8px;border-bottom:1px solid var(--border, #e5e7eb);vertical-align:top;';
    // Spesimen 1: kotak isian tersambung dua arah dengan No. Laporan & Remarks di atas (tanpa name, jadi tidak tersimpan dobel)
    const rows = marks.map((m, i) => i === 0
      ? `<tr><td style="${cell}white-space:nowrap;"><b>Spesimen 1</b><br><span class="muted" style="font-size:12px;">${esc(m)}</span></td>
          <td style="${cell}"><input type="text" data-spec1="report_no" value="${esc(r.report_no || '')}" maxlength="80" placeholder="mis. DE.1/1126/0046" style="width:100%"></td>
          <td style="${cell}"><textarea data-spec1="remarks" rows="2" placeholder="mis. Cap" style="width:100%">${esc(r.remarks || '')}</textarea></td></tr>`
      : `<tr><td style="${cell}white-space:nowrap;"><b>Spesimen ${i + 1}</b><br><span class="muted" style="font-size:12px;">${esc(m)}</span></td>
          <td style="${cell}"><input type="text" name="specmeta_no_${i}" value="${esc((meta[i] || {}).report_no || '')}" maxlength="80" placeholder="sama dengan di atas" style="width:100%"></td>
          <td style="${cell}"><textarea name="specmeta_rem_${i}" rows="2" placeholder="sama dengan Remarks di atas" style="width:100%">${esc((meta[i] || {}).remarks || '')}</textarea></td></tr>`).join('');
    return `<div class="field full"><label>No. Laporan &amp; Remarks per Spesimen <span class="en">tiap spesimen dicetak di halaman sendiri; Spesimen 1 = isian di atas; spesimen lain kosong = sama dengan Spesimen 1</span></label>
      <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;min-width:480px;">
        <thead><tr><th style="${cell}text-align:left;width:18%;">Spesimen</th><th style="${cell}text-align:left;width:32%;">No. Laporan</th><th style="${cell}text-align:left;">Remarks</th></tr></thead>
        <tbody>${rows}</tbody></table></div></div>`;
  }
  // Spesimen 1 di tabel <-> No. Laporan & Remarks di atas: isian salah satu langsung tampil di yang lain
  document.addEventListener('input', e => {
    const t = e.target, form = t && t.form;
    if (!form || form.id !== 'testReportForm') return;
    if (t.dataset && t.dataset.spec1) { const f = form.elements[t.dataset.spec1]; if (f) f.value = t.value; return; }
    if (t.name === 'report_no' || t.name === 'remarks') { const m = form.querySelector(`[data-spec1="${t.name}"]`); if (m) m.value = t.value; }
  });
  function specMetaPayload(payload) {
    const meta = [];
    Object.keys(payload).filter(k => /^specmeta_(no|rem)_\d+$/.test(k)).forEach(k => {
      const [, kind, i] = /^specmeta_(no|rem)_(\d+)$/.exec(k);
      const m = meta[Number(i)] || (meta[Number(i)] = { report_no: '', remarks: '' });
      m[kind === 'no' ? 'report_no' : 'remarks'] = String(payload[k] || '').trim();
      delete payload[k];
    });
    for (let i = 0; i < meta.length; i++) if (!meta[i]) meta[i] = { report_no: '', remarks: '' };
    return meta;
  }

  async function onTestReportSubmit(e) {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const specMeta = specMetaPayload(payload);
    payload.fields = state.testReport && state.testReport.template_hic ? { hic_log: state.testReportHicLog }
      : state.testReport && state.testReport.template_elements ? { elements: state.testReportElements, extra_elements: state.testReportElExtra || [], element_order: state.testReportElOrder || [] }
      : (state.testReport && state.testReport.template_locations ? ferritePayload()
        : (state.testReport && state.testReport.template_hard ? { hardness: { lines: state.testReportHard.lines, more: state.testReportHard.more.slice(0, Math.max(0, (state.testReport.hard_markings || []).length - 1)) }, sketch: state.testReportHard.sketch, pattern: hardActivePattern(payload.template || state.testReport.template) }
          : (state.testReport && state.testReport.template_corr ? { corr: state.testReportCorr } : {})));
    Object.keys(payload).filter(k => k.startsWith('field_')).forEach(k => { payload.fields[k.slice(6)] = payload[k]; delete payload[k]; });
    payload.status = state.testReportPendingStatus || 'draft';
    payload.rows = state.testReportRows;
    specApplyPayload(payload);
    if (specMeta.length) payload.fields.spec_meta = specMeta;
    else if (((state.testReport || {}).fields || {}).spec_meta) payload.fields.spec_meta = state.testReport.fields.spec_meta;   // tabel tidak tampil (mis. Qty turun): isian lama tetap
    if (state.testReport && state.testReport.template_fwb) payload.fields.fwb_criteria = state.testReportFwbCrit;
    if (state.testReport && state.testReport.template_macro) payload.fields.macro_pattern = state.testReportMacroPat;
    // teks form yang tidak diubah disimpan kosong, jadi tetap mengikuti teks form (mis. saat form diganti)
    const tplNow = payload.template || state.testReport.template;
    ['type_test', 'method_note'].forEach(k => {
      if (payload.fields[k] !== undefined && String(payload.fields[k]).trim() === formDefault(tplNow, k)) payload.fields[k] = '';
    });
    const hp = payload.fields.pattern;
    if (hp && !hp.id && hp.zones.reduce((n, z) => n + (Number(z.points) || 0), 0) > HARD_MAX_POINTS) {
      toast(`Susunan khusus Hardness: maksimal ${HARD_MAX_POINTS} titik per line`, 'error');
      return;
    }
    try {
      state.testReport = await api(`/api/test-reports/${state.testReport.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      state.testReportRows = state.testReport.rows.map(r => ({ ...r }));
      state.testReportElements = { ...((state.testReport.fields || {}).elements || {}) };
      state.testReportElExtra = [...((state.testReport.fields || {}).extra_elements || [])];
      state.testReportElOrder = [...((state.testReport.fields || {}).element_order || [])];
      state.testReportCorr = JSON.parse(JSON.stringify((state.testReport.fields || {}).corr || {})); state.testReportCorrIdx = 0;
      state.testReportHicLog = JSON.parse(JSON.stringify((state.testReport.fields || {}).hic_log || []));
      state.testReportPhotoSlots = new Set(state.testReport.photos || []);
      ferriteStateOf(state.testReport.fields);
      state.testReportHard = hardStateOf(state.testReport.fields);
      specStateOf(state.testReport);
      fwbCritStateOf(state.testReport.fields);
      macroPatStateOf(state.testReport.fields);
      state.testReportDirty = false;
      toast((payload.status === 'final' ? 'Lembar Hasil Uji difinalisasi' : 'Draft tersimpan')
        + (state.testReport.witness_linked ? ` · Witnessed By juga diisi di ${state.testReport.witness_linked} Lembar lain` : ''), 'success');
      render();
    } catch (err) {
      if (!showIncomplete(err, e.target)) toast(err.message, 'error');
    }
  }

  async function deleteTestReport(id) {
    if (!confirm('Hapus Lembar Hasil Uji ini? Tindakan tidak dapat dibatalkan.')) return;
    try {
      await api(`/api/test-reports/${id}`, { method: 'DELETE' });
      toast('Lembar Hasil Uji dihapus', 'success');
      state.testReportDirty = false;
      openWoTask(state.testReportReturn.woId, state.testReportReturn.stageKey);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function bindWoPreparationEvents(t) {
    document.querySelectorAll('[data-machining]').forEach(btn => btn.addEventListener('click', async () => {
      const action = btn.dataset.machining;
      if (action === 'reopen' && !confirm('Buka kembali machining? Status kembali menjadi "Sedang machining".')) return;
      btn.disabled = true;
      try {
        state.woTask = await api(`/api/work-orders/${t.work_order.id}/machining`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action })
        });
        toast({ start: 'Machining dimulai', finish: 'Machining selesai — spesimen siap diinspeksi', reopen: 'Machining dibuka kembali' }[action], 'success');
        state.queueCountsAt = 0;
        render();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    }));

    document.getElementById('woPrepForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        state.woTask = await api(`/api/work-orders/${t.work_order.id}/tasks/preparation`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pic: e.target.pic.value })
        });
        toast('PIC Preparation tersimpan', 'success');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function bindWoTaskFormEvents(t) {
    const form = document.getElementById('woTaskForm');
    initSignaturePads();

    const markDirty = () => { state.woTaskDirty = true; };
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    form.querySelectorAll('canvas.signature-pad').forEach(c => c.addEventListener('pointerup', markDirty));
    form.querySelectorAll('[data-sig-clear]').forEach(b => b.addEventListener('click', markDirty));

    form.querySelectorAll('button[type="submit"]').forEach(b => {
      b.addEventListener('click', () => { state.woTaskPendingStatus = b.dataset.status; });
    });
    form.addEventListener('submit', onWoTaskSubmit);

    form.querySelectorAll('input[data-sig-mode]').forEach(r => r.addEventListener('change', () => {
      form.querySelectorAll('[data-sig-panel]').forEach(p => { p.hidden = p.dataset.sigPanel !== r.value; });
    }));
    form.querySelectorAll('[data-open-account]').forEach(b => b.addEventListener('click', openAccountModal));

    const revokeBtn = document.getElementById('btnRevokeLhu');
    if (revokeBtn) revokeBtn.addEventListener('click', async () => {
      const t = state.woTask;
      const reason = prompt(`Cabut LHU Work Order ${t.work_order.job_number || ''}?\n\nReview & Approval kembali ke Draft (harus disetujui ulang) dan semua tahap terbuka untuk direvisi. No. Laporan / No. LHU tetap sama, nomor revisi (Rev.) bertambah, dan pencabutan tercatat.\n\nTulis alasan pencabutan:`);
      if (reason === null) return;
      if (reason.trim().length < 5) { toast('Alasan pencabutan minimal 5 karakter', 'error'); return; }
      try {
        state.woTask = await api(`/api/work-orders/${t.work_order.id}/revoke-lhu`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: reason.trim() }) });
        toast('LHU dicabut. Work Order terbuka untuk revisi; LHU terbit lagi saat Review & Approval disetujui ulang.', 'success');
        state.queueCountsAt = 0;
        render();
      } catch (err) { toast(err.message, 'error'); }
    });

    bindBulkPick(form);

    const markAllReceived = document.getElementById('btnMarkAllReceived');
    if (markAllReceived) markAllReceived.addEventListener('click', () => {
      form.querySelectorAll('[data-task-row]').forEach(tr => {
        const yes = tr.querySelector('input[data-f="received"][value="Y"]');
        if (yes) yes.checked = true;
        const cond = tr.querySelector('select[data-f="condition"]');
        if (cond && !cond.value) cond.value = 'Baik';
      });
      markDirty();
    });

    const markAllTested = document.getElementById('btnMarkAllTested');
    if (markAllTested) markAllTested.addEventListener('click', () => {
      form.querySelectorAll('[data-task-row] select[data-f="status"]').forEach(sel => { if ([...sel.options].some(o => o.value === 'selesai')) sel.value = 'selesai'; });
      markDirty();
    });

    const gotoTesting = document.getElementById('btnGotoTesting');
    if (gotoTesting) gotoTesting.addEventListener('click', () => {
      if (!confirmLeaveTask()) return;
      openWoTask(t.work_order.id, 'testing');
    });

    form.querySelectorAll('[data-open-wo-print]').forEach(btn => btn.addEventListener('click', () => {
      window.open(`/work-orders/${btn.dataset.openWoPrint}/print`, '_blank');
    }));
  }

  async function onWoTaskSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const t = state.woTask;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.status = state.woTaskPendingStatus || 'draft';

    payload.items = Array.from(form.querySelectorAll('[data-task-row]')).map(tr => {
      const item = { key: tr.dataset.key };
      tr.querySelectorAll('[data-f]').forEach(el => {
        if (el.type === 'radio') { if (el.checked) item[el.dataset.f] = el.value; }
        else item[el.dataset.f] = el.value;
      });
      return item;
    });
    payload.checks = {};
    form.querySelectorAll('input[data-check]:checked').forEach(el => { payload.checks[el.dataset.check] = el.value; });
    form.querySelectorAll('canvas.signature-pad').forEach(canvas => {
      payload[canvas.dataset.sig] = canvas.dataset.hasSignature === 'true' ? canvas.toDataURL('image/png') : '';
    });

    const problemsEl = document.getElementById('woTaskProblems');
    problemsEl.innerHTML = '';
    try {
      state.woTask = await api(`/api/work-orders/${t.work_order.id}/tasks/${t.stage.key}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const resetMsg = (state.woTask.reset_stages || []).length ? ` · tahap ${state.woTask.reset_stages.join(' & ')} ikut kembali ke Draft (perlu diselesaikan / disetujui ulang)` : '';
      toast((payload.status === 'final' ? `Tahap ${t.stage.label} diselesaikan` : 'Draft tersimpan') + resetMsg, 'success');
      state.queueCountsAt = 0;
      render();
    } catch (err) {
      if (Array.isArray(err.problems) && err.problems.length) {
        problemsEl.innerHTML = `
          <div class="task-problems">
            <strong>Tahap ${esc(t.stage.label)} belum bisa diselesaikan:</strong>
            <ul>${err.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
            <span class="muted">Lengkapi hal di atas, atau simpan sebagai Draft dulu.</span>
          </div>`;
        problemsEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast('Tahap belum bisa diselesaikan — lihat daftar di bawah', 'error');
      } else {
        toast(err.message, 'error');
      }
    }
  }

  // ----- Tasks: ringkasan semua Work Order -----

  // Baris On Behalf Owner di bawah nama PT (klien 2026-12-31): hanya bila berbeda dari PT yang mengajukan
  function progressOwnerHtml(r) {
    const owner = String(r.on_behalf_owner || '').trim();
    if (!customerKey(owner) || customerKey(owner) === customerKey(r.company)) return '';
    return `<br><span class="tk-owner" title="Atas Nama Perusahaan (On Behalf Owner)">a.n. ${esc(owner)}</span>`;
  }

  async function renderWoTasks() {
    pageTitle.textContent = 'Progress Tasks';
    pageSubtitle.textContent = 'Pantau posisi dan progress semua Work Order, Receiving hingga Review & Approval';
    topbarActions.innerHTML = '';
    contentEl.innerHTML = skeletonHtml('table');

    let data;
    try {
      data = await api('/api/work-order-progress');
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }
    const { stages, rows } = data;

    if (!rows.length) {
      contentEl.innerHTML = `
        <div class="card empty-state">
          <p class="card-title">Belum ada Work Order</p>
          <p class="card-desc">Tasks muncul setelah ada Work Order — buat dari Permintaan Uji yang sudah Final.</p>
        </div>`;
      return;
    }

    const currentKey = r => { const s = r.stages.find(x => !isStageDone(x.status)); return s ? s.key : 'done'; };
    const counts = {};
    rows.forEach(r => { const k = currentKey(r); counts[k] = (counts[k] || 0) + 1; });
    const inProgress = rows.filter(r => currentKey(r) !== 'done').length;

    const PIPE_ICONS = {
      receiving: ICON_PATHS.receive, preparation: STAT_ICONS.beaker, testing: STAT_ICONS.flask,
      reporting: STAT_ICONS.doc, review: ICON_PATHS.review, released: STAT_ICONS.send, done: STAT_ICONS.checkCircle
    };
    const pipeSvg = key => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PIPE_ICONS[key] || STAT_ICONS.layers}</svg>`;
    const stageFilter = () => state.woTaskStage || '';

    contentEl.innerHTML = `
      <div class="card" style="padding-bottom:8px;">
        <div class="pipe-head">
          <div>
            <p class="card-title">Posisi Work Order saat ini</p>
            <p class="card-desc" style="margin-bottom:0;">${inProgress} Work Order sedang berjalan &middot; ${counts.done || 0} sudah selesai semua tahap</p>
          </div>
          <span class="pipe-hint">Klik salah satu tahap untuk menyaring daftar</span>
        </div>
        <div class="pipe-strip">
          ${stages.map((s, i) => `
            <button type="button" class="pipe-cell st-${s.key}" data-pipe="${s.key}" title="${esc(s.hint)}" aria-pressed="false">
              <span class="pipe-icon">${pipeSvg(s.key)}</span>
              <span class="pipe-count">${counts[s.key] || 0}</span>
              <span class="pipe-label">${esc(s.label)}</span>
            </button>`).join('')}
          <button type="button" class="pipe-cell done" data-pipe="done" aria-pressed="false">
            <span class="pipe-icon">${pipeSvg('done')}</span>
            <span class="pipe-count">${counts.done || 0}</span>
            <span class="pipe-label">Selesai</span>
          </button>
        </div>
      </div>

      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Progress Work Order</p>
          <p class="card-desc" id="woTasksDesc"></p>
        </div>
        <div id="woTasksTableArea"></div>
        <div class="tk-legend">
          ${['final', 'draft', 'pending', 'rejected', 'na'].map(st =>
            `<span><span class="tk-chip tk-chip-static st-${st}">${STAGE_STATUS_GLYPH[st]}</span> ${esc(STAGE_STATUS_LABELS[st])}</span>`).join('')}
        </div>
      </div>`;

    const paintTasksTable = () => {
      const f = stageFilter();
      const shown = f ? rows.filter(r => currentKey(r) === f) : rows;
      const fLabel = f === 'done' ? 'Selesai' : ((stages.find(x => x.key === f) || {}).label || '');
      document.querySelectorAll('.pipe-cell').forEach(c => {
        const on = c.dataset.pipe === f;
        c.classList.toggle('is-active', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      const desc = document.getElementById('woTasksDesc');
      if (desc) {
        desc.innerHTML = f
          ? `Menampilkan <strong>${shown.length}</strong> Work Order di tahap <strong>${esc(fLabel)}</strong> &middot; <a href="#" data-pipe-reset>tampilkan semua</a>`
          : 'Klik lingkaran status untuk langsung membuka form tahapnya';
        const reset = desc.querySelector('[data-pipe-reset]');
        if (reset) reset.addEventListener('click', e => {
          e.preventDefault();
          state.woTaskStage = '';
          state.tableUI['wo-tasks'] = Object.assign(state.tableUI['wo-tasks'] || { search: '' }, { page: 1 });
          paintTasksTable();
        });
      }
      renderSearchablePaginatedTable({
        key: 'wo-tasks',
        containerEl: document.getElementById('woTasksTableArea'),
        allRows: shown,
        searchFields: ['job_number', 'company', 'on_behalf_owner', 'project_name'],
        searchPlaceholder: 'Cari No. Pekerjaan, Perusahaan, Atas Nama, atau Nama Projek...',
        emptyHtml: '<p class="muted" style="padding:24px;">Tidak ada Work Order di tahap ini.</p>',
        renderTableHtml: (pageRows) => `
        <table class="data-table tk-table">
          <thead><tr>
            <th>Work Order</th>
            ${stages.map(s => `<th class="tk-th">${esc(s.label)}</th>`).join('')}
            <th>Progress</th><th></th>
          </tr></thead>
          <tbody>${pageRows.map(r => {
            const cur = currentKey(r);
            return `
            <tr class="tk-row ${cur === 'done' ? 'is-done' : ''}">
              <td><strong>${esc(r.job_number)}</strong><br><span class="muted">${esc(r.company)}${r.project_name ? ' &middot; ' + esc(r.project_name) : ''}</span>${progressOwnerHtml(r)}</td>
              ${r.stages.map((s, i) => `
                <td class="tk-td ${i === 0 ? 'first' : ''} ${i === r.stages.length - 1 ? 'last' : ''} ${isStageDone(s.status) ? 'passed' : ''}"><button type="button" class="tk-chip st-${s.status}${s.key === cur ? ' is-current' : ''}" data-open-task="${r.work_order_id}:${s.key}"
                  title="${esc(s.label)} — ${esc(STAGE_STATUS_LABELS[s.status])}${s.pic ? ' · PIC ' + esc(s.pic) : ''}">${STAGE_STATUS_GLYPH[s.status]}</button></td>`).join('')}
              <td class="tk-prog"><span class="mini-bar${r.percent >= 100 ? ' full' : ''}"><div style="width:${r.percent}%"></div></span><strong>${r.percent}%</strong></td>
              <td class="tk-actions">
                ${iconBtn('test', 'Kerjakan tahap berikutnya', `data-open-task="${r.work_order_id}:${firstOpenStageKey(r.stages)}"`, { primary: true })}
                ${iconBtn('detail', 'Detail Work Order', `data-open-wo="${r.work_order_id}"`)}
              </td>
            </tr>`; }).join('')}</tbody>
        </table>`,
        bindRowEvents: (container) => {
          container.querySelectorAll('[data-open-task]').forEach(btn => btn.addEventListener('click', () => {
            const [woId, key] = btn.dataset.openTask.split(':');
            openWoTask(woId, key);
          }));
          container.querySelectorAll('[data-open-wo]').forEach(btn =>
            btn.addEventListener('click', () => openWorkOrderForm(btn.dataset.openWo)));
        }
      });
    };

    contentEl.querySelectorAll('.pipe-cell').forEach(c => c.addEventListener('click', () => {
      state.woTaskStage = stageFilter() === c.dataset.pipe ? '' : c.dataset.pipe;   // klik lagi = lepas filter
      state.tableUI['wo-tasks'] = Object.assign(state.tableUI['wo-tasks'] || { search: '' }, { page: 1 });
      paintTasksTable();
    }));
    state.woTaskStage = '';
    paintTasksTable();
  }

  function applyQueueCounts(counts) {
    state.queueCountsAt = Date.now();
    document.querySelectorAll('.nav-badge[data-badge]').forEach(badge => {
      const n = (counts || {})[badge.dataset.badge] || 0;
      badge.textContent = n;
      badge.hidden = n === 0;
    });
  }

  // Jumlah antrian di sidebar; diperbarui paling sering tiap 5 detik supaya tidak membebani server.
  async function refreshQueueBadges(force) {
    if (!force && state.queueCountsAt && Date.now() - state.queueCountsAt < 5000) return;
    state.queueCountsAt = Date.now();
    try {
      applyQueueCounts((await api('/api/queues/summary')).counts);
    } catch (e) { /* badge hanya pelengkap */ }
  }

  const QUEUE_DEFS = {
    receiving: {
      title: 'Receiving Queue',
      subtitle: 'Antrian penerimaan — sampel yang belum diterima',
      unit: 'Sampel menunggu',
      empty: 'Tidak ada sampel yang menunggu penerimaan. Semua sudah diterima.'
    },
    preparation: {
      title: 'Preparation Queue',
      subtitle: 'Antrian persiapan — sampel sudah diterima, menunggu machining, marking, dan pemeriksaan spesimen',
      unit: 'Spesimen menunggu',
      empty: 'Tidak ada sampel yang menunggu persiapan.'
    },
    testing: {
      title: 'Testing Queue',
      subtitle: 'Antrian pengujian — spesimen yang lolos pemeriksaan dan siap diuji',
      unit: 'Pengujian menunggu',
      empty: 'Tidak ada pengujian yang menunggu.'
    },
    review: {
      title: 'Review & Approval Queue',
      subtitle: 'Antrian review — laporan hasil uji yang menunggu pemeriksaan dan approval',
      unit: 'Laporan menunggu',
      empty: 'Tidak ada laporan yang menunggu review.'
    }
  };

  function queueWoCellHtml(r) {
    return `<strong>${esc(r.job_number)}</strong><br><span class="muted">${esc(r.company)}${r.project_name ? ' &middot; ' + esc(r.project_name) : ''}</span>
      <div class="q-date">Tgl. Testing: ${r.testing_date ? esc(formatDateOnly(r.testing_date)) : '-'}</div>`;
  }

  function queueSheetButtonHtml(r) {
    if (r.sheet_id) return iconBtn('sheet', 'Buka Sheet', `data-open-sheet="${r.sheet_id}"`);
    if (r.machining_status !== 'selesai') return iconBtn('wait', 'Menunggu machining — tim machining perlu menekan Selesai Machining dulu', '', { disabled: true });
    return iconBtn('sheetNew', 'Buat Sheet', `data-q-create data-req="${r.test_request_id}" data-coupon="${esc(r.coupon_row_no)}" data-test="${esc(r.test_name)}"`, { primary: true });
  }

  const QUEUE_TABLES = {
    receiving: {
      head: ['Work Order', 'Sampel', 'Jenis Pengujian', 'Spesimen', 'Status', ''],
      row: r => `
        <td>${queueWoCellHtml(r)}</td>
        <td>${couponCellHtml(r)}</td>
        <td>${r.tests.map(t => esc(t)).join('<br>') || '<span class="muted">-</span>'}</td>
        <td><span class="qty-pill">${r.specimens}</span></td>
        <td>${r.received === 'N' ? '<span class="st-pill st-rejected">Tidak diterima</span>' : '<span class="st-pill st-pending">Belum diterima</span>'}</td>
        <td class="q-actions"><div class="row-icons">${iconBtn('receive', 'Terima', `data-q-open="${r.work_order_id}:receiving"`, { primary: true })}</div></td>`
    },
    preparation: {
      head: ['Work Order', 'Sampel', 'Jenis Pengujian', 'Specimen Marking', 'Machining', 'Status Sheet', ''],
      row: r => `
        <td>${queueWoCellHtml(r)}</td>
        <td>${couponCellHtml(r)}</td>
        <td><strong>${esc(r.test_name)}</strong><br><span class="muted">Qty ${esc(r.qty) || '-'}${r.method ? ' &middot; ' + esc(r.method) : ''}</span></td>
        <td>${markingChipsHtml(r)}</td>
        <td>${machiningPillHtml(r.machining_status)}</td>
        <td>${r.sheet_status
          ? `<span class="badge badge-${r.sheet_status === 'final' ? 'final' : 'draft'}">${r.sheet_status === 'final' ? 'Final' : 'Draft'}</span>`
          : '<span class="st-pill st-pending">Belum dibuat</span>'}</td>
        <td class="q-actions"><div class="row-icons">${queueSheetButtonHtml(r)}
          ${iconBtn('detail', 'Detail', `data-q-open="${r.work_order_id}:preparation"`)}</div></td>`
    },
    testing: {
      head: ['Work Order', 'Sampel', 'Jenis Pengujian', 'Specimen Marking', 'Status', ''],
      row: r => `
        <td>${queueWoCellHtml(r)}</td>
        <td>${couponCellHtml(r)}</td>
        <td><strong>${esc(r.test_name)}</strong><br><span class="muted">Qty ${esc(r.qty) || '-'}${r.method ? ' &middot; ' + esc(r.method) : ''}</span></td>
        <td>${markingChipsHtml(r)}</td>
        <td>${r.status === 'proses' ? '<span class="st-pill st-draft">Sedang diuji</span>' : '<span class="st-pill st-pending">Belum dimulai</span>'}</td>
        <td class="q-actions"><div class="row-icons">${r.sheet_id ? iconBtn('sheet', 'Buka Sheet', `data-open-sheet="${r.sheet_id}"`) : ''}
          ${iconBtn('test', 'Uji', `data-q-open="${r.work_order_id}:testing"`, { primary: true })}</div></td>`
    },
    review: {
      head: ['Work Order', 'No. Laporan', 'Hasil Pengujian', 'Checklist', 'Status', ''],
      row: r => `
        <td>${queueWoCellHtml(r)}</td>
        <td><strong>${esc(r.report_no) || '-'}</strong></td>
        <td>Accepted ${r.results.accepted} &middot; Rejected ${r.results.rejected}<br><span class="muted">dari ${r.results.total} pengujian</span></td>
        <td>${r.checklist_ok}/${r.checklist_total} butir</td>
        <td>${r.review_status === 'rejected' ? '<span class="st-pill st-rejected">Perlu revisi</span>' : '<span class="st-pill st-pending">Menunggu review</span>'}</td>
        <td class="q-actions"><div class="row-icons">${iconBtn('review', 'Review', `data-q-open="${r.work_order_id}:review"`, { primary: true })}</div></td>`
    }
  };

  // ---------- menu Machining (role Machining) ----------
  // Dibuat sesederhana mungkin: per Work Order hanya spesimen yang harus dibuat dan satu tombol Mulai / Selesai.
  // Foto / dokumen dari tahap Receiving untuk satu coupon (+ dokumen umum Work Order), hanya lihat
  // Jendela langsung terbuka dengan kerangka foto (skeleton) selama daftar file dimuat
  async function openReceivingFiles(woId, rowNo, title) {
    const stateLabel = { before: 'Belum dimarking', after: 'Sudah dimarking' };
    const tile = f => {
      const url = `/api/work-order-files/${f.id}`;
      const cap = `${esc(stateLabel[f.marking_state] || 'Dokumen')} &middot; ${esc(f.filename)}`;
      return /^image\//.test(f.mime_type)
        ? `<a class="rf-tile" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(f.filename)}" loading="lazy"><span>${cap}</span></a>`
        : `<a class="rf-tile rf-doc" href="${url}" target="_blank" rel="noopener"><span class="rf-doc-ico">PDF</span><span>${cap}</span></a>`;
    };
    closeListModal();
    const wrap = document.createElement('div');
    wrap.className = 'list-modal-backdrop';
    wrap.id = 'listModal';
    wrap.innerHTML = `<div class="list-modal rf-modal" role="dialog" aria-modal="true" aria-label="Foto Receiving">
        <div class="list-modal-head"><div><strong>Foto Receiving</strong><div class="muted" style="font-size:12px;">${title}</div></div>
          <button type="button" class="list-modal-x" aria-label="Tutup" data-lm-close>&times;</button></div>
        <div class="list-modal-body" data-rf-body>
          <div class="rf-grid" aria-busy="true" aria-label="Memuat foto">${Array.from({ length: 4 }, () => '<span class="skel rf-skel"></span>').join('')}</div>
        </div>
        <div class="list-modal-foot"><span class="muted">Klik foto untuk melihat ukuran penuh</span><span><button type="button" class="btn btn-sm btn-primary" data-lm-close>Tutup</button></span></div>
      </div>`;
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-lm-close]')) closeListModal(); });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', listModalKey);

    let files = [];
    try { files = (await api(`/api/work-orders/${woId}/files?task=receiving`)).files || []; }
    catch (err) { if (wrap.isConnected) closeListModal(); toast(err.message, 'error'); return; }
    if (!wrap.isConnected) return;   // jendela sudah ditutup selama memuat
    const mine = files.filter(f => f.coupon_row_no === rowNo);
    const general = files.filter(f => f.coupon_row_no == null);
    wrap.querySelector('[data-rf-body]').innerHTML = `
          ${mine.length ? `<div class="rf-grid">${mine.map(tile).join('')}</div>` : '<p class="muted">Belum ada foto untuk coupon ini.</p>'}
          ${general.length ? `<p class="rf-sub">Dokumen umum Work Order</p><div class="rf-grid">${general.map(tile).join('')}</div>` : ''}`;
  }

  async function renderMachining() {
    pageTitle.textContent = 'Machining';
    pageSubtitle.textContent = 'Spesimen yang harus dibuat — tekan Mulai saat mengerjakan, Selesai bila semua spesimen sudah jadi';
    topbarActions.innerHTML = '<button class="btn" id="btnMachRefresh">Muat ulang</button>';
    document.getElementById('btnMachRefresh').addEventListener('click', () => renderMachining());
    contentEl.innerHTML = skeletonHtml('table');
    let rows;
    try {
      rows = (await api('/api/machining')).rows || [];
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat daftar machining: ${esc(e.message)}</p></div>`;
      return;
    }
    if (state.view !== 'machining') return;
    const count = g => rows.filter(r => r.group === g).length;
    const editable = can('machining', 'edit') || can('tasks', 'edit');
    const button = r => {
      if (!editable) return '';
      if (r.group === 'menunggu') return `<button type="button" class="btn btn-primary mach-btn" data-mach="start" data-wo="${r.work_order_id}">Mulai Machining</button>`;
      if (r.group === 'proses') return `<button type="button" class="btn btn-primary mach-btn" data-mach="finish" data-wo="${r.work_order_id}">Selesai Machining</button>`;
      return '';
    };
    const timeInfo = r => {
      const m = r.machining;
      if (r.group === 'proses' && m.started_at) return `Dimulai ${esc(formatDateTimeID(m.started_at))} &middot; berjalan ${esc(fmtDurationID(m.started_at))}`;
      if (r.group === 'selesai' && m.finished_at) return `Selesai ${esc(formatDateTimeID(m.finished_at))} &middot; durasi ${esc(fmtDurationID(m.started_at, m.finished_at))}`;
      return r.testing_date ? `Target uji ${fmtDateCell(r.testing_date)}` : 'Sampel sudah diterima';
    };
    const card = r => `
      <div class="card mach-card mach-${r.group}">
        <div class="mach-head">
          <div>
            <p class="mach-job">${esc(r.job_number)} ${machiningPillHtml(r.machining.status)}</p>
            <p class="muted mach-sub">${esc(r.company) || '-'}${r.project_name ? ' &middot; ' + esc(r.project_name) : ''}</p>
            <p class="muted mach-sub">${timeInfo(r)} &middot; <strong>${r.specimens}</strong> spesimen</p>
          </div>
          <div>${button(r)}</div>
        </div>
        <div class="task-table-wrap"><table class="task-table">
          <thead><tr><th>Coupon &amp; Material</th><th>Jenis Pengujian &amp; Test Method</th><th>Qty</th><th>Specimen Marking</th></tr></thead>
          <tbody>${r.coupons.map(c => c.tests.map((t, i) => `
            <tr>
              ${i === 0 ? `<td rowspan="${c.tests.length}" class="mach-coupon">
                <strong>${esc(c.sample_marking) || '#' + c.coupon_row_no}</strong><br><span class="muted">${esc(c.coupon_label)}</span>
                <dl class="mach-facts">
                  <dt>Material Grade</dt><dd>${esc(c.material_type_grade) || '-'}</dd>
                  <dt>Material Size</dt><dd>${esc(c.material_size) || '-'}</dd>
                  <dt>Ref. Code</dt><dd>${esc(c.ref_code) || '-'}</dd>
                </dl>
                <button type="button" class="btn btn-sm" data-mach-files="${r.work_order_id}" data-row="${c.coupon_row_no}" data-title="${esc(c.sample_marking || 'Coupon #' + c.coupon_row_no)} · ${esc(r.job_number)}" ${c.files || r.general_files ? '' : 'disabled'}>Foto Receiving (${c.files + (r.general_files || 0)})</button>
              </td>` : ''}
              <td>${esc(t.test_name)}${t.method ? `<br><span class="muted">${esc(t.method)}</span>` : ''}</td>
              <td>${esc(t.qty) || '-'}</td>
              <td>${markingChipsHtml({ ...t, job_number: r.job_number, sample_marking: c.sample_marking })}</td>
            </tr>`).join('')).join('') || '<tr><td colspan="4" class="muted">Belum ada Jenis Pengujian pada Permintaan Uji.</td></tr>'}</tbody>
        </table></div>
      </div>`;
    contentEl.innerHTML = `
      <div class="task-stats">
        <div class="task-stat">${statIcon('play')}<b>${count('proses')}</b><span>Sedang machining</span></div>
        <div class="task-stat">${statIcon('hourglass')}<b>${count('menunggu')}</b><span>Menunggu</span></div>
        <div class="task-stat ok">${statIcon('checkCircle')}<b>${count('selesai')}</b><span>Selesai (7 hari)</span></div>
      </div>
      ${rows.length ? rows.map(card).join('') : '<div class="card"><p class="dash-empty">Tidak ada spesimen yang perlu dikerjakan. Work Order muncul di sini setelah sampelnya diterima (Receiving selesai).</p></div>'}`;
    contentEl.querySelectorAll('[data-mach-files]').forEach(btn => btn.addEventListener('click', () =>
      openReceivingFiles(btn.dataset.machFiles, Number(btn.dataset.row), btn.dataset.title)));
    contentEl.querySelectorAll('[data-mach]').forEach(btn => btn.addEventListener('click', async () => {
      const action = btn.dataset.mach;
      if (action === 'finish' && !confirm('Semua spesimen untuk Work Order ini sudah selesai dibuat?')) return;
      btn.disabled = true;
      try {
        await api(`/api/work-orders/${btn.dataset.wo}/machining`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action })
        });
        toast(action === 'start' ? 'Machining dimulai' : 'Machining selesai', 'success');
        renderMachining();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    }));
  }

  async function renderQueue(name) {
    const def = QUEUE_DEFS[name];
    pageTitle.textContent = def.title;
    pageSubtitle.textContent = def.subtitle;
    topbarActions.innerHTML = `<button class="btn" id="btnQueueRefresh">Muat ulang</button>`;
    document.getElementById('btnQueueRefresh').addEventListener('click', () => renderQueue(name));

    contentEl.innerHTML = skeletonHtml('table');
    let data;
    try {
      data = await api(`/api/queues/${name}`);
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat antrian: ${esc(e.message)}</p></div>`;
      return;
    }
    if (state.view !== `queue-${name}`) return;   // pengguna sudah pindah halaman
    applyQueueCounts(data.counts);

    const rows = data.rows;
    const woCount = new Set(rows.map(r => r.work_order_id)).size;
    const specimenTotal = rows.reduce((sum, r) => sum + (r.specimens != null ? r.specimens : (parseInt(r.qty, 10) || 0)), 0);
    const thirdTile = name === 'review'
      ? `<div class="task-stat bad">${statIcon('xCircle')}<b>${rows.filter(r => r.review_status === 'rejected').length}</b><span>Perlu revisi</span></div>`
      : `<div class="task-stat">${statIcon('beaker')}<b>${specimenTotal}</b><span>Total spesimen</span></div>`;

    contentEl.innerHTML = `
      <div class="task-stats">
        <div class="task-stat ${rows.length ? '' : 'ok'}">${statIcon('inbox')}<b>${rows.length}</b><span>${esc(def.unit)}</span></div>
        <div class="task-stat">${statIcon('clipboard')}<b>${woCount}</b><span>Work Order terkait</span></div>
        ${thirdTile}
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">${esc(def.title)}</p>
          <p class="card-desc">Diurutkan berdasarkan tanggal testing terdekat</p>
        </div>
        <div id="queueTableArea"></div>
      </div>`;

    const table = QUEUE_TABLES[name];
    renderSearchablePaginatedTable({
      key: `queue-${name}`,
      containerEl: document.getElementById('queueTableArea'),
      allRows: rows,
      searchFields: ['job_number', 'company', 'project_name', 'sample_marking', 'test_name', 'test_names_text', 'report_no'],
      searchPlaceholder: 'Cari No. Pekerjaan, Perusahaan, Sample Marking, atau Jenis Pengujian...',
      emptyHtml: `<p class="muted" style="padding:24px;">${esc(def.empty)}</p>`,
      renderTableHtml: (pageRows) => `
        <table class="data-table queue-table">
          <thead><tr>${table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${pageRows.map(r => `<tr>${table.row(r)}</tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-q-open]').forEach(btn => btn.addEventListener('click', () => {
          const [woId, key] = btn.dataset.qOpen.split(':');
          openWoTask(woId, key);
        }));
        container.querySelectorAll('[data-open-sheet]').forEach(btn =>
          btn.addEventListener('click', () => openSpecimenForm(btn.dataset.openSheet)));
        container.querySelectorAll('[data-q-create]').forEach(btn => btn.addEventListener('click', () => {
          state.view = 'specimen-list';
          state.specimenCreatorOpen = true;
          state.specimenCreatorPrefill = { requestId: btn.dataset.req, couponRowNo: btn.dataset.coupon, testName: btn.dataset.test };
          render();
        }));
      }
    });
  }

  // ---------- hasil & laporan (daftar LHU) ----------
  // Satu LHU per coupon, terbit otomatis setelah Review & Approval disetujui (No. LHU = No. Laporan coupon). Status
  // distribusi dicatat di sini, terpisah dari penerbitan.

  const LHU_DIST_LABELS = { belum_dikirim: 'Menunggu Kirim', sent: 'Sent', delivered: 'Delivered' };
  const LHU_DIST_PILL = { belum_dikirim: 'st-pending', sent: 'st-draft', delivered: 'st-final' };
  const LHU_DIST_METHODS = ['Email', 'Kurir', 'Portal Customer', 'Diambil Langsung'];

  async function renderLhuList() {
    pageTitle.textContent = 'Hasil & Laporan';
    pageSubtitle.textContent = 'Daftar Laporan Hasil Uji (LHU)';
    topbarActions.innerHTML = '';

    contentEl.innerHTML = skeletonHtml('table');

    let rows = [];
    try {
      rows = (await api('/api/lhu-reports')).items;
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    if (!rows.length) {
      contentEl.innerHTML = `
        <div class="card empty-state">
          <p class="card-title">Belum ada LHU</p>
          <p class="card-desc">LHU muncul di sini otomatis setelah tahap Review &amp; Approval suatu Work Order disetujui &mdash; satu LHU per coupon, nomornya sama dengan No. Laporan coupon itu.</p>
        </div>`;
      return;
    }

    const total = rows.length;
    const sentCount = rows.filter(r => ['sent', 'delivered'].includes(r.distribution_status)).length;
    const pendingCount = total - sentCount;
    const pct = n => (total ? Math.round((n / total) * 1000) / 10 : 0);

    contentEl.innerHTML = `
      <div class="task-stats" style="margin-bottom:20px;">
        <div class="task-stat">${statIcon('doc')}<b>${total}</b><span>Total LHU</span></div>
        <div class="task-stat ok">${statIcon('send')}<b>${sentCount}</b><span>Sudah Dikirim &middot; ${pct(sentCount)}%</span></div>
        <div class="task-stat">${statIcon('hourglass')}<b>${pendingCount}</b><span>Menunggu Kirim &middot; ${pct(pendingCount)}%</span></div>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <p class="card-title">Daftar LHU</p>
            <p class="card-desc">${total} LHU dari ${new Set(rows.map(r => r.job_number)).size} pekerjaan &middot; dikelompokkan per No. Work Order, klik untuk membuka</p>
          </div>
          <select id="lhuStatusFilter" style="max-width:220px;">
            <option value="">Semua Status Distribusi</option>
            ${Object.entries(LHU_DIST_LABELS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}
          </select>
        </div>
        <div id="lhuTableArea"></div>
      </div>`;

    // Dikelompokkan per No. Work Order (job number, permintaan klien): satu baris per pekerjaan berisi ringkasan status
    // kirim; diklik untuk membuka LHU-LHU (per No. Laporan) di dalamnya. Pencarian membuka kelompok yang cocok.
    const ui = { status: '' };
    const openJobs = state.lhuOpenJobs = state.lhuOpenJobs || new Set();
    const filterSelect = document.getElementById('lhuStatusFilter');
    const isSent = r => ['sent', 'delivered'].includes(r.distribution_status);
    const drawTable = () => {
      const filtered = ui.status ? rows.filter(r => r.distribution_status === ui.status) : rows;
      const byJob = new Map();
      filtered.forEach(r => {
        const k = r.job_number || '-';
        if (!byJob.has(k)) byJob.set(k, { job_number: k, company: r.company, project_name: r.project_name, items: [] });
        byJob.get(k).items.push(r);
      });
      const groups = [...byJob.values()].map(g => {
        g.items.sort((a, b) => String(a.lhu_number).localeCompare(String(b.lhu_number), 'id', { numeric: true }));
        const sent = g.items.filter(isSent).length;
        const latest = g.items.map(r => r.lhu_issue_date).filter(Boolean).sort().pop() || '';
        return { ...g, sent, pending: g.items.length - sent, latest,
          lhu_text: g.items.map(r => r.lhu_number).join(' '), marking_text: g.items.map(r => r.sample_marking).join(' ') };
      }).sort((a, b) => String(b.latest).localeCompare(String(a.latest)) || String(b.job_number).localeCompare(String(a.job_number)));
      const searching = () => !!String(((state.tableUI || {})['lhu-jobs'] || {}).search || '').trim();
      renderSearchablePaginatedTable({
        key: 'lhu-jobs',
        containerEl: document.getElementById('lhuTableArea'),
        allRows: groups,
        searchFields: ['job_number', 'company', 'project_name', 'lhu_text', 'marking_text'],
        searchPlaceholder: 'Cari No. Work Order, No. LHU, Sample Marking, Perusahaan, atau Nama Proyek...',
        emptyHtml: '<p class="muted">Tidak ada LHU dengan status tersebut.</p>',
        renderTableHtml: (pageGroups) => `
          <table class="data-table">
            <thead><tr>
              <th style="width:28px;"></th><th>No. Work Order</th><th>Perusahaan</th><th>Nama Proyek</th><th>Jumlah LHU</th>
              <th>Terbit Terakhir</th><th>Status Kirim</th>
            </tr></thead>
            <tbody>${pageGroups.map(g => {
              const open = openJobs.has(g.job_number) || searching();
              const status = g.pending
                ? `<span class="st-pill st-pending">${g.pending} menunggu kirim</span>${g.sent ? ` <span class="st-pill st-final">${g.sent} terkirim</span>` : ''}`
                : '<span class="st-pill st-final">Semua terkirim</span>';
              return `
              <tr data-lhu-job="${esc(g.job_number)}" style="cursor:pointer;" title="Klik untuk ${open ? 'menutup' : 'membuka'} daftar LHU">
                <td style="font-size:12px;">${open ? '&#9660;' : '&#9654;'}</td>
                <td><strong>${esc(g.job_number)}</strong></td>
                <td>${esc(g.company)}</td>
                <td>${esc(g.project_name)}</td>
                <td>${g.items.length}</td>
                <td>${g.latest ? esc(formatDateOnly(g.latest)) : '-'}</td>
                <td>${status}</td>
              </tr>
              ${open ? `<tr class="lhu-job-items"><td></td><td colspan="6" style="padding:4px 0 14px;">
                ${g.items.length > 1 ? `<div class="bulk-bar">${bulkGoHtml('lhu-' + g.job_number, '')}</div>` : ''}
                <table class="data-table" style="background:#f8f9fb;border-radius:8px;">
                  <thead><tr>${g.items.length > 1 ? `<th class="bulk-col">${bulkAllHtml('lhu-' + g.job_number)}</th>` : ''}<th>No. LHU</th><th>Rev.</th><th>Coupon</th><th>Tanggal Terbit</th><th>Status Distribusi</th><th></th></tr></thead>
                  <tbody>${g.items.map(r => `
                    <tr>
                      ${g.items.length > 1 ? `<td class="bulk-col">${bulkPickHtml('lhu-' + g.job_number, r.id)}</td>` : ''}
                      <td><strong>${esc(r.lhu_number)}</strong></td>
                      <td>${r.revision}</td>
                      <td>${esc(r.sample_marking) || 'Coupon #' + r.coupon_row_no}</td>
                      <td>${r.lhu_issue_date ? esc(formatDateOnly(r.lhu_issue_date)) : '-'}</td>
                      <td><span class="st-pill ${LHU_DIST_PILL[r.distribution_status]}">${esc(LHU_DIST_LABELS[r.distribution_status])}</span></td>
                      <td><button class="btn btn-sm" data-lhu-view="${r.id}">Lihat</button></td>
                    </tr>`).join('')}</tbody>
                </table></td></tr>` : ''}`;
            }).join('')}</tbody>
          </table>`,
        bindRowEvents: (container) => {
          bindBulkPick(container);
          container.querySelectorAll('[data-lhu-job]').forEach(tr => tr.addEventListener('click', () => {
            const k = tr.dataset.lhuJob;
            if (openJobs.has(k)) openJobs.delete(k); else openJobs.add(k);
            drawTable();
          }));
          container.querySelectorAll('[data-lhu-view]').forEach(btn => btn.addEventListener('click', () => {
            state.lhuViewId = btn.dataset.lhuView;
            state.view = 'lhu-detail';
            render();
          }));
        }
      });
    };
    filterSelect.addEventListener('change', () => { ui.status = filterSelect.value; drawTable(); });
    drawTable();
  }

  const LHU_EVENT_STATUS_LABELS = { sent: 'Sent', delivered: 'Delivered' };

  function fmtFileSizeLhu(bytes) {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  async function renderLhuDetail() {
    pageTitle.textContent = 'Hasil & Laporan';
    pageSubtitle.textContent = 'Detail LHU';
    topbarActions.innerHTML = `
      <button class="btn" id="btnLhuBack">&larr; Kembali ke Daftar</button>
      <button class="btn btn-primary" id="btnLhuDownload">Download PDF</button>`;
    document.getElementById('btnLhuBack').addEventListener('click', () => { state.view = 'lhu-list'; render(); });

    contentEl.innerHTML = skeletonHtml('form');

    let r;
    try {
      r = await api(`/api/lhu-reports/${state.lhuViewId}`);
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    const lhuPrintUrl = `/lhu-reports/${encodeURIComponent(r.id)}/print`;
    document.getElementById('btnLhuDownload').addEventListener('click', () => window.open(lhuPrintUrl, '_blank'));

    const wo = r.work_order;
    const a = r.approval;
    const fc = r.final_check;

    contentEl.innerHTML = `
      <div class="lhu-hero">
        <div class="lhu-hero-main">
          <span class="lhu-hero-icon" aria-hidden="true">&#128220;</span>
          <div>
            <p class="lhu-hero-label">Laporan Hasil Uji (LHU)</p>
            <p class="lhu-hero-title">${esc(r.lhu_number)} <span class="lhu-hero-rev">Rev. ${r.revision}</span></p>
            <p class="lhu-hero-sub">
              <span aria-hidden="true">&#128295;</span> Work Order: ${esc(wo.job_number)} &nbsp;
              <span aria-hidden="true">&#127991;</span> ${esc(r.coupon.sample_marking) || 'Coupon #' + r.coupon.row_no} &nbsp;
              <span aria-hidden="true">&#127970;</span> ${esc(wo.project_name)} &nbsp;
              <span aria-hidden="true">&#128100;</span> ${esc(wo.company)}
            </p>
          </div>
        </div>
        <div class="lhu-hero-stats">
          <div><span>Status LHU</span><span class="st-pill st-final">Issued</span></div>
          <div><span>Status Distribusi</span><span class="st-pill ${LHU_DIST_PILL[r.distribution_status]}">${esc(LHU_DIST_LABELS[r.distribution_status])}</span></div>
          <div><span>Tanggal Terbit</span><strong>${r.lhu_issue_date ? esc(formatDateOnly(r.lhu_issue_date)) : '-'}</strong></div>
        </div>
      </div>

      <div class="lhu-layout">
        <div>
          <div class="card">
            <p class="section-title">Informasi LHU</p>
            <div class="info-facts">
              <div class="info-fact"><span>No. LHU</span><strong>${esc(r.lhu_number)}</strong></div>
              <div class="info-fact"><span>Coupon</span><strong>${esc(r.coupon.sample_marking) || '-'} &middot; Coupon #${r.coupon.row_no}${r.coupon.label ? ' (' + esc(r.coupon.label) + ')' : ''}</strong></div>
              <div class="info-fact"><span>Versi</span><strong>Rev. ${r.revision}</strong></div>
              ${r.legacy_lhu_number ? `<div class="info-fact"><span>No. LHU lama</span><strong>${esc(r.legacy_lhu_number)}</strong></div>` : ''}
              <div class="info-fact"><span>Tanggal Terbit</span><strong>${r.lhu_issue_date ? esc(formatDateOnly(r.lhu_issue_date)) : '-'}</strong></div>
              <div class="info-fact"><span>Template Laporan</span><strong>${esc(r.template)}</strong></div>
            </div>
          </div>

          <div class="card">
            <div class="task-card-head">
              <p class="section-title">Informasi Work Order</p>
              <button type="button" class="btn btn-sm" id="btnLhuOpenWo">Lihat Work Order &#8599;</button>
            </div>
            <div class="info-facts">
              <div class="info-fact"><span>No. Work Order</span><strong>${esc(wo.job_number)}</strong></div>
              <div class="info-fact"><span>Nama Proyek</span><strong>${esc(wo.project_name)}</strong></div>
              <div class="info-fact"><span>Perusahaan</span><strong>${esc(wo.company)}</strong></div>
              <div class="info-fact"><span>Tgl. Request</span><strong>${wo.received_date ? esc(formatDateOnly(wo.received_date)) : '-'}</strong></div>
              <div class="info-fact"><span>Target Penyelesaian</span><strong>${wo.lhu_target_date ? esc(formatDateOnly(wo.lhu_target_date)) : '-'}</strong></div>
            </div>
          </div>

          <div class="card">
            <p class="section-title">Persetujuan</p>
            <div class="info-facts">
              <div class="info-fact"><span>Disetujui Oleh</span><strong>${esc(a.approved_by) || '-'}</strong></div>
              <div class="info-fact"><span>Tanggal Approval</span><strong>${a.approved_date ? esc(formatDateOnly(a.approved_date)) : '-'}</strong></div>
            </div>
            ${a.approval_notes ? `<p class="muted" style="margin-top:10px;"><strong>Catatan Approval:</strong> ${esc(a.approval_notes)}</p>` : ''}
          </div>

          <div class="card">
            <p class="section-title">Ringkasan Pengujian</p>
            <div class="task-stats">
              <div class="task-stat">${statIcon('layers')}<b>${fc.coupons}</b><span>Coupon</span></div>
              <div class="task-stat">${statIcon('flask')}<b>${fc.test_types}</b><span>Jenis Pengujian</span></div>
              <div class="task-stat ok">${statIcon('beaker')}<b>${fc.total_specimens}</b><span>Total Specimen</span></div>
              <div class="task-stat ok">${statIcon('fileCheck')}<b>${fc.result_sheets}</b><span>Result Sheet</span></div>
            </div>
          </div>
        </div>

        <div>
          <div class="card">
            <p class="section-title">Dokumen LHU</p>
            <div class="lhu-doc-row">
              <div>
                <strong>${esc(r.lhu_number)}.pdf</strong>
                <p class="muted" style="margin:4px 0 0;">${esc(r.template)}</p>
              </div>
              <button type="button" class="btn btn-sm" id="btnLhuOpenPrint2">Buka Dokumen (PDF)</button>
            </div>
            <p class="muted" style="margin:8px 0 14px;">Berisi semua Lembar Hasil Uji Final coupon ini dalam satu dokumen, dengan nomor halaman berurutan.</p>
            <p class="muted" style="margin:0 0 10px;">Foto kondisi sampel saat penerimaan: <a href="/work-orders/${r.work_order_id}/evidence/print" target="_blank" rel="noopener">Cetak Lampiran Foto Penerimaan</a></p>
            <p class="lhu-sub-title">Attachment Pendukung <span class="muted" style="font-weight:400;font-size:12px;">PDF &amp; gambar ikut tercetak di akhir dokumen LHU</span></p>
            <input type="file" id="lhuAttInput" accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.zip,.xlsx,.xls,.docx,.doc" hidden>
            <div id="lhuAttList"><p class="muted">Memuat attachment...</p></div>
            <button type="button" class="btn btn-sm" id="btnLhuAttUpload" style="margin-top:10px;">+ Tambah Attachment</button>
          </div>

          <div class="card" id="lhuBillingCard" hidden>
            <p class="section-title">Status Tagihan (Administrasi)</p>
            <div id="lhuBilling"><p class="muted">Memuat status tagihan...</p></div>
          </div>

          <div class="card">
            <div class="task-card-head">
              <p class="section-title">Informasi Distribusi</p>
              <button type="button" class="btn btn-sm" id="btnLhuDistAdd">+ Tambah Distribusi</button>
            </div>
            <div id="lhuDistForm"></div>
            <div id="lhuDistList"><p class="muted">Memuat riwayat distribusi...</p></div>
          </div>

          <div class="card">
            <p class="section-title">Riwayat Status</p>
            <div id="lhuTimeline">
              ${r.timeline.map(t => `
                <div class="lhu-timeline-row">
                  <span class="lhu-timeline-dot"></span>
                  <div>
                    <div class="lhu-timeline-head"><strong>${esc(t.label)}</strong><span class="muted">${esc(formatDateTimeID(t.date))}</span></div>
                    <div class="muted">${esc(t.note)}</div>
                  </div>
                </div>`).join('') || '<p class="muted">Belum ada riwayat.</p>'}
            </div>
          </div>
        </div>
      </div>`;

    document.getElementById('btnLhuOpenPrint2').addEventListener('click', () => window.open(lhuPrintUrl, '_blank'));
    document.getElementById('btnLhuOpenWo').addEventListener('click', () => openWorkOrderForm(r.work_order_id));

    initLhuAttachments(r.id);
    initLhuDistributions(r.id);
    initLhuBilling(wo.job_number);
  }

  // Status tagihan Job dari aplikasi Administrasi & Keuangan: report ASLI sebaiknya dikirim hanya bila invoice lunas.
  // Kotak disembunyikan bila integrasi belum diatur (ADMIN_APP_URL / INTEGRATION_TOKEN kosong).
  async function initLhuBilling(jobNo) {
    const card = document.getElementById('lhuBillingCard');
    const box = document.getElementById('lhuBilling');
    if (!card || !box || !jobNo) return;
    let b;
    try { b = await api(`/api/billing/jobs/${encodeURIComponent(jobNo)}`); } catch (e) { return; }
    if (!b || !b.enabled) return;
    card.hidden = false;
    if (b.error) { box.innerHTML = `<p class="muted">${esc(b.error)}</p>`; return; }
    // Nominal invoice bersifat rahasia: kotak ini hanya menampilkan nomor & status bayar.
    const PAY = { paid: ['st-final', 'Lunas'], overpaid: ['st-final', 'Lunas'], partial: ['st-draft', 'Sebagian'], unpaid: ['st-rejected', 'Belum bayar'] };
    const inv = b.invoices || [];
    const head = !inv.length
      ? `<div class="alert-box" style="background:#FFF4E5;border:1px solid #F5C77E;border-radius:8px;padding:10px 12px;margin-bottom:8px;"><strong>Belum ada invoice untuk Job ini.</strong><br>Konfirmasi ke bagian Administrasi sebelum mengirim report asli.</div>`
      : b.all_paid
        ? `<div style="background:var(--success-bg);border-radius:8px;padding:10px 12px;margin-bottom:8px;color:var(--success);"><strong>Semua invoice lunas.</strong> Report asli boleh dikirim.</div>`
        : `<div style="background:var(--danger-bg);border-radius:8px;padding:10px 12px;margin-bottom:8px;color:var(--danger);"><strong>Invoice belum lunas.</strong> Report asli diberikan setelah pelunasan — kirim salinan dulu atau minta persetujuan Administrasi.</div>`;
    box.innerHTML = head + (inv.length ? `<table class="table" style="width:100%;font-size:13px;"><thead><tr><th style="text-align:left">Invoice</th><th style="text-align:left">Status</th></tr></thead><tbody>${
      inv.map(i => `<tr><td>${esc(i.number || '-')}<div class="muted" style="font-size:12px">${esc(i.doc_type === 'proforma' ? 'Pro-forma' : 'Invoice')} · ${esc(formatDateOnly(i.invoice_date))}</div></td>
        <td><span class="st-pill ${(PAY[i.pay_status] || PAY.unpaid)[0]}">${(PAY[i.pay_status] || PAY.unpaid)[1]}</span></td></tr>`).join('')
    }</tbody></table>` : '');
  }

  function initLhuAttachments(woId) {
    const listEl = document.getElementById('lhuAttList');
    const input = document.getElementById('lhuAttInput');
    const uploadBtn = document.getElementById('btnLhuAttUpload');

    const draw = (items) => {
      listEl.innerHTML = items.length
        ? `<ul class="lhu-att-list">${items.map(a => `
            <li>
              <span class="lhu-att-icon" aria-hidden="true">&#128196;</span>
              <div class="lhu-att-meta"><strong>${esc(a.filename)}</strong><span class="muted">${fmtFileSizeLhu(a.size_bytes)} &middot; ${esc(formatDateOnly(String(a.created_at).slice(0, 10)))}</span></div>
              <a href="/api/lhu-attachments/${a.id}" class="btn btn-sm" download>Download</a>
              <button type="button" class="btn btn-sm btn-danger" data-att-del="${a.id}">Hapus</button>
            </li>`).join('')}</ul>`
        : '<p class="muted">Belum ada attachment.</p>';
      listEl.querySelectorAll('[data-att-del]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Hapus attachment ini?')) return;
        try {
          await api(`/api/lhu-attachments/${btn.dataset.attDel}`, { method: 'DELETE' });
          load();
        } catch (err) { toast(err.message, 'error'); }
      }));
    };

    const load = async () => {
      try {
        const { items } = await api(`/api/lhu-reports/${woId}/attachments`);
        draw(items);
      } catch (err) {
        listEl.innerHTML = `<p class="muted">Gagal memuat: ${esc(err.message)}</p>`;
      }
    };

    uploadBtn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const original = input.files[0];
      input.value = '';
      if (!original) return;
      const file = await prepareEvidenceFile(original);
      if (file.size > 10 * 1024 * 1024) { toast('Ukuran file maksimal 10 MB', 'error'); return; }
      try {
        await api(`/api/lhu-reports/${woId}/attachments`, {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
          body: file
        });
        toast('Attachment diunggah', 'success');
        load();
      } catch (err) { toast(err.message, 'error'); }
    });

    load();
  }

  function initLhuDistributions(woId) {
    const listEl = document.getElementById('lhuDistList');
    const formArea = document.getElementById('lhuDistForm');
    const addBtn = document.getElementById('btnLhuDistAdd');

    const proofInput = document.createElement('input');
    proofInput.type = 'file';
    proofInput.accept = 'image/jpeg,image/png,image/webp,application/pdf';
    proofInput.hidden = true;
    listEl.parentElement.appendChild(proofInput);
    let proofTargetId = null;
    proofInput.addEventListener('change', async () => {
      const original = proofInput.files[0];
      proofInput.value = '';
      if (!original || !proofTargetId) return;
      const file = await prepareEvidenceFile(original);
      if (file.size > 10 * 1024 * 1024) { toast('Ukuran file maksimal 10 MB', 'error'); return; }
      try {
        await api(`/api/lhu-distributions/${proofTargetId}/proof`, {
          method: 'POST',
          headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name) },
          body: file
        });
        toast('Bukti kirim diunggah', 'success');
        loadList();
      } catch (err) { toast(err.message, 'error'); }
    });

    const drawList = (items) => {
      listEl.innerHTML = items.length
        ? `<div class="task-table-wrap"><table class="task-table">
            <thead><tr><th>No.</th><th>Tanggal Kirim</th><th>Metode</th><th>Penerima</th><th>Status</th><th>Bukti Kirim</th><th></th></tr></thead>
            <tbody>${items.map((d, i) => `
              <tr>
                <td>${i + 1}</td>
                <td>${d.sent_date ? esc(formatDateOnly(d.sent_date)) : '-'}</td>
                <td>${esc(d.method) || '-'}</td>
                <td>${esc(d.recipient) || '-'}</td>
                <td><span class="st-pill ${LHU_DIST_PILL[d.status]}">${esc(LHU_DIST_LABELS[d.status])}</span></td>
                <td>${d.has_proof
                  ? `<a href="/api/lhu-distributions/${d.id}/proof" target="_blank" rel="noopener" class="btn btn-sm">Lihat</a>`
                  : `<button type="button" class="btn btn-sm" data-dist-proof="${d.id}">Unggah</button>`}</td>
                <td><button type="button" class="btn btn-sm btn-danger" data-dist-del="${d.id}">Hapus</button></td>
              </tr>`).join('')}</tbody>
          </table></div>`
        : '<p class="muted">Belum ada riwayat distribusi.</p>';

      listEl.querySelectorAll('[data-dist-proof]').forEach(btn => btn.addEventListener('click', () => {
        proofTargetId = btn.dataset.distProof;
        proofInput.click();
      }));
      listEl.querySelectorAll('[data-dist-del]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Hapus riwayat distribusi ini?')) return;
        try {
          await api(`/api/lhu-distributions/${btn.dataset.distDel}`, { method: 'DELETE' });
          loadList();
        } catch (err) { toast(err.message, 'error'); }
      }));
    };

    const loadList = async () => {
      try {
        const { items } = await api(`/api/lhu-reports/${woId}/distributions`);
        drawList(items);
      } catch (err) {
        listEl.innerHTML = `<p class="muted">Gagal memuat: ${esc(err.message)}</p>`;
      }
    };

    addBtn.addEventListener('click', () => {
      if (formArea.innerHTML) { formArea.innerHTML = ''; return; }
      formArea.innerHTML = `
        <form id="lhuDistAddForm" class="lhu-dist-add">
          <div class="form-grid">
            <div class="field"><label>Tanggal Kirim</label><input type="date" name="sent_date" required></div>
            <div class="field"><label>Cara Kirim</label>
              <select name="method"><option value="">- Pilih -</option>${LHU_DIST_METHODS.map(m => `<option>${esc(m)}</option>`).join('')}</select></div>
            <div class="field"><label>Penerima</label><input type="text" name="recipient" placeholder="Nama / instansi / email penerima" required></div>
            <div class="field"><label>Status</label>
              <select name="status">${Object.entries(LHU_EVENT_STATUS_LABELS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
          </div>
          <div class="form-actions"><div></div><div class="right"><button type="submit" class="btn btn-primary">Simpan Distribusi</button></div></div>
        </form>`;
      document.getElementById('lhuDistAddForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        try {
          await api(`/api/lhu-reports/${woId}/distributions`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
          });
          toast('Distribusi ditambahkan', 'success');
          render();   // muat ulang seluruh halaman: hero + riwayat + status distribusi terkini
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    loadList();
  }

  // ---------- pengaturan ----------

  // ---------- jejak aktivitas ----------
  const AUDIT_STAGE = { receiving: 'Receiving', preparation: 'Preparation', testing: 'Testing', reporting: 'Reporting', review: 'Review & Approval', released: 'Report Issued' };
  function auditLabel(method, path) {
    const p = String(path || '');
    const verb = { POST: 'Tambah', PUT: 'Ubah', PATCH: 'Ubah', DELETE: 'Hapus' }[method] || method;
    const rules = [
      [/^\/api\/auth\/login$/, () => 'Login'], [/^\/api\/auth\/logout$/, () => 'Logout'], [/^\/api\/auth\/password$/, () => 'Ganti kata sandi sendiri'],
      [/^\/api\/requests\/(\d+)\/work-order$/, m => `Buat Work Order dari Permintaan Uji #${m[1]}`],
      [/^\/api\/requests\/(\d+)\/specimen-inspections$/, m => `Buat Pengecekan Spesimen (Permintaan #${m[1]})`],
      [/^\/api\/requests$/, () => 'Buat Permintaan Uji'], [/^\/api\/requests\/(\d+)$/, m => `${verb} Permintaan Uji #${m[1]}`],
      [/^\/api\/work-orders\/(\d+)\/tasks\/([a-z]+)$/, m => `Simpan tahap ${AUDIT_STAGE[m[2]] || m[2]} (WO #${m[1]})`],
      [/^\/api\/work-orders\/(\d+)\/revoke-lhu$/, m => `Cabut LHU (WO #${m[1]})`],
      [/^\/api\/work-orders\/(\d+)\/test-reports$/, m => `Buat Lembar Hasil Uji (WO #${m[1]})`],
      [/^\/api\/work-orders\/(\d+)\/machining$/, m => `Status machining (WO #${m[1]})`],
      [/^\/api\/work-orders\/(\d+)\/files$/, m => `Unggah file bukti (WO #${m[1]})`],
      [/^\/api\/work-orders\/(\d+)$/, m => `${verb} Work Order #${m[1]}`],
      [/^\/api\/test-reports\/(\d+)\/photos?$/, m => `${method === 'DELETE' ? 'Hapus' : 'Unggah'} foto Lembar Hasil Uji #${m[1]}`],
      [/^\/api\/test-reports\/(\d+)\/files$/, m => `Unggah lampiran hasil mesin Lembar Hasil Uji #${m[1]}`],
      [/^\/api\/test-report-files\/(\d+)$/, m => `Hapus lampiran hasil mesin #${m[1]}`],
      [/^\/api\/test-reports\/(\d+)$/, m => `${verb} Lembar Hasil Uji #${m[1]}`],
      [/^\/api\/specimen-inspections\/(\d+)$/, m => `${verb} Pengecekan Spesimen #${m[1]}`],
      [/^\/api\/work-order-files\/(\d+)$/, m => `Hapus file bukti #${m[1]}`],
      [/^\/api\/(lhu-reports|lhu-attachments|lhu-distributions)/, () => `${verb} data Hasil & Laporan`],
      [/^\/api\/app-users/, () => `${verb} pengguna`], [/^\/api\/roles/, () => `${verb} role`],
      [/^\/api\/settings\/auth$/, () => 'Ubah saklar Keamanan Login'], [/^\/api\/admin\/reset-data$/, () => 'RESET DATA transaksi'],
      [/^\/api\/(master|customers|equipment|specimen-types|test-type-codes)/, () => `${verb} Master Data`]
    ];
    for (const [re, fn] of rules) { const m = re.exec(p); if (m) return fn(m); }
    return method + ' ' + p;
  }
  function auditStatusHtml(code) {
    if (code >= 200 && code < 300) return '<span class="um-status on">Berhasil</span>';
    const why = { 400: 'Ditolak', 401: 'Gagal / perlu login', 403: 'Tanpa akses', 404: 'Tidak ditemukan', 409: 'Terkunci', 429: 'Diblokir sementara' }[code] || 'Error';
    return `<span class="um-status off" title="kode ${code}">${why}</span>`;
  }
  let auditItems = [];
  async function auditCardHtml() {
    try { auditItems = (await api('/api/audit-log?limit=300')).items; } catch (e) { auditItems = []; return ''; }
    return `
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Jejak Aktivitas</p>
          <p class="card-desc">Siapa mengubah apa dan kapan (300 aktivitas terakhir). Isi data yang diketik tidak disimpan di sini.</p>
        </div>
        <div id="auditTableArea"></div>
      </div>`;
  }
  function bindAuditTable() {
    const area = document.getElementById('auditTableArea');
    if (!area) return;
    const rows = auditItems.map(it => ({ ...it, label: auditLabel(it.method, it.path), when: formatDateTimeID(it.at), who: it.username || '(tanpa login)' }));
    renderSearchablePaginatedTable({
      key: 'audit-log',
      containerEl: area,
      allRows: rows,
      searchFields: ['who', 'label', 'path', 'ip'],
      searchPlaceholder: 'Cari pengguna atau aktivitas...',
      pageSize: 15,
      emptyHtml: '<p class="muted" style="padding:8px 24px 20px;">Belum ada aktivitas tercatat.</p>',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Waktu</th><th>Pengguna</th><th>Aktivitas</th><th>Hasil</th><th>IP</th></tr></thead>
          <tbody>${pageRows.map(r => `
            <tr>
              <td style="white-space:nowrap;">${esc(r.when)}</td>
              <td>${esc(r.who)}</td>
              <td>${esc(r.label)}<br><span class="muted" style="font-size:11.5px;">${esc(r.method)} ${esc(r.path)}</span></td>
              <td>${auditStatusHtml(Number(r.status))}</td>
              <td class="muted" style="font-size:12px;">${esc(r.ip || '-')}</td>
            </tr>`).join('')}</tbody>
        </table>`
    });
  }

  function bindStampCard() {
    const file = document.getElementById('stampFile');
    if (!file) return;
    const show = () => {
      document.getElementById('stampBox').innerHTML = AUTH.company_stamp ? `<img class="stamp-preview" src="/api/company-stamp?v=${Date.now()}" alt="Stempel perusahaan">` : '<span class="muted">Belum diunggah.</span>';
      document.getElementById('stampDelete').hidden = !AUTH.company_stamp;
    };
    document.getElementById('stampUpload').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = '';
      if (!f) return;
      try { await uploadPng('/api/company-stamp', f, document.getElementById('stampWhite').checked); AUTH.company_stamp = true; show(); toast('Stempel disimpan', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    });
    document.getElementById('stampDelete').addEventListener('click', async () => {
      try { await api('/api/company-stamp', { method: 'DELETE' }); AUTH.company_stamp = false; show(); toast('Stempel dihapus', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    });
  }

  async function renderSettings() {
    pageTitle.textContent = 'Pengaturan';
    pageSubtitle.textContent = 'Pengaturan aplikasi DETECH LIMS';
    topbarActions.innerHTML = '';
    contentEl.innerHTML = skeletonHtml('form');

    let authInfo = null;
    try { authInfo = await api('/api/settings/auth'); } catch (e) { authInfo = null; }
    const authCard = authInfo ? `
      <div class="card">
        <p class="card-title">Keamanan Login</p>
        <p class="card-desc">Saat <strong>aktif</strong>, semua orang wajib login dan hak akses tiap role (menu dan aksi) berjalan. Saat <strong>dimatikan</strong>, aplikasi bisa dibuka tanpa login seperti sebelumnya.</p>
        <div class="auth-switch">
          <span class="um-status ${authInfo.enforced && !authInfo.forced_off ? 'on' : 'off'}">${authInfo.enforced && !authInfo.forced_off ? 'Aktif' : 'Dimatikan'}</span>
          <button type="button" class="btn" id="btnToggleAuth" ${authInfo.forced_off ? 'disabled' : ''}>${authInfo.enforced ? 'Matikan penerapan login' : 'Aktifkan penerapan login'}</button>
          <span class="muted">${authInfo.admin_count} Administrator aktif</span>
        </div>
        ${authInfo.forced_off ? '<p class="um-help" style="margin-top:10px;color:var(--danger);">Login dimatikan paksa oleh variabel server <b>AUTH_DISABLE</b>. Hapus variabel itu untuk memakai saklar ini.</p>' : ''}
        <p class="um-help" style="margin-top:10px;">Jika terkunci (lupa kata sandi Administrator): di server isi variabel <b>ADMIN_USERNAME</b> dan <b>ADMIN_PASSWORD</b> (min. 8 karakter) lalu deploy ulang untuk membuat/memulihkan akun Administrator, kemudian hapus kedua variabel itu. Variabel <b>AUTH_DISABLE=1</b> mematikan login sementara.</p>
      </div>` : '';

    const auditCard = await auditCardHtml();
    const stampCard = `
      <div class="card">
        <p class="card-title">Stempel Perusahaan</p>
        <p class="card-desc">Dibubuhkan pada LHU bila approver mencentang &ldquo;Bubuhkan stempel perusahaan&rdquo; di Review &amp; Approval, menimpa sebagian tanda tangan. LHU yang sudah terbit tetap memakai stempel saat disetujui.</p>
        <div id="stampBox" style="margin:10px 0;">${AUTH.company_stamp ? `<img class="stamp-preview" src="/api/company-stamp?v=${Date.now()}" alt="Stempel perusahaan">` : '<span class="muted">Belum diunggah.</span>'}</div>
        <label class="check-inline"><input type="checkbox" id="stampWhite" checked> Buang latar putih (untuk hasil scan / foto cap di kertas)</label>
        <div class="ac-row" style="margin-top:8px;">
          <input type="file" id="stampFile" accept="image/png,image/jpeg,image/webp" hidden>
          <button type="button" class="btn btn-primary" id="stampUpload" ${can('pengaturan', 'edit') ? '' : 'disabled'}>Unggah stempel</button>
          <button type="button" class="btn btn-danger" id="stampDelete" ${AUTH.company_stamp && can('pengaturan', 'edit') ? '' : 'hidden'}>Hapus stempel</button>
        </div>
      </div>`;
    // Backup: seluruh isi database sebagai file .sql (khusus Administrator; server juga memeriksa)
    const canBackup = !AUTH.enforced || (AUTH.user && AUTH.user.is_admin);
    // Tombol unduh .sql dan .zip dinonaktifkan sementara (permintaan 2026-12-31); ubah ke true untuk mengaktifkan lagi
    const BACKUP_ENABLED = false;
    const backupBtnHtml = (href, id, label) => (BACKUP_ENABLED
      ? `<a class="btn btn-primary" href="${href}" id="${id}" download>${label}</a>`
      : `<button type="button" class="btn btn-primary" disabled style="opacity:.45;cursor:not-allowed;">${label}</button> <span class="muted" style="font-size:12.5px;">Dinonaktifkan sementara</span>`);
    const backupCard = canBackup ? `
      <div class="card">
        <p class="card-title">Backup Database</p>
        <p class="card-desc">Mengunduh seluruh data LIMS &mdash; Permintaan Uji, Work Order, Lembar Hasil Uji, LHU, Master Data, Pengguna, serta semua file
          dan foto yang diunggah &mdash; sebagai satu file <b>.sql</b>. Simpan file di tempat aman (mis. Google Drive kantor) karena memuat seluruh data.
          Disarankan dilakukan rutin, misalnya tiap minggu.</p>
        ${backupBtnHtml('/api/admin/backup', 'btnBackup', 'Unduh Backup (.sql)')}
        <p class="um-help" style="margin-top:10px;">Memulihkan: jalankan aplikasi sekali pada database tujuan, lalu <code>psql "&lt;DATABASE_URL&gt;" -f &lt;file backup&gt;</code>. Isi database tujuan akan diganti dengan isi backup.</p>
      </div>
      <div class="card">
        <p class="card-title">Backup Dokumen</p>
        <p class="card-desc">Mengunduh semua dokumen dan file dalam satu <b>.zip</b>, satu folder per No. Pekerjaan: Permintaan Uji, Work Order, LHU, Lembar Hasil Uji,
          Pengecekan Spesimen, Berita Acara Witness, serta foto dan lampiran asli yang diunggah. Dokumen berformat .html: buka di browser, lalu simpan sebagai PDF bila perlu.</p>
        <div class="field" style="max-width:320px;margin-bottom:10px;"><label for="backupPeriod">Periode <span class="en">bulan Permintaan Uji dibuat</span></label>
          <select id="backupPeriod" ${BACKUP_ENABLED ? '' : 'disabled'}><option value="">Semua</option></select></div>
        ${backupBtnHtml('/api/admin/backup-documents', 'btnBackupDocs', 'Unduh Dokumen (.zip)')}
        <p class="um-help" style="margin-top:10px;">Bila datanya banyak, unduh per bulan supaya lebih cepat. File ini untuk arsip; untuk memulihkan aplikasi tetap pakai Backup Database (.sql).</p>
      </div>` : '';
    // Reset Data disembunyikan sejak aplikasi dipakai sungguhan (server juga menolak tanpa ALLOW_DATA_RESET=1)
    const SHOW_RESET = false;
    contentEl.innerHTML = `
      ${authCard}
      ${backupCard}
      ${stampCard}
      ${auditCard}
      <div class="card" ${SHOW_RESET ? '' : 'hidden'}>
        <p class="card-title" style="color: var(--danger);">Reset Data</p>
        <p class="card-desc">
          Menghapus semua data transaksional — Permintaan Uji, Work Order, Tasks, Pengecekan
          Spesimen, dan Lembar Hasil Uji beserta file/sertifikat yang menyertainya — supaya bisa
          input data dari awal untuk pengujian end-to-end. <strong>Master Data</strong> (Customer,
          Equipment, Tipe Spesimen, dan daftar lainnya) tidak ikut terhapus. Aksi ini
          <strong>tidak bisa dibatalkan</strong>.
        </p>
        <div class="field" style="max-width:360px; margin-top:16px;">
          <label>Ketik <strong>HAPUS</strong> untuk mengaktifkan tombol reset</label>
          <input type="text" id="resetConfirmInput" autocomplete="off" placeholder="HAPUS">
        </div>
        <button type="button" id="btnResetData" class="btn btn-danger" disabled style="margin-top:8px;">
          Hapus Semua Data Transaksional
        </button>
      </div>`;

    bindAuditTable();
    bindStampCard();
    const toggleAuth = document.getElementById('btnToggleAuth');
    if (toggleAuth) toggleAuth.addEventListener('click', async () => {
      const turnOn = !authInfo.enforced;
      const ask = turnOn
        ? 'Aktifkan penerapan login? Semua orang (termasuk Anda) harus login, dan role akan membatasi menu serta aksi.'
        : 'Matikan penerapan login? Siapa pun yang membuka aplikasi bisa memakainya TANPA login sampai Anda mengaktifkannya lagi.';
      if (!confirm(ask)) return;
      try {
        await api('/api/settings/auth', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enforced: turnOn }) });
        location.reload();
      } catch (err) { toast(err.message, 'error'); }
    });

    const backupBtn = document.getElementById('btnBackup');
    if (backupBtn) backupBtn.addEventListener('click', () => toast('Menyiapkan backup… unduhan akan mulai sebentar lagi', 'success'));
    const docsBtn = document.getElementById('btnBackupDocs');
    if (docsBtn) {
      const sel = document.getElementById('backupPeriod');
      api('/api/admin/backup-documents/periods').then(d => {
        const years = {};
        d.months.forEach(m => { const y = m.month.slice(0, 4); years[y] = (years[y] || 0) + m.jobs; });
        const bulan = m => new Date(m + '-01T00:00:00').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
        sel.innerHTML = `<option value="">Semua (${d.months.reduce((n, m) => n + m.jobs, 0)} pekerjaan)</option>`
          + Object.keys(years).sort().reverse().map(y => `<option value="${y}">Tahun ${y} (${years[y]} pekerjaan)</option>`).join('')
          + d.months.map(m => `<option value="${m.month}">${bulan(m.month)} (${m.jobs} pekerjaan)</option>`).join('');
      }).catch(() => {});
      docsBtn.addEventListener('click', async e => {
        e.preventDefault();
        try {
          if ((await api('/api/admin/backup-documents/periods')).running) { toast('Backup dokumen lain sedang dibuat. Tunggu sampai selesai.', 'error'); return; }
        } catch (err) { toast(err.message, 'error'); return; }
        toast('Menyiapkan ZIP… biarkan halaman ini terbuka sampai unduhan selesai', 'success');
        const a = document.createElement('a');
        a.href = '/api/admin/backup-documents' + (sel.value ? '?period=' + encodeURIComponent(sel.value) : '');
        a.download = '';
        document.body.appendChild(a); a.click(); a.remove();
      });
    }
    const input = document.getElementById('resetConfirmInput');
    const btn = document.getElementById('btnResetData');
    if (!SHOW_RESET) return;
    input.addEventListener('input', () => {
      btn.disabled = input.value.trim() !== 'HAPUS';
    });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Menghapus...';
      try {
        await api('/api/admin/reset-data', { method: 'POST' });
        toast('Semua data transaksional berhasil dihapus', 'success');
        input.value = '';
        state.editingId = null;
        state.woEditingId = null;
        renderSettings();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Hapus Semua Data Transaksional';
      }
    });
  }

  // ---------- pengguna & role ----------
  // Baru DISIAPKAN: aplikasi belum punya login dan belum ada fitur yang memeriksa role. Halaman ini hanya
  // mengelola data pengguna, role, dan matriks hak akses supaya siap dipakai saat login dibuat nanti.

  const PERM_ACTION_LABELS = { view: 'Lihat', create: 'Tambah', edit: 'Ubah', delete: 'Hapus' };

  function userInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function randomPassword(len = 12) {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const buf = new Uint32Array(len);
    (window.crypto || window.msCrypto).getRandomValues(buf);
    return Array.from(buf, n => chars[n % chars.length]).join('');
  }

  // Modal formulir umum untuk halaman ini. onSave(modalEl) dipanggil saat tombol simpan ditekan; lempar error
  // untuk menahan modal tetap terbuka, atau selesai biasa untuk menutupnya.
  function openUmModal({ title, subtitle, bodyHtml, saveLabel, wide, onSave }) {
    closeUmModal();
    const wrap = document.createElement('div');
    wrap.className = 'list-modal-backdrop';
    wrap.id = 'umModal';
    wrap.innerHTML = `<div class="list-modal um-modal${wide ? ' um-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="list-modal-head"><div><strong>${esc(title)}</strong>${subtitle ? `<div class="muted" style="font-size:12px;">${esc(subtitle)}</div>` : ''}</div>
          <button type="button" class="list-modal-x" aria-label="Tutup" data-um-close>&times;</button></div>
        <div class="list-modal-body">${bodyHtml}</div>
        <div class="list-modal-foot"><span></span>
          <span><button type="button" class="btn btn-sm" data-um-close>Batal</button> <button type="button" class="btn btn-sm btn-primary" data-um-save>${esc(saveLabel || 'Simpan')}</button></span></div>
      </div>`;
    wrap.addEventListener('mousedown', e => { wrap._downOnBackdrop = e.target === wrap; });
    wrap.addEventListener('click', async e => {
      if ((e.target === wrap && wrap._downOnBackdrop) || e.target.closest('[data-um-close]')) { closeUmModal(); return; }
      const save = e.target.closest('[data-um-save]');
      if (!save) return;
      save.disabled = true;
      try { await onSave(wrap); closeUmModal(); }
      catch (err) { toast(err.message || 'Gagal menyimpan', 'error'); save.disabled = false; }
    });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', umModalKey);
    const first = wrap.querySelector('input:not([disabled]), select');
    if (first) first.focus();
    return wrap;
  }
  function umModalKey(e) { if (e.key === 'Escape') closeUmModal(); }
  function closeUmModal() {
    const el = document.getElementById('umModal');
    if (el) el.remove();
    document.removeEventListener('keydown', umModalKey);
  }

  async function renderUsers() {
    pageTitle.textContent = 'Pengguna & Role';
    pageSubtitle.textContent = 'Kelola akun pengguna dan hak akses tiap role';
    const tab = state.userTab === 'roles' ? 'roles' : 'users';
    topbarActions.innerHTML = tab === 'users'
      ? `<button class="btn btn-primary" id="btnNewUser">+ Tambah Pengguna</button>`
      : `<button class="btn btn-primary" id="btnNewRole">+ Tambah Role</button>`;
    contentEl.innerHTML = skeletonHtml('table');

    let users, rolesData;
    try {
      [users, rolesData] = await Promise.all([api('/api/app-users'), api('/api/roles')]);
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }
    if (state.view !== 'users') return;   // pengguna sudah pindah halaman
    const items = users.items;
    const { roles, modules } = rolesData;
    const reload = () => renderUsers();

    contentEl.innerHTML = `
      <div class="um-note">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>
        <div>${AUTH.enforced
          ? '<strong>Login & role aktif.</strong> Semua orang wajib login, dan role membatasi menu serta aksi: perubahan di sini langsung berlaku (paling lambat beberapa detik).'
          : '<strong>Login sedang dimatikan.</strong> Aplikasi bisa dibuka tanpa login dan role belum membatasi apa pun. Aktifkan di menu Pengaturan &gt; Keamanan Login.'}</div>
      </div>
      <div class="um-tabs" role="tablist">
        <button type="button" role="tab" class="um-tab ${tab === 'users' ? 'is-active' : ''}" data-um-tab="users" aria-selected="${tab === 'users'}">Pengguna <span>${items.length}</span></button>
        <button type="button" role="tab" class="um-tab ${tab === 'roles' ? 'is-active' : ''}" data-um-tab="roles" aria-selected="${tab === 'roles'}">Role &amp; Hak Akses <span>${roles.length}</span></button>
      </div>
      <div id="umContent"></div>`;

    contentEl.querySelectorAll('[data-um-tab]').forEach(b => b.addEventListener('click', () => {
      state.userTab = b.dataset.umTab;
      reload();
    }));

    const wrap = document.getElementById('umContent');
    if (tab === 'users') {
      wrap.innerHTML = `
        <div class="card" style="padding:0;">
          <div style="padding:22px 24px 8px;">
            <p class="card-title">Daftar Pengguna</p>
            <p class="card-desc">${items.length} akun &middot; ${items.filter(u => u.active).length} aktif</p>
          </div>
          <div id="umUsersTable"></div>
        </div>`;
      document.getElementById('btnNewUser').addEventListener('click', () => openUserModal(null, roles, reload));
      renderSearchablePaginatedTable({
        key: 'app-users',
        containerEl: document.getElementById('umUsersTable'),
        allRows: items,
        searchFields: ['name', 'username', 'email', 'role_name'],
        searchPlaceholder: 'Cari nama, username, email, atau role...',
        emptyHtml: '<p class="muted" style="padding:8px 24px 24px;">Belum ada pengguna. Klik <strong>+ Tambah Pengguna</strong> untuk membuat akun pertama.</p>',
        renderTableHtml: (pageRows) => `
          <table class="data-table">
            <thead><tr><th>Pengguna</th><th>Email</th><th>Role</th><th>Status</th><th>Login terakhir</th><th></th></tr></thead>
            <tbody>${pageRows.map(u => `
              <tr>
                <td><div class="um-person"><span class="um-avatar">${esc(userInitials(u.name))}</span>
                  <div><strong>${esc(u.name)}</strong><br><span class="muted">@${esc(u.username)}</span></div></div></td>
                <td>${u.email ? esc(u.email) : '<span class="muted">-</span>'}</td>
                <td><span class="um-role-chip">${esc(u.role_name || '-')}</span></td>
                <td><span class="um-status ${u.active ? 'on' : 'off'}">${u.active ? 'Aktif' : 'Nonaktif'}</span></td>
                <td>${u.last_login_at ? esc(formatDateTimeID(u.last_login_at)) : '<span class="muted">Belum pernah</span>'}</td>
                <td class="tk-actions">
                  ${iconBtn('edit', 'Ubah pengguna', `data-um-edit="${u.id}"`)}
                  ${iconBtn('del', 'Hapus pengguna', `data-um-del="${u.id}"`, { danger: true })}
                </td>
              </tr>`).join('')}</tbody>
          </table>`,
        bindRowEvents: (container) => {
          container.querySelectorAll('[data-um-edit]').forEach(b => b.addEventListener('click', () =>
            openUserModal(items.find(u => String(u.id) === b.dataset.umEdit), roles, reload)));
          container.querySelectorAll('[data-um-del]').forEach(b => b.addEventListener('click', async () => {
            const u = items.find(x => String(x.id) === b.dataset.umDel);
            if (!confirm(`Hapus pengguna "${u.name}" (@${u.username})?`)) return;
            try { await api(`/api/app-users/${u.id}`, { method: 'DELETE' }); toast('Pengguna dihapus', 'success'); reload(); }
            catch (err) { toast(err.message, 'error'); }
          }));
        }
      });
      return;
    }

    // ----- tab Role & Hak Akses -----
    const levelOf = (m, acts) => {
      if (m.actions.every(a => acts.includes(a))) return m.actions.length === 1 ? 'view' : 'full';
      return acts.includes('edit') || acts.includes('create') || acts.includes('delete') ? 'edit' : 'view';
    };
    wrap.innerHTML = `<div class="um-roles">${roles.map(r => {
      const perms = r.permissions || {};
      const granted = modules.filter(m => (perms[m.key] || []).length);
      return `
        <div class="card um-role">
          <div class="um-role-head">
            <div>
              <p class="card-title" style="margin:0;">${esc(r.name)} ${r.is_system ? '<span class="um-sys">Bawaan sistem</span>' : ''}</p>
              <p class="muted" style="font-size:12.5px; margin:4px 0 0;">${esc(r.description || 'Tanpa deskripsi')}</p>
            </div>
            <div class="tk-actions">
              ${iconBtn('edit', r.is_system ? 'Lihat role' : 'Ubah role', `data-role-edit="${r.id}"`)}
              ${r.is_system ? '' : iconBtn('del', 'Hapus role', `data-role-del="${r.id}"`, { danger: true })}
            </div>
          </div>
          <div class="um-role-meta"><b>${r.user_count}</b> pengguna &middot; akses ke <b>${granted.length}</b> dari ${modules.length} menu</div>
          <div class="um-perm-chips">${granted.length ? granted.map(m => {
            const acts = perms[m.key] || [];
            return `<span class="um-perm lv-${levelOf(m, acts)}" title="${esc(m.label)}: ${esc(acts.map(a => PERM_ACTION_LABELS[a]).join(', '))}">${esc(m.label.replace(/ \(.*\)$/, ''))}</span>`;
          }).join('') : '<span class="muted" style="font-size:12.5px;">Belum ada akses</span>'}</div>
        </div>`;
    }).join('')}</div>
    <div class="um-legend"><span><i class="um-perm lv-full"></i> Akses penuh</span><span><i class="um-perm lv-edit"></i> Lihat + ubah</span><span><i class="um-perm lv-view"></i> Hanya lihat</span></div>`;

    document.getElementById('btnNewRole').addEventListener('click', () => openRoleModal(null, modules, reload));
    wrap.querySelectorAll('[data-role-edit]').forEach(b => b.addEventListener('click', () =>
      openRoleModal(roles.find(r => String(r.id) === b.dataset.roleEdit), modules, reload)));
    wrap.querySelectorAll('[data-role-del]').forEach(b => b.addEventListener('click', async () => {
      const r = roles.find(x => String(x.id) === b.dataset.roleDel);
      if (!confirm(`Hapus role "${r.name}"?`)) return;
      try { await api(`/api/roles/${r.id}`, { method: 'DELETE' }); toast('Role dihapus', 'success'); reload(); }
      catch (err) { toast(err.message, 'error'); }
    }));
  }

  function openUserModal(user, roles, done) {
    const f = user || {};
    const editing = !!user;
    const wrap = openUmModal({
      title: editing ? 'Ubah Pengguna' : 'Tambah Pengguna',
      subtitle: editing ? `@${f.username}` : 'Akun baru — belum dipakai untuk login',
      saveLabel: editing ? 'Simpan Perubahan' : 'Tambah Pengguna',
      bodyHtml: `
        <div class="um-form">
          <div class="field"><label>Nama lengkap</label><input type="text" id="umName" value="${esc(f.name)}" autocomplete="off"></div>
          <div class="field"><label>Username</label><input type="text" id="umUsername" value="${esc(f.username)}" autocomplete="off" placeholder="mis. budi.santoso"><span class="um-help">Huruf kecil, angka, titik, garis bawah, atau strip (3–40 karakter)</span></div>
          <div class="field"><label>Email <span class="muted">(opsional)</span></label><input type="text" id="umEmail" value="${esc(f.email)}" autocomplete="off"></div>
          <div class="field"><label>Role</label>
            <select id="umRole"><option value="">— Pilih role —</option>${roles.map(r => `<option value="${r.id}" ${Number(f.role_id) === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
          <div class="field"><label>${editing ? 'Kata sandi baru' : 'Kata sandi'}</label>
            <div class="um-pw"><div class="pw-field"><input type="password" id="umPassword" autocomplete="new-password" placeholder="${editing ? 'Kosongkan jika tidak diganti' : 'Minimal 8 karakter'}">
              <button type="button" class="login-eye" id="umPwShow" title="Tampilkan kata sandi" aria-label="Tampilkan kata sandi" aria-pressed="false">${EYE_ICON}</button></div>
              <button type="button" class="btn btn-sm" id="umPwGen">Buat acak</button></div></div>
          <label class="um-check"><input type="checkbox" id="umActive" ${f.active === false ? '' : 'checked'}> Akun aktif</label>
        </div>`,
      onSave: async (m) => {
        const val = id => m.querySelector('#' + id).value;
        const payload = {
          name: val('umName').trim(), username: val('umUsername').trim(), email: val('umEmail').trim(),
          role_id: val('umRole') ? Number(val('umRole')) : null, password: val('umPassword'),
          active: m.querySelector('#umActive').checked
        };
        await api(editing ? `/api/app-users/${f.id}` : '/api/app-users', {
          method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        toast(editing ? 'Pengguna diperbarui' : 'Pengguna ditambahkan', 'success');
        done();
      }
    });
    const pw = wrap.querySelector('#umPassword');
    const eye = wrap.querySelector('#umPwShow');
    eye.addEventListener('click', () => { setPasswordShown(pw, eye, pw.type === 'password'); pw.focus(); });
    wrap.querySelector('#umPwGen').addEventListener('click', () => {
      pw.value = randomPassword();
      setPasswordShown(pw, eye, true);
    });
  }

  function openRoleModal(role, modules, done) {
    const f = role || {};
    const editing = !!role;
    const locked = !!f.is_system;
    const perms = f.permissions || {};
    const has = (mk, a) => locked || (perms[mk] || []).includes(a);
    const actions = ['view', 'create', 'edit', 'delete'];

    const wrap = openUmModal({
      title: locked ? `Role ${f.name}` : (editing ? 'Ubah Role' : 'Tambah Role'),
      subtitle: locked ? 'Role bawaan sistem: akses penuh dan tidak bisa diubah' : 'Centang aksi yang boleh dilakukan role ini di tiap menu',
      saveLabel: locked ? 'Tutup' : (editing ? 'Simpan Perubahan' : 'Tambah Role'),
      wide: true,
      bodyHtml: `
        <div class="um-form">
          <div class="field"><label>Nama role</label><input type="text" id="umRoleName" value="${esc(f.name)}" autocomplete="off" ${locked ? 'disabled' : ''}></div>
          <div class="field"><label>Deskripsi <span class="muted">(opsional)</span></label><input type="text" id="umRoleDesc" value="${esc(f.description)}" autocomplete="off"></div>
        </div>
        <div class="um-matrix-wrap"><table class="um-matrix">
          <thead><tr><th>Menu</th>${actions.map(a => `<th>${PERM_ACTION_LABELS[a]}</th>`).join('')}<th>Semua</th></tr></thead>
          <tbody>${modules.map(m => `
            <tr data-mod="${m.key}">
              <td>${esc(m.label)}</td>
              ${actions.map(a => m.actions.includes(a)
                ? `<td><input type="checkbox" data-act="${a}" aria-label="${esc(m.label)}: ${PERM_ACTION_LABELS[a]}" ${has(m.key, a) ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>`
                : '<td class="um-na">&ndash;</td>').join('')}
              <td><input type="checkbox" data-all aria-label="${esc(m.label)}: semua aksi" ${m.actions.every(a => has(m.key, a)) ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>
            </tr>`).join('')}</tbody>
        </table></div>
        ${locked ? '' : '<p class="um-help" style="margin-top:8px;">Tambah, Ubah, dan Hapus otomatis ikut mencentang Lihat. Tanpa Lihat, menu itu tidak muncul untuk role ini.</p>'}`,
      onSave: async (m) => {
        if (locked) { return; }
        const permissions = {};
        m.querySelectorAll('tr[data-mod]').forEach(tr => {
          const acts = [...tr.querySelectorAll('input[data-act]:checked')].map(i => i.dataset.act);
          if (acts.length) permissions[tr.dataset.mod] = acts;
        });
        await api(editing ? `/api/roles/${f.id}` : '/api/roles', {
          method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: m.querySelector('#umRoleName').value.trim(), description: m.querySelector('#umRoleDesc').value.trim(), permissions })
        });
        toast(editing ? 'Role diperbarui' : 'Role ditambahkan', 'success');
        done();
      }
    });

    wrap.querySelectorAll('tr[data-mod]').forEach(tr => {
      const boxes = [...tr.querySelectorAll('input[data-act]')];
      const all = tr.querySelector('input[data-all]');
      const sync = () => { all.checked = boxes.length > 0 && boxes.every(b => b.checked); };
      boxes.forEach(b => b.addEventListener('change', () => {
        const view = boxes.find(x => x.dataset.act === 'view');
        if (b.dataset.act !== 'view' && b.checked && view) view.checked = true;      // aksi lain butuh Lihat
        if (b.dataset.act === 'view' && !b.checked) boxes.forEach(x => { x.checked = false; });   // tanpa Lihat tidak ada akses
        sync();
      }));
      all.addEventListener('change', () => { boxes.forEach(b => { b.checked = all.checked; }); });
    });
  }

  // ---------- router ----------

  const VIEW_TO_NAV_KEY = {
    dashboard: 'dashboard',
    list: 'permintaan-uji', form: 'permintaan-uji',
    'wo-list': 'work-order', 'wo-form': 'work-order', 'wo-task': 'work-order', 'test-report-form': 'work-order',
    'wo-tasks': 'tasks',
    'queue-receiving': 'q-receiving', 'queue-preparation': 'q-preparation',
    'queue-testing': 'q-testing', 'queue-review': 'q-review',
    'master-data': 'manajemen-data',
    timeline: 'timeline',
    'specimen-list': 'pengecekan-spesimen', 'specimen-form': 'pengecekan-spesimen',
    'lhu-list': 'hasil-laporan', 'lhu-detail': 'hasil-laporan',
    'witness-list': 'witness', 'witness-form': 'witness',
    machining: 'machining',
    settings: 'pengaturan',
    users: 'pengguna'
  };

  function syncNavActive() {
    const key = VIEW_TO_NAV_KEY[state.view];
    document.querySelectorAll('.nav-item[data-nav]').forEach(n => n.classList.toggle('active', n.dataset.nav === key));
  }

  // ---------- cadangan isian yang belum disimpan (di browser) ----------
  // Isian form disimpan otomatis di browser (localStorage) saat mengetik; bila form dibuka lagi (setelah tab tertutup,
  // refresh, atau redeploy) muncul tawaran Pulihkan / Buang. Tidak ada yang dikirim ke server tanpa tombol simpan.
  // Cadangan dihapus setelah form berhasil disimpan. Tanda tangan / gambar besar tidak ikut dicadangkan.
  const DRAFT_PREFIX = 'lims-draft:';
  const DRAFT_MAX_AGE = 30 * 24 * 3600 * 1000;   // cadangan lebih dari 30 hari dibuang
  // per pengguna: di komputer lab yang dipakai bergantian, isian satu orang tidak ditawarkan ke orang lain
  const draftKey = k => DRAFT_PREFIX + ((AUTH && AUTH.user && AUTH.user.id) || 'anon') + ':' + k;
  const draftStore = {
    get(k) { try { const s = localStorage.getItem(draftKey(k)); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(draftKey(k), JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(draftKey(k)); } catch (e) {} }
  };
  const BIG = '__BIG__';
  const isBig = v => typeof v === 'string' && v.length > 20000 && v.startsWith('data:');
  const draftClone = o => JSON.parse(JSON.stringify(o === undefined ? null : o, (k, v) => (isBig(v) ? BIG : v)));
  // nilai besar yang tidak dicadangkan diambil dari isian sekarang
  function unBig(saved, cur) {
    if (saved === BIG) return cur;
    if (Array.isArray(saved)) return saved.map((x, i) => unBig(x, cur && cur[i]));
    if (saved && typeof saved === 'object') { const o = {}; Object.keys(saved).forEach(k => { o[k] = unBig(saved[k], cur && cur[k]); }); return o; }
    return saved;
  }
  const formValues = form => { const o = {}; if (form) new FormData(form).forEach((v, k) => { if (typeof v === 'string') o[k] = v; }); return o; };
  const pickState = keys => Object.fromEntries(keys.map(k => [k, state[k]]));
  // isian form dibaca dari DOM (untuk form yang membaca DOM saat simpan, mis. tahap Work Order)
  function domCapture(form) {
    const out = [], seen = {};
    if (!form) return out;
    form.querySelectorAll('input, select, textarea').forEach(el => {
      if (['file', 'password', 'submit', 'button'].includes(el.type)) return;
      const sig = [el.tagName, el.name || '', el.id || '', JSON.stringify(el.dataset)].join('|');
      const n = seen[sig] = (seen[sig] || 0) + 1;
      out.push({ sig, n, v: el.value, c: (el.type === 'checkbox' || el.type === 'radio') ? el.checked : undefined });
    });
    return out;
  }
  function domRestore(form, items) {
    if (!form) return;
    const seen = {}, els = {};
    form.querySelectorAll('input, select, textarea').forEach(el => {
      const sig = [el.tagName, el.name || '', el.id || '', JSON.stringify(el.dataset)].join('|');
      const n = seen[sig] = (seen[sig] || 0) + 1;
      els[sig + '#' + n] = el;
    });
    (items || []).forEach(it => {
      const el = els[it.sig + '#' + it.n];
      if (!el) return;
      if (it.c !== undefined) { if (el.checked !== it.c) { el.checked = it.c; el.dispatchEvent(new Event('change', { bubbles: true })); } return; }
      if (el.value !== it.v) { el.value = it.v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  }
  const TR_STATE = ['testReportRows', 'testReportElements', 'testReportElExtra', 'testReportElOrder', 'testReportHard', 'testReportCorr',
    'testReportCorrIdx', 'testReportHicLog', 'testReportFerrite', 'testReportFerriteOwn', 'testReportFerriteLocs', 'testReportSpec', 'testReportFwbCrit', 'testReportMacroPat'];
  const DRAFT_ADAPTERS = {
    'test-report-form': {
      label: 'Lembar Hasil Uji',
      key: () => (state.testReport && state.testReport.id ? 'tr:' + state.testReport.id : ''),
      saved: (method, path) => method === 'PUT' && path === '/api/test-reports/' + state.testReport.id,
      capture: () => ({ fd: formValues(document.getElementById('testReportForm')), st: draftClone(pickState(TR_STATE)) }),
      restore: d => {
        Object.assign(state, unBig(d.st || {}, pickState(TR_STATE)));
        const r = state.testReport;
        r.fields = { ...(r.fields || {}) };
        Object.entries(d.fd || {}).forEach(([k, v]) => {
          const sm = /^specmeta_(no|rem)_(\d+)$/.exec(k);
          if (sm) {
            // No. Laporan & Remarks per spesimen dibaca tabelnya dari fields.spec_meta
            const meta = r.fields.spec_meta = (r.fields.spec_meta || []).map(m => ({ ...(m || {}) }));
            const i = Number(sm[2]);
            for (let j = 0; j <= i; j++) meta[j] = meta[j] || { report_no: '', remarks: '' };
            meta[i][sm[1] === 'no' ? 'report_no' : 'remarks'] = v;
          } else if (k.startsWith('field_')) r.fields[k.slice(6)] = v; else r[k] = v;
        });
        render();
      }
    },
    form: {
      label: 'Permintaan Uji',
      key: () => 'req:' + (state.editingId || 'baru'),
      saved: (method, path) => (method === 'PUT' || method === 'POST') && /^\/api\/requests(\/\d+)?$/.test(path),
      capture: () => {
        const form = document.getElementById('reqForm');
        const fd = formValues(form);
        if (form) form.querySelectorAll('.yn-toggle[data-field]').forEach(g => { fd[g.dataset.field] = g.dataset.value || ''; });
        return { fd, st: draftClone({ couponRows: state.couponRows }) };
      },
      restore: d => {
        state.formData = { ...(state.formData || {}), ...(d.fd || {}) };
        if (d.st && Array.isArray(d.st.couponRows)) state.couponRows = unBig(d.st.couponRows, state.couponRows);
        render();
      }
    },
    'specimen-form': {
      label: 'Pengecekan Spesimen',
      key: () => (state.specimenEditingId ? 'sp:' + state.specimenEditingId : ''),
      saved: (method, path) => method === 'PUT' && path === '/api/specimen-inspections/' + state.specimenEditingId,
      capture: () => ({ fd: formValues(document.getElementById('specForm')), st: draftClone({ specimenRows: state.specimenRows }) }),
      restore: d => {
        state.specimenData = { ...state.specimenData, ...(d.fd || {}) };
        if (d.st && Array.isArray(d.st.specimenRows)) state.specimenRows = unBig(d.st.specimenRows, state.specimenRows);
        render();
      }
    },
    'wo-task': {
      label: 'tahap Work Order',
      key: () => (state.woTask && state.woTask.work_order ? 'task:' + state.woTask.work_order.id + ':' + state.woTask.stage.key : ''),
      saved: (method, path) => method === 'PUT' && state.woTask && path === `/api/work-orders/${state.woTask.work_order.id}/tasks/${state.woTask.stage.key}`,
      capture: () => ({ dom: domCapture(document.getElementById('woTaskForm')) }),
      restore: d => domRestore(document.getElementById('woTaskForm'), d.dom)
    },
    'witness-form': {
      label: 'Berita Acara Witness',
      key: () => (state.witnessJob && state.witnessEdit ? 'wit:' + state.witnessJob.id + ':' + (state.witnessEdit.id || 'baru') + (state.witnessEdit.refresh ? ':data-baru' : '') : ''),
      saved: (method, path) => (method === 'PUT' || method === 'POST') && /^\/api\/(witness-sessions\/\d+|work-orders\/\d+\/witness)$/.test(path),
      capture: () => {
        const ed = { ...(state.witnessEdit || {}) };
        const form = document.getElementById('witnessForm');
        Object.entries(formValues(form)).forEach(([k, v]) => { if (k in ed) ed[k] = v; });
        return { ed: draftClone(ed) };
      },
      restore: d => { state.witnessEdit = unBig(d.ed, state.witnessEdit); renderWitnessForm(); }
    }
  };
  const draft = { key: '', view: '', base: {}, offered: {}, timer: null, quietUntil: 0 };
  const draftAdapter = () => DRAFT_ADAPTERS[state.view];
  const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function draftCapture() { const a = draftAdapter(); try { return a ? a.capture() : null; } catch (e) { return null; } }
  // dipanggil setiap kali isi halaman diganti (render penuh)
  function draftAfterRender() {
    const a = draftAdapter();
    const key = a ? a.key() : '';
    draft.view = key ? state.view : '';
    draft.key = key;
    if (!key) return;
    const now = draftCapture();
    if (!(key in draft.base)) draft.base[key] = now;   // isian dari server saat pertama dibuka (pembanding)
    const saved = draftStore.get(key);
    if (!saved || draft.offered[key] || document.getElementById('draftBanner')) return;
    if (Date.now() - (saved.at || 0) > DRAFT_MAX_AGE || sameData(saved.data, now)) { draftStore.del(key); return; }
    draft.offered[key] = true;
    const when = new Date(saved.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const bar = document.createElement('div');
    bar.id = 'draftBanner';
    bar.className = 'card';
    bar.style.cssText = 'border:1px solid #e0b84d;background:#fff8e1;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 16px;';
    bar.innerHTML = `<span style="flex:1;min-width:240px;"><b>Ada isian ${esc(a.label)} yang belum disimpan</b> (terakhir diketik ${esc(when)}). Pulihkan untuk melanjutkan, lalu tekan Simpan.${JSON.stringify(saved.data).includes(BIG) ? ' Tanda tangan / gambar perlu dibuat ulang.' : ''}</span>
      <button type="button" class="btn btn-primary btn-sm" id="draftRestore">Pulihkan</button>
      <button type="button" class="btn btn-sm" id="draftDiscard">Buang</button>`;
    contentEl.prepend(bar);
    bar.querySelector('#draftRestore').addEventListener('click', () => {
      bar.remove();
      try { a.restore(saved.data); toast('Isian yang belum disimpan dipulihkan. Jangan lupa Simpan.', 'success'); }
      catch (e) { toast('Sebagian isian tidak bisa dipulihkan (susunan form berubah)', 'error'); }
    });
    bar.querySelector('#draftDiscard').addEventListener('click', () => { draftStore.del(key); bar.remove(); });
  }
  // simpan cadangan sesaat setelah pengguna berhenti mengetik / mengklik
  function draftSchedule() {
    if (!draft.key || state.view !== draft.view) return;
    clearTimeout(draft.timer);
    draft.timer = setTimeout(() => {
      if (Date.now() < draft.quietUntil || !draft.key || state.view !== draft.view) return;
      const a = draftAdapter();
      if (!a || a.key() !== draft.key) return;
      const now = draftCapture();
      if (!now) return;
      if (sameData(now, draft.base[draft.key])) draftStore.del(draft.key);   // kembali seperti semula: tidak perlu cadangan
      else draftStore.set(draft.key, { at: Date.now(), view: draft.view, data: now });
    }, 800);
  }
  // dipanggil api(): setelah form berhasil disimpan, cadangannya dihapus
  function draftOnSaved(method, path) {
    const a = draftAdapter();
    if (!a || !draft.key) return;
    let hit = false;
    try { hit = a.saved(method, path); } catch (e) {}
    if (!hit) return;
    clearTimeout(draft.timer);
    draft.quietUntil = Date.now() + 1500;
    draftStore.del(draft.key);
    delete draft.base[draft.key];   // pembanding baru diambil dari isian tersimpan saat render berikutnya
    delete draft.offered[draft.key];
  }
  function draftInit() {
    // buang cadangan kedaluwarsa
    try {
      Object.keys(localStorage).filter(k => k.startsWith(DRAFT_PREFIX)).forEach(k => {
        let v = null;
        try { v = JSON.parse(localStorage.getItem(k)); } catch (e) {}
        if (!v || Date.now() - (v.at || 0) > DRAFT_MAX_AGE) localStorage.removeItem(k);
      });
    } catch (e) {}
    ['input', 'change'].forEach(t => contentEl.addEventListener(t, draftSchedule));
    contentEl.addEventListener('click', e => { if (e.target.closest && e.target.closest('button')) draftSchedule(); });
    // render penuh = isi contentEl diganti
    let t = null;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(draftAfterRender, 60); }).observe(contentEl, { childList: true });
    // peringatan browser saat menutup tab / refresh bila ada isian yang belum disimpan
    window.addEventListener('beforeunload', e => {
      if (!draft.key || state.view !== draft.view) return;
      const now = draftCapture();
      if (now && !sameData(now, draft.base[draft.key])) { draftStore.set(draft.key, { at: Date.now(), view: draft.view, data: now }); e.preventDefault(); e.returnValue = ''; }
    });
  }

  function render() {
    // kerangka judul dari index.html (skeleton) dibersihkan; halaman mengisi judulnya sendiri
    [pageTitle, pageSubtitle].forEach(el => { if (el && el.querySelector('.skel')) el.textContent = ''; });
    syncNavActive();
    refreshQueueBadges();
    renderWorkflowSteps();
    if (state.view === 'dashboard') renderDashboard();
    else if (state.view === 'timeline') renderTimeline();
    else if (state.view === 'list') renderList();
    else if (state.view === 'wo-list') renderWorkOrderList();
    else if (state.view === 'wo-form') renderWorkOrderForm();
    else if (state.view === 'wo-tasks') renderWoTasks();
    else if (state.view === 'wo-task') renderWoTask();
    else if (state.view === 'test-report-form') renderTestReportForm();
    else if (state.view.startsWith('queue-')) renderQueue(state.view.slice(6));
    else if (state.view === 'master-data') renderMasterData();
    else if (state.view === 'specimen-list') renderSpecimenList();
    else if (state.view === 'specimen-form') renderSpecimenForm();
    else if (state.view === 'lhu-list') renderLhuList();
    else if (state.view === 'machining') renderMachining();
    else if (state.view === 'witness-list') renderWitnessList();
    else if (state.view === 'witness-form') renderWitnessForm();
    else if (state.view === 'lhu-detail') renderLhuDetail();
    else if (state.view === 'settings') renderSettings();
    else if (state.view === 'users') renderUsers();
    else renderForm();
  }

  // ---------- workflow progress steps ----------

  const WORKFLOW_STEPS = [
    { key: 'permintaan-uji', label: 'Permintaan Uji', views: ['list', 'form'] },
    { key: 'work-order', label: 'Work Order', views: ['wo-list', 'wo-form'] },
    { key: 'pengecekan-spesimen', label: 'Pengecekan Spesimen', views: ['specimen-list', 'specimen-form'] }
  ];

  function goToWorkflowStep(key) {
    if (key === 'permintaan-uji') { state.view = 'list'; state.editingId = null; }
    else if (key === 'work-order') { state.view = 'wo-list'; state.woEditingId = null; }
    else if (key === 'pengecekan-spesimen') { state.view = 'specimen-list'; }
    render();
  }

  function renderWorkflowSteps() {
    const el = document.getElementById('workflowSteps');
    if (!el) return;
    const activeIdx = WORKFLOW_STEPS.findIndex(s => s.views.includes(state.view));
    if (activeIdx === -1) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;

    el.innerHTML = WORKFLOW_STEPS.map((s, i) => {
      const status = i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'upcoming';
      const connector = i < WORKFLOW_STEPS.length - 1 ? `<div class="step-connector ${i < activeIdx ? 'done' : ''}"></div>` : '';
      return `
        <div class="workflow-step ${status}" data-step-nav="${s.key}" role="button" tabindex="0">
          <div class="step-circle">${status === 'done' ? '&#10003;' : (i + 1)}</div>
          <div class="step-label">${esc(s.label)}</div>
        </div>
        ${connector}
      `;
    }).join('');

    el.querySelectorAll('[data-step-nav]').forEach(node => {
      node.addEventListener('click', () => goToWorkflowStep(node.dataset.stepNav));
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goToWorkflowStep(node.dataset.stepNav); }
      });
    });
  }

  // ---------- Pengecekan Spesimen (DPI-LP-FR-26-1..4) ----------

  const SPECIMEN_CATEGORY_LABELS = { tensile: 'Tensile', bending: 'Bending', charpy: 'Charpy Impact', nickbreak: 'Nick Break', hic: 'HIC / SSCC / SCC', general: 'Umum' };
  const SPECIMEN_NO_SHAPE = ['charpy', 'nickbreak', 'hic', 'general'];
  // Form resmi sederhana: tiap dimensi = pasangan kolom Code/Actual, lalu Accepted Y/N.
  const SIMPLE_SPECIMEN_DIMS = {
    nickbreak: [['width', 'Width'], ['thickness', 'Thickness'], ['notch_depth', 'Notch Depth'], ['length', 'Length']],
    hic: [['width', 'Width'], ['thickness', 'Thickness'], ['length', 'Length']]
  };
  const SPECIMEN_SHAPE_LABELS = { flat: 'Flat', round: 'Round' };
  // Pengujian tanpa form ukur resmi (Hardness, Macro, Micro, Chemical, dst.): cukup checklist per spesimen (klien 2026-12-14).
  // Sheet lama yang sudah berisi ukuran Length/Width/Thickness tetap tampil dengan tabel ukur lamanya.
  const GENERAL_CHECKS = [
    ['chk_marking', 'Marking / identitas sesuai'],
    ['chk_qty', 'Jumlah sesuai'],
    ['chk_condition', 'Kondisi fisik baik (tidak cacat / korosi)'],
    ['chk_surface', 'Permukaan / preparasi siap uji']
  ];
  const generalLegacy = rows => (rows || []).some(r => ['length', 'width', 'thickness']
    .some(k => String(((r || {}).measurements || {})[k + '_code'] || '').trim() || String(((r || {}).measurements || {})[k + '_actual'] || '').trim()));
  const SPECIMEN_LOCATIONS = ['Base Metal', 'Weld Metal', 'HAZ', 'Fusion Line', 'Fusion Line +2', 'Fusion Line +5'];

  function couponRowLabel(row) {
    const types = [...(row.coupon_type || [])];
    if (row.coupon_type_other) types.push(row.coupon_type_other);
    const typeText = types.length ? types.join(', ') : (row.material_type_grade || '-');
    const refText = row.ref_code ? ` (Ref: ${row.ref_code})` : '';
    return `Coupon #${row.row_no} — ${typeText}${refText}`;
  }

  function blankSpecimenRow(category, shape, marking) {
    const defaultMarking = marking || '';
    if (category === 'tensile') {
      const pointField = shape === 'round' ? { diameter: '', area: '' } : { width: '', thickness: '', area: '' };
      const measurements = {
        points: [{ ...pointField }, { ...pointField }, { ...pointField }],
        gauge_length_code: '', gauge_length_actual: '',
        radius_code: '', radius_actual: '',
        reduce_section_code: '', reduce_section_actual: '',
        total_length_code: '', total_length_actual: ''
      };
      if (shape === 'round') { measurements.diameter_code = ''; measurements.diameter_actual = ''; }
      else {
        measurements.width_code = ''; measurements.width_actual = '';
        measurements.thickness_code = ''; measurements.thickness_actual = '';
      }
      return { marking_specimen: defaultMarking, type_lt: 'L', measurements };
    }
    if (category === 'bending') {
      const measurements = shape === 'round'
        ? { diameter_code: '', diameter_actual: '', length_code: '', length_actual: '' }
        : {
            width_code: '', width_actual: '', thickness_code: '', thickness_actual: '',
            radius_code: '', radius_actual: '', length_code: '', length_actual: ''
          };
      return { marking_specimen: defaultMarking, type_lt: 'T', accepted: 'Y', measurements };
    }
    if (category === 'nickbreak' || category === 'hic') {
      const measurements = {};
      SIMPLE_SPECIMEN_DIMS[category].forEach(([key]) => { measurements[key + '_code'] = ''; measurements[key + '_actual'] = ''; });
      return { marking_specimen: defaultMarking, type_lt: 'T', accepted: 'Y', measurements };
    }
    if (category === 'general') {
      return {
        marking_specimen: defaultMarking, type_lt: 'L', accepted: 'Y',
        measurements: { chk_marking: false, chk_qty: false, chk_condition: false, chk_surface: false, note: '' }
      };
    }
    return {
      marking_specimen: defaultMarking, type_lt: 'L', location: 'Weld Metal', accepted: 'Y',
      measurements: {
        length_code: '', length_actual: '', width_code: '', width_actual: '', thickness_code: '', thickness_actual: '',
        v_notch_l: '', v_notch_r: '', profile_radius: true, profile_depth: true, profile_width: true
      }
    };
  }

  function ltSelectHtml(idx, value) {
    return `<select data-srow="${idx}" data-sfield="type_lt">
      <option value="L" ${value === 'L' ? 'selected' : ''}>L</option>
      <option value="T" ${value === 'T' ? 'selected' : ''}>T</option>
    </select>`;
  }

  function ynSelectHtml(idx, value) {
    return `<select data-srow="${idx}" data-sfield="accepted">
      <option value="Y" ${value === 'Y' ? 'selected' : ''}>Y</option>
      <option value="N" ${value === 'N' ? 'selected' : ''}>N</option>
    </select>`;
  }

  function tensileRowHtml(row, idx, shape) {
    const m = row.measurements;
    const span = m.points.length;
    return m.points.map((p, pIdx) => {
      const first = pIdx === 0;
      return `<tr>
        ${first ? `
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:100px;" placeholder="Marking Specimen"></td>
          <td rowspan="${span}">${ltSelectHtml(idx, row.type_lt)}</td>` : ''}
        <td class="pt-col">${String.fromCharCode(65 + pIdx)}</td>
        ${shape === 'round'
          ? `<td><input type="text" data-srow="${idx}" data-spoint="${pIdx}" data-pfield="diameter" value="${esc(p.diameter)}" style="width:52px;"></td>`
          : `<td><input type="text" data-srow="${idx}" data-spoint="${pIdx}" data-pfield="width" value="${esc(p.width)}" style="width:52px;"></td>
             <td><input type="text" data-srow="${idx}" data-spoint="${pIdx}" data-pfield="thickness" value="${esc(p.thickness)}" style="width:52px;"></td>`}
        <td><input type="text" data-srow="${idx}" data-spoint="${pIdx}" data-pfield="area" value="${esc(p.area)}" style="width:62px;"></td>
        ${first ? `
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="gauge_length_code" value="${esc(m.gauge_length_code)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="gauge_length_actual" value="${esc(m.gauge_length_actual)}" style="width:48px;"></td>
          ${shape === 'round' ? `
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="diameter_code" value="${esc(m.diameter_code)}" style="width:48px;"></td>
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="diameter_actual" value="${esc(m.diameter_actual)}" style="width:48px;"></td>
          ` : `
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="width_code" value="${esc(m.width_code)}" style="width:48px;"></td>
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="width_actual" value="${esc(m.width_actual)}" style="width:48px;"></td>
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="thickness_code" value="${esc(m.thickness_code)}" style="width:48px;"></td>
            <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="thickness_actual" value="${esc(m.thickness_actual)}" style="width:48px;"></td>
          `}
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="radius_code" value="${esc(m.radius_code)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="radius_actual" value="${esc(m.radius_actual)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="reduce_section_code" value="${esc(m.reduce_section_code)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="reduce_section_actual" value="${esc(m.reduce_section_actual)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="total_length_code" value="${esc(m.total_length_code)}" style="width:48px;"></td>
          <td rowspan="${span}"><input type="text" data-srow="${idx}" data-mfield="total_length_actual" value="${esc(m.total_length_actual)}" style="width:48px;"></td>
          <td rowspan="${span}"><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
        ` : ''}
      </tr>`;
    }).join('');
  }

  function bendingRowHtml(row, idx, shape) {
    const m = row.measurements;
    const dims = shape === 'round' ? `
      <td><input type="text" data-srow="${idx}" data-mfield="diameter_code" value="${esc(m.diameter_code)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="diameter_actual" value="${esc(m.diameter_actual)}" style="width:52px;"></td>
    ` : `
      <td><input type="text" data-srow="${idx}" data-mfield="width_code" value="${esc(m.width_code)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="width_actual" value="${esc(m.width_actual)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="thickness_code" value="${esc(m.thickness_code)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="thickness_actual" value="${esc(m.thickness_actual)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="radius_code" value="${esc(m.radius_code)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="radius_actual" value="${esc(m.radius_actual)}" style="width:52px;"></td>
    `;
    return `<tr>
      <td><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:100px;" placeholder="Marking Specimen"></td>
      <td>${ltSelectHtml(idx, row.type_lt)}</td>
      ${dims}
      <td><input type="text" data-srow="${idx}" data-mfield="length_code" value="${esc(m.length_code)}" style="width:52px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="length_actual" value="${esc(m.length_actual)}" style="width:52px;"></td>
      <td>${ynSelectHtml(idx, row.accepted)}</td>
      <td><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
    </tr>`;
  }

  function charpyRowHtml(row, idx) {
    const m = row.measurements;
    return `<tr>
      <td><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:100px;" placeholder="Marking Specimen"></td>
      <td>${ltSelectHtml(idx, row.type_lt)}</td>
      <td>
        <select data-srow="${idx}" data-sfield="location">
          ${SPECIMEN_LOCATIONS.map(l => `<option value="${esc(l)}" ${row.location === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </td>
      <td><input type="text" data-srow="${idx}" data-mfield="length_code" value="${esc(m.length_code)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="length_actual" value="${esc(m.length_actual)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="width_code" value="${esc(m.width_code)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="width_actual" value="${esc(m.width_actual)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="thickness_code" value="${esc(m.thickness_code)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="thickness_actual" value="${esc(m.thickness_actual)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="v_notch_l" value="${esc(m.v_notch_l)}" style="width:46px;"></td>
      <td><input type="text" data-srow="${idx}" data-mfield="v_notch_r" value="${esc(m.v_notch_r)}" style="width:46px;"></td>
      <td><input type="checkbox" data-srow="${idx}" data-mfield="profile_radius" ${m.profile_radius ? 'checked' : ''}></td>
      <td><input type="checkbox" data-srow="${idx}" data-mfield="profile_depth" ${m.profile_depth ? 'checked' : ''}></td>
      <td><input type="checkbox" data-srow="${idx}" data-mfield="profile_width" ${m.profile_width ? 'checked' : ''}></td>
      <td>${ynSelectHtml(idx, row.accepted)}</td>
      <td><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
    </tr>`;
  }

  // Layout umum untuk jenis pengujian yang belum punya form resmi (Hardness, Microstructure, PMI, dst).
  function generalRowHtml(row, idx) {
    const m = row.measurements;
    const dim = field => `<td><input type="text" data-srow="${idx}" data-mfield="${field}" value="${esc(m[field])}" style="width:52px;"></td>`;
    return `<tr>
      <td><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:100px;" placeholder="Marking Specimen"></td>
      <td>${ltSelectHtml(idx, row.type_lt)}</td>
      ${dim('length_code')}${dim('length_actual')}${dim('width_code')}${dim('width_actual')}${dim('thickness_code')}${dim('thickness_actual')}
      <td>${ynSelectHtml(idx, row.accepted)}</td>
      <td><input type="text" data-srow="${idx}" data-mfield="note" value="${esc(m.note)}" style="width:120px;" placeholder="Catatan"></td>
      <td><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
    </tr>`;
  }

  function generalCheckRowHtml(row, idx) {
    const m = row.measurements || {};
    return `<tr>
      <td><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:110px;" placeholder="Marking Specimen"></td>
      ${GENERAL_CHECKS.map(([k, label]) => `<td class="chk-cell"><input type="checkbox" data-srow="${idx}" data-mfield="${k}" title="${esc(label)}" ${m[k] ? 'checked' : ''}></td>`).join('')}
      <td>${ynSelectHtml(idx, row.accepted)}</td>
      <td><input type="text" data-srow="${idx}" data-mfield="note" value="${esc(m.note)}" style="width:180px;" placeholder="Catatan"></td>
      <td><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
    </tr>`;
  }

  function simpleDimsRowHtml(row, idx, category) {
    const m = row.measurements;
    const input = field => `<td><input type="text" data-srow="${idx}" data-mfield="${field}" value="${esc(m[field])}" style="width:52px;"></td>`;
    return `<tr>
      <td><input type="text" data-srow="${idx}" data-sfield="marking_specimen" value="${esc(row.marking_specimen)}" style="width:100px;" placeholder="Marking Specimen"></td>
      <td>${ltSelectHtml(idx, row.type_lt)}</td>
      ${SIMPLE_SPECIMEN_DIMS[category].map(([key]) => input(key + '_code') + input(key + '_actual')).join('')}
      <td>${ynSelectHtml(idx, row.accepted)}</td>
      <td><button type="button" class="btn btn-sm btn-danger" data-sremove="${idx}">&#128465;</button></td>
    </tr>`;
  }

  function specimenTableHtml(category, shape, rows) {
    if (category === 'nickbreak' || category === 'hic') {
      const dims = SIMPLE_SPECIMEN_DIMS[category];
      return `
        <table class="test-items-table specimen-table">
          <thead>
            <tr>
              <th rowspan="2">Marking Specimen</th><th rowspan="2">Type<br>L/T</th>
              ${dims.map(([, label]) => `<th colspan="2">${label}</th>`).join('')}
              <th rowspan="2">Accepted<br>Y/N</th><th rowspan="2"></th>
            </tr>
            <tr>${dims.map(() => '<th>Code</th><th>Actual</th>').join('')}</tr>
          </thead>
          <tbody>${rows.map((r, i) => simpleDimsRowHtml(r, i, category)).join('')}</tbody>
        </table>`;
    }
    if (category === 'general' && !generalLegacy(rows)) {
      const all = k => rows.length && rows.every(r => (r.measurements || {})[k]);
      return `
        <table class="test-items-table specimen-table spec-checklist">
          <thead>
            <tr>
              <th>Marking Specimen</th>
              ${GENERAL_CHECKS.map(([k, label]) => `<th class="chk-cell">${esc(label)}<br><label class="chk-all"><input type="checkbox" data-chk-all="${k}" ${all(k) ? 'checked' : ''}> semua</label></th>`).join('')}
              <th>Accepted<br>Y/N</th><th>Catatan</th><th></th>
            </tr>
          </thead>
          <tbody>${rows.map((r, i) => generalCheckRowHtml(r, i)).join('')}</tbody>
        </table>
        <p class="muted" style="margin-top:6px;">Centang poin yang sudah sesuai. Spesimen yang tidak sesuai: biarkan poinnya kosong, pilih Accepted N, dan tulis alasannya di Catatan.</p>`;
    }
    if (category === 'general') {
      return `
        <table class="test-items-table specimen-table">
          <thead>
            <tr>
              <th rowspan="2">Marking Specimen</th><th rowspan="2">Type<br>L/T</th>
              <th colspan="2">Length</th><th colspan="2">Width / Diameter</th><th colspan="2">Thickness</th>
              <th rowspan="2">Accepted<br>Y/N</th><th rowspan="2">Catatan</th><th rowspan="2"></th>
            </tr>
            <tr><th>Code</th><th>Actual</th><th>Code</th><th>Actual</th><th>Code</th><th>Actual</th></tr>
          </thead>
          <tbody>${rows.map((r, i) => generalRowHtml(r, i)).join('')}</tbody>
        </table>`;
    }
    if (category === 'tensile') {
      const isRound = shape === 'round';
      return `
        <table class="test-items-table specimen-table">
          <thead>
            <tr>
              <th rowspan="2">Marking Specimen</th><th rowspan="2">Type<br>L/T</th>
              <th colspan="${isRound ? 3 : 4}">3 Point Measurement</th>
              <th colspan="2">Gauge Length</th>
              <th colspan="2">${isRound ? 'Diameter' : 'Width'}</th>
              ${isRound ? '' : '<th colspan="2">Thickness</th>'}
              <th colspan="2">Radius</th>
              <th colspan="2">Reduce Section Length</th>
              <th colspan="2">Total Length</th>
              <th rowspan="2"></th>
            </tr>
            <tr>
              ${isRound ? '<th>Point</th><th>Diameter</th><th>Area</th>' : '<th>Point</th><th>Width</th><th>Thickness</th><th>Area</th>'}
              <th>Code</th><th>Actual</th><th>Code</th><th>Actual</th>
              ${isRound ? '' : '<th>Code</th><th>Actual</th>'}
              <th>Code</th><th>Actual</th><th>Code</th><th>Actual</th><th>Code</th><th>Actual</th>
            </tr>
          </thead>
          <tbody>${rows.map((r, i) => tensileRowHtml(r, i, shape)).join('')}</tbody>
        </table>`;
    }
    if (category === 'bending') {
      const isRound = shape === 'round';
      return `
        <table class="test-items-table specimen-table">
          <thead>
            <tr>
              <th rowspan="2">Marking Specimen</th><th rowspan="2">Type<br>L/T</th>
              <th colspan="2">${isRound ? 'Diameter' : 'Width'}</th>
              ${isRound ? '' : '<th colspan="2">Thickness</th><th colspan="2">Radius</th>'}
              <th colspan="2">Length</th>
              <th rowspan="2">Accepted<br>Y/N</th><th rowspan="2"></th>
            </tr>
            <tr>
              <th>Code</th><th>Actual</th>
              ${isRound ? '' : '<th>Code</th><th>Actual</th><th>Code</th><th>Actual</th>'}
              <th>Code</th><th>Actual</th>
            </tr>
          </thead>
          <tbody>${rows.map((r, i) => bendingRowHtml(r, i, shape)).join('')}</tbody>
        </table>`;
    }
    return `
      <table class="test-items-table specimen-table">
        <thead>
          <tr>
            <th rowspan="2">Marking Specimen</th><th rowspan="2">Type<br>L/T</th><th rowspan="2">Location</th>
            <th colspan="2">Length</th><th colspan="2">Width</th><th colspan="2">Thickness</th>
            <th colspan="2">Center V-Notch</th><th colspan="3">Profile Projector Check</th>
            <th rowspan="2">Accepted<br>Y/N</th><th rowspan="2"></th>
          </tr>
          <tr>
            <th>Code</th><th>Actual</th><th>Code</th><th>Actual</th><th>Code</th><th>Actual</th>
            <th>L</th><th>R</th><th>Radius</th><th>Depth</th><th>Width</th>
          </tr>
        </thead>
        <tbody>${rows.map((r, i) => charpyRowHtml(r, i)).join('')}</tbody>
      </table>`;
  }

  // ----- Gambar spesimen (sesuai kategori & bentuk) -----

  function specDiagramCardHtml(insp) {
    if (!window.SpecimenDiagrams) return '';
    if (insp.category === 'general' && !generalLegacy(state.specimenRows)) return '';   // checklist: tanpa gambar ukur
    const title = insp.category === 'general' && insp.test_name
      ? insp.test_name
      : `${SPECIMEN_CATEGORY_LABELS[insp.category] || ''}${insp.shape ? ' - ' + SPECIMEN_SHAPE_LABELS[insp.shape] : ''}`;
    return `
      <div class="card">
        <div class="task-card-head">
          <p class="section-title">Gambar Spesimen <span class="en">(${esc(title)})</span></p>
          <label class="spec-diagram-pick">Nilai untuk spesimen
            <select id="specDiagramRow"></select>
          </label>
        </div>
        <div id="specDiagram" class="spec-diagram"></div>
        <p class="muted" style="margin-top:8px;">Arahkan kursor atau klik kolom di tabel Data Spesimen untuk menyorot dimensinya. Angka pada gambar adalah ukuran <em>Actual</em> spesimen yang dipilih; klik dimensi pada gambar untuk mengisinya.</p>
      </div>`;
  }

  function applySpecDiagramHighlight() {
    const box = document.getElementById('specDiagram');
    if (!box) return;
    const keys = state.specDiagramHl || [];
    box.querySelectorAll('.sd-dim').forEach(g => g.classList.toggle('active', keys.includes(g.dataset.key)));
  }

  function refreshSpecDiagram() {
    const box = document.getElementById('specDiagram');
    const sel = document.getElementById('specDiagramRow');
    if (!box || !sel || !window.SpecimenDiagrams || !state.specimenRows.length) return;
    const insp = state.specimenData;
    const previous = Number(sel.value) || 0;
    sel.innerHTML = state.specimenRows.map((r, i) =>
      `<option value="${i}">${esc(r.marking_specimen || 'Spesimen ' + (i + 1))}</option>`).join('');
    sel.value = String(Math.min(previous, state.specimenRows.length - 1));
    const row = state.specimenRows[Number(sel.value)];
    const typeInput = document.getElementById('specTypeOfSpecimenInput');
    box.innerHTML = SpecimenDiagrams.render(insp.category, insp.shape, {
      idPrefix: 'sdf',
      variant: SpecimenDiagrams.variantOf(typeInput ? typeInput.value : insp.type_of_specimen),
      values: SpecimenDiagrams.rowValues(insp.category, insp.shape, row)
    });
    applySpecDiagramHighlight();
  }

  function specInputKeys(el) {
    if (!el || el.dataset.srow === undefined) return [];
    const insp = state.specimenData;
    return SpecimenDiagrams.keysForInput(insp.category, insp.shape, {
      mfield: el.dataset.mfield, pfield: el.dataset.pfield, spoint: el.dataset.spoint
    });
  }

  function bindSpecDiagramEvents() {
    const wrap = document.getElementById('specimenRowsWrap');
    const box = document.getElementById('specDiagram');
    const sel = document.getElementById('specDiagramRow');
    if (!wrap || !box || !sel || !window.SpecimenDiagrams) return;
    state.specDiagramHl = [];

    const setHl = keys => { state.specDiagramHl = keys; applySpecDiagramHighlight(); };
    wrap.addEventListener('focusin', e => { setHl(specInputKeys(e.target)); const r = e.target.dataset.srow; if (r !== undefined && sel.value !== r) { sel.value = r; refreshSpecDiagram(); } });
    wrap.addEventListener('focusout', () => setHl([]));
    wrap.addEventListener('mouseover', e => { const k = specInputKeys(e.target); if (k.length) setHl(k); });
    wrap.addEventListener('mouseout', () => setHl(specInputKeys(document.activeElement)));
    sel.addEventListener('change', refreshSpecDiagram);

    // klik dimensi di gambar -> fokus ke kolom Actual yang sesuai pada baris terpilih
    box.addEventListener('click', e => {
      const g = e.target.closest('.sd-dim');
      if (!g) return;
      const candidates = Array.from(wrap.querySelectorAll(`[data-srow="${sel.value}"]`))
        .filter(el => specInputKeys(el).includes(g.dataset.key));
      const target = candidates.find(el => /_actual$|^v_notch|^profile_|^point/.test(el.dataset.mfield || '') || el.dataset.pfield) || candidates[0];
      if (target) target.focus();
    });
    box.addEventListener('mouseover', e => { const g = e.target.closest('.sd-dim'); if (g) setHl([g.dataset.key]); });
    box.addEventListener('mouseout', () => setHl(specInputKeys(document.activeElement)));

    refreshSpecDiagram();
  }

  function rerenderSpecimenRows() {
    document.getElementById('specimenRowsWrap').innerHTML =
      specimenTableHtml(state.specimenData.category, state.specimenData.shape, state.specimenRows);
    bindSpecRemoveButtons();
    refreshSpecDiagram();
  }

  function bindSpecRemoveButtons() {
    document.querySelectorAll('[data-sremove]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.specimenRows.length <= 1) { toast('Minimal harus ada 1 baris', 'error'); return; }
        state.specimenRows.splice(Number(btn.dataset.sremove), 1);
        rerenderSpecimenRows();
      });
    });
  }

  function handleSpecimenInput(e) {
    const t = e.target;
    if (t.dataset.chkAll) {   // checklist Umum: centang / kosongkan satu poin untuk semua spesimen
      if (e.type !== 'change') return;
      state.specimenRows.forEach(r => { r.measurements = { ...(r.measurements || {}), [t.dataset.chkAll]: t.checked }; });
      rerenderSpecimenRows();
      return;
    }
    const rowIdx = t.dataset.srow;
    if (rowIdx === undefined) return;
    const row = state.specimenRows[Number(rowIdx)];
    if (!row) return;

    if (t.dataset.sfield) {
      row[t.dataset.sfield] = t.value;
    } else if (t.dataset.spoint !== undefined) {
      const point = row.measurements.points[Number(t.dataset.spoint)];
      point[t.dataset.pfield] = t.value;
      if (t.dataset.pfield === 'width' || t.dataset.pfield === 'thickness') {
        const w = parseFloat(point.width), th = parseFloat(point.thickness);
        if (!isNaN(w) && !isNaN(th)) point.area = (w * th).toFixed(2);
      } else if (t.dataset.pfield === 'diameter') {
        const d = parseFloat(point.diameter);
        if (!isNaN(d)) point.area = (Math.PI * (d / 2) * (d / 2)).toFixed(2);
      }
      if (t.dataset.pfield !== 'area') {
        const areaInput = document.querySelector(`[data-srow="${rowIdx}"][data-spoint="${t.dataset.spoint}"][data-pfield="area"]`);
        if (areaInput) areaInput.value = point.area || '';
      }
    } else if (t.dataset.mfield) {
      row.measurements[t.dataset.mfield] = t.type === 'checkbox' ? t.checked : t.value;
    }
    refreshSpecDiagram();
  }

  async function openSpecimenForm(id) {
    state.view = 'specimen-form';
    state.specimenEditingId = id;
    contentEl.innerHTML = skeletonHtml('form');
    try {
      state.specimenData = await api(`/api/specimen-inspections/${id}`);
      const insp = state.specimenData;
      state.specimenRows = (insp.rows && insp.rows.length)
        ? insp.rows
        : (insp.markings && insp.markings.length
            ? insp.markings.map(m => blankSpecimenRow(insp.category, insp.shape, m))
            : [blankSpecimenRow(insp.category, insp.shape, insp.sample_marking || '')]);
    } catch (e) {
      toast(e.message, 'error');
      state.view = 'specimen-list';
      render();
      return;
    }
    try {
      const shapeParam = state.specimenData.shape || '';
      state.specimenTypes = (await api(`/api/specimen-types?category=${state.specimenData.category}&shape=${shapeParam}`)).types;
    } catch (e) {
      state.specimenTypes = [];
    }
    render();
  }

  function renderSpecimenForm() {
    const insp = state.specimenData || {};
    const tr = insp.test_request || {};
    const category = insp.category;
    const shape = insp.shape;

    pageTitle.textContent = 'Pengecekan Spesimen';
    pageSubtitle.textContent = `${SPECIMEN_CATEGORY_LABELS[category] || ''}${shape ? ' - ' + SPECIMEN_SHAPE_LABELS[shape] : ''} — ${esc(tr.job_number || '')}`;
    topbarActions.innerHTML = `
      <button class="btn" id="btnSpecBack">&larr; Kembali ke Daftar</button>
      <button type="button" class="btn" id="btnSpecExportPdf">Export PDF</button>
    `;
    document.getElementById('btnSpecBack').addEventListener('click', () => { state.view = 'specimen-list'; render(); });
    document.getElementById('btnSpecExportPdf').addEventListener('click', () =>
      window.open(`/specimen-inspections/${state.specimenEditingId}/print`, '_blank'));

    contentEl.innerHTML = `
      <datalist id="specRefCodeList">
        ${REF_CODES.map(p => `<option value="${esc(p)}">`).join('')}
      </datalist>
      <datalist id="specTypeList">
        ${(state.specimenTypes || []).map(t => `<option value="${esc(t.name)}">`).join('')}
      </datalist>
      <form id="specForm">
        <div class="card">
          <p class="section-title">Info Permintaan <span class="en">(hanya baca)</span></p>
          <div class="form-grid">
            <div class="field"><label>No. Pekerjaan</label><input type="text" value="${esc(tr.job_number)}" disabled></div>
            <div class="field"><label>Pelanggan</label><input type="text" value="${esc(tr.on_behalf_owner)}" disabled></div>
            <div class="field"><label>Kategori</label><input type="text" value="${esc(category === 'general' && insp.test_name ? insp.test_name : (SPECIMEN_CATEGORY_LABELS[category] || ''))}${shape ? ' - ' + esc(SPECIMEN_SHAPE_LABELS[shape]) : ''}" disabled></div>
            <div class="field"><label>Coupon Test <span class="en">(untuk telusur, tidak tercetak di PDF)</span></label><input type="text" value="${insp.coupon ? esc(couponRowLabel(insp.coupon)) : '-'}" disabled></div>
          </div>
        </div>

        <div class="card">
          <p class="section-title">Info Pengecekan</p>
          <div class="form-grid">
            <div class="field">
              <label>Tanggal <span class="en">Date</span></label>
              <input type="date" name="inspection_date" value="${esc(insp.inspection_date)}">
            </div>
            <div class="field">
              <label>Tipe Spesimen <span class="en">Type of Specimen</span></label>
              <input type="text" list="specTypeList" autocomplete="off" id="specTypeOfSpecimenInput" name="type_of_specimen" value="${esc(insp.type_of_specimen)}" placeholder="Pilih atau ketik baru...">
            </div>
            <div class="field">
              <label>Kode Acuan <span class="en">Ref. Code</span></label>
              <input type="text" list="specRefCodeList" autocomplete="off" name="ref_code" value="${esc(insp.ref_code)}">
            </div>
            <div class="field">
              <label>Marking</label>
              <input type="text" name="marking" value="${esc(insp.marking || insp.sample_marking || tr.customer_id || '')}">
            </div>
          </div>
        </div>

        ${specDiagramCardHtml(insp)}

        <div class="card">
          <p class="section-title">Data Spesimen</p>
          <div id="specimenRowsWrap" style="overflow-x:auto;">
            ${specimenTableHtml(category, shape, state.specimenRows)}
          </div>
          <button type="button" class="btn btn-sm" id="btnAddSpecRow" style="margin-top:10px;">+ Tambah Baris</button>
        </div>

        <div class="card">
          <p class="section-title">Approval</p>
          <div class="signature-columns">
            <div class="signature-column">
              <div class="field">
                <label>Inspected by</label>
                <input type="text" name="inspected_by_name" value="${esc(insp.inspected_by_name)}">
              </div>
              <div class="field">
                ${signaturePadHtml('inspected_by_signature', 'Tanda Tangan', 'Signature', insp.inspected_by_signature)}
              </div>
            </div>
            <div class="signature-column">
              <div class="field">
                <label>Approved by</label>
                <input type="text" name="approved_by_name" value="${esc(insp.approved_by_name)}">
              </div>
              <div class="field">
                ${signaturePadHtml('approved_by_signature', 'Tanda Tangan', 'Signature', insp.approved_by_signature)}
              </div>
            </div>
          </div>
        </div>

        <div class="form-actions">
          <div>
            <button type="button" class="btn btn-danger" id="btnSpecDelete">Hapus</button>
          </div>
          <div class="right">
            <button type="submit" class="btn" data-status="draft">Simpan sebagai Draft</button>
            <button type="submit" class="btn btn-primary" data-status="final">Simpan &amp; Finalisasi</button>
          </div>
        </div>
      </form>
    `;

    bindSpecimenFormEvents();
    bindSpecDiagramEvents();
    initSignaturePads();
  }

  function applySelectedSpecimenTypeToRow(row) {
    const input = document.getElementById('specTypeOfSpecimenInput');
    const match = input && (state.specimenTypes || []).find(t => t.name === input.value);
    if (!match) return;
    const codeValues = match.code_values || {};
    Object.keys(codeValues).forEach(k => { row.measurements[k] = codeValues[k]; });
  }

  function bindSpecimenFormEvents() {
    document.getElementById('btnAddSpecRow').addEventListener('click', () => {
      const insp = state.specimenData;
      const nextIdx = state.specimenRows.length + 1;
      const marking = (insp.sample_marking && insp.code) ? `${insp.sample_marking}-${insp.code}${nextIdx}` : '';
      const row = blankSpecimenRow(insp.category, insp.shape, marking);
      applySelectedSpecimenTypeToRow(row);
      state.specimenRows.push(row);
      rerenderSpecimenRows();
    });

    document.getElementById('specimenRowsWrap').addEventListener('input', handleSpecimenInput);
    document.getElementById('specimenRowsWrap').addEventListener('change', handleSpecimenInput);

    document.getElementById('specTypeOfSpecimenInput').addEventListener('input', (e) => {
      refreshSpecDiagram();   // gambar mengikuti Tipe Spesimen (mis. Full Section / BjTS memakai gambar spesimen utuh)
      const match = (state.specimenTypes || []).find(t => t.name === e.target.value);
      if (!match) return;
      state.specimenRows.forEach(row => applySelectedSpecimenTypeToRow(row));
      rerenderSpecimenRows();
      toast(`Kolom Code diisi dari tipe "${match.name}"`, 'success');
    });

    document.getElementById('btnSpecDelete').addEventListener('click', () => deleteSpecimenInspection(state.specimenEditingId));

    document.getElementById('specForm').addEventListener('submit', onSpecimenSubmit);
    contentEl.querySelectorAll('button[type="submit"]').forEach(b => {
      b.addEventListener('click', () => { state.specimenPendingStatus = b.dataset.status; });
    });

    bindSpecRemoveButtons();
  }

  async function onSpecimenSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());
    payload.status = state.specimenPendingStatus || 'draft';
    payload.rows = state.specimenRows;

    contentEl.querySelectorAll('canvas.signature-pad').forEach(canvas => {
      payload[canvas.dataset.sig] = canvas.dataset.hasSignature === 'true' ? canvas.toDataURL('image/png') : '';
    });

    try {
      state.specimenData = await api(`/api/specimen-inspections/${state.specimenEditingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      toast('Pengecekan Spesimen tersimpan', 'success');
      state.view = 'specimen-list';
      render();
    } catch (err) {
      if (!showIncomplete(err, form)) toast(err.message, 'error');
    }
  }

  async function deleteSpecimenInspection(id) {
    if (!confirm('Hapus Pengecekan Spesimen ini? Tindakan tidak dapat dibatalkan.')) return;
    try {
      await api(`/api/specimen-inspections/${id}`, { method: 'DELETE' });
      toast('Pengecekan Spesimen dihapus', 'success');
      state.view = 'specimen-list';
      render();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function renderSpecimenList() {
    pageTitle.textContent = 'Pengecekan Spesimen';
    pageSubtitle.textContent = 'Pengecekan Spesimen — DPI-LP-FR-26';
    topbarActions.innerHTML = `<button class="btn btn-primary" id="btnNewSpec">+ Buat Pengecekan Baru</button>`;
    document.getElementById('btnNewSpec').addEventListener('click', () => {
      state.specimenCreatorOpen = !state.specimenCreatorOpen;
      renderSpecimenList();
    });

    contentEl.innerHTML = skeletonHtml('table');

    let rows = [];
    let requests = [];
    let workOrders = [];
    try {
      rows = await api('/api/specimen-inspections');
      requests = (await api('/api/requests')).filter(r => r.status === 'final');
      workOrders = await api('/api/work-orders');
    } catch (e) {
      contentEl.innerHTML = `<div class="card"><p class="muted">Gagal memuat data: ${esc(e.message)}</p></div>`;
      return;
    }

    // Antrian kerja tim inspeksi: spesimen yang sudah selesai di-machining (siap diinspeksi) dan yang
    // masih menunggu/berjalan di machining. Sheet inspeksi hanya bisa dibuat setelah machining selesai.
    const activeWo = workOrders.filter(w => w.stage && w.stage.statuses
      && !['final', 'na'].includes(w.stage.statuses.preparation) && w.stage.statuses.receiving === 'final');
    const readyWo = activeWo.filter(w => w.machining_status === 'selesai');
    const inMachiningWo = activeWo.filter(w => w.machining_status !== 'selesai');
    const readyHtml = (readyWo.length || inMachiningWo.length) ? `
      <div class="card">
        <p class="card-title">Siap Diinspeksi</p>
        <p class="card-desc">${readyWo.length} Work Order selesai machining &middot; ${inMachiningWo.length} masih menunggu / sedang machining</p>
        <div class="dash-action-list">
          ${readyWo.map(w => `
            <div class="dash-action-item">
              <div>
                <strong>${esc(w.job_number)}</strong><span class="muted"> &middot; ${esc(w.company)}</span>
                <p class="dash-action-hint"><span class="st-pill st-final">Machining selesai</span>${w.machining_finished_at ? ' &middot; ' + esc(formatDateTimeID(w.machining_finished_at)) + ' &middot; durasi ' + esc(fmtDurationID(w.machining_started_at, w.machining_finished_at)) : ''}</p>
              </div>
              <button class="btn btn-sm btn-primary" data-ready-spec="${w.test_request_id}">Buat Pengecekan</button>
            </div>`).join('')}
          ${inMachiningWo.map(w => `
            <div class="dash-action-item">
              <div>
                <strong>${esc(w.job_number)}</strong><span class="muted"> &middot; ${esc(w.company)}</span>
                <p class="dash-action-hint">${machiningPillHtml(w.machining_status)}</p>
              </div>
              <button class="btn btn-sm" data-machining-open="${w.id}">Lihat Machining</button>
            </div>`).join('')}
        </div>
      </div>` : '';

    const creatorHtml = state.specimenCreatorOpen ? `
      <div class="card">
        <p class="section-title">Buat Pengecekan Spesimen Baru</p>
        <form id="specCreateForm" class="form-grid">
          <div class="field">
            <label>Permintaan Uji</label>
            <select id="specCreateRequest">
              <option value="">- Pilih -</option>
              ${requests.map(r => `<option value="${r.id}">${esc(r.job_number)} — ${esc(r.company)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Coupon Test</label>
            <select id="specCreateCoupon" disabled>
              <option value="">- Pilih Permintaan Uji dulu -</option>
            </select>
          </div>
          <div class="field">
            <label>Jenis Pengujian</label>
            <select id="specCreateTestName" disabled>
              <option value="">- Pilih Coupon Test dulu -</option>
            </select>
            <p class="muted" id="specCreateHint" style="margin:2px 0 0;"></p>
          </div>
          <div class="field" id="specCreateShapeWrap" style="display:none;">
            <label>Bentuk <span class="en">Auto-terisi dari jenis coupon, tetap bisa diubah manual</span></label>
            <select id="specCreateShape">
              <option value="flat">Flat</option>
              <option value="round">Round</option>
            </select>
          </div>
          <div class="field" id="specCreateQtyWrap" style="display:none;">
            <label>Qty diminta</label>
            <input type="text" id="specCreateQty" disabled>
          </div>
          <div class="field" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-primary">Buat</button>
          </div>
        </form>
        ${requests.length === 0 ? '<p class="muted" style="margin-top:8px;">Belum ada Permintaan Uji berstatus Final.</p>' : ''}
      </div>
    ` : '';

    if (!rows.length) {
      contentEl.innerHTML = creatorHtml + readyHtml + `
        <div class="card empty-state">
          <p class="card-title">Belum ada Pengecekan Spesimen</p>
          <p class="card-desc">Klik &ldquo;+ Buat Pengecekan Baru&rdquo; untuk mulai membuat sheet Tensile/Bending/Charpy Impact.</p>
        </div>`;
    } else {
      contentEl.innerHTML = creatorHtml + readyHtml + `
        <div class="card" style="padding:0;">
          <div style="padding:22px 24px 8px;">
            <p class="card-title">Daftar Pengecekan Spesimen</p>
            <p class="card-desc">${rows.length} sheet tersimpan</p>
          </div>
          <div id="specTableArea"></div>
        </div>`;

      renderSearchablePaginatedTable({
        key: 'specimen-inspections',
        containerEl: document.getElementById('specTableArea'),
        allRows: rows,
        searchFields: ['job_number', 'company'],
        searchPlaceholder: 'Cari No. Pekerjaan atau Perusahaan...',
        renderTableHtml: (pageRows) => `
          <table class="data-table">
            <thead><tr><th>No. Pekerjaan</th><th>Perusahaan</th><th>Coupon</th><th>Jenis Pengujian</th><th>Qty</th><th>Tanggal</th><th>Status</th><th></th></tr></thead>
            <tbody>${pageRows.map(r => `
              <tr>
                <td><strong>${esc(r.job_number)}</strong></td>
                <td>${esc(r.company)}</td>
                <td>${r.coupon_row_no ? 'Coupon #' + esc(r.coupon_row_no) : '-'}</td>
                <td>${esc(r.test_name || SPECIMEN_CATEGORY_LABELS[r.category] || r.category)}${r.shape ? ' - ' + esc(SPECIMEN_SHAPE_LABELS[r.shape] || r.shape) : ''}</td>
                <td>${esc(r.qty) || '-'}</td>
                <td>${esc(r.inspection_date) || '-'}</td>
                <td><span class="badge badge-${r.status === 'final' ? 'final' : 'draft'}">${r.status === 'final' ? 'Final' : 'Draft'}</span></td>
                <td>
                  <div class="row-icons">
                  ${iconBtn('open', 'Buka', `data-spec-edit="${r.id}"`)}
                  ${iconBtn('pdf', 'Export PDF', `data-spec-pdf="${r.id}"`)}
                  ${iconBtn('del', 'Hapus', `data-spec-del="${r.id}"`, { danger: true })}
                  </div>
                </td>
              </tr>`).join('')}</tbody>
          </table>`,
        bindRowEvents: (container) => {
          container.querySelectorAll('[data-spec-edit]').forEach(btn =>
            btn.addEventListener('click', () => openSpecimenForm(btn.dataset.specEdit)));
          container.querySelectorAll('[data-spec-pdf]').forEach(btn =>
            btn.addEventListener('click', () => window.open(`/specimen-inspections/${btn.dataset.specPdf}/print`, '_blank')));
          container.querySelectorAll('[data-spec-del]').forEach(btn =>
            btn.addEventListener('click', () => deleteSpecimenInspection(btn.dataset.specDel)));
        }
      });
    }

    contentEl.querySelectorAll('[data-ready-spec]').forEach(btn => btn.addEventListener('click', () => {
      state.specimenCreatorOpen = true;
      state.specimenCreatorPrefill = { requestId: btn.dataset.readySpec };
      render();
    }));
    contentEl.querySelectorAll('[data-machining-open]').forEach(btn =>
      btn.addEventListener('click', () => openWoTask(btn.dataset.machiningOpen, 'preparation')));

    if (state.specimenCreatorOpen) {
      const couponSelect = document.getElementById('specCreateCoupon');
      const testNameSelect = document.getElementById('specCreateTestName');
      const shapeWrap = document.getElementById('specCreateShapeWrap');
      const shapeSelect = document.getElementById('specCreateShape');
      const qtyWrap = document.getElementById('specCreateQtyWrap');
      const qtyInput = document.getElementById('specCreateQty');
      let availableTests = [];

      const hintEl = document.getElementById('specCreateHint');
      const resetTestNameSelect = (placeholder) => {
        availableTests = [];
        hintEl.textContent = '';
        testNameSelect.innerHTML = `<option value="">${placeholder}</option>`;
        testNameSelect.disabled = true;
        shapeWrap.style.display = 'none';
        qtyWrap.style.display = 'none';
      };

      const reqSelect = document.getElementById('specCreateRequest');

      const loadCoupons = async (testRequestId) => {
        resetTestNameSelect('- Pilih Coupon Test dulu -');
        if (!testRequestId) {
          couponSelect.innerHTML = '<option value="">- Pilih Permintaan Uji dulu -</option>';
          couponSelect.disabled = true;
          return;
        }
        couponSelect.disabled = true;
        couponSelect.innerHTML = '<option value="">Memuat...</option>';
        try {
          const data = await api(`/api/requests/${testRequestId}`);
          const couponRows = data.coupon_tests || [];
          couponSelect.innerHTML = couponRows.map(c => `<option value="${c.row_no}">${esc(couponRowLabel(c))}</option>`).join('')
            || '<option value="">Belum ada Coupon Test</option>';
          couponSelect.disabled = false;
          // coupon pertama langsung terpilih tanpa event "change": muat Jenis Pengujian-nya sekarang (dulu tetap
          // "Pilih Coupon Test dulu" sehingga sheet tidak bisa dibuat dari menu ini)
          if (couponSelect.value) await loadTests(testRequestId, couponSelect.value);
        } catch (err) {
          couponSelect.innerHTML = '<option value="">Gagal memuat Coupon Test</option>';
          toast(err.message, 'error');
        }
      };

      const loadTests = async (testRequestId, rowNo) => {
        resetTestNameSelect('Memuat...');
        if (!testRequestId || !rowNo) { resetTestNameSelect('- Pilih Coupon Test dulu -'); return; }
        try {
          const data = await api(`/api/requests/${testRequestId}/coupon-tests/${rowNo}/available-tests`);
          availableTests = data.available || [];
          if (!availableTests.length) {
            let reason = 'Semua Jenis Pengujian pada Coupon ini sudah dibuat sheetnya';
            if (data.missing_qty && data.missing_qty.length) reason = `Qty belum diisi di Permintaan Uji untuk: ${data.missing_qty.join(', ')}`;
            else if (!data.checked_count) reason = 'Coupon ini belum memilih Jenis Pengujian di Permintaan Uji';
            testNameSelect.innerHTML = `<option value="">${esc(reason)}</option>`;
            testNameSelect.disabled = true;
            return;
          }
          testNameSelect.innerHTML = '<option value="">- Pilih -</option>' +
            availableTests.map(t => `<option value="${esc(t.test_name)}">${esc(t.test_name)} (Qty: ${esc(t.qty)})</option>`).join('');
          testNameSelect.disabled = false;
          if (data.missing_qty && data.missing_qty.length) {
            hintEl.textContent = `Belum bisa dibuat karena Qty kosong di Permintaan Uji: ${data.missing_qty.join(', ')}`;
          }
        } catch (err) {
          testNameSelect.innerHTML = '<option value="">Gagal memuat Jenis Pengujian</option>';
          toast(err.message, 'error');
        }
      };

      const applyChosenTest = () => {
        const chosen = availableTests.find(t => t.test_name === testNameSelect.value);
        if (!chosen) { shapeWrap.style.display = 'none'; qtyWrap.style.display = 'none'; return; }
        qtyWrap.style.display = '';
        qtyInput.value = chosen.qty;
        if (SPECIMEN_NO_SHAPE.includes(chosen.category)) {
          shapeWrap.style.display = 'none';
        } else {
          shapeWrap.style.display = '';
          shapeSelect.value = chosen.suggested_shape || 'flat';
        }
      };

      reqSelect.addEventListener('change', (e) => loadCoupons(e.target.value));
      couponSelect.addEventListener('change', () => loadTests(reqSelect.value, couponSelect.value));
      testNameSelect.addEventListener('change', applyChosenTest);

      document.getElementById('specCreateForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const testRequestId = document.getElementById('specCreateRequest').value;
        if (!testRequestId) { toast('Pilih Permintaan Uji dulu', 'error'); return; }
        const couponRowNo = couponSelect.value;
        if (!couponRowNo) { toast('Pilih Coupon Test dulu', 'error'); return; }
        const testName = testNameSelect.value;
        if (!testName) { toast('Pilih Jenis Pengujian dulu', 'error'); return; }
        const chosen = availableTests.find(t => t.test_name === testName);
        const shape = chosen && !SPECIMEN_NO_SHAPE.includes(chosen.category) ? shapeSelect.value : null;
        try {
          const created = await api(`/api/requests/${testRequestId}/specimen-inspections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ test_name: testName, shape, coupon_row_no: Number(couponRowNo) })
          });
          toast('Pengecekan Spesimen dibuat', 'success');
          state.specimenCreatorOpen = false;
          openSpecimenForm(created.id);
        } catch (err) {
          toast(err.message, 'error');
        }
      });

      // Dari Dashboard / Tasks: isi Permintaan Uji (+ coupon + jenis pengujian bila ada) otomatis.
      const prefill = state.specimenCreatorPrefill;
      state.specimenCreatorPrefill = null;
      if (prefill && [...reqSelect.options].some(o => o.value === String(prefill.requestId))) {
        reqSelect.value = String(prefill.requestId);
        await loadCoupons(reqSelect.value);
        if (prefill.couponRowNo && [...couponSelect.options].some(o => o.value === String(prefill.couponRowNo))) {
          couponSelect.value = String(prefill.couponRowNo);
          await loadTests(reqSelect.value, couponSelect.value);
          if (prefill.testName && [...testNameSelect.options].some(o => o.value === prefill.testName)) {
            testNameSelect.value = prefill.testName;
            applyChosenTest();
          }
        }
      }
    }
  }

  // ---------- master data ----------

  const MASTER_TABS = [
    { key: 'welding-processes', label: 'Welding Process' },
    { key: 'welding-positions', label: 'Welding Position' },
    { key: 'ref-codes', label: 'Ref. Code' },
    { key: 'coupon-types', label: 'Coupon Type' },
    { key: 'test-methods', label: 'Metode Tes' },
    { key: 'wo-pics', label: 'PIC Work Order' },
    { key: 'customers', label: 'Customer' },
    { key: 'specimen-types', label: 'Tipe Spesimen' },
    { key: 'test-type-codes', label: 'Kode Jenis Pengujian' },
    { key: 'equipment', label: 'Equipment' },
    { key: 'hardness-patterns', label: 'Pola Hardness' },
    { key: 'macro-patterns', label: 'Pola Macro' },
    { key: 'acceptance-criteria', label: 'Acceptance Criteria' }
  ];

  async function loadWoPics() {
    try {
      const r = await api('/api/master/wo-pics');
      WO_PICS = r.items;
    } catch (e) {
      WO_PICS = [];
    }
  }

  // Tampilan Master Data: kartu kategori berikon + jumlah data, banner judul kategori yang aktif.
  const MASTER_META = {
    'welding-processes': { icon: 'flame', desc: 'Proses pengelasan (SMAW, GTAW, dst.) untuk dipilih di Coupon Test.' },
    'welding-positions': { icon: 'compass', desc: 'Posisi pengelasan (1G, 2G, 3G, dst.) untuk Coupon Test.' },
    'ref-codes': { icon: 'tag', desc: 'Kode standar/referensi pengujian (mis. AWS D1.1, ASME IX).' },
    'coupon-types': { icon: 'layers', desc: 'Jenis coupon / benda uji (Plate, Pipe, Round Bar, dst.).' },
    'test-methods': { icon: 'flask', desc: 'Metode dan standar uji yang bisa dipilih untuk tiap Jenis Pengujian.' },
    'wo-pics': { icon: 'user', desc: 'Nama PIC yang bisa dipilih pada tahap-tahap Work Order.' },
    'customers': { icon: 'building', desc: 'Data customer beserta ID-nya untuk Job No.' },
    'specimen-types': { icon: 'ruler', desc: 'Tipe spesimen dan nilai Code untuk auto-isi form Pengecekan Spesimen.' },
    'test-type-codes': { icon: 'hash', desc: 'Kode singkat tiap Jenis Pengujian untuk membentuk Marking Specimen.' },
    'equipment': { icon: 'gauge', desc: 'Alat uji beserta status dan masa kalibrasinya.' },
    'hardness-patterns': { icon: 'target', desc: 'Sketsa posisi titik dan susunan titik uji Hardness (line, zona, jumlah titik) per client.' },
    'macro-patterns': { icon: 'ruler', desc: 'Tabel ukur (mis. Weld Size A1 A2 A3, Weld Penetration) dan sketsa report Macro per client.' },
    'acceptance-criteria': { icon: 'check', desc: 'Kalimat Acceptance Criteria per standar pengujian untuk report Fillet Weld Break / Peel.' }
  };
  const MASTER_ICONS = {
    flame: '<path d="M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2 1 2 2 2-.5-3 .5-5 1-8z"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17.5 9 5 9-5" opacity=".55"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6.2L4.6 18.4A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.7-3.1L14 9.2V3"/><path d="M7.5 15h9"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
    ruler: '<path d="m3 17 14-14 4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
    hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
    gauge: '<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="m12 13 4-5"/><circle cx="12" cy="13" r="1.3"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
    check: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 9 2 2 4-4"/><path d="M8 15h8"/>'
  };
  function masterIcon(key, size = 22) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MASTER_ICONS[(MASTER_META[key] || {}).icon] || ''}</svg>`;
  }

  // Jumlah data tiap master, dimuat sekali di latar belakang (gagal = kartu tampil tanpa angka).
  async function loadMasterCounts() {
    const simple = ['welding-processes', 'welding-positions', 'ref-codes', 'coupon-types', 'test-methods', 'wo-pics'];
    const jobs = [
      ...simple.map(k => api(`/api/master/${k}`).then(r => [k, (r.items || []).length])),
      api('/api/customers').then(r => ['customers', (r.customers || []).length]),
      api('/api/specimen-types').then(r => ['specimen-types', (r.types || []).length]),
      api('/api/test-type-codes').then(r => ['test-type-codes', (r.codes || []).length]),
      api('/api/equipment').then(r => ['equipment', (r.items || []).length]),
      api('/api/hardness-patterns').then(r => ['hardness-patterns', (r.items || []).length]),
      api('/api/macro-patterns').then(r => ['macro-patterns', (r.items || []).length]),
      api('/api/acceptance-criteria').then(r => ['acceptance-criteria', (r.items || []).length])
    ];
    const done = await Promise.allSettled(jobs);
    done.forEach(d => { if (d.status === 'fulfilled') state.masterCounts[d.value[0]] = d.value[1]; });
  }
  function paintMasterCounts() {
    document.querySelectorAll('[data-master-count]').forEach(el => {
      const n = state.masterCounts[el.dataset.masterCount];
      el.textContent = n === undefined ? '' : n;
      el.classList.toggle('is-empty', n === undefined);
    });
  }

  async function renderMasterData() {
    pageTitle.textContent = 'Master Data';
    pageSubtitle.textContent = 'Kelola daftar master yang dipakai sebagai pilihan di form';
    topbarActions.innerHTML = '';

    const activeTab = state.masterTab || MASTER_TABS[0].key;
    state.masterTab = activeTab;

    state.masterCounts = state.masterCounts || {};
    const activeMeta = MASTER_TABS.find(t => t.key === activeTab);
    const tilesHtml = MASTER_TABS.map(t => `
      <button type="button" class="mk-tile ${t.key === activeTab ? 'is-active' : ''}" data-master-tab="${t.key}" aria-pressed="${t.key === activeTab}">
        <span class="mk-tile-ico">${masterIcon(t.key)}</span>
        <span class="mk-tile-label">${esc(t.label)}</span>
        <span class="mk-tile-count" data-master-count="${t.key}"></span>
      </button>`).join('');

    contentEl.innerHTML = `
      <div class="mk-tiles">${tilesHtml}</div>
      <div class="mk-hero">
        <span class="mk-hero-ico">${masterIcon(activeTab, 30)}</span>
        <div class="mk-hero-text">
          <h2>${esc(activeMeta.label)}</h2>
          <p>${esc((MASTER_META[activeTab] || {}).desc || '')}</p>
        </div>
        <div class="mk-hero-count"><b data-master-count="${activeTab}"></b><span>data tersimpan</span></div>
      </div>
      <div id="masterTabContent">${skeletonHtml('table')}</div>
    `;
    paintMasterCounts();
    loadMasterCounts().then(paintMasterCounts);

    contentEl.querySelectorAll('[data-master-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.masterTab = btn.dataset.masterTab;
        renderMasterData();
      });
    });

    if (activeTab === 'customers') {
      await renderCustomerMaster();
    } else if (activeTab === 'specimen-types') {
      await renderSpecimenTypeMaster();
    } else if (activeTab === 'test-type-codes') {
      await renderTestTypeCodeMaster();
    } else if (activeTab === 'equipment') {
      await renderEquipmentMaster();
    } else if (activeTab === 'hardness-patterns') {
      await renderHardnessPatternMaster();
    } else if (activeTab === 'macro-patterns') {
      await renderMacroPatternMaster();
    } else if (activeTab === 'acceptance-criteria') {
      await renderAcceptanceCriteriaMaster();
    } else {
      await renderSimpleMaster(activeTab, MASTER_TABS.find(t => t.key === activeTab).label);
    }
  }

  async function renderSimpleMaster(key, label) {
    let items = [];
    try {
      items = (await api(`/api/master/${key}`)).items;
    } catch (e) {
      items = [];
    }

    const wrap = document.getElementById('masterTabContent');

    wrap.innerHTML = `
      <form id="masterAddForm" class="mk-add">
        <span class="mk-add-ico" aria-hidden="true">+</span>
        <input type="text" id="masterNameInput" placeholder="Tambah ${esc(label)} baru, lalu tekan Enter..." autocomplete="off" aria-label="Nama ${esc(label)} baru">
        <button type="submit" class="btn btn-primary">Tambah</button>
      </form>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar ${esc(label)}</p>
          <p class="card-desc">${items.length} data tersimpan</p>
        </div>
        <div id="masterListArea"></div>
      </div>
    `;

    renderSearchablePaginatedTable({
      key: `master-${key}`,
      containerEl: document.getElementById('masterListArea'),
      allRows: items,
      searchFields: ['name'],
      searchPlaceholder: `Cari ${label}...`,
      emptyHtml: `<p class="muted" style="padding:0 24px 16px;">Belum ada data. Tambahkan lewat form di atas.</p>`,
      renderTableHtml: (pageRows) => `
        <table class="data-table master-table">
          <thead><tr><th class="mt-no">#</th><th>Nama</th><th class="mt-act"></th></tr></thead>
          <tbody>${pageRows.map((it, i) => `
            <tr>
              <td class="mt-no">${(((state.tableUI[`master-${key}`] || {}).page || 1) - 1) * 10 + i + 1}</td>
              <td><span class="mt-name">${esc(it.name)}</span></td>
              <td class="mt-act"><div class="row-icons">${iconBtn('del', 'Hapus', `data-master-del="${it.id}"`, { danger: true })}</div></td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-master-del]').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!confirm('Hapus data ini dari master?')) return;
            try {
              await api(`/api/master/${key}/${btn.dataset.masterDel}`, { method: 'DELETE' });
              toast('Data dihapus', 'success');
              renderMasterData();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      }
    });

    document.getElementById('masterAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('masterNameInput');
      const name = input.value.trim();
      if (!name) return;
      try {
        await api(`/api/master/${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name })
        });
        toast('Data ditambahkan', 'success');
        renderMasterData();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function renderCustomerMaster() {
    await loadCustomers();
    const wrap = document.getElementById('masterTabContent');

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title" id="custFormTitle">Tambah Customer</p>
        <form id="custAddForm" class="form-grid">
          <input type="hidden" id="custEditId" value="">
          <div class="field">
            <label>Nama Perusahaan <span class="en">Company</span></label>
            <input type="text" id="custCompanyInput" placeholder="Nama perusahaan (tampil di pilihan Permintaan Uji)" autocomplete="off">
          </div>
          <div class="field">
            <label>ID Perusahaan</label>
            <input type="text" id="custIdInput" placeholder="ID Perusahaan" autocomplete="off">
          </div>
          <div class="field">
            <label>Atas Nama Perusahaan</label>
            <input type="text" id="custOwnerInput" placeholder="Atas Nama Perusahaan" autocomplete="off">
          </div>
          <div class="field">
            <label>No. Telepon <span class="en">Phone</span></label>
            <input type="text" id="custPhoneInput" autocomplete="off">
          </div>
          <div class="field full">
            <label>Alamat <span class="en">Address</span></label>
            <textarea id="custAddressInput"></textarea>
          </div>
          <div class="field" style="justify-content: flex-end; flex-direction: row; gap: 8px;">
            <button type="submit" class="btn btn-primary" id="custSubmitBtn">+ Tambah</button>
            <button type="button" class="btn" id="custCancelEdit" style="display:none;">Batal ubah</button>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Customer</p>
          <p class="card-desc">${CUSTOMERS.length} data tersimpan</p>
        </div>
        <div id="custTableArea"></div>
      </div>
    `;

    renderSearchablePaginatedTable({
      key: 'customers',
      containerEl: document.getElementById('custTableArea'),
      allRows: CUSTOMERS,
      searchFields: ['customer_id', 'on_behalf_owner', 'company', 'address'],
      searchPlaceholder: 'Cari ID atau nama perusahaan...',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Nama Perusahaan</th><th>ID Perusahaan</th><th>Atas Nama Perusahaan</th><th>Alamat / Telepon</th><th></th></tr></thead>
          <tbody>${pageRows.map(c => `
            <tr>
              <td>${c.company ? esc(c.company) : '<span class="muted">belum diisi</span>'}</td>
              <td>${esc(c.customer_id)}</td>
              <td>${esc(c.on_behalf_owner)}</td>
              <td>${esc(c.address) || '-'}${c.phone ? '<br><span class="muted">' + esc(c.phone) + '</span>' : ''}</td>
              <td style="white-space:nowrap;"><button class="btn btn-sm" data-cust-edit="${c.id}">Ubah</button> <button class="btn btn-sm btn-danger" data-cust-del="${c.id}">Hapus</button></td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-cust-edit]').forEach(btn => {
          btn.addEventListener('click', () => {
            const c = CUSTOMERS.find(x => String(x.id) === btn.dataset.custEdit);
            if (!c) return;
            document.getElementById('custEditId').value = c.id;
            document.getElementById('custCompanyInput').value = c.company || '';
            document.getElementById('custIdInput').value = c.customer_id || '';
            document.getElementById('custOwnerInput').value = c.on_behalf_owner || '';
            document.getElementById('custPhoneInput').value = c.phone || '';
            document.getElementById('custAddressInput').value = c.address || '';
            document.getElementById('custFormTitle').textContent = 'Ubah Customer';
            document.getElementById('custSubmitBtn').textContent = 'Simpan perubahan';
            document.getElementById('custCancelEdit').style.display = '';
            document.getElementById('custAddForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        });
        container.querySelectorAll('[data-cust-del]').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!confirm('Hapus customer ini dari master?')) return;
            try {
              await api(`/api/customers/${btn.dataset.custDel}`, { method: 'DELETE' });
              toast('Customer dihapus', 'success');
              renderMasterData();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      }
    });

    document.getElementById('custCancelEdit').addEventListener('click', () => renderMasterData());
    document.getElementById('custAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const customerId = document.getElementById('custIdInput').value.trim();
      const owner = document.getElementById('custOwnerInput').value.trim();
      if (!customerId || !owner) { toast('ID Perusahaan dan Atas Nama Perusahaan wajib diisi', 'error'); return; }
      const editId = document.getElementById('custEditId').value;
      const body = {
        customer_id: customerId, on_behalf_owner: owner,
        company: document.getElementById('custCompanyInput').value.trim(),
        phone: document.getElementById('custPhoneInput').value.trim(),
        address: document.getElementById('custAddressInput').value.trim()
      };
      try {
        await api(editId ? `/api/customers/${editId}` : '/api/customers', {
          method: editId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        toast(editId ? 'Customer diperbarui' : 'Customer ditambahkan', 'success');
        renderMasterData();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function specimenCodeFields(category, shape) {
    if (category === 'tensile') {
      const base = [{ key: 'gauge_length_code', label: 'Gauge Length' }];
      base.push(shape === 'round' ? { key: 'diameter_code', label: 'Diameter' } : { key: 'width_code', label: 'Width' });
      if (shape !== 'round') base.push({ key: 'thickness_code', label: 'Thickness' });
      base.push(
        { key: 'radius_code', label: 'Radius' },
        { key: 'reduce_section_code', label: 'Reduce Section Length' },
        { key: 'total_length_code', label: 'Total Length' }
      );
      return base;
    }
    if (category === 'bending') {
      if (shape === 'round') return [{ key: 'diameter_code', label: 'Diameter' }, { key: 'length_code', label: 'Length' }];
      return [
        { key: 'width_code', label: 'Width' }, { key: 'thickness_code', label: 'Thickness' },
        { key: 'radius_code', label: 'Radius' }, { key: 'length_code', label: 'Length' }
      ];
    }
    if (category === 'nickbreak') {
      return [
        { key: 'width_code', label: 'Width' }, { key: 'thickness_code', label: 'Thickness' },
        { key: 'notch_depth_code', label: 'Notch Depth' }, { key: 'length_code', label: 'Length' }
      ];
    }
    if (category === 'hic') {
      return [{ key: 'width_code', label: 'Width' }, { key: 'thickness_code', label: 'Thickness' }, { key: 'length_code', label: 'Length' }];
    }
    return [
      { key: 'length_code', label: 'Length' }, { key: 'width_code', label: 'Width' }, { key: 'thickness_code', label: 'Thickness' }
    ];
  }

  async function renderSpecimenTypeMaster() {
    const wrap = document.getElementById('masterTabContent');
    state.specimenTypeCategory = state.specimenTypeCategory || 'tensile';
    state.specimenTypeShape = state.specimenTypeShape || 'flat';
    const category = state.specimenTypeCategory;
    const noShape = SPECIMEN_NO_SHAPE.includes(category);
    const shape = noShape ? '' : state.specimenTypeShape;
    const fields = specimenCodeFields(category, shape);

    let types = [];
    try {
      types = (await api(`/api/specimen-types?category=${category}&shape=${shape}`)).types;
    } catch (e) {
      types = [];
    }

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">Pilih Kategori</p>
        <div class="form-grid">
          <div class="field">
            <label>Kategori</label>
            <select id="stypeCategory">
              <option value="tensile" ${category === 'tensile' ? 'selected' : ''}>Tensile</option>
              <option value="bending" ${category === 'bending' ? 'selected' : ''}>Bending</option>
              <option value="charpy" ${category === 'charpy' ? 'selected' : ''}>Charpy Impact</option>
              <option value="nickbreak" ${category === 'nickbreak' ? 'selected' : ''}>Nick Break</option>
              <option value="hic" ${category === 'hic' ? 'selected' : ''}>HIC / SSCC / SCC</option>
            </select>
          </div>
          <div class="field" id="stypeShapeWrap" style="${noShape ? 'display:none;' : ''}">
            <label>Bentuk</label>
            <select id="stypeShape">
              <option value="flat" ${shape === 'flat' ? 'selected' : ''}>Flat</option>
              <option value="round" ${shape === 'round' ? 'selected' : ''}>Round</option>
            </select>
          </div>
        </div>
      </div>

      <div class="card">
        <p class="section-title">Tambah Tipe Spesimen</p>
        <form id="stypeAddForm" class="form-grid">
          <div class="field">
            <label>Nama Tipe</label>
            <input type="text" id="stypeNameInput" placeholder="Nama Tipe Spesimen">
          </div>
          ${fields.map(f => `
            <div class="field">
              <label>${esc(f.label)} <span class="en">Code</span></label>
              <input type="text" data-stype-field="${f.key}" placeholder="${esc(f.label)} Code">
            </div>`).join('')}
          <div class="field" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-primary">+ Tambah</button>
          </div>
        </form>
      </div>

      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Tipe Spesimen &mdash; ${esc(SPECIMEN_CATEGORY_LABELS[category])}${shape ? ' - ' + esc(SPECIMEN_SHAPE_LABELS[shape]) : ''}</p>
          <p class="card-desc">${types.length} tipe tersimpan &mdash; dipakai untuk auto-isi kolom Code di form Pengecekan Spesimen</p>
        </div>
        <div id="stypeTableArea"></div>
      </div>
    `;

    renderSearchablePaginatedTable({
      key: `specimen-types-${category}-${shape}`,
      containerEl: document.getElementById('stypeTableArea'),
      allRows: types,
      searchFields: ['name'],
      searchPlaceholder: 'Cari Tipe Spesimen...',
      emptyHtml: `<p class="muted" style="padding:0 24px 16px;">Belum ada tipe untuk kombinasi ini. Tambahkan lewat form di atas.</p>`,
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Nama Tipe</th>${fields.map(f => `<th>${esc(f.label)}</th>`).join('')}<th></th></tr></thead>
          <tbody>${pageRows.map(t => `
            <tr>
              <td>${esc(t.name)}</td>
              ${fields.map(f => `<td>${esc((t.code_values || {})[f.key] || '-')}</td>`).join('')}
              <td><button class="btn btn-sm btn-danger" data-stype-del="${t.id}">Hapus</button></td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-stype-del]').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!confirm('Hapus tipe spesimen ini?')) return;
            try {
              await api(`/api/specimen-types/${btn.dataset.stypeDel}`, { method: 'DELETE' });
              toast('Tipe spesimen dihapus', 'success');
              renderSpecimenTypeMaster();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      }
    });

    document.getElementById('stypeCategory').addEventListener('change', (e) => {
      state.specimenTypeCategory = e.target.value;
      renderSpecimenTypeMaster();
    });
    const shapeSelectEl = document.getElementById('stypeShape');
    if (shapeSelectEl) {
      shapeSelectEl.addEventListener('change', (e) => {
        state.specimenTypeShape = e.target.value;
        renderSpecimenTypeMaster();
      });
    }

    document.getElementById('stypeAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('stypeNameInput').value.trim();
      if (!name) { toast('Nama tipe tidak boleh kosong', 'error'); return; }
      const codeValues = {};
      document.querySelectorAll('[data-stype-field]').forEach(input => {
        codeValues[input.dataset.stypeField] = input.value;
      });
      try {
        await api('/api/specimen-types', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category, shape, name, code_values: codeValues })
        });
        toast('Tipe spesimen ditambahkan', 'success');
        renderSpecimenTypeMaster();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function renderTestTypeCodeMaster() {
    let codes = [];
    try {
      codes = (await api('/api/test-type-codes')).codes;
    } catch (e) {
      codes = [];
    }

    const wrap = document.getElementById('masterTabContent');

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">Tambah Jenis Pengujian</p>
        <form id="ttcAddForm" class="form-grid" style="grid-template-columns: 2fr 1fr auto;">
          <div class="field">
            <label>Jenis Pengujian</label>
            <input type="text" id="ttcNameInput" placeholder="Nama Jenis Pengujian">
          </div>
          <div class="field">
            <label>Kode</label>
            <input type="text" id="ttcCodeInput" placeholder="Kode">
          </div>
          <div class="field" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-primary">+ Tambah</button>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Kode Jenis Pengujian</p>
          <p class="card-desc">${codes.length} data tersimpan &mdash; dipakai untuk auto-isi Marking Specimen di Pengecekan Spesimen</p>
        </div>
        <div id="ttcTableArea"></div>
      </div>
    `;

    renderSearchablePaginatedTable({
      key: 'test-type-codes',
      containerEl: document.getElementById('ttcTableArea'),
      allRows: codes,
      searchFields: ['test_name', 'code'],
      searchPlaceholder: 'Cari Jenis Pengujian atau Kode...',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Jenis Pengujian</th><th>Kode</th><th></th></tr></thead>
          <tbody>${pageRows.map(c => `
            <tr>
              <td>${esc(c.test_name)}</td>
              <td><input type="text" data-ttc-name="${esc(c.test_name)}" value="${esc(c.code)}" style="width:80px;"></td>
              <td><button class="btn btn-sm btn-danger" data-ttc-del="${c.id}">Hapus</button></td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-ttc-name]').forEach(input => {
          input.addEventListener('change', async () => {
            try {
              await api('/api/test-type-codes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ test_name: input.dataset.ttcName, code: input.value.trim() })
              });
              toast('Kode diperbarui', 'success');
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
        container.querySelectorAll('[data-ttc-del]').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!confirm('Hapus kode ini?')) return;
            try {
              await api(`/api/test-type-codes/${btn.dataset.ttcDel}`, { method: 'DELETE' });
              toast('Kode dihapus', 'success');
              renderTestTypeCodeMaster();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        });
      }
    });

    document.getElementById('ttcAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const testName = document.getElementById('ttcNameInput').value.trim();
      const code = document.getElementById('ttcCodeInput').value.trim();
      if (!testName || !code) { toast('Jenis Pengujian dan Kode tidak boleh kosong', 'error'); return; }
      try {
        await api('/api/test-type-codes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ test_name: testName, code })
        });
        toast('Kode ditambahkan', 'success');
        renderTestTypeCodeMaster();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function loadMacroPatterns() {
    try {
      MACRO_PATTERNS = (await api('/api/macro-patterns')).items;
    } catch (e) {
      MACRO_PATTERNS = [];
    }
  }

  async function loadHardnessPatterns() {
    try {
      HARDNESS_PATTERNS = (await api('/api/hardness-patterns')).items;
    } catch (e) {
      HARDNESS_PATTERNS = [];
    }
  }

  // Ringkasan susunan titik, mis. "2 line × 9 titik — Base Metal 3 · HAZ 3 · Weld Metal 3"
  function hardLayoutText(p) {
    const total = (p.zones || []).reduce((n, z) => n + Number(z.points || 0), 0);
    return `${(p.lines || []).length} line × ${total} titik — ${(p.zones || []).map(z => (z.name ? z.name + ' ' : '') + z.points).join(' · ')}`;
  }

  const HP_KINDS = [['weld', 'Weld (DE.1/TR/11 HARD)'], ['material', 'Material (DE.1/TR/12 HARD)']];
  const HP_MAX_LINES = 3, HP_MAX_POINTS = 30;

  async function renderHardnessPatternMaster() {
    const wrap = document.getElementById('masterTabContent');
    await loadHardnessPatterns();
    const items = HARDNESS_PATTERNS;
    let ed = state.hpEdit;
    if (!ed) ed = state.hpEdit = { id: null, name: '', kind: 'weld', customer: '', notes: '', lines: ['Line 1', 'Line 2'], zones: [{ name: 'Base Metal', points: 3 }, { name: 'HAZ', points: 3 }, { name: 'Weld Metal', points: 3 }], sketch: '', sketchChanged: false };
    const total = ed.zones.reduce((n, z) => n + (Number(z.points) || 0), 0);
    const companies = [...new Set(CUSTOMERS.map(customerCompany).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));

    // pratinjau kotak isian di Lembar Hasil Uji
    let no = 0;
    const preview = ed.lines.map(label => { no = 0; return `<div class="hp-prev-line"><span class="hp-prev-label">${esc(label)}</span>${ed.zones.map(z => `<span class="hp-prev-zone"><small>${esc(z.name) || '&nbsp;'}</small><span>${Array.from({ length: Number(z.points) || 0 }, () => `<i>${++no}</i>`).join('')}</span></span>`).join('')}</div>`; }).join('');

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">${ed.id ? `Edit Pola — ${esc(ed.name)}` : 'Tambah Pola Hardness'}</p>
        <form id="hpForm">
          <div class="form-grid">
            <div class="field"><label>Nama Pola</label><input type="text" name="name" value="${esc(ed.name)}" placeholder="mis. Butt Weld 3 line — Pertamina" autocomplete="off"></div>
            <div class="field"><label>Jenis Form</label><select name="kind">${HP_KINDS.map(([v, l]) => `<option value="${v}" ${ed.kind === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
            <div class="field"><label>Customer <span class="en">opsional</span></label><input type="text" name="customer" value="${esc(ed.customer)}" list="hpCustomerList" autocomplete="off" placeholder="Kosongkan bila berlaku umum"></div>
            <div class="field"><label>Catatan</label><input type="text" name="notes" value="${esc(ed.notes)}" autocomplete="off"></div>
          </div>

          <p class="subcard-title" style="margin-top:16px;">Line <span class="en">maks. ${HP_MAX_LINES}; label tercetak di kolom kiri tabel hasil (mis. Line 1, Cap, Root)</span></p>
          <div class="hp-lines">${ed.lines.map((l, i) => `
            <div class="hp-line"><input type="text" data-hp-line="${i}" value="${esc(l)}" aria-label="Label line ${i + 1}">${ed.lines.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-hp-line-del="${i}" aria-label="Hapus line">&times;</button>` : ''}</div>`).join('')}
            ${ed.lines.length < HP_MAX_LINES ? '<button type="button" class="btn btn-sm" id="hpLineAdd">+ Tambah line</button>' : ''}
          </div>

          <p class="subcard-title" style="margin-top:16px;">Zona &amp; Jumlah Titik per Line <span class="en">urut dari kiri; total maks. ${HP_MAX_POINTS} titik</span></p>
          <table class="data-table hp-zones">
            <thead><tr><th>Nama Zona</th><th style="width:130px;">Jumlah Titik</th><th style="width:60px;"></th></tr></thead>
            <tbody>${ed.zones.map((z, i) => `
              <tr>
                <td><input type="text" data-hp-zone="${i}" data-f="name" value="${esc(z.name)}" placeholder="mis. Base Metal / HAZ / Weld Metal" list="hpZoneList"></td>
                <td><input type="number" min="1" max="${HP_MAX_POINTS}" data-hp-zone="${i}" data-f="points" value="${esc(z.points)}"></td>
                <td>${ed.zones.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-hp-zone-del="${i}" aria-label="Hapus zona">&times;</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table>
          <div class="hp-zone-foot"><button type="button" class="btn btn-sm" id="hpZoneAdd">+ Tambah zona</button>
            <span class="${total > HP_MAX_POINTS ? 'hp-over' : 'muted'}">Total: <b>${total}</b> titik per line${total > HP_MAX_POINTS ? ` — melebihi ${HP_MAX_POINTS}` : ''}</span></div>

          <p class="subcard-title" style="margin-top:16px;">Pratinjau Isian <span class="en">kotak HV yang tampil di Lembar Hasil Uji</span></p>
          <div class="hp-prev">${preview}</div>

          <p class="subcard-title" style="margin-top:16px;">Sketsa Posisi Titik <span class="en">dicetak di halaman Sketch Hardness; kosong = sketsa bawaan form (Weld)</span></p>
          <input type="file" id="hpSketchFile" accept="image/png,image/jpeg,image/webp">
          ${ed.sketch ? `<div class="hp-sketch"><img src="${ed.sketch}" alt="Sketsa pola"><button type="button" class="btn btn-sm btn-danger" id="hpSketchDel">Hapus sketsa</button></div>` : '<p class="muted" style="margin:6px 0 0;">Belum ada sketsa.</p>'}

          <div class="form-actions">
            <div>${ed.id ? '<button type="button" class="btn" id="hpCancel">Batal Edit</button>' : ''}</div>
            <div class="right"><button type="submit" class="btn btn-primary">${ed.id ? 'Simpan Perubahan' : '+ Tambah Pola'}</button></div>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Pola Hardness</p>
          <p class="card-desc">${items.length} pola tersimpan &mdash; dipilih di Lembar Hasil Uji Hardness; isi pola disalin ke Lembar, jadi laporan lama tidak berubah bila pola diedit</p>
        </div>
        <div id="hpTableArea"></div>
      </div>
      <datalist id="hpCustomerList">${companies.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="hpZoneList"><option value="Base Metal"><option value="HAZ"><option value="Weld Metal"><option value="Fusion Line"></datalist>
    `;

    renderSearchablePaginatedTable({
      key: 'hardness-patterns',
      containerEl: document.getElementById('hpTableArea'),
      allRows: items,
      searchFields: ['name', 'customer', 'notes'],
      searchPlaceholder: 'Cari nama pola atau customer...',
      emptyHtml: '<p class="muted" style="padding:0 24px 16px;">Belum ada Pola Hardness. Tambahkan lewat form di atas.</p>',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Nama Pola</th><th>Jenis</th><th>Customer</th><th>Susunan Titik</th><th>Sketsa</th><th></th></tr></thead>
          <tbody>${pageRows.map(p => `
            <tr>
              <td><strong>${esc(p.name)}</strong>${p.notes ? `<br><span class="muted">${esc(p.notes)}</span>` : ''}</td>
              <td>${p.kind === 'material' ? 'Material' : 'Weld'}</td>
              <td>${esc(p.customer) || '<span class="muted">Umum</span>'}</td>
              <td>${esc(hardLayoutText(p))}<br><span class="muted">${p.lines.map(esc).join(', ')}</span></td>
              <td>${p.has_sketch ? 'Ada' : '<span class="muted">Bawaan form</span>'}</td>
              <td style="white-space:nowrap;">
                <button class="btn btn-sm" data-hp-edit="${p.id}">Edit</button>
                <button class="btn btn-sm btn-danger" data-hp-del="${p.id}">Hapus</button>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-hp-edit]').forEach(btn => btn.addEventListener('click', async () => {
          try {
            const p = await api(`/api/hardness-patterns/${btn.dataset.hpEdit}`);
            state.hpEdit = { id: p.id, name: p.name, kind: p.kind, customer: p.customer || '', notes: p.notes || '', lines: p.lines, zones: p.zones, sketch: p.sketch || '', sketchChanged: false };
            renderHardnessPatternMaster();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch (err) { toast(err.message, 'error'); }
        }));
        container.querySelectorAll('[data-hp-del]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('Hapus Pola Hardness ini? Lembar yang sudah memakai pola ini tidak berubah.')) return;
          try {
            await api(`/api/hardness-patterns/${btn.dataset.hpDel}`, { method: 'DELETE' });
            toast('Pola dihapus', 'success');
            if (state.hpEdit && state.hpEdit.id === Number(btn.dataset.hpDel)) state.hpEdit = null;
            renderHardnessPatternMaster();
          } catch (err) { toast(err.message, 'error'); }
        }));
      }
    });

    const form = document.getElementById('hpForm');
    // isian teks disimpan ke state tanpa render ulang; perubahan struktur (tambah/hapus, jumlah titik) render ulang
    const syncHead = () => { ['name', 'kind', 'customer', 'notes'].forEach(k => { ed[k] = form.elements[k].value; }); };
    form.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.hpLine !== undefined) ed.lines[Number(t.dataset.hpLine)] = t.value;
      else if (t.dataset.hpZone !== undefined && t.dataset.f === 'name') ed.zones[Number(t.dataset.hpZone)].name = t.value;
      else syncHead();
    });
    form.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.hpZone !== undefined && t.dataset.f === 'points') {
        ed.zones[Number(t.dataset.hpZone)].points = Math.max(1, Math.min(HP_MAX_POINTS, Math.floor(Number(t.value)) || 1));
        renderHardnessPatternMaster();
      } else if (t.dataset.hpLine !== undefined) renderHardnessPatternMaster();
    });
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', () => { syncHead(); fn(); renderHardnessPatternMaster(); }); };
    on('hpLineAdd', () => ed.lines.push('Line ' + (ed.lines.length + 1)));
    on('hpZoneAdd', () => ed.zones.push({ name: '', points: 1 }));
    on('hpSketchDel', () => { ed.sketch = ''; ed.sketchChanged = true; });
    on('hpCancel', () => { state.hpEdit = null; });
    form.querySelectorAll('[data-hp-line-del]').forEach(b => b.addEventListener('click', () => { syncHead(); ed.lines.splice(Number(b.dataset.hpLineDel), 1); renderHardnessPatternMaster(); }));
    form.querySelectorAll('[data-hp-zone-del]').forEach(b => b.addEventListener('click', () => { syncHead(); ed.zones.splice(Number(b.dataset.hpZoneDel), 1); renderHardnessPatternMaster(); }));
    document.getElementById('hpSketchFile').addEventListener('change', async e => {
      if (!e.target.files[0]) return;
      try {
        syncHead();
        ed.sketch = await readSketchFile(e.target.files[0]);
        ed.sketchChanged = true;
        renderHardnessPatternMaster();
      } catch (err) { toast(err.message, 'error'); }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      syncHead();
      if (!ed.name.trim()) { toast('Nama pola wajib diisi', 'error'); return; }
      if (total > HP_MAX_POINTS) { toast(`Total titik per line maksimal ${HP_MAX_POINTS}`, 'error'); return; }
      const payload = { name: ed.name, kind: ed.kind, customer: ed.customer, notes: ed.notes, lines: ed.lines, zones: ed.zones };
      if (!ed.id || ed.sketchChanged) payload.sketch = ed.sketch;
      try {
        await api(ed.id ? `/api/hardness-patterns/${ed.id}` : '/api/hardness-patterns', {
          method: ed.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        toast(ed.id ? 'Pola diperbarui' : 'Pola ditambahkan', 'success');
        state.hpEdit = null;
        renderHardnessPatternMaster();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  // Master Data > Pola Macro: baris ukur (label + nama titik) & sketsa report Macro. Dipilih di Lembar Macro; isi pola
  // disalin ke Lembar, jadi laporan lama tidak berubah bila pola diedit.
  async function renderMacroPatternMaster() {
    const wrap = document.getElementById('masterTabContent');
    await loadMacroPatterns();
    const items = MACRO_PATTERNS;
    let ed = state.mpEdit;
    if (!ed) ed = state.mpEdit = { id: null, name: '', customer: '', notes: '', groups: [{ label: 'Weld Size (mm)', points: ['A1', 'A2', 'A3'] }], sketch: '', sketchChanged: false };
    const companies = [...new Set(CUSTOMERS.map(customerCompany).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
    const sub = t => esc(t).replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>');
    const layoutText = x => (x.groups || []).map(g => (g.label || '-') + (g.points.length ? ' (' + g.points.join(' ') + ')' : '')).join(' · ');
    // pratinjau tabel ukur seperti tercetak
    const preview = `<table style="border-collapse:collapse;font-size:12px;">${ed.groups.map(g => {
      const lab = `<td rowspan="${g.points.length ? 2 : 1}" style="border:1px solid #333;padding:3px 8px;">${esc(g.label)}</td><td rowspan="${g.points.length ? 2 : 1}" style="padding:0 4px;">:</td>`;
      if (!g.points.length) return `<tr>${lab}<td style="border:1px solid #333;padding:3px 14px;color:#888;">nilai</td></tr>`;
      return `<tr>${lab}${g.points.map(n => `<td style="border:1px solid #333;border-bottom:0;padding:2px 10px;font-weight:700;text-align:center;">${sub(n)}</td>`).join('')}</tr><tr>${g.points.map(() => '<td style="border:1px solid #333;border-top:0;padding:2px 10px;color:#888;text-align:center;">0.00</td>').join('')}</tr>`;
    }).join('<tr style="height:4px"></tr>')}</table>`;

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">${ed.id ? `Edit Pola — ${esc(ed.name)}` : 'Tambah Pola Macro'}</p>
        <form id="mpForm">
          <div class="form-grid">
            <div class="field"><label>Nama Pola</label><input type="text" name="name" value="${esc(ed.name)}" placeholder="mis. Fillet ganda — PT Contoh" autocomplete="off"></div>
            <div class="field"><label>Customer <span class="en">opsional</span></label><input type="text" name="customer" value="${esc(ed.customer)}" list="mpCustomerList" autocomplete="off" placeholder="Kosongkan bila berlaku umum"></div>
            <div class="field full"><label>Catatan</label><input type="text" name="notes" value="${esc(ed.notes)}" autocomplete="off"></div>
          </div>

          <p class="subcard-title" style="margin-top:16px;">Baris Ukur <span class="en">maks. 10 baris; nama titik dipisah koma (maks. 8), P_A1 = P subskrip A1; tanpa titik = satu nilai (mis. Fusion : Good)</span></p>
          <table class="data-table">
            <thead><tr><th>Label Baris</th><th>Nama Titik Ukur</th><th style="width:60px;"></th></tr></thead>
            <tbody>${ed.groups.map((g, i) => `
              <tr>
                <td><input type="text" data-mp-label="${i}" value="${esc(g.label)}" placeholder="mis. Weld Size (mm)" list="mpLabelList"></td>
                <td><input type="text" data-mp-points="${i}" value="${esc(g.points.join(', '))}" placeholder="mis. A1, A2, A3"></td>
                <td>${ed.groups.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-mp-del="${i}" aria-label="Hapus baris">&times;</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table>
          ${ed.groups.length < MACRO_MAX_GROUPS ? '<button type="button" class="btn btn-sm" id="mpAdd" style="margin-top:6px;">+ Tambah baris ukur</button>' : ''}

          <p class="subcard-title" style="margin-top:16px;">Pratinjau Tabel Ukur <span class="en">seperti tercetak di sisi kanan report, di bawah sketsa</span></p>
          <div style="overflow-x:auto;">${preview}</div>

          <p class="subcard-title" style="margin-top:16px;">Sketsa <span class="en">dicetak di atas tabel ukur</span></p>
          <input type="file" id="mpSketchFile" accept="image/png,image/jpeg,image/webp">
          ${ed.sketch ? `<div class="hp-sketch"><img src="${ed.sketch}" alt="Sketsa pola"><button type="button" class="btn btn-sm btn-danger" id="mpSketchDel">Hapus sketsa</button></div>` : '<p class="muted" style="margin:6px 0 0;">Belum ada sketsa.</p>'}

          <div class="form-actions">
            <div>${ed.id ? '<button type="button" class="btn" id="mpCancel">Batal Edit</button>' : ''}</div>
            <div class="right"><button type="submit" class="btn btn-primary">${ed.id ? 'Simpan Perubahan' : '+ Tambah Pola'}</button></div>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Pola Macro</p>
          <p class="card-desc">${items.length} pola tersimpan &mdash; dipilih di Lembar Hasil Uji Macro; isi pola disalin ke Lembar, jadi laporan lama tidak berubah bila pola diedit</p>
        </div>
        <div id="mpTableArea"></div>
      </div>
      <datalist id="mpCustomerList">${companies.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="mpLabelList"><option value="Weld Size (mm)"><option value="Weld Penetration (mm)"><option value="Root Penetration"><option value="Fusion"><option value="Crack"></datalist>
    `;

    renderSearchablePaginatedTable({
      key: 'macro-patterns',
      containerEl: document.getElementById('mpTableArea'),
      allRows: items,
      searchFields: ['name', 'customer', 'notes'],
      searchPlaceholder: 'Cari nama pola atau customer...',
      emptyHtml: '<p class="muted" style="padding:0 24px 16px;">Belum ada Pola Macro. Tambahkan lewat form di atas.</p>',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Nama Pola</th><th>Customer</th><th>Baris Ukur</th><th>Sketsa</th><th></th></tr></thead>
          <tbody>${pageRows.map(x => `
            <tr>
              <td><strong>${esc(x.name)}</strong>${x.notes ? `<br><span class="muted">${esc(x.notes)}</span>` : ''}</td>
              <td>${esc(x.customer) || '<span class="muted">Umum</span>'}</td>
              <td>${esc(layoutText(x))}</td>
              <td>${x.has_sketch ? 'Ada' : '<span class="muted">Belum ada</span>'}</td>
              <td style="white-space:nowrap;">
                <button class="btn btn-sm" data-mp-edit="${x.id}">Edit</button>
                <button class="btn btn-sm btn-danger" data-mp-remove="${x.id}">Hapus</button>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-mp-edit]').forEach(btn => btn.addEventListener('click', async () => {
          try {
            const x = await api(`/api/macro-patterns/${btn.dataset.mpEdit}`);
            state.mpEdit = { id: x.id, name: x.name, customer: x.customer || '', notes: x.notes || '', groups: x.groups, sketch: x.sketch || '', sketchChanged: false };
            renderMacroPatternMaster();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } catch (err) { toast(err.message, 'error'); }
        }));
        container.querySelectorAll('[data-mp-remove]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('Hapus Pola Macro ini? Lembar yang sudah memakai pola ini tidak berubah.')) return;
          try {
            await api(`/api/macro-patterns/${btn.dataset.mpRemove}`, { method: 'DELETE' });
            toast('Pola dihapus', 'success');
            if (state.mpEdit && state.mpEdit.id === Number(btn.dataset.mpRemove)) state.mpEdit = null;
            renderMacroPatternMaster();
          } catch (err) { toast(err.message, 'error'); }
        }));
      }
    });

    const form = document.getElementById('mpForm');
    const syncHead = () => { ['name', 'customer', 'notes'].forEach(k => { ed[k] = form.elements[k].value; }); };
    form.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.mpLabel !== undefined) ed.groups[Number(t.dataset.mpLabel)].label = t.value;
      else if (t.dataset.mpPoints === undefined) syncHead();
    });
    form.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.mpPoints !== undefined) { syncHead(); ed.groups[Number(t.dataset.mpPoints)].points = macroPoints(t.value); renderMacroPatternMaster(); }
      else if (t.dataset.mpLabel !== undefined) { syncHead(); renderMacroPatternMaster(); }
    });
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', () => { syncHead(); fn(); renderMacroPatternMaster(); }); };
    on('mpAdd', () => ed.groups.push({ label: '', points: [] }));
    on('mpSketchDel', () => { ed.sketch = ''; ed.sketchChanged = true; });
    on('mpCancel', () => { state.mpEdit = null; });
    form.querySelectorAll('[data-mp-del]').forEach(b => b.addEventListener('click', () => { syncHead(); ed.groups.splice(Number(b.dataset.mpDel), 1); renderMacroPatternMaster(); }));
    document.getElementById('mpSketchFile').addEventListener('change', async e => {
      if (!e.target.files[0]) return;
      try {
        syncHead();
        ed.sketch = await readSketchFile(e.target.files[0]);
        ed.sketchChanged = true;
        renderMacroPatternMaster();
      } catch (err) { toast(err.message, 'error'); }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      syncHead();
      form.querySelectorAll('[data-mp-points]').forEach(el => { ed.groups[Number(el.dataset.mpPoints)].points = macroPoints(el.value); });
      if (!ed.name.trim()) { toast('Nama pola wajib diisi', 'error'); return; }
      const payload = { name: ed.name, customer: ed.customer, notes: ed.notes, groups: ed.groups };
      if (!ed.id || ed.sketchChanged) payload.sketch = ed.sketch;
      try {
        await api(ed.id ? `/api/macro-patterns/${ed.id}` : '/api/macro-patterns', {
          method: ed.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        toast(ed.id ? 'Pola diperbarui' : 'Pola ditambahkan', 'success');
        state.mpEdit = null;
        renderMacroPatternMaster();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  // Master Data > Acceptance Criteria: satu set per standar (nama, kalimat kriteria + Remarks bawaan). Dipilih di
  // Lembar Fillet Weld Break / Peel; isi set disalin ke Lembar, jadi laporan lama tidak berubah bila set diedit.
  async function renderAcceptanceCriteriaMaster() {
    const wrap = document.getElementById('masterTabContent');
    await loadAcceptanceSets();
    const items = ACCEPTANCE_SETS;
    let ed = state.acEdit;
    if (!ed) ed = state.acEdit = { id: null, name: '', customer: '', notes: '', criteria: [{ text: '', remark: '' }] };
    const companies = [...new Set(CUSTOMERS.map(customerCompany).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">${ed.id ? `Edit Acceptance Criteria &mdash; ${esc(ed.name)}` : 'Tambah Acceptance Criteria'}</p>
        <form id="acForm">
          <div class="form-grid">
            <div class="field"><label>Nama Standar</label><input type="text" name="name" value="${esc(ed.name)}" placeholder="mis. AWS B4.0M:2016 Butir 9.2" autocomplete="off"></div>
            <div class="field"><label>Customer <span class="en">opsional</span></label><input type="text" name="customer" value="${esc(ed.customer)}" list="acCustomerList" autocomplete="off" placeholder="Kosongkan bila berlaku umum"></div>
            <div class="field full"><label>Catatan</label><input type="text" name="notes" value="${esc(ed.notes)}" autocomplete="off"></div>
          </div>
          <p class="subcard-title" style="margin-top:16px;">Kalimat Acceptance Criteria <span class="en">urut seperti di report; maks. ${FWB_MAX_CRIT}; Remarks bawaan tercetak bila Remarks spesimen tidak diisi</span></p>
          <table class="data-table">
            <thead><tr><th style="width:40px;">No</th><th>Kalimat</th><th style="width:240px;">Remarks bawaan</th><th style="width:60px;"></th></tr></thead>
            <tbody>${ed.criteria.map((c, i) => `
              <tr><td>${i + 1}</td>
                <td><textarea rows="2" data-ac-text="${i}" style="width:100%;" placeholder="mis. The fractured surface shall show no evidence of cracks or incomplete root fusion">${esc(c.text)}</textarea></td>
                <td><input type="text" data-ac-remark="${i}" value="${esc(c.remark)}" placeholder="mis. Showing complete fusion"></td>
                <td>${ed.criteria.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-ac-del="${i}" aria-label="Hapus kriteria">&times;</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table>
          ${ed.criteria.length < FWB_MAX_CRIT ? '<button type="button" class="btn btn-sm" id="acAdd" style="margin-top:8px;">+ Tambah kriteria</button>' : ''}
          <div class="form-actions">
            <div>${ed.id ? '<button type="button" class="btn" id="acCancel">Batal Edit</button>' : ''}</div>
            <div class="right"><button type="submit" class="btn btn-primary">${ed.id ? 'Simpan Perubahan' : '+ Tambah Acceptance Criteria'}</button></div>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Acceptance Criteria</p>
          <p class="card-desc">${items.length} standar tersimpan &mdash; dipilih di Lembar Hasil Uji Fillet Weld Break / Peel</p>
        </div>
        <div id="acTableArea"></div>
      </div>
      <datalist id="acCustomerList">${companies.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;

    renderSearchablePaginatedTable({
      key: 'acceptance-criteria',
      containerEl: document.getElementById('acTableArea'),
      allRows: items,
      searchFields: ['name', 'customer', 'notes'],
      searchPlaceholder: 'Cari standar atau customer...',
      emptyHtml: '<p class="muted" style="padding:0 24px 16px;">Belum ada Acceptance Criteria. Tambahkan lewat form di atas.</p>',
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Standar</th><th>Customer</th><th>Kriteria</th><th></th></tr></thead>
          <tbody>${pageRows.map(s => `
            <tr>
              <td><strong>${esc(s.name)}</strong>${s.notes ? `<br><span class="muted">${esc(s.notes)}</span>` : ''}</td>
              <td>${esc(s.customer) || '<span class="muted">Umum</span>'}</td>
              <td><ol style="margin:0;padding-left:18px;">${(s.criteria || []).map(c => `<li>${esc(c.text)}${c.remark ? ` <span class="muted">&rarr; ${esc(c.remark)}</span>` : ''}</li>`).join('')}</ol></td>
              <td style="white-space:nowrap;">
                <button class="btn btn-sm" data-ac-edit="${s.id}">Edit</button>
                <button class="btn btn-sm btn-danger" data-ac-rm="${s.id}">Hapus</button>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-ac-edit]').forEach(btn => btn.addEventListener('click', () => {
          const s = ACCEPTANCE_SETS.find(x => x.id === Number(btn.dataset.acEdit));
          if (!s) return;
          state.acEdit = { id: s.id, name: s.name, customer: s.customer || '', notes: s.notes || '', criteria: JSON.parse(JSON.stringify(s.criteria || [])) };
          renderAcceptanceCriteriaMaster();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }));
        container.querySelectorAll('[data-ac-rm]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('Hapus Acceptance Criteria ini? Lembar yang sudah memakainya tidak berubah.')) return;
          try {
            await api(`/api/acceptance-criteria/${btn.dataset.acRm}`, { method: 'DELETE' });
            toast('Acceptance Criteria dihapus', 'success');
            if (state.acEdit && state.acEdit.id === Number(btn.dataset.acRm)) state.acEdit = null;
            renderAcceptanceCriteriaMaster();
          } catch (err) { toast(err.message, 'error'); }
        }));
      }
    });

    const form = document.getElementById('acForm');
    const syncHead = () => { ['name', 'customer', 'notes'].forEach(k => { ed[k] = form.elements[k].value; }); };
    form.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.acText !== undefined) ed.criteria[Number(t.dataset.acText)].text = t.value;
      else if (t.dataset.acRemark !== undefined) ed.criteria[Number(t.dataset.acRemark)].remark = t.value;
      else syncHead();
    });
    const add = document.getElementById('acAdd');
    if (add) add.addEventListener('click', () => { syncHead(); ed.criteria.push({ text: '', remark: '' }); renderAcceptanceCriteriaMaster(); });
    const cancel = document.getElementById('acCancel');
    if (cancel) cancel.addEventListener('click', () => { state.acEdit = null; renderAcceptanceCriteriaMaster(); });
    form.querySelectorAll('[data-ac-del]').forEach(b => b.addEventListener('click', () => { syncHead(); ed.criteria.splice(Number(b.dataset.acDel), 1); renderAcceptanceCriteriaMaster(); }));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      syncHead();
      if (!ed.name.trim()) { toast('Nama standar wajib diisi', 'error'); return; }
      const criteria = ed.criteria.filter(c => c.text.trim());
      if (!criteria.length) { toast('Isi minimal 1 kalimat Acceptance Criteria', 'error'); return; }
      try {
        await api(ed.id ? `/api/acceptance-criteria/${ed.id}` : '/api/acceptance-criteria', {
          method: ed.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ed.name, customer: ed.customer, notes: ed.notes, criteria })
        });
        toast(ed.id ? 'Acceptance Criteria diperbarui' : 'Acceptance Criteria ditambahkan', 'success');
        state.acEdit = null;
        renderAcceptanceCriteriaMaster();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  async function loadEquipment() {
    try {
      EQUIPMENT = (await api('/api/equipment')).items;
    } catch (e) {
      EQUIPMENT = [];
    }
  }

  const EQUIPMENT_STATUS_OPTIONS = [
    ['active', 'Active'], ['maintenance', 'Under Maintenance'],
    ['calibration_due', 'Calibration Due'], ['out_of_service', 'Out of Service']
  ];
  const EQUIPMENT_STATUS_LABELS = Object.fromEntries(EQUIPMENT_STATUS_OPTIONS);

  function equipmentStatusBadge(eq) {
    const overdue = eq.next_calibration_due && eq.next_calibration_due < todayISODate() && eq.status !== 'out_of_service';
    const status = overdue && eq.status === 'active' ? 'calibration_due' : eq.status;
    return `<span class="eq-status eq-status-${esc(status)}">${esc(EQUIPMENT_STATUS_LABELS[status] || status)}</span>${
      overdue && eq.status !== 'calibration_due' ? ' <span class="eq-overdue-flag" title="Tanggal kalibrasi berikutnya sudah lewat">&#9888; Lewat jatuh tempo</span>' : ''}`;
  }

  function todayISODate() {
    const d = new Date();   // tanggal lokal (WIB); toISOString() memakai UTC sehingga sebelum 07:00 WIB terbaca kemarin
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  async function renderEquipmentMaster() {
    const wrap = document.getElementById('masterTabContent');
    let items = [];
    try {
      items = (await api('/api/equipment')).items;
    } catch (e) {
      items = [];
    }
    EQUIPMENT = items;

    const editing = state.equipmentEditingId ? items.find(i => i.id === state.equipmentEditingId) : null;
    const f = editing || {};

    wrap.innerHTML = `
      <div class="card">
        <p class="section-title">${editing ? `Edit Equipment — ${esc(editing.name)}` : 'Tambah Equipment'}</p>
        <form id="eqForm">
          <p class="subcard-title">Informasi Umum</p>
          <div class="form-grid">
            <div class="field"><label>Equipment ID</label><input type="text" name="equipment_id" value="${esc(f.equipment_id)}" placeholder="mis. EQ-UTM-01" ${editing ? '' : 'autocomplete="off"'}></div>
            <div class="field"><label>Equipment Name</label><input type="text" name="name" value="${esc(f.name)}" autocomplete="off"></div>
            <div class="field"><label>Category</label><input type="text" name="category" value="${esc(f.category)}" list="eqCategoryList" autocomplete="off" placeholder="mis. Mechanical Testing"></div>
            <div class="field"><label>Manufacturer</label><input type="text" name="manufacturer" value="${esc(f.manufacturer)}" autocomplete="off"></div>
            <div class="field"><label>Model</label><input type="text" name="model" value="${esc(f.model)}" autocomplete="off"></div>
            <div class="field"><label>Serial Number</label><input type="text" name="serial_number" value="${esc(f.serial_number)}" autocomplete="off"></div>
          </div>
          <p class="subcard-title" style="margin-top:16px;">Status</p>
          <div class="form-grid">
            <div class="field"><label>Status</label>
              <select name="status">${EQUIPMENT_STATUS_OPTIONS.map(([v, label]) => `<option value="${v}" ${(f.status || 'active') === v ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>
            </div>
          </div>
          <p class="subcard-title" style="margin-top:16px;">Kalibrasi</p>
          <div class="form-grid">
            <div class="field"><label>Calibration Number</label><input type="text" name="calibration_number" value="${esc(f.calibration_number)}" autocomplete="off"></div>
            <div class="field"><label>Last Calibration Date</label><input type="date" name="last_calibration_date" value="${esc(f.last_calibration_date)}"></div>
            <div class="field"><label>Next Calibration Due</label><input type="date" name="next_calibration_due" value="${esc(f.next_calibration_due)}"></div>
          </div>
          <div class="form-actions">
            <div>${editing ? `<button type="button" class="btn" id="eqCancelEdit">Batal Edit</button>` : ''}</div>
            <div class="right"><button type="submit" class="btn btn-primary">${editing ? 'Simpan Perubahan' : '+ Tambah Equipment'}</button></div>
          </div>
        </form>
      </div>
      <div class="card" style="padding:0;">
        <div style="padding:22px 24px 8px;">
          <p class="card-title">Daftar Equipment</p>
          <p class="card-desc">${items.length} alat tersimpan &mdash; namanya menjadi saran di kolom Alat pada tahap Testing</p>
        </div>
        <div id="eqTableArea"></div>
      </div>
      <datalist id="eqCategoryList">${[...new Set(items.map(i => i.category).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    `;

    renderSearchablePaginatedTable({
      key: 'equipment',
      containerEl: document.getElementById('eqTableArea'),
      allRows: items,
      searchFields: ['equipment_id', 'name', 'category', 'manufacturer', 'serial_number'],
      searchPlaceholder: 'Cari Equipment ID, Nama, Category, atau Serial Number...',
      emptyHtml: `<p class="muted" style="padding:0 24px 16px;">Belum ada Equipment. Tambahkan lewat form di atas.</p>`,
      renderTableHtml: (pageRows) => `
        <table class="data-table">
          <thead><tr><th>Equipment ID</th><th>Nama</th><th>Category</th><th>Status</th><th>Next Calibration</th><th>Sertifikat</th><th></th></tr></thead>
          <tbody>${pageRows.map(eq => `
            <tr>
              <td><strong>${esc(eq.equipment_id)}</strong></td>
              <td>${esc(eq.name)}<br><span class="muted">${esc(eq.manufacturer) || '-'}${eq.model ? ' ' + esc(eq.model) : ''}</span></td>
              <td>${esc(eq.category) || '-'}</td>
              <td>${equipmentStatusBadge(eq)}</td>
              <td>${eq.next_calibration_due ? esc(formatDateOnly(eq.next_calibration_due)) : '-'}</td>
              <td>
                ${eq.has_certificate
                  ? `<a href="/api/equipment/${eq.id}/certificate" target="_blank" rel="noopener" class="btn btn-sm">Lihat</a> <button type="button" class="btn btn-sm btn-danger" data-eq-cert-del="${eq.id}">&times;</button>`
                  : `<button type="button" class="btn btn-sm" data-eq-cert-upload="${eq.id}">Unggah</button>`}
              </td>
              <td>
                <button class="btn btn-sm" data-eq-edit="${eq.id}">Edit</button>
                <button class="btn btn-sm btn-danger" data-eq-del="${eq.id}">Hapus</button>
              </td>
            </tr>`).join('')}</tbody>
        </table>`,
      bindRowEvents: (container) => {
        container.querySelectorAll('[data-eq-edit]').forEach(btn => btn.addEventListener('click', () => {
          state.equipmentEditingId = Number(btn.dataset.eqEdit);
          renderEquipmentMaster();
        }));
        container.querySelectorAll('[data-eq-del]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('Hapus Equipment ini dari master?')) return;
          try {
            await api(`/api/equipment/${btn.dataset.eqDel}`, { method: 'DELETE' });
            toast('Equipment dihapus', 'success');
            if (state.equipmentEditingId === Number(btn.dataset.eqDel)) state.equipmentEditingId = null;
            renderEquipmentMaster();
          } catch (err) {
            toast(err.message, 'error');
          }
        }));
        container.querySelectorAll('[data-eq-cert-del]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('Hapus sertifikat kalibrasi ini?')) return;
          try {
            await api(`/api/equipment/${btn.dataset.eqCertDel}/certificate`, { method: 'DELETE' });
            toast('Sertifikat dihapus', 'success');
            renderEquipmentMaster();
          } catch (err) {
            toast(err.message, 'error');
          }
        }));
        container.querySelectorAll('[data-eq-cert-upload]').forEach(btn => btn.addEventListener('click', () => {
          uploadEquipmentCertificate(btn.dataset.eqCertUpload);
        }));
      }
    });

    document.getElementById('eqForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(e.target).entries());
      if (!payload.equipment_id.trim() || !payload.name.trim()) { toast('Equipment ID dan Equipment Name wajib diisi', 'error'); return; }
      try {
        if (editing) {
          await api(`/api/equipment/${editing.id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
          });
          toast('Equipment diperbarui', 'success');
          state.equipmentEditingId = null;
        } else {
          await api('/api/equipment', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
          });
          toast('Equipment ditambahkan', 'success');
        }
        renderEquipmentMaster();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const cancelBtn = document.getElementById('eqCancelEdit');
    if (cancelBtn) cancelBtn.addEventListener('click', () => { state.equipmentEditingId = null; renderEquipmentMaster(); });
  }

  function uploadEquipmentCertificate(id) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,application/pdf';
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) { toast('Ukuran sertifikat maksimal 10 MB', 'error'); return; }
      try {
        await api(`/api/equipment/${id}/certificate`, {
          method: 'POST',
          headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name) },
          body: file
        });
        toast('Sertifikat diunggah', 'success');
        renderEquipmentMaster();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    input.click();
  }

  async function loadWeldingProcesses() {
    try {
      const r = await api('/api/welding-processes');
      WELDING_PROCESSES = r.weldingProcesses;
    } catch (e) {
      WELDING_PROCESSES = [];
    }
  }

  async function loadWeldingPositions() {
    try {
      const r = await api('/api/welding-positions');
      WELDING_POSITIONS = r.weldingPositions;
    } catch (e) {
      WELDING_POSITIONS = [];
    }
  }

  async function loadRefCodes() {
    try {
      const r = await api('/api/ref-codes');
      REF_CODES = r.refCodes;
    } catch (e) {
      REF_CODES = [];
    }
  }

  async function loadCouponTypes() {
    try {
      const r = await api('/api/coupon-types');
      COUPON_TYPES = r.couponTypes;
    } catch (e) {
      COUPON_TYPES = [];
    }
  }

  async function loadTestMethods() {
    try {
      const r = await api('/api/test-methods');
      TEST_METHODS = r.testMethods;
    } catch (e) {
      TEST_METHODS = [];
    }
  }

  async function loadCustomers() {
    try {
      const r = await api('/api/customers');
      CUSTOMERS = r.customers;
    } catch (e) {
      CUSTOMERS = [];
    }
  }

  // Nama perusahaan di master; data lama yang belum diisi memakai Atas Nama Perusahaan
  function customerCompany(c) { return String(c.company || '').trim() || String(c.on_behalf_owner || '').trim(); }
  const customerKey = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  // Alamat satu nama perusahaan di master. Alamat di master milik Nama Perusahaan baris itu, jadi baris yang hanya
  // Atas Nama-nya cocok (Nama Perusahaan lain) tidak dipakai supaya alamat perusahaan lain tidak ikut tercetak.
  function customerAddress(list, name) {
    const key = customerKey(name);
    const c = key && list.find(x => customerKey(customerCompany(x)) === key && String(x.address || '').trim().replace(/^-$/, ''));
    return c ? String(c.address).trim() : '';
  }
  // Perusahaan: daftar nama perusahaan di Master Customer (tanpa duplikat)
  function companySelectHtml(f) {
    const names = [...new Set(CUSTOMERS.map(customerCompany).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
    const cur = String(f.company || '').trim();
    // permintaan lama yang perusahaannya tidak ada di master tetap tampil apa adanya sampai diganti
    const legacy = cur && !names.includes(cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (data lama, belum ada di Master Customer)</option>` : '';
    return `<select id="companyPick">
      ${legacy || `<option value="" ${cur ? '' : 'selected'} disabled>— Pilih perusahaan —</option>`}
      ${names.map(n => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}
    </select>
    <span class="muted" style="font-size:12px;">Belum ada di daftar? Tambahkan dulu di Master Data &rsaquo; Customer.</span>`;
  }
  // Atas Nama Perusahaan: pasangan ID Perusahaan + Atas Nama di Master Customer
  function ownerSelectHtml(f) {
    const list = [...CUSTOMERS].sort((a, b) => String(a.on_behalf_owner).localeCompare(String(b.on_behalf_owner), 'id'));
    const cur = list.find(c => c.customer_id === f.customer_id && c.on_behalf_owner === f.on_behalf_owner);
    const legacy = !cur && f.on_behalf_owner ? `<option value="" selected>${esc(f.on_behalf_owner)} (data lama, belum ada di Master Customer)</option>` : '';
    return `<select id="ownerPick">
      ${legacy || `<option value="" ${cur ? '' : 'selected'} disabled>— Pilih atas nama perusahaan —</option>`}
      ${list.map(c => `<option value="${c.id}" ${cur === c ? 'selected' : ''}>${esc(c.on_behalf_owner)} (${esc(c.customer_id)})</option>`).join('')}
    </select>
    <span class="muted" style="font-size:12px;">Nama ini yang tercetak sebagai Customer di LHU; alamatnya ikut terisi dari Master Customer.</span>`;
  }

  async function init() {
    try {
      const r = await api('/api/test-types');
      TEST_TYPES = r.testTypes;
      FORM_ALIASES = (r.formAliases || []).map(([src, flags, name]) => [new RegExp(src, flags), name]);
      FORM_NAMES = r.formNames || TEST_TYPES;
    } catch (e) {
      TEST_TYPES = [];
    }
    // data master tidak saling bergantung: dimuat bersamaan (sebelumnya 11 permintaan berurutan sebelum halaman pertama tampil)
    await Promise.all([loadWeldingProcesses(), loadWeldingPositions(), loadRefCodes(), loadCouponTypes(), loadWoPics(), loadTestMethods(),
      loadCustomers(), loadEquipment(), loadHardnessPatterns(), loadMacroPatterns(), loadAcceptanceSets()].map(p => Promise.resolve(p).catch(e => console.error(e))));
    draftInit();
    if (!can('dashboard')) {   // role tanpa akses Dashboard: buka menu pertama yang boleh
      const first = [...document.querySelectorAll('.nav-item[data-nav]')].find(n => !n.hidden && n.dataset.nav !== 'keluar');
      if (first) { first.click(); return; }
    }
    render();
  }

  async function boot() {
    try { AUTH = await (await nativeFetch('/api/auth/me')).json(); } catch (e) { AUTH = { enforced: false, user: null }; }
    if (AUTH.enforced && !AUTH.user) { showLogin(); return; }
    setupAuthUi();
    if (appShell0) appShell0.style.visibility = '';
    init();
  }

  boot();
})();
