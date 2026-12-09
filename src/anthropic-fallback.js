'use strict';

/**
 * Cadangan saat saldo OpenRouter habis: panggilan AI pindah ke Anthropic
 * Messages API (kredit Console sendiri), supaya AI semua company tidak diam
 * seperti 10–11 Nov dan 25 Nov 2026.
 *
 * Hanya dipakai saat OpenRouter menolak karena kredit (HTTP 402 / "requires
 * more credits"). Galat model biasa tetap ditangani rantai OpenRouter seperti
 * sebelumnya. Tanpa ANTHROPIC_API_KEY modul ini mati dan perilaku lama utuh.
 *
 * Nama vendor/model hanya ada di log dan pencatatan biaya server; respons ke
 * pelanggan disaring `maskModelFields` seperti model lain.
 */

const DEFAULT_MODEL = 'claude-opus-5-5';

/** Harga USD per 1 juta token (input, output) dari daftar harga Anthropic, Nov 2026. */
const PRICES = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

/** Model yang menerima `fallbacks` sisi server saat menolak (stop_reason "refusal"). */
const SERVER_FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const SERVER_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/**
 * Batas token keluaran untuk Claude. Model Claude terbaru selalu berpikir dan
 * token berpikir ikut dihitung di max_tokens: batas 512 milik balasan chat
 * bisa habis sebelum balasannya ditulis, lalu ditolak sebagai "cut off".
 * Panjang balasan tetap diatur prompt.
 */
const MIN_MAX_TOKENS = 4096;

/** Galat OpenRouter yang berarti saldo/kredit habis, bukan model rusak. */
const CREDIT_PATTERN = /requires more credits|add more credits|can only afford|insufficient (?:credits|balance)|payment required/i;

function isCreditExhausted(error) {
  if (!error) return false;
  if (error.creditExhausted || error.status === 402) return true;
  return CREDIT_PATTERN.test(String(error.message || '')) || /\bHTTP 402\b/.test(String(error.message || ''));
}

function costUsd(model, usage = {}) {
  const [inPrice, outPrice] = PRICES[model] || PRICES[DEFAULT_MODEL];
  const input = Number(usage.input_tokens || 0);
  const cacheWrite = Number(usage.cache_creation_input_tokens || 0);
  const cacheRead = Number(usage.cache_read_input_tokens || 0);
  const output = Number(usage.output_tokens || 0);
  return ((input + cacheWrite * 1.25 + cacheRead * 0.1) * inPrice + output * outPrice) / 1_000_000;
}

/** Usage Anthropic -> bentuk OpenRouter yang dibaca normalizeUsage (prompt/completion/total/cost). */
function toOpenRouterUsage(model, usage = {}) {
  const prompt = Number(usage.input_tokens || 0) + Number(usage.cache_creation_input_tokens || 0) + Number(usage.cache_read_input_tokens || 0);
  const completion = Number(usage.output_tokens || 0);
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, cost: costUsd(model, usage) };
}

/**
 * Pesan bergaya OpenAI (system/user/assistant) -> { system, messages } Anthropic.
 * Pesan `system` di tengah (FAQ, konteks lead) digabung ke system teratas: cara
 * itu jalan di semua model Claude. Riwayat yang dimulai `assistant` diberi
 * pembuka user, karena Messages API wajib dimulai user.
 */
function toAnthropicMessages(openAiMessages) {
  const system = [];
  const messages = [];
  for (const msg of openAiMessages) {
    const text = typeof msg.content === 'string' ? msg.content : '';
    if (!text.trim()) continue;
    if (msg.role === 'system') system.push(text);
    else if (msg.role === 'user' || msg.role === 'assistant') messages.push({ role: msg.role, content: text });
  }
  if (messages[0]?.role === 'assistant') messages.unshift({ role: 'user', content: '(lanjutan percakapan sebelumnya)' });
  return { system: system.join('\n\n'), messages };
}

function textOf(content = []) {
  return content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
}

