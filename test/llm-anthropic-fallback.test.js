'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const LlmService = require('../src/llm-service');
const { AnthropicFallback, isCreditExhausted, toAnthropicMessages, costUsd } = require('../src/anthropic-fallback');

/*
 * Cadangan Claude saat saldo OpenRouter habis (insiden 10–11 Nov, 25 Nov 2026).
 * OpenRouter dipalsukan lewat global.fetch; Anthropic lewat klien palsu yang
 * mencatat parameter permintaan.
 */

const NO_CREDIT = { status: 402, message: 'This request requires more credits, or fewer max_tokens. You requested up to 512 tokens, but can only afford 100.' };

function fakeOpenRouter(t, replies) {
  const original = global.fetch;
  const requests = [];
  global.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    const next = replies.shift();
    if (next && next.status) return { ok: false, status: next.status, statusText: '', json: async () => ({ error: { message: next.message } }) };
    return { ok: true, status: 200, json: async () => next };
  };
  t.after(() => { global.fetch = original; });
  return requests;
}

function fakeAnthropic(responses) {
  const calls = [];
  const create = async (params) => {
    // Salinan: pesan didorong ke array yang sama di putaran berikutnya.
    calls.push(JSON.parse(JSON.stringify(params)));
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, client: { messages: { create }, beta: { messages: { create } } } };
}

const claudeText = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 100 } });
const orAnswer = (text) => ({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.001 } });

function quiet(t) {
  const warn = console.warn; const err = console.error;
  console.warn = () => {}; console.error = () => {};
  t.after(() => { console.warn = warn; console.error = err; });
}

function service({ client, model = 'claude-opus-5.5', provider = 'classai', ...rest } = {}) {
  const usage = [];
  const fallbacks = [];
  const failures = [];
  const llm = new LlmService({
    apiKey: 'or-key',
    // Id di luar tingkatan: cadangan memakai model bawaannya (tingkatan dites terpisah).
    modelChain: ['vendor/model-a', 'vendor/model-b'],
    anthropicFallback: client ? new AnthropicFallback({ anthropicClient: client, fallbackProvider: provider, fallbackModel: model, env: {} }) : new AnthropicFallback({ env: {} }),
    onUsage: (u) => usage.push(u),
    onProviderFallback: (f) => fallbacks.push(f),
    onChainFailure: (f) => failures.push(f),
    ...rest,
  });
  return { llm, usage, fallbacks, failures };
}

test('402 dari OpenRouter: balasan pindah ke Claude lewat Classai, rantai tidak dicoba lagi, alert saldo tetap dipanggil', async (t) => {
  quiet(t);
  const requests = fakeOpenRouter(t, [NO_CREDIT]);
  const { calls, client } = fakeAnthropic([claudeText('Halo kak, stoknya ada.')]);
  const { llm, usage, fallbacks, failures } = service({ client });
  const reply = await llm.generateReply('ada stok?', {
    companyId: 'c1', purpose: 'auto_reply', systemPrompt: 'PROMPT COMPANY',
    history: [{ role: 'assistant', content: 'Halo!' }, { role: 'user', content: 'pagi' }],
    relevantFaqs: [{ intent: ['stok'], answer: 'Stok dicek tiap pagi' }],
  });
  assert.equal(reply.text, 'Halo kak, stoknya ada.');
  assert.equal(reply.model, 'classai/claude-opus-5.5');
  assert.equal(requests.length, 1, 'model kedua di rantai tidak dipanggil: saldo yang sama habis');
  assert.equal(calls.length, 1);
  const p = calls[0];
  assert.equal(p.model, 'claude-opus-5.5');
  assert.match(p.system, /^PROMPT COMPANY/);
  assert.match(p.system, /Stok dicek tiap pagi/, 'pesan system tengah digabung ke system teratas');
  assert.equal(p.messages[0].role, 'user', 'Messages API wajib dimulai user');
  assert.deepEqual(p.messages.at(-1), { role: 'user', content: 'ada stok?' });
  assert.ok(p.messages.every((m) => m.role !== 'system'));
  assert.equal(p.temperature, undefined, 'model Claude terbaru menolak temperature');
  assert.ok(p.max_tokens >= 4096, 'token berpikir tidak boleh menghabiskan batas balasan');
  assert.equal(p.betas, undefined, 'parameter beta Anthropic tidak dikirim ke router');
  assert.equal(p.output_config, undefined);
  assert.equal(p.cache_control, undefined);
  assert.equal(usage.length, 1);
  assert.equal(usage[0].model, 'classai/claude-opus-5.5');
  assert.equal(usage[0].context.companyId, 'c1');
  assert.equal(usage[0].usage.prompt_tokens, 1000);
  assert.equal(usage[0].usage.completion_tokens, 100);
  // Classai: 52,8 jt / 264 jt kredit per 1 juta token, 1 miliar kredit = Rp150.000, kurs 16.500.
  const rp = (1000 * 52.8e6 + 100 * 264e6) / 1e6 * 150_000 / 1e9;
  assert.ok(Math.abs(usage[0].usage.cost - rp / 16_500) < 1e-12);
  assert.equal(fallbacks.length, 1);
  assert.match(fallbacks[0].message, /402/);
  assert.equal(failures.length, 0);
});

