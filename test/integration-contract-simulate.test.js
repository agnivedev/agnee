'use strict';

/**
 * Kontrak integrasi lewat /v1/coach/simulate dan chat sungguhan (handleInboundMessage), model tiruan berskrip:
 *   - saklar mati = tidak ada yang berubah (alat tak ditawarkan, balasan apa adanya),
 *   - jalur galat standar: kabar tunggu dari manifest + tanya departemen, dicatat untuk supervisor,
 *   - penjaga generik: angka/status tanpa sumber dibuang (on) atau hanya dicatat (shadow),
 *   - DealPOS lama (integrasi bawaan) persis sama dengan saklar mati maupun hidup.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const path = require('node:path');
const { harness, CHAT } = require('./support/behavior-harness');
const { PRICE_SOURCE_GUIDE } = require('../src/price-source');
const contract = require('../src/integration-contract.js');

const DEMO_DIR = path.join(__dirname, 'fixtures', 'integrations', 'member-demo');
const TOOL = 'member_demo_cek_member';

async function demoInstall(overrides = {}) {
  const res = await contract.loadPackageDir(DEMO_DIR, { trusted: false });
  assert.equal(res.ok, true, res.errors.join('\n'));
  return { id: 'inst-1', status: 'connected', enabled: true, credentials: { apiKey: 'kunci-uji-rahasia' }, package: res.package, ...overrides };
}

/** Env saklar, DNS publik palsu, dan jawaban vendor tiruan; dipulihkan di akhir tes. */
async function withContract(mode, vendor, fn) {
  const saved = { mode: process.env.INTEGRATION_CONTRACT, companies: process.env.INTEGRATION_CONTRACT_COMPANIES };
  const lookup = dns.promises.lookup;
  const prevFetch = globalThis.fetch;
  const vendorCalls = [];
  if (mode) { process.env.INTEGRATION_CONTRACT = mode; process.env.INTEGRATION_CONTRACT_COMPANIES = 'co-1'; } else { delete process.env.INTEGRATION_CONTRACT; delete process.env.INTEGRATION_CONTRACT_COMPANIES; }
  dns.promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('member-demo.example')) { vendorCalls.push(String(url)); return vendor(url, init); }
    return prevFetch(url, init);
  };
  try {
    return await fn(vendorCalls);
  } finally {
    globalThis.fetch = prevFetch;
    dns.promises.lookup = lookup;
    if (saved.mode === undefined) delete process.env.INTEGRATION_CONTRACT; else process.env.INTEGRATION_CONTRACT = saved.mode;
    if (saved.companies === undefined) delete process.env.INTEGRATION_CONTRACT_COMPANIES; else process.env.INTEGRATION_CONTRACT_COMPANIES = saved.companies;
  }
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const MEMBER_OK = () => json({ name: 'Budi', status: 'aktif', rebate_usd: 12.5, office: { open: '08:30' } });
const DOWN = () => json({ error: 'maintenance kunci-uji-rahasia' }, 503);

/** Model tiruan: memanggil alat integrasi bila ditawarkan, lalu menjawab teks tetap. `seen` = panggilan pertama (eskalasi bisa memanggil lagi). */
function modelSays(text, seen = {}) {
  return async (_msg, opts) => {
    seen.calls = (seen.calls || 0) + 1;
    if (seen.calls > 1) return text;
    seen.tools = (opts.tools || []).map((t) => t.name || t.spec?.name);
    seen.prompt = opts.systemPrompt;
    const tool = (opts.tools || []).find((t) => t.name === TOOL);
    seen.out = tool ? await tool.run({}) : null;
    return text;
  };
}

const simulate = (h, customerMessage) => h.server.inject({
  method: 'POST', url: '/v1/coach/simulate', headers: { cookie: h.login },
  payload: { mode: 'ai', grade: false, customerMessage, chatId: CHAT },
});

