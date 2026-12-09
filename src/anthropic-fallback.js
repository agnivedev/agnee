'use strict';

/**
 * Cadangan saat saldo OpenRouter habis: panggilan AI pindah ke API berformat
 * Anthropic Messages, supaya AI semua company tidak diam seperti 10–11 Nov dan
 * 25 Nov 2026.
 *
 * Penyedia utama Classai Router (router.classai.id, saldo rupiah; permintaan
 * Hanny 7 Des "pakai classai api balance sebagai fallback"). Anthropic API
 * langsung dipakai hanya bila CLASSAI_API_KEY kosong dan ANTHROPIC_API_KEY ada.
 *
 * Hanya dipakai saat OpenRouter menolak karena kredit (HTTP 402 / "requires
 * more credits"). Galat model biasa tetap ditangani rantai OpenRouter seperti
 * sebelumnya. Tanpa kedua key modul ini mati dan perilaku lama utuh.
 *
 * Nama vendor/model hanya ada di log dan pencatatan biaya server; respons ke
 * pelanggan disaring `maskModelFields` seperti model lain.
 */

const PROVIDERS = {
  classai: { baseURL: 'https://router.classai.id', model: 'claude-opus-5.5', escalationModel: 'claude-sonnet-5.5' },
  anthropic: { baseURL: undefined, model: 'claude-opus-5-5', escalationModel: 'claude-sonnet-5-5' },
};
const DEFAULT_MODEL = PROVIDERS.classai.model;
const { tierOfId } = require('./model-tiers');

/** Kurs untuk mengubah kredit Classai ke USD (sama dengan alert biaya). */
const USD_IDR = 16_500;
/** Classai: 1 miliar kredit = Rp150.000. Harga kredit per 1 juta token dari router.classai.id/docs, 9 Des 2026. */
const classaiUsd = (credits) => (credits * 150_000 / 1e9) / USD_IDR;

/**
 * Harga USD per 1 juta token: [input, output, faktor baca cache].
 * Anthropic: daftar harga Nov 2026, baca cache 0,1x. Classai: baca cache 0,5x.
 */