test('galat model biasa tidak pindah ke Claude: rantai OpenRouter berjalan seperti dulu', async (t) => {
  quiet(t);
  const requests = fakeOpenRouter(t, [{ status: 400, message: 'model not found' }, orAnswer('dari model kedua')]);
  const { calls, client } = fakeAnthropic([]);
  const { llm, fallbacks } = service({ client });
  const reply = await llm.generateReply('halo', { systemPrompt: 'P' });
  assert.equal(reply.text, 'dari model kedua');
  assert.equal(requests.length, 2);
  assert.equal(calls.length, 0);
  assert.equal(fallbacks.length, 0);
});

test('tanpa ANTHROPIC_API_KEY: 402 berakhir seperti dulu (rantai dicoba semua, null, alert kredit)', async (t) => {
  quiet(t);
  const requests = fakeOpenRouter(t, [NO_CREDIT, NO_CREDIT]);
  const { llm, failures, fallbacks } = service();
  assert.equal(llm.anthropic.enabled, false);
  assert.equal(await llm.generateReply('halo', { systemPrompt: 'P' }), null);
  assert.equal(requests.length, 2, 'semua model di rantai tetap dicoba');
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /HTTP 402 .*more credits/);
  assert.equal(fallbacks.length, 0);
});

test('alat jalan lewat Claude: tool_use -> tool_result dalam satu pesan, rahasia tidak dikirim, blok asisten dikirim balik utuh', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const toolUse = {
    stop_reason: 'tool_use',
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'tu_1', name: 'cek_harga', input: { barang: 'MU 301' } },
      { type: 'tool_use', id: 'tu_2', name: 'cek_stok', input: {} },
    ],
    usage: { input_tokens: 500, output_tokens: 50, cache_read_input_tokens: 2000 },
  };
  const { calls, client } = fakeAnthropic([toolUse, claudeText('MU 301 Rp 62.000 kak.')]);
  const ran = [];
  const tools = [
    { name: 'cek_harga', description: 'harga', parameters: { type: 'object', properties: { barang: { type: 'string' } } }, run: async (args) => { ran.push(args); return { harga: 62000, rahasia: 'margin 30%' }; } },
    { name: 'cek_stok', description: 'stok', parameters: { type: 'object' }, run: async () => { throw new Error('DealPOS mati'); } },
  ];
  const { llm, usage } = service({ client });
  const reply = await llm.generateReply('harga MU 301?', { systemPrompt: 'P', tools, companyId: 'c1' });
  assert.equal(reply.text, 'MU 301 Rp 62.000 kak.');
  assert.deepEqual(reply.toolCalls, [{ name: 'cek_harga', args: { barang: 'MU 301' } }, { name: 'cek_stok', args: {} }]);
  assert.deepEqual(ran, [{ barang: 'MU 301' }]);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].tools[0], { name: 'cek_harga', description: 'harga', input_schema: tools[0].parameters });
  assert.deepEqual(calls[0].tool_choice, { type: 'auto' });
  const second = calls[1].messages;
  assert.deepEqual(second.at(-2), { role: 'assistant', content: toolUse.content });
  const results = second.at(-1);
  assert.equal(results.role, 'user');
  assert.equal(results.content.length, 2);
  assert.equal(results.content[0].tool_use_id, 'tu_1');
  assert.match(results.content[0].content, /62000/);
  assert.doesNotMatch(results.content[0].content, /margin/, 'field rahasia tidak sampai ke model');
  assert.match(results.content[1].content, /DealPOS mati/);
  assert.equal(usage.length, 2, 'tiap putaran dicatat');
  assert.equal(reply.usage.prompt_tokens, 500 + 2000 + 1000);
});

