'use strict';

/**
 * Aturan harga (Hanny, 7 Des 2026): "harga tidak boleh dari playbook general / harga harus dari buat
 * playbook new topic product atau service begitu >> bisa refere ke dealpos dll".
 * Saklar per company `allow_playbook_prices` (migrasi 122) dibuang (migrasi 123): aturannya sama untuk
 * semua company.
 * - Kontrak `on`: harga yang hanya ada di bagian Umum ditolak penjaga harga; harga di Topik aktif sah;
 *   harga dari data integrasi (katalog, DealPOS) sah.
 * - Kontrak mati: perilaku lama, harga di bagian Umum tetap sah (TM, Bull Babe belum dipindah).
 * Semua lewat /v1/coach/simulate, jalur yang sama dengan generateAutoReply.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');
const registry = require('../src/integration-registry');
const { PRICE_SOURCE_GUIDE } = require('../src/price-source');

const GENERAL = '## PLAYBOOK YANG DITULIS PEMILIK BISNIS INI\n### Pertanyaan & jawaban\nToko bahan bangunan. MU 480 Rp 313.000 per sak.';
const GENERAL_NO_PRICE = '## PLAYBOOK YANG DITULIS PEMILIK BISNIS INI\n### Pertanyaan & jawaban\nToko bahan bangunan.';
const TOPIC = '## PLAYBOOK TOPIK: Semen\n### Pertanyaan & jawaban\nMU 480 Rp 313.000 per sak.';
const SAYS = 'Harga MU 480 Rp 313.000 per sak kak.';

function withContractEnv(t, companies) {
  const saved = { mode: process.env.INTEGRATION_CONTRACT, companies: process.env.INTEGRATION_CONTRACT_COMPANIES };
  delete process.env.INTEGRATION_CONTRACT;
  if (companies) process.env.INTEGRATION_CONTRACT_COMPANIES = companies; else delete process.env.INTEGRATION_CONTRACT_COMPANIES;
  t.after(() => {
    if (saved.mode === undefined) delete process.env.INTEGRATION_CONTRACT; else process.env.INTEGRATION_CONTRACT = saved.mode;
    if (saved.companies === undefined) delete process.env.INTEGRATION_CONTRACT_COMPANIES; else process.env.INTEGRATION_CONTRACT_COMPANIES = saved.companies;
  });
}

/**
 * @param {object} opts
 *   general   - teks bagian Umum
 *   topic     - teks "## PLAYBOOK TOPIK" aktif ('' = tidak ada topik)
 *   companyConfig - tambahan isi getCompanyConfig (misalnya sisa kolom lama allowPlaybookPrices)
 *   catalogItems  - katalog terstruktur (manual/DealPOS)
 */
async function simulateWith(t, { general = GENERAL, topic = '', companyConfig = {}, catalogItems = null } = {}) {
  const text = [general, topic].filter(Boolean).join('\n\n');
  const h = await harness(t, {
    playbook: text,
    script: async () => SAYS,
    extra: {
      async getCompanyConfig() {
        return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta', ...companyConfig };
      },
      async getPlaybookContextParts() { return { text, topicText: topic }; },
      ...(catalogItems ? {
        async listCatalogForAi() { return { enabled: true, items: catalogItems, tags: [], syncedAt: null }; },
      } : {}),
    },
  });
  const res = await h.simulate('harga MU 480 berapa?');
  assert.equal(res.statusCode, 200);
  return { reply: res.json().reply, systemPrompt: h.state.prompts.at(-1)?.systemPrompt || '' };
}