test('saklar mati: alat integrasi tidak ditawarkan, balasan apa adanya, tanpa event', async (t) => {
  const install = await demoInstall();
  await withContract(null, MEMBER_OK, async (calls) => {
    const seen = {};
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Rebate kakak $40 ya kak.', seen) });
    const body = (await simulate(h, 'rebate saya berapa?')).json();
    assert.ok(!seen.tools.includes(TOOL));
    assert.doesNotMatch(seen.prompt, /DATA INTEGRASI/);
    assert.equal(body.reply, 'Rebate kakak $40 ya kak.');
    assert.equal(body.integration, null);
    assert.equal(calls.length, 0);
  });
});

test('simulate, galat integrasi: kabar tunggu dari manifest + pertanyaan ke departemen (hanya dicatat), tanpa rahasia', async (t) => {
  const install = await demoInstall();
  await withContract('on', DOWN, async (calls) => {
    const seen = {};
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Mohon maaf kak, sistem kami sedang gangguan.', seen) });
    const res = await simulate(h, 'rebate saya bulan ini berapa?');
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(calls.length, 1);
    assert.match(calls[0], /phone=628111222333/, 'nomor chat ini sendiri, bukan dari model');
    assert.equal(seen.out.status, 'integration_error');
    assert.match(seen.prompt, /DATA INTEGRASI/);
    assert.match(seen.prompt, /Rebate \(uang USD\): HANYA dari alat member_demo_cek_member/);
    assert.match(body.reply, /Data akun kakak sedang saya cek ke tim dulu ya/);
    assert.equal(body.integration.action, 'ask_department');
    assert.equal(body.integration.department, 'Finance', 'fallback.department manifest');
    assert.deepEqual(body.integration.errors.map((e) => e.kode), ['http_503']);
    assert.equal(body.departmentQuestions.length, 1);
    assert.match(body.departmentQuestions[0].question, /Member Demo \(galat http_503\)/);
    assert.equal(h.state.questions.length, 0, 'simulator tidak membuat pertanyaan sungguhan');
    assert.equal(h.state.events.length, 0, 'simulator tidak mencatat jejak');
    assert.ok(!res.body.includes('kunci-uji-rahasia'), 'rahasia tidak sampai ke respons');
  });
});

test('simulate, penjaga generik: dolar karangan dibuang, status dari alat dipertahankan', async (t) => {
  const install = await demoInstall();
  await withContract('on', MEMBER_OK, async () => {
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Rebate kakak bulan ini $40 ya. Status akun kakak aktif.') });
    const body = (await simulate(h, 'rebate saya bulan ini berapa? akun saya aktif?')).json();
    assert.equal(body.reply, 'Status akun kakak aktif.');
    assert.equal(body.integration.action, 'strip');
    assert.deepEqual(body.integration.violations.map((v) => [v.kind, v.value]), [['money', '$40']]);
  });
});

test('simulate, semua kalimat tanpa sumber: tidak diam, kabar tunggu + tanya departemen', async (t) => {
  const install = await demoInstall();
  await withContract('on', MEMBER_OK, async () => {
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Kantor buka jam 07.00 kak.') });
    const body = (await simulate(h, 'kantor buka jam berapa?')).json();
    assert.doesNotMatch(body.reply, /07\.00/);
    assert.match(body.reply, /mohon ditunggu/i);
    assert.equal(body.integration.action, 'ask_department');
  });
});

test('mode shadow: penjaga menilai dan melaporkan, balasan tidak diubah', async (t) => {
  const install = await demoInstall();
  await withContract('shadow', MEMBER_OK, async () => {
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Rebate kakak bulan ini $40 ya.') });
    const body = (await simulate(h, 'rebate saya berapa?')).json();
    assert.equal(body.reply, 'Rebate kakak bulan ini $40 ya.');
    assert.equal(body.integration.action, 'shadow');
    assert.equal(body.integration.violations.length, 1);
  });
});

test('integrasi tidak tersambung / dimatikan / kredensial kurang: alat tidak ditawarkan (aturan 2)', async (t) => {
  for (const override of [{ status: 'error' }, { enabled: false }, { credentials: {} }]) {
    const install = await demoInstall(override);
    await withContract('on', MEMBER_OK, async (calls) => {
      const seen = {};
      const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Siap kak.', seen) });
      const body = (await simulate(h, 'halo')).json();
      assert.ok(!seen.tools.includes(TOOL), JSON.stringify(override));
      assert.equal(body.integration, null);
      assert.equal(calls.length, 0);
    });
  }
});