test('putaran alat terakhir melarang alat (tool_choice none)', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const loop = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'cek', input: {} }], usage: { input_tokens: 1, output_tokens: 1 } };
  const { calls, client } = fakeAnthropic([loop, claudeText('selesai')]);
  const { llm } = service({ client });
  const tools = [{ name: 'cek', description: 'c', parameters: { type: 'object' }, run: async () => ({ ok: true }) }];
  const reply = await llm.generateReply('x', { systemPrompt: 'P', tools, maxToolRounds: 1 });
  assert.equal(reply.text, 'selesai');
  assert.deepEqual(calls.map((c) => c.tool_choice.type), ['auto', 'none']);
});

test('Claude juga gagal: null dan alert kredit dengan pesan 402 asli', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const { client } = fakeAnthropic([new Error('overloaded')]);
  const { llm, failures, fallbacks } = service({ client });
  assert.equal(await llm.generateReply('halo', { systemPrompt: 'P' }), null);
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /402/);
  assert.equal(fallbacks.length, 0);
});

test('Claude menolak atau terpotong dianggap gagal, bukan balasan', async (t) => {
  quiet(t);
  for (const bad of [
    { stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [], usage: {} },
    { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Halo ka' }], usage: {} },
  ]) {
    fakeOpenRouter(t, [NO_CREDIT]);
    const { client } = fakeAnthropic([bad]);
    const { llm } = service({ client });
    assert.equal(await llm.generateReply('halo', { systemPrompt: 'P' }), null, bad.stop_reason);
  }
});

test('alat Claude gagal: jawaban tanpa alat lewat Claude membawa catatan sistem; requireTools tidak', async (t) => {
  quiet(t);
  const tools = [{ name: 'cek_alamat', description: 'c', parameters: { type: 'object' }, run: async () => ({}) }];
  fakeOpenRouter(t, [NO_CREDIT]);
  let fake = fakeAnthropic([new Error('tools broke'), claudeText('Nanti tim kami cek ya kak.')]);
  let reply = await service({ client: fake.client }).llm.generateReply('Cilandak', { systemPrompt: 'P', tools });
  assert.equal(reply.text, 'Nanti tim kami cek ya kak.');
  assert.equal(fake.calls[1].tools, undefined);
  assert.match(fake.calls[1].system, /CATATAN SISTEM/);

  fakeOpenRouter(t, [NO_CREDIT]);
  fake = fakeAnthropic([new Error('tools broke')]);
  reply = await service({ client: fake.client }).llm.generateReply('Cilandak', { systemPrompt: 'P', tools, requireTools: true });
  assert.equal(reply, null);
  assert.equal(fake.calls.length, 1);
});

test('describeImage (bukti transfer, media_read) pindah ke Claude saat 402', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const { calls, client } = fakeAnthropic([claudeText('{"nominal":150000}')]);
  const { llm, usage } = service({ client });
  const out = await llm.describeImage({ system: 'S', text: 'Baca', imageDataUrl: 'data:image/jpeg;base64,QUJD', extraImageUrls: ['https://x.test/a.png'], companyId: 'c1', purpose: 'media_read' });
  assert.equal(out, '{"nominal":150000}');
  const content = calls[0].messages[0].content;
  assert.deepEqual(content[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
  assert.deepEqual(content[1], { type: 'image', source: { type: 'url', url: 'https://x.test/a.png' } });
  assert.equal(usage[0].context.purpose, 'media_read');
});

test('describeImage tanpa key: galat 402 tetap dilempar seperti dulu', async (t) => {
  fakeOpenRouter(t, [NO_CREDIT]);
  const { llm } = service();
  await assert.rejects(llm.describeImage({ system: 'S', text: 'Baca', imageDataUrl: 'data:image/png;base64,QQ==' }), /HTTP 402/);
});

test('Anthropic langsung: effort rendah, cache, dan fallbacks sisi server untuk Opus 5.5', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const { calls, client } = fakeAnthropic([claudeText('ok')]);
  const { llm, usage } = service({ client, provider: 'anthropic', model: 'claude-opus-5-5' });
  const reply = await llm.generateReply('halo', { systemPrompt: 'P', companyId: 'c1' });
  assert.equal(reply.model, 'anthropic/claude-opus-5-5');
  assert.deepEqual(calls[0].betas, ['server-side-fallback-2026-07-01']);
  assert.equal(calls[0].fallbacks, 'default');
  assert.deepEqual(calls[0].output_config, { effort: 'low' });
  assert.deepEqual(calls[0].cache_control, { type: 'ephemeral' });
  assert.ok(Math.abs(usage[0].usage.cost - (1000 * 4 + 100 * 20) / 1e6) < 1e-12);
});

test('Anthropic langsung, model tanpa fallbacks sisi server: endpoint biasa tanpa beta', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const { calls, client } = fakeAnthropic([claudeText('ok')]);
  const { llm } = service({ client, provider: 'anthropic', model: 'claude-haiku-5-5' });
  await llm.generateReply('halo', { systemPrompt: 'P' });
  assert.equal(calls[0].betas, undefined);
  assert.equal(calls[0].fallbacks, undefined);
  assert.equal(calls[0].model, 'claude-haiku-5-5');
});