test('mode kontrak: company yang diikutkan langsung on; :shadow manual; INTEGRATION_CONTRACT=off saklar darurat', () => {
  assert.equal(registry.modeFor(registry.readConfig({}), { companyId: 'co-1' }), 'off');
  const cfg = registry.readConfig({ INTEGRATION_CONTRACT_COMPANIES: 'esbeje, beweix-digital:shadow' });
  assert.equal(registry.modeFor(cfg, { companyId: 'x', slug: 'esbeje' }), 'on');
  assert.equal(registry.modeFor(cfg, { companyId: 'y', slug: 'beweix-digital' }), 'shadow');
  assert.equal(registry.modeFor(cfg, { companyId: 'z', slug: 'lain' }), 'off');
  const kill = registry.readConfig({ INTEGRATION_CONTRACT: 'off', INTEGRATION_CONTRACT_COMPANIES: '*' });
  assert.equal(registry.modeFor(kill, { companyId: 'co-1' }), 'off');
  const allShadow = registry.readConfig({ INTEGRATION_CONTRACT: 'shadow', INTEGRATION_CONTRACT_COMPANIES: '*,esbeje:on' });
  assert.equal(registry.modeFor(allShadow, { companyId: 'co-1' }), 'shadow');
  assert.equal(registry.modeFor(allShadow, { companyId: 'q', slug: 'esbeje' }), 'on');
});

test('kontrak on: harga yang hanya ada di bagian Umum ditolak', async (t) => {
  withContractEnv(t, 'co-1');
  const { reply } = await simulateWith(t);
  assert.doesNotMatch(reply, /313\.000/);
});

test('kontrak on: sisa kolom lama allowPlaybookPrices=true tidak lagi membuka harga bagian Umum', async (t) => {
  withContractEnv(t, 'co-1');
  const { reply } = await simulateWith(t, { companyConfig: { allowPlaybookPrices: true } });
  assert.doesNotMatch(reply, /313\.000/);
});

test('kontrak on: harga di Topik aktif sah', async (t) => {
  withContractEnv(t, 'co-1');
  const { reply } = await simulateWith(t, { general: GENERAL_NO_PRICE, topic: TOPIC });
  assert.match(reply, /313\.000/);
});

test('kontrak on: harga dari data integrasi DealPOS (katalog) sah walau bagian Umum juga memuatnya', async (t) => {
  withContractEnv(t, 'co-1');
  const { reply } = await simulateWith(t, {
    catalogItems: [{ id: 'i1', kind: 'product', name: 'MU 480', code: 'MU480', category: 'Semen', unit: 'sak', price: 313000, source: 'dealpos', tags: [] }],
  });
  assert.match(reply, /313\.000/);
});

test('kontrak on: harga dari katalog manual sah', async (t) => {
  withContractEnv(t, 'co-1');
  const { reply } = await simulateWith(t, {
    catalogItems: [{ id: 'i1', kind: 'product', name: 'MU 480', code: 'MU480', category: 'Semen', unit: 'sak', price: 313000, source: 'manual', tags: [] }],
  });
  assert.match(reply, /313\.000/);
});

test('kontrak on: baris panduan sumber harga ada di prompt', async (t) => {
  withContractEnv(t, 'co-1');
  const { systemPrompt } = await simulateWith(t, { general: GENERAL_NO_PRICE, topic: TOPIC });
  assert.ok(systemPrompt.includes(PRICE_SOURCE_GUIDE));
});

test('kontrak mati: perilaku lama, harga bagian Umum tetap sah dan prompt tanpa baris baru', async (t) => {
  withContractEnv(t, null);
  const { reply, systemPrompt } = await simulateWith(t);
  assert.match(reply, /313\.000/);
  assert.ok(!systemPrompt.includes(PRICE_SOURCE_GUIDE));
});

test('database tanpa getPlaybookContextParts (string saja): kontrak on tetap ketat, tidak ada Topik', async (t) => {
  withContractEnv(t, 'co-1');
  const h = await harness(t, { playbook: GENERAL, script: async () => SAYS });
  const res = await h.simulate('harga MU 480 berapa?');
  assert.equal(res.statusCode, 200);
  assert.doesNotMatch(res.json().reply, /313\.000/);
});