test('company di luar INTEGRATION_CONTRACT_COMPANIES tidak terpengaruh', async (t) => {
  const install = await demoInstall();
  await withContract('on', MEMBER_OK, async () => {
    process.env.INTEGRATION_CONTRACT_COMPANIES = 'co-lain';
    const seen = {};
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Rebate $40.', seen) });
    const body = (await simulate(h, 'rebate?')).json();
    assert.ok(!seen.tools.includes(TOOL));
    assert.equal(body.reply, 'Rebate $40.');
  });
});

test('chat sungguhan, galat integrasi: penilaian sama dengan simulator; pertanyaan ke Finance dibuat dan jejak tercatat', async (t) => {
  const install = await demoInstall();
  await withContract('on', DOWN, async () => {
    const h = await harness(t, { extra: { async listIntegrationInstalls() { return [install]; } }, script: modelSays('Mohon maaf kak, sistem kami sedang gangguan.') });
    const reply = await h.chat('rebate saya bulan ini berapa?');
    assert.match(reply, /Data akun kakak sedang saya cek ke tim dulu ya/);
    assert.equal(h.state.questions.length, 1);
    assert.equal(h.state.questions[0].departmentId, 'd2', 'Finance');
    const ev = h.state.events.find((e) => e.topic === 'integrasi');
    assert.ok(ev, 'jejak AI tidak menebak (topik integrasi) untuk supervisor');
    assert.equal(ev.action, 'ask_department');
    assert.deepEqual(ev.reasons.map((r) => r.code), ['integration_error']);
    assert.match(ev.reasons[0].label, /Member Demo galat \(http_503\)/);
    assert.ok(!JSON.stringify(h.state).includes('kunci-uji-rahasia'), 'rahasia tidak tersimpan di jejak');
  });
});

test('DealPOS lama: alat, prompt, dan balasan identik dengan saklar mati maupun hidup', async (t) => {
  const ITEMS = [
    { id: 'i1', code: 'MU480', name: 'MU 480 Base Plester 40KG', unitPrice: 116400, price: 116400, source: 'dealpos', tags: [], unit: 'sak' },
    { id: 'i2', code: 'MU301', name: 'MU 301 Perekat Bata 40KG', unitPrice: 62000, price: 62000, source: 'dealpos', tags: [], unit: 'sak' },
  ];
  const run = (mode) => withContract(mode, MEMBER_OK, async () => {
    const seen = {};
    const h = await harness(t, {
      extra: { async listCatalogForAi() { return { enabled: true, items: ITEMS, tags: [], syncedAt: null }; } },
      script: modelSays('MU 480 harganya Rp 116.400 per sak kak. MU 301 Rp 99.999 per sak.', seen),
    });
    const body = (await simulate(h, 'harga MU 480 dan MU 301 berapa?')).json();
    return { tools: seen.tools, prompt: seen.prompt, calls: seen.calls, reply: body.reply, uncertainty: body.uncertainty, integration: body.integration };
  });
  const off = await run(null);
  const on = await run('on');
  assert.ok(off.tools.includes('cek_harga'), 'alat DealPOS lama ada');
  assert.deepEqual(on.tools, off.tools);
  // Satu-satunya beda prompt: blok "## SUMBER HARGA" (aturan harga 7 Des) ikut saat kontrak on.
  assert.ok(on.prompt.includes(PRICE_SOURCE_GUIDE), 'blok sumber harga ikut saat kontrak on');
  assert.ok(!off.prompt.includes(PRICE_SOURCE_GUIDE), 'kontrak mati: prompt tanpa blok sumber harga');
  assert.equal(on.prompt.replace(`\n\n${PRICE_SOURCE_GUIDE}`, ''), off.prompt);
  assert.equal(on.calls, off.calls, 'jumlah panggilan model (eskalasi) sama');
  assert.equal(on.reply, off.reply);
  assert.deepEqual(on.uncertainty, off.uncertainty);
  assert.equal(on.integration, null, 'DealPOS bawaan tidak dinilai penjaga generik');
  assert.doesNotMatch(off.reply, /99\.999/, 'penjaga harga lama tetap membuang harga karangan');
});