test('pemilihan penyedia dari env: Classai didahulukan, Anthropic hanya bila Classai kosong, tanpa key mati', () => {
  const classai = new AnthropicFallback({ env: { CLASSAI_API_KEY: 'sk_live_x', ANTHROPIC_API_KEY: 'sk-ant-x' } });
  assert.equal(classai.provider, 'classai');
  assert.equal(classai.baseURL, 'https://router.classai.id');
  assert.equal(classai.model, 'claude-opus-5.5');
  assert.equal(classai.enabled, true);
  const custom = new AnthropicFallback({ env: { CLASSAI_API_KEY: 'k', CLASSAI_FALLBACK_MODEL: 'claude-haiku-5.5' } });
  assert.equal(custom.model, 'claude-haiku-5.5');
  const anthropic = new AnthropicFallback({ env: { ANTHROPIC_API_KEY: 'sk-ant-x' } });
  assert.equal(anthropic.provider, 'anthropic');
  assert.equal(anthropic.baseURL, undefined);
  assert.equal(anthropic.model, 'claude-opus-5-5');
  assert.equal(new AnthropicFallback({ env: {} }).enabled, false);
});

test('pengenal galat kredit', () => {
  assert.equal(isCreditExhausted({ status: 402, message: '' }), true);
  assert.equal(isCreditExhausted(new Error('OpenRouter API error (m): HTTP 402 Payment Required')), true);
  assert.equal(isCreditExhausted(new Error('Insufficient credits')), true);
  assert.equal(isCreditExhausted(new Error('OpenRouter API error (m): HTTP 429 rate limited')), false);
  assert.equal(isCreditExhausted(new Error('Reply cut off (m, finish_reason=length)')), false);
  assert.equal(isCreditExhausted(null), false);
});

test('konversi pesan: kosong dibuang, system digabung', () => {
  const { system, messages } = toAnthropicMessages([
    { role: 'system', content: 'A' }, { role: 'user', content: '' }, { role: 'system', content: 'B' }, { role: 'user', content: 'hai' },
  ]);
  assert.equal(system, 'A\n\nB');
  assert.deepEqual(messages, [{ role: 'user', content: 'hai' }]);
  assert.ok(Math.abs(costUsd('claude-haiku-5-5', { input_tokens: 1e6, output_tokens: 1e6 }, 'anthropic') - 0.6) < 1e-9);
  // Model di luar tabel dihitung dengan harga model bawaan, bukan nol.
  assert.ok(costUsd('model-baru', { input_tokens: 1e6 }, 'classai') > 0);
});

