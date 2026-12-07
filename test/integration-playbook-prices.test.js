'use strict';

/**
 * Saklar per company "Harga boleh dari playbook" (`allowPlaybookPrices`, migrasi 122; keputusan Hanny 7 Des).
 * - Kontrak `on` + saklar MATI (bawaan): harga yang hanya ada di playbook ditolak penjaga harga.
 * - Kontrak `on` + saklar NYALA (ESBEJE sampai playbook Agnes bersih): perilaku lama, harga playbook sah.
 * - Kontrak mati: saklar tidak berefek (perilaku lama).
 * - Harga dari data terstruktur (katalog) tetap sah saat ketat.
 * Semua lewat /v1/coach/simulate, jalur yang sama dengan generateAutoReply.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');
const registry = require('../src/integration-registry');

const PLAYBOOK = 'Toko bahan bangunan ESBEJE. MU 480 Rp 313.000 per sak.';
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

async function simulateWith(t, { allowPlaybookPrices, catalogItems = null }) {
  const h = await harness(t, {
    playbook: PLAYBOOK,
    script: async () => SAYS,
    extra: {
      async getCompanyConfig() {
        return { planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, timezone: 'Asia/Jakarta', allowPlaybookPrices };
      },
      ...(catalogItems ? {
        async listCatalogForAi() { return { enabled: true, items: catalogItems, tags: [], syncedAt: null }; },
      } : {}),
    },
  });
  const res = await h.simulate('harga MU 480 berapa?');
  assert.equal(res.statusCode, 200);
  return res.json().reply;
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

test('kontrak on + saklar harga playbook MATI (bawaan): harga yang hanya ada di playbook ditolak', async (t) => {
  withContractEnv(t, 'co-1');
  const reply = await simulateWith(t, { allowPlaybookPrices: false });
  assert.doesNotMatch(reply, /313\.000/);
});

test('saklar tidak diisi (undefined) dianggap MATI', async (t) => {
  withContractEnv(t, 'co-1');
  const reply = await simulateWith(t, { allowPlaybookPrices: undefined });
  assert.doesNotMatch(reply, /313\.000/);
});

test('kontrak on + saklar harga playbook NYALA (ESBEJE): perilaku lama, harga playbook sah', async (t) => {
  withContractEnv(t, 'co-1');
  const reply = await simulateWith(t, { allowPlaybookPrices: true });
  assert.match(reply, /313\.000/);
});

test('kontrak mati: saklar tidak berefek, harga playbook tetap sah seperti dulu', async (t) => {
  withContractEnv(t, null);
  const reply = await simulateWith(t, { allowPlaybookPrices: false });
  assert.match(reply, /313\.000/);
});

test('kontrak on + saklar mati: harga dari data terstruktur (katalog) tetap sah', async (t) => {
  withContractEnv(t, 'co-1');
  const reply = await simulateWith(t, {
    allowPlaybookPrices: false,
    catalogItems: [{ id: 'i1', kind: 'product', name: 'MU 480', code: 'MU480', category: 'Semen', unit: 'sak', price: 313000, source: 'manual', tags: [] }],
  });
  assert.match(reply, /313\.000/);
});
