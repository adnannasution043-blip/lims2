// Daftar pilihan untuk kolom "Pilih atau ketik baru..." (<input list="...">) yang tampil sama di semua perangkat.
//
// Di iPad / iPhone (Safari) <datalist> bawaan hanya muncul sebagai saran kecil di bar keyboard, jadi pilihan tidak
// terlihat seperti di PC dan pengguna terpaksa mengetik manual (laporan klien 2026-12). Di sini setiap input[list]
// dipasangi daftar sendiri: muncul saat kolom disentuh/difokus, tersaring sesuai ketikan, dan bisa dipilih dengan
// sentuh, klik, atau tombol panah + Enter. Teks bebas tetap boleh diketik. Atribut list dipindah ke data-combo agar
// daftar bawaan browser tidak ikut muncul; isi <datalist> dibaca ulang setiap kali dibuka (halaman sering dirender
// ulang). Memilih mengisi input.value lalu memicu event 'input' dan 'change' seperti mengetik biasa.
(function () {
  let open = null;   // { input, pop, list, values, active }
  let choosing = false;
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function optionsOf(input) {
    const dl = document.getElementById(input.dataset.combo);
    if (!dl) return [];
    const seen = new Set();
    return [...dl.querySelectorAll('option')].map(o => ({ value: o.value, label: o.label && o.label !== o.value ? o.label : '' }))
      .filter(o => o.value && !seen.has(o.value) && seen.add(o.value));
  }

  function enhance(input) {
    if (input.dataset.combo || input.type === 'hidden') return;
    input.dataset.combo = input.getAttribute('list');
    input.removeAttribute('list');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.addEventListener('focus', () => show(input));
    input.addEventListener('click', () => { if (!open || open.input !== input) show(input); });
    input.addEventListener('input', () => { if (!choosing) show(input, true); });
    input.addEventListener('blur', () => setTimeout(() => { if (open && open.input === input && document.activeElement !== input) close(); }, 150));
    input.addEventListener('keydown', e => {
      if (!open || open.input !== input) {
        if (e.key === 'ArrowDown') { e.preventDefault(); show(input); }
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && open.active >= 0) { e.preventDefault(); choose(open.values[open.active]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') close();
    });
  }

  // typed: dipanggil dari ketikan -> saring; dibuka (fokus/sentuh) dengan nilai yang persis salah satu pilihan -> tampilkan semua
  function show(input, typed) {
    if (input.disabled || input.readOnly) return;
    const opts = optionsOf(input);
    const q = norm(input.value);
    const exact = opts.some(o => norm(o.value) === q);
    const words = typed || !exact ? q.split(' ').filter(Boolean) : [];
    const items = opts.filter(o => { const t = norm(o.value + ' ' + o.label); return words.every(w => t.includes(w)); });
    if (!items.length || (items.length === 1 && norm(items[0].value) === q && typed)) { if (open && open.input === input) close(); return; }
    if (!open || open.input !== input) {
      close();
      const pop = document.createElement('div');
      pop.className = 'ss-pop dc-pop';
      pop.innerHTML = '<ul class="ss-list" role="listbox"></ul>';
      document.body.appendChild(pop);
      const list = pop.querySelector('ul');
      // jaga fokus tetap di kolom isian (keyboard iPad tidak tertutup) saat daftar disentuh / diklik
      pop.addEventListener('mousedown', e => e.preventDefault());
      list.addEventListener('click', e => {
        const li = e.target.closest('li[data-i]');
        if (li) choose(open.values[Number(li.dataset.i)]);
      });
      open = { input, pop, list, values: [], active: -1 };
      input.setAttribute('aria-expanded', 'true');
    }
    open.values = items.map(o => o.value);
    open.active = words.length ? 0 : items.findIndex(o => o.value === input.value);
    open.list.innerHTML = items.map((o, i) => `<li role="option" data-i="${i}" class="${o.value === input.value ? 'selected' : ''}">${escapeHtml(o.value)}${o.label ? ` <span class="dc-label">${escapeHtml(o.label)}</span>` : ''}</li>`).join('');
    highlight();
    place();
  }

  function move(d) {
    const n = open.values.length;
    if (!n) return;
    open.active = open.active < 0 ? (d > 0 ? 0 : n - 1) : (open.active + d + n) % n;
    highlight();
  }

  function highlight() {
    [...open.list.children].forEach((li, i) => li.classList.toggle('active', i === open.active));
    const li = open.list.children[open.active];
    if (li) li.scrollIntoView({ block: 'nearest' });
  }

  function choose(value) {
    const { input } = open;
    close();
    input.value = value;
    choosing = true;   // event 'input' buatan ini jangan membuka daftar lagi
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } finally { choosing = false; }
  }

  function place() {
    const { input, pop } = open;
    if (!input.isConnected) { close(); return; }
    const r = input.getBoundingClientRect();
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const w = Math.max(r.width, 200);
    pop.style.width = w + 'px';
    pop.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px';
    const below = vh - r.bottom, h = Math.min(pop.offsetHeight, 280);
    pop.style.maxHeight = '280px';
    if (below < h + 12 && r.top > below) { pop.style.top = ''; pop.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
    else { pop.style.bottom = ''; pop.style.top = (r.bottom + 4) + 'px'; }
  }

  function close() {
    if (!open) return;
    open.pop.remove();
    open.input.setAttribute('aria-expanded', 'false');
    open = null;
  }

  const scan = node => {
    if (node.nodeType !== 1) return;
    if (node.matches('input[list]')) enhance(node);
    node.querySelectorAll('input[list]').forEach(enhance);
  };
  const start = () => {
    scan(document.body);
    new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
    // sentuhan / klik di luar kolom dan daftar menutup daftar (di iPad menyentuh area kosong tidak selalu memicu blur)
    document.addEventListener('pointerdown', e => { if (open && e.target !== open.input && !open.pop.contains(e.target)) close(); }, true);
    window.addEventListener('scroll', e => { if (open && !open.pop.contains(e.target)) place(); }, true);
    window.addEventListener('resize', () => { if (open) place(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (open) place(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