test('model cadangan mengikuti tingkatan model utama pilihan company (Low/Medium/High/Top)', async (t) => {
  quiet(t);
  const cases = [
    [['anthropic/claude-sonnet-5', 'openai/gpt-5.4-mini'], 'claude-sonnet-5'], // Top: model sama
    [['anthropic/claude-haiku-4.5'], 'claude-haiku-4.5'], // High: model sama
    [['openai/gpt-5.4-mini', 'anthropic/claude-sonnet-5'], 'gpt-6-luna'], // Medium D (bawaan platform)
    [['openai/gpt-4o-mini'], 'gpt-6-luna'], // Medium B
    [['qwen/qwen-2.5-72b-instruct'], 'qwen3.7-plus'], // Medium C
    [['meta-llama/llama-3.3-70b-instruct'], 'qwen3.7-plus'], // Medium A
    [['meta-llama/llama-3.1-8b-instruct'], 'deepseek-v4-flash'], // Low B
    [['mistralai/mistral-nemo'], 'deepseek-v4-flash'], // Low A
    [['google/gemini-2.5-flash-lite'], 'deepseek-v4-flash'], // Low C
    [['anthropic/claude-haiku-5.5'], 'claude-haiku-5.5'], // id Claude di luar tingkatan (rantai eskalasi)
    [['anthropic/claude-model-tak-dikenal'], 'claude-haiku-5.5'], // tak dikenal: model cadangan bawaan
    [['vendor/model-a'], 'claude-haiku-5.5'],
  ];
  for (const [modelChain, expected] of cases) {
    fakeOpenRouter(t, [NO_CREDIT]);
    const { calls, client } = fakeAnthropic([claudeText('ok')]);
    const { llm, usage } = service({ client, model: 'claude-haiku-5.5' });
    const reply = await llm.generateReply('halo', { systemPrompt: 'P', companyId: 'c1', modelChain });
    assert.equal(calls[0].model, expected, JSON.stringify(modelChain));
    assert.equal(reply.model, `classai/${expected}`);
    assert.equal(usage[0].model, `classai/${expected}`, 'pemakaian dicatat dengan model yang benar-benar dipakai');
  }
});

test('model pilihan company lewat jalur alat, dan id Anthropic langsung memakai tanda hubung', async (t) => {
  quiet(t);
  fakeOpenRouter(t, [NO_CREDIT]);
  const loop = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'cek', input: {} }], usage: { input_tokens: 1, output_tokens: 1 } };
  const { calls, client } = fakeAnthropic([loop, claudeText('selesai')]);
  const { llm } = service({ client, model: 'claude-haiku-5.5' });
  const tools = [{ name: 'cek', description: 'c', parameters: { type: 'object' }, run: async () => ({ ok: true }) }];
  await llm.generateReply('x', { systemPrompt: 'P', tools, modelChain: ['anthropic/claude-sonnet-5'] });
  assert.deepEqual(calls.map((c) => c.model), ['claude-sonnet-5', 'claude-sonnet-5']);

  const direct = new AnthropicFallback({ env: { ANTHROPIC_API_KEY: 'k' } });
  assert.equal(direct.modelFor(['anthropic/claude-haiku-4.5']), 'claude-haiku-4-5');
  assert.equal(direct.modelFor(['openai/gpt-5.4-mini']), 'claude-opus-5-5', 'Anthropic langsung hanya punya Claude');
});

test('eskalasi (supervisor) saat saldo habis: model rantai eskalasi dipakai, naik ke model eskalasi bila sama dengan yang baru menjawab', async (t) => {
  quiet(t);
  const run = async (context) => {
    fakeOpenRouter(t, [NO_CREDIT]);
    const { calls, client } = fakeAnthropic([claudeText('ok')]);
    const { llm } = service({ client, model: 'claude-haiku-5.5' });
    const reply = await llm.generateReply('halo', { systemPrompt: 'P', ...context });
    return { model: calls[0].model, label: reply.model };
  };
  const chain = ['anthropic/claude-haiku-5.5', 'openai/gpt-5.4-mini'];
  // Balasan pertama lewat cadangan haiku-5.5, rantai eskalasi juga haiku-5.5: naik ke Sonnet 5.5.
  assert.deepEqual(await run({ modelChain: chain, escalatedFrom: 'classai/claude-haiku-5.5' }), { model: 'claude-sonnet-5.5', label: 'classai/claude-sonnet-5.5' });
  // Balasan pertama dari model lain (mis. Top = sonnet-5): model rantai eskalasi dipakai apa adanya.
  assert.equal((await run({ modelChain: chain, escalatedFrom: 'classai/claude-sonnet-5' })).model, 'claude-haiku-5.5');
  // Bukan eskalasi: tidak berubah.
  assert.equal((await run({ modelChain: chain })).model, 'claude-haiku-5.5');
  const env = new AnthropicFallback({ env: { CLASSAI_API_KEY: 'k', CLASSAI_ESCALATION_MODEL: 'claude-opus-5.5' } });
  assert.equal(env.escalationModel, 'claude-opus-5.5');
});