/** Satu respons Claude -> galat yang sama bentuknya dengan galat OpenRouter. */
function assertUsable(response, model) {
  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude refused (${model}${response.stop_details?.category ? `, ${response.stop_details.category}` : ''})`);
  }
  if (response.stop_reason === 'max_tokens') {
    throw new Error(`Reply cut off (${model}, finish_reason=length)`);
  }
}

class AnthropicFallback {
  constructor(config = {}) {
    this.apiKey = config.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY ?? '';
    this.model = config.anthropicModel || process.env.ANTHROPIC_FALLBACK_MODEL || DEFAULT_MODEL;
    this._client = config.anthropicClient || null;
    this.enabled = Boolean(this._client || this.apiKey);
  }

  /** Model id yang dicatat di pemakaian AI (gaya OpenRouter, supaya sejajar di /superhuman). */
  get label() {
    return `anthropic/${this.model}`;
  }

  client() {
    if (!this._client) {
      const Anthropic = require('@anthropic-ai/sdk').default;
      // Satu percobaan ulang saja: di jalur balasan customer, menunggu lama lebih buruk daripada jatuh ke agent.
      this._client = new Anthropic({ apiKey: this.apiKey, timeout: 90_000, maxRetries: 1 });
    }
    return this._client;
  }

  async _create(params) {
    const client = this.client();
    if (SERVER_FALLBACK_MODELS.has(this.model)) {
      return client.beta.messages.create({ ...params, betas: [SERVER_FALLBACK_BETA], fallbacks: 'default' });
    }
    return client.messages.create(params);
  }

  _baseParams({ system, maxTokens }) {
    return {
      model: this.model,
      max_tokens: Math.max(Number(maxTokens) || 0, MIN_MAX_TOKENS),
      // Balasan chat tidak butuh penalaran dalam; effort rendah = lebih cepat dan murah.
      output_config: { effort: 'low' },
      // Prompt sistem company panjang dan sama di tiap putaran alat: simpan di cache.
      cache_control: { type: 'ephemeral' },
      ...(system ? { system } : {}),
    };
  }

  /** Balasan tanpa alat. Mengembalikan { text, model, usage } seperti LlmService._callModel. */
  async reply({ openAiMessages, maxTokens, onUsage }) {
    const { system, messages } = toAnthropicMessages(openAiMessages);
    const response = await this._create({ ...this._baseParams({ system, maxTokens }), messages });
    const usage = toOpenRouterUsage(this.model, response.usage);
    onUsage?.(usage);
    assertUsable(response, this.label);
    const text = textOf(response.content);
    if (!text) throw new Error(`No reply content from ${this.label}`);
    return { text, model: this.label, usage };
  }

  /**
   * Membaca gambar (pemeriksa bukti transfer, foto customer). `imageUrls` berisi
   * data URL base64 atau URL http(s). Mengembalikan teks mentah model.
   */
  async describe({ system, text, imageUrls, maxTokens, onUsage }) {
    const images = imageUrls.filter(Boolean).map((url) => {
      const match = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(String(url));
      return match
        ? { type: 'image', source: { type: 'base64', media_type: match[1].toLowerCase(), data: match[2] } }
        : { type: 'image', source: { type: 'url', url: String(url) } };
    });
    const response = await this._create({
      ...this._baseParams({ system, maxTokens }),
      messages: [{ role: 'user', content: [...images, { type: 'text', text }] }],
    });
    onUsage?.(toOpenRouterUsage(this.model, response.usage));
    assertUsable(response, this.label);
    const reply = textOf(response.content);
    if (!reply) throw new Error(`No reply content from ${this.label}`);
    return reply;
  }

  /**
   * Putaran alat seperti LlmService._callModelWithTools: model minta alat, alat
   * dijalankan, hasilnya dikirim balik sebagai tool_result (data, bukan
   * perintah), paling banyak `rounds` kali; putaran terakhir tanpa alat.
   * `runCall(name, args)` menjalankan satu alat dan mengembalikan teks hasilnya.
   */
  async replyWithTools({ openAiMessages, tools, rounds, perRound, maxTokens, onUsage, runCall }) {
    const { system, messages } = toAnthropicMessages(openAiMessages);
    const specs = tools.map((t) => ({
      name: t.name,
      description: t.description || '',
      input_schema: t.parameters && t.parameters.type === 'object' ? t.parameters : { type: 'object', properties: {} },
    }));
    const total = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0 };
    const toolCalls = [];

    for (let round = 0; round <= rounds; round += 1) {
      const response = await this._create({
        ...this._baseParams({ system, maxTokens }),
        messages,
        tools: specs,
        tool_choice: { type: round < rounds ? 'auto' : 'none' },
      });
      const usage = toOpenRouterUsage(this.model, response.usage);
      onUsage?.(usage);
      for (const k of Object.keys(total)) total[k] += usage[k];
      assertUsable(response, this.label);

      const calls = response.content.filter((block) => block.type === 'tool_use');
      if (!calls.length) {
        const text = textOf(response.content);
        if (!text) throw new Error(`No reply content from ${this.label}`);
        return { text, model: this.label, usage: total, toolCalls };
      }

      // Isi asisten dikirim balik utuh (termasuk blok berpikir), sesuai aturan API.
      messages.push({ role: 'assistant', content: response.content });
      const results = [];
      for (const call of calls.slice(0, perRound)) {
        toolCalls.push({ name: call.name, args: call.input || {} });
        results.push({ type: 'tool_result', tool_use_id: call.id, content: await runCall(call.name, call.input || {}) });
      }
      for (const call of calls.slice(perRound)) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: '{"error":"Too many tool calls in one turn"}', is_error: true });
      }
      // Semua hasil alat dalam SATU pesan user.
      messages.push({ role: 'user', content: results });
    }
    throw new Error(`Tool loop did not finish (${this.label})`);
  }
}

module.exports = { AnthropicFallback, isCreditExhausted, toAnthropicMessages, toOpenRouterUsage, costUsd, DEFAULT_MODEL };
