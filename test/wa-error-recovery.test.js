'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { createWaErrorRecovery, backoffMs, isRecoverable, BASE_DELAY_MS, MAX_DELAY_MS } = require('../src/wa-error-recovery.js');

function setup(conns, phases = {}) {
  let t = 1_000_000;
  const restarted = [];
  const recovery = createWaErrorRecovery({
    listConnections: async () => conns,
    getPhase: (id) => phases[id] ?? null,
    restart: async (conn) => { restarted.push(conn.id); phases[conn.id] = 'starting'; },
    now: () => t,
  });
  return { recovery, restarted, phases, advance: (ms) => { t += ms; } };
}

test('nomor berstatus error di DB dicoba lagi (kasus Bull Babe XL 3 Des)', async () => {
  const { recovery, restarted } = setup([
    { id: 'ok', companyId: 'c', status: 'ready' },
    { id: 'xl', companyId: 'c', status: 'error' },
  ], { ok: 'ready' });
  const r = await recovery.tick();
  assert.deepStrictEqual(restarted, ['xl']);
  assert.strictEqual(r.attempt, 1);
});

test('tidak memulai apa pun selama nomor lain sedang tersambung', async () => {
  const { recovery, restarted } = setup([
    { id: 'a', status: 'ready' },
    { id: 'xl', status: 'error' },
  ], { a: 'syncing' });
  assert.deepStrictEqual(await recovery.tick(), { skipped: 'busy' });
  assert.deepStrictEqual(restarted, []);
});

test('satu nomor per putaran, jeda bertambah, diulang setelah ready', async () => {
  const { recovery, restarted, phases, advance } = setup([
    { id: 'x', status: 'error' },
    { id: 'y', status: 'error' },
  ]);
  await recovery.tick();
  assert.deepStrictEqual(restarted, ['x']);
  phases.x = 'error'; // gagal lagi
  await recovery.tick();
  assert.deepStrictEqual(restarted, ['x', 'y']);
  phases.y = 'error';
  await recovery.tick(); // keduanya masih dalam jeda
  assert.strictEqual(restarted.length, 2);
  advance(BASE_DELAY_MS);
  await recovery.tick();
  assert.deepStrictEqual(restarted, ['x', 'y', 'x']);
  assert.strictEqual(recovery._attempts.get('x').count, 2);
  phases.x = 'ready';
  await recovery.tick();
  assert.strictEqual(recovery._attempts.has('x'), false);
});

test('disconnected, waiting_for_qr, dan nomor ganda tidak disentuh', () => {
  assert.strictEqual(isRecoverable({ status: 'disconnected' }, 'error'), false); // _rejectDuplicate
  assert.strictEqual(isRecoverable({ status: 'waiting_for_qr' }, null), false);
  assert.strictEqual(isRecoverable({ status: 'ready' }, null), false); // belum dimulai: urusan resume boot
  assert.strictEqual(isRecoverable({ status: 'ready' }, 'error'), true); // initialize gagal
  assert.strictEqual(isRecoverable({ status: 'error' }, 'ready'), false);
});

test('jeda 10, 20, 40, 80 menit lalu tertahan di 2 jam', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 9].map(backoffMs), [
    BASE_DELAY_MS, 2 * BASE_DELAY_MS, 4 * BASE_DELAY_MS, 8 * BASE_DELAY_MS, MAX_DELAY_MS, MAX_DELAY_MS,
  ]);
});

test('putaran yang masih berjalan tidak ditumpuk', async () => {
  let release;
  const recovery = createWaErrorRecovery({
    listConnections: () => new Promise((resolve) => { release = () => resolve([]); }),
    getPhase: () => null,
    restart: async () => {},
  });
  const first = recovery.tick();
  assert.deepStrictEqual(await recovery.tick(), { skipped: 'running' });
  release();
  await first;
});

test('menunggu selama nomor lain (di luar daftar) sedang dipasangkan', async () => {
  let pairing = 'rosa';
  const restarted = [];
  const recovery = createWaErrorRecovery({
    listConnections: async () => [{ id: 'xl', companyId: 'c', status: 'error' }],
    getPhase: () => null,
    busyElsewhere: () => pairing,
    restart: async (conn) => { restarted.push(conn.id); },
  });
  assert.deepStrictEqual(await recovery.tick(), { skipped: 'busy' });
  pairing = null;
  await recovery.tick();
  assert.deepStrictEqual(restarted, ['xl']);
});
