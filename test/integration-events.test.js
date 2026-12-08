// API integrasi /api/integration/v1/events: kejadian pekerjaan untuk notifikasi di aplikasi Administrasi
// (Job baru, hasil uji selesai diinput, LHU terbit, LHU dicabut untuk revisi).
const assert = require('assert');
const http = require('http');
const express = require('express');
const { registerIntegrationRoutes } = require('../lib/integration');

const TOKEN = 'token-integrasi-rahasia-0123456789';
const calls = [];
const pool = {
  async query(sql, p = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    calls.push({ q, p });
    if (/^SELECT tr\.id, tr\.job_number/.test(q)) {
      assert.ok(/COALESCE\(tr\.job_number, ''\) <> ''/.test(q), 'Permintaan Uji tanpa No. Job tidak dikirim');
      return { rows: [{ id: 5, job_number: 'DE.1261241', company: 'PT MEINDO', po_number: 'PO-1', received_date: '2026-12-08', at: new Date('2026-12-08T01:00:00Z') }] };
    }
    if (/^SELECT t\.task_key, wo\.id AS wo_id/.test(q)) {
      assert.ok(/t\.task_key = 'reporting' OR \(t\.task_key = 'review' AND t\.approval_status = 'approved'\)/.test(q));
      assert.ok(/rv\.revoked_at <= t\.updated_at/.test(q), 'revisi dihitung dari pencabutan sebelum tahap disimpan');
      return { rows: [
        { task_key: 'reporting', wo_id: 9, at: new Date('2026-12-08T02:00:00Z'), job_number: 'DE.1261241', company: 'PT MEINDO', report_nos: 'DE.1/1026/4617', revision: 0 },
        { task_key: 'review', wo_id: 9, at: new Date('2026-12-08T04:00:00Z'), job_number: 'DE.1261241', company: 'PT MEINDO', report_nos: 'DE.1/1026/4617', revision: 1 }
      ] };
    }
    if (/^SELECT rv\.id, wo\.id AS wo_id/.test(q)) {
      return { rows: [{ id: 3, wo_id: 9, lhu_number: 'DE.1/1026/4617', reason: 'salah grade', revoked_by: 'Admin (@admin)', at: new Date('2026-12-08T03:00:00Z'), job_number: 'DE.1261241', company: 'PT MEINDO', revision: 1 }] };
    }
    throw new Error('query tidak dikenal: ' + q.slice(0, 120));
  }
};

(async () => {
  const app = express();
  registerIntegrationRoutes(app, { pool, env: { INTEGRATION_TOKEN: TOKEN } });
  const server = await new Promise(r => { const s = http.createServer(app).listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/integration/v1`;
  const get = (path, token = TOKEN) => fetch(base + path, { headers: { authorization: 'Bearer ' + token } });
  try {
    assert.strictEqual((await get('/events', 'salah-token-0123456789-abcdef')).status, 401, 'tanpa token yang benar ditolak');
    assert.strictEqual((await get('/events?since=kemarin')).status, 400, 'since harus waktu ISO');

    const r = await get('/events?since=2026-12-08T00:00:00Z&limit=50');
    assert.strictEqual(r.status, 200);
    const body = await r.json();
    assert.strictEqual(body.since, '2026-12-08T00:00:00.000Z');
    assert.deepStrictEqual(calls.slice(-3).map(c => c.p), [['2026-12-08T00:00:00.000Z', 50], ['2026-12-08T00:00:00.000Z', 50], ['2026-12-08T00:00:00.000Z', 50]]);
    // terbaru dulu, key tetap
    assert.deepStrictEqual(body.events.map(e => e.key), ['lhu_issued:9:1', 'lhu_revoked:3', 'report_input:9:0', 'job:5']);
    assert.deepStrictEqual(body.events.map(e => e.type), ['lhu_issued', 'lhu_revoked', 'report_input', 'job_new']);
    const rv = body.events[1];
    assert.deepStrictEqual([rv.revision, rv.reason, rv.by, rv.report_nos], [1, 'salah grade', 'Admin (@admin)', 'DE.1/1026/4617']);
    assert.strictEqual(body.events[3].at, '2026-12-08T01:00:00.000Z');

    // limit dibatasi; since terlalu lama dibatasi 90 hari; kosong = 7 hari
    await get('/events?since=2020-01-01T00:00:00Z&limit=99999');
    const last = calls[calls.length - 1];
    assert.strictEqual(last.p[1], 500, 'limit maksimal 500');
    assert.ok(Date.parse(last.p[0]) > Date.now() - 91 * 86400000, 'paling jauh 90 hari');
    await get('/events');
    assert.ok(Math.abs(Date.parse(calls[calls.length - 1].p[0]) - (Date.now() - 7 * 86400000)) < 60000, 'bawaan 7 hari terakhir');
    console.log('integration-events: semua tes lulus');
  } finally { server.close(); }
})().catch(err => { console.error(err); process.exit(1); });