const PRICES = {
  classai: {
    'claude-opus-5.5': [classaiUsd(52.8e6), classaiUsd(264e6), 0.5],
    'claude-sonnet-5.5': [classaiUsd(26.4e6), classaiUsd(132e6), 0.5],
    'claude-haiku-5.5': [classaiUsd(10.8e6), classaiUsd(33e6), 0.5],
    'claude-haiku-4.5': [classaiUsd(6.6e6), classaiUsd(33e6), 0.5],
    'deepseek-v4-flash': [classaiUsd(7.7e6), classaiUsd(30.9e6), 0.5],
    'qwen3.7-plus': [classaiUsd(5.4e6), classaiUsd(24.7e6), 0.5],
    'gpt-6-luna': [classaiUsd(12.4e6), classaiUsd(61.9e6), 0.5],
    'claude-sonnet-5': [classaiUsd(26.4e6), classaiUsd(132e6), 0.5],
    'claude-opus-5': [classaiUsd(66e6), classaiUsd(330e6), 0.5],
  },
  anthropic: {
    'claude-fable-5-2': [8, 40, 0.1],
    'claude-opus-5-5': [4, 20, 0.1],
    'claude-opus-5': [5, 25, 0.1],
    'claude-sonnet-5-5': [2, 10, 0.1],
    'claude-sonnet-5': [2, 10, 0.1],
    'claude-haiku-5-5': [0.1, 0.5, 0.1],
    'claude-haiku-4-5': [1, 5, 0.1],
  },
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

/**
 * Biaya USD satu respons. Model di luar tabel dihitung dengan harga model
 * bawaan penyedianya (Opus): lebih baik tercatat kemahalan daripada nol.
 */
function costUsd(model, usage = {}, provider = 'classai') {
  const table = PRICES[provider] || PRICES.classai;
  const [inPrice, outPrice, cacheReadFactor] = table[model] || table[PROVIDERS[provider]?.model] || table[DEFAULT_MODEL];
  const input = Number(usage.input_tokens || 0);
  const cacheWrite = Number(usage.cache_creation_input_tokens || 0);
  const cacheRead = Number(usage.cache_read_input_tokens || 0);
  const output = Number(usage.output_tokens || 0);
  const cacheWriteFactor = provider === 'anthropic' ? 1.25 : 1;
  return ((input + cacheWrite * cacheWriteFactor + cacheRead * cacheReadFactor) * inPrice + output * outPrice) / 1_000_000;
}

/** Usage Anthropic -> bentuk OpenRouter yang dibaca normalizeUsage (prompt/completion/total/cost). */
function toOpenRouterUsage(model, usage = {}, provider = 'classai') {
  const prompt = Number(usage.input_tokens || 0) + Number(usage.cache_creation_input_tokens || 0) + Number(usage.cache_read_input_tokens || 0);
  const completion = Number(usage.output_tokens || 0);
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, cost: costUsd(model, usage, provider) };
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
    const env = config.env || process.env;
    const classaiKey = config.classaiApiKey ?? env.CLASSAI_API_KEY ?? '';
    const anthropicKey = config.anthropicApiKey ?? env.ANTHROPIC_API_KEY ?? '';
    this.provider = config.fallbackProvider || (classaiKey || !anthropicKey ? 'classai' : 'anthropic');
    if (this.provider === 'classai') {
      this.apiKey = classaiKey;
      this.baseURL = config.classaiBaseUrl || env.CLASSAI_BASE_URL || PROVIDERS.classai.baseURL;
      this.model = config.fallbackModel || env.CLASSAI_FALLBACK_MODEL || PROVIDERS.classai.model;
      this.escalationModel = config.escalationModel || env.CLASSAI_ESCALATION_MODEL || PROVIDERS.classai.escalationModel;
    } else {
      this.apiKey = anthropicKey;
      this.baseURL = PROVIDERS.anthropic.baseURL;
      this.model = config.fallbackModel || env.ANTHROPIC_FALLBACK_MODEL || PROVIDERS.anthropic.model;
      this.escalationModel = config.escalationModel || env.ANTHROPIC_ESCALATION_MODEL || PROVIDERS.anthropic.escalationModel;
    }
    this._client = config.anthropicClient || null;
    this.enabled = Boolean(this._client || this.apiKey);
  }

  /** Model id yang dicatat di pemakaian AI (gaya OpenRouter, supaya sejajar di /superhuman). */
  get label() {
    return this.labelFor(this.model);
  }

  labelFor(model) {
    return `${this.provider}/${model}`;
  }

  /**
   * Model cadangan untuk rantai model pilihan company (id OpenRouter), dari
   * model UTAMA rantai itu: tingkatan Low/Medium/High/Top dipadankan lewat
   * kolom `classai` di model-tiers.js (High/Top model yang sama persis), id
   * Claude lain (mis. rantai eskalasi) dipakai bila penyedia punya model yang
   * sama, selain itu model cadangan bawaan.
   */
  modelFor(chain = [], { escalatedFrom = '' } = {}) {
    const model = this._mappedModel(chain);
    // Eskalasi ("supervisor" saat balasan pertama bermasalah) harus memakai model
    // lain: kalau rantai eskalasi jatuh ke model yang baru saja menjawab, naik
    // ke model eskalasi cadangan (bawaan Sonnet 5.5).
    if (escalatedFrom && String(escalatedFrom).endsWith(`/${model}`)) return this.escalationModel;
    return model;
  }

  _mappedModel(chain) {
    const primary = String((Array.isArray(chain) ? chain.find(Boolean) : '') || '');
    const tier = tierOfId(primary);
    if (this.provider === 'classai' && tier?.classai && PRICES.classai[tier.classai]) return tier.classai;
    const match = /^anthropic\/(claude-[a-z0-9.-]+)$/i.exec(primary);
    if (!match) return this.model;
    const id = this.provider === 'anthropic' ? match[1].toLowerCase().replace(/\./g, '-') : match[1].toLowerCase();
    return PRICES[this.provider]?.[id] ? id : this.model;
  }

  client() {
    if (!this._client) {
      const Anthropic = require('@anthropic-ai/sdk').default;
      // Satu percobaan ulang saja: di jalur balasan customer, menunggu lama lebih buruk daripada jatuh ke agent.
      this._client = new Anthropic({ apiKey: this.apiKey, baseURL: this.baseURL, timeout: 90_000, maxRetries: 1 });
    }
    return this._client;
  }

  async _create(params) {
    const client = this.client();
    // Parameter beta `fallbacks` hanya milik API Anthropic langsung.
    if (this.provider === 'anthropic' && SERVER_FALLBACK_MODELS.has(this.model)) {
      return client.beta.messages.create({ ...params, betas: [SERVER_FALLBACK_BETA], fallbacks: 'default' });
    }
    return client.messages.create(params);
  }

  _baseParams({ system, maxTokens, model = this.model }) {
    return {
      model,
      max_tokens: Math.max(Number(maxTokens) || 0, MIN_MAX_TOKENS),
      // Hanya untuk API Anthropic langsung. Router pihak ketiga hanya menjanjikan
      // field dasar Messages; Classai memasang cache_control sendiri untuk Claude.
      ...(this.provider === 'anthropic' ? {
        // Balasan chat tidak butuh penalaran dalam; effort rendah = lebih cepat dan murah.
        output_config: { effort: 'low' },
        // Prompt sistem company panjang dan sama di tiap putaran alat: simpan di cache.
        cache_control: { type: 'ephemeral' },
      } : {}),
      ...(system ? { system } : {}),
    };
  }

  /** Balasan tanpa alat. Mengembalikan { text, model, usage } seperti LlmService._callModel. */
  async reply({ openAiMessages, maxTokens, onUsage, model = this.model }) {
    const label = this.labelFor(model);
    const { system, messages } = toAnthropicMessages(openAiMessages);
    const response = await this._create({ ...this._baseParams({ system, maxTokens, model }), messages });
    const usage = toOpenRouterUsage(model, response.usage, this.provider);
    onUsage?.(usage, label);
    assertUsable(response, label);
    const text = textOf(response.content);
    if (!text) throw new Error(`No reply content from ${label}`);
    return { text, model: label, usage };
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
    onUsage?.(toOpenRouterUsage(this.model, response.usage, this.provider));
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
  async replyWithTools({ openAiMessages, tools, rounds, perRound, maxTokens, onUsage, runCall, model = this.model }) {
    const label = this.labelFor(model);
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
        ...this._baseParams({ system, maxTokens, model }),
        messages,
        tools: specs,
        tool_choice: { type: round < rounds ? 'auto' : 'none' },
      });
      const usage = toOpenRouterUsage(model, response.usage, this.provider);
      onUsage?.(usage, label);
      for (const k of Object.keys(total)) total[k] += usage[k];
      assertUsable(response, label);

      const calls = response.content.filter((block) => block.type === 'tool_use');
      if (!calls.length) {
        const text = textOf(response.content);
        if (!text) throw new Error(`No reply content from ${label}`);
        return { text, model: label, usage: total, toolCalls };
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
    throw new Error(`Tool loop did not finish (${label})`);
  }
}

module.exports = { AnthropicFallback, isCreditExhausted, toAnthropicMessages, toOpenRouterUsage, costUsd, DEFAULT_MODEL, PROVIDERS };
