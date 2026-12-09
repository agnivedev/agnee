'use strict';

const leakGuard = require('./internal-leak-guard');
const { AnthropicFallback, isCreditExhausted } = require('./anthropic-fallback');

/**
 * Balasan yang berhenti di tengah kalimat tidak boleh sampai ke customer.
 * OpenRouter mengembalikan isi setengah jadi dengan finish_reason "error"
 * saat penyedia modelnya terputus, dan "length" saat batas token habis;
 * keduanya dulu diterima begitu saja sebagai balasan sah.
 */
function assertComplete(finishReason, model) {
  if (finishReason !== 'error' && finishReason !== 'length') return;
  const error = new Error(`Reply cut off (${model}, finish_reason=${finishReason})`);
  error.interrupted = finishReason === 'error';
  throw error;
}

/**
 * Jawaban cadangan tanpa alat dipakai saat model gagal membawa alatnya
 * (mis. Gemini memblokir permintaan beralat dengan PROHIBITED_CONTENT). Prompt
 * yang sama tetap menyuruh "panggil alat X", jadi tanpa catatan ini model
 * menulis pemanggilan itu sebagai teks — dan teksnya sampai ke customer — atau
 * mengarang hasil yang seharusnya datang dari alat.
 */
const FALLBACK_NOTE = `## CATATAN SISTEM
Alat pencarian dan pengecekan sedang tidak tersedia untuk balasan ini. Jangan menulis pemanggilan alat atau nama alat apa pun. Jangan mengarang data yang biasanya diambil dari alat (ongkir, stok, harga, alamat, hasil pengecekan). Kalau customer butuh data itu, katakan dengan sopan bahwa tim akan mengeceknya dan menghubunginya kembali.`;

/**
 * Model dipakai bergantian hanya saat permintaan beralat DIBLOKIR penyedianya
 * (Gemini: "blocked the request: PROHIBITED_CONTENT"). Selama tidak diblokir,
 * model bawaan company tetap dipakai; pemblokiran bergantung isi prompt dan
 * tidak berarti modelnya rusak. Keduanya lolos uji alat dengan prompt yang
 * sama yang diblokir Gemini.
 */
const DEFAULT_TOOL_FALLBACK_MODELS = ['openai/gpt-4o-mini', 'deepseek/deepseek-chat-v3.1'];

const BLOCKED_PATTERN = /blocked the request|PROHIBITED_CONTENT/i;

/** Respons 200 tanpa isi dari OpenRouter membawa alasannya di `error.message`. */
function emptyReplyError(model, data) {
  const reason = data?.error?.message;
  const error = new Error(reason ? `${reason} (${model})` : `No reply content from ${model}`);
  if (reason && BLOCKED_PATTERN.test(reason)) error.blocked = true;
  return error;
}

/** Galat HTTP dari OpenRouter: status ikut dibawa supaya 402 (saldo habis) bisa dikenali. */
function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  if (isCreditExhausted(error)) error.creditExhausted = true;
  return error;
}

function isBlocked(error) {
  return Boolean(error?.blocked) || BLOCKED_PATTERN.test(String(error?.message || ''));
}

/** Teks balasan yang berisi pemanggilan alat mentah, bukan jawaban untuk customer. */
function leaksToolCall(text, tools = []) {
  const body = String(text || '');
  if (/<\/?tool_?call>|\btool_code\b|^\s*```\s*(?:tool|json)?\s*\n?\s*\{?\s*"?name"?\s*:/i.test(body)) return true;
  return tools.some((tool) => {
    const name = String(tool?.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return name && new RegExp(`(^|[^a-z0-9_])${name}\\s*(\\(|:|\\{|$)`, 'i').test(body);
  });
}

class LlmService {
  constructor(config = {}) {
    this.apiKey = config.apiKey || process.env.OPENROUTER_API_KEY;
    this.model = config.model || process.env.OPENROUTER_MODEL || 'openai/gpt-5.4-mini';
    this.modelChain = config.modelChain || [];
    const envFallback = (process.env.OPENROUTER_TOOL_FALLBACK_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
    this.toolFallbackModels = config.toolFallbackModels || (envFallback.length ? envFallback : DEFAULT_TOOL_FALLBACK_MODELS);
    this.baseUrl = 'https://openrouter.ai/api/v1';
    this.contextWindow = config.contextWindow || 8000;
    this.maxTokens = config.maxTokens || 512;
    this.enabled = config.enabled !== false && !!this.apiKey;
    /**
     * Dipanggil sekali per panggilan model yang berhasil.
     *
     * Dipasang dari luar supaya modul ini tetap tidak tahu apa-apa soal
     * database. Kegagalan pencatatan tidak boleh menggagalkan balasan ke
     * customer — pemanggilnya yang menelan errornya.
     */
    this.onUsage = config.onUsage || null;
    /**
     * Dipanggil saat SEMUA model di rantai gagal (balasan null). Tanpa ini
     * kegagalan hanya muncul di console.error: 10–11 Nov saldo OpenRouter habis
     * dan customer ESBEJE didiamkan lebih dari sehari tanpa ada yang tahu.
     */
    this.onChainFailure = config.onChainFailure || null;
    /**
     * Cadangan saat saldo OpenRouter habis (402): Classai Router (atau API
     * Anthropic langsung) lewat format Anthropic Messages. Tanpa
     * CLASSAI_API_KEY / ANTHROPIC_API_KEY ia mati dan perilaku lama tidak berubah.
     */
    this.anthropic = config.anthropicFallback || new AnthropicFallback(config);
    /**
     * Dipanggil saat balasan diselamatkan cadangan Claude. Saldo OpenRouter
     * tetap habis dan harus diisi: tanpa ini alert saldo diam karena rantai
     * tidak lagi "gagal semua".
     */
    this.onProviderFallback = config.onProviderFallback || null;
  }

  async _callModel(model, userMessage, context) {
    const systemPrompt = context.systemPrompt || this.getDefaultSystemPrompt();
    const messages = this.buildMessages(userMessage, context);

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      // Tanpa batas waktu, satu model yang menggantung menahan permintaan
      // selamanya — MCP sudah menyerah di 15 detik sementara kuota terpakai.
      signal: AbortSignal.timeout(60_000),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
        'HTTP-Referer': 'https://agnee.agnive.co',
        'X-Title': 'Agnee Customer Service Bot',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages,
          { role: 'user', content: userMessage },
        ],
        temperature: 0.7,
        max_tokens: this.maxTokensFor(context),
        top_p: 0.95,
        // Tanpa ini OpenRouter hanya mengembalikan jumlah token, tanpa biaya.
        // `normalizeUsage` sudah lama membaca `usage.cost` — field yang tidak
        // pernah datang, jadi biaya tercatat nol untuk semua pemakaian.
        usage: { include: true },
      }),
    });

    if (!response.ok) {
      // Gateway 502/524 menjawab HTML: tanpa catch, status HTTP hilang dan log
      // hanya berisi "Unexpected token '<'" (audit 3 Des 2026).
      const error = await response.json().catch(() => ({}));
      throw httpError(`OpenRouter API error (${model}): HTTP ${response.status} ${error.error?.message || response.statusText || ''}`.trim(), response.status);
    }

    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content;
    if (!reply) throw emptyReplyError(model, data);
    assertComplete(data.choices?.[0]?.finish_reason, model);

    if (this.onUsage) {
      try {
        this.onUsage({ model, usage: data.usage, context });
      } catch { /* pencatatan tidak boleh menjatuhkan balasan */ }
    }
    return { text: reply.trim(), model, usage: data.usage };
  }

  /**
   * Membaca satu gambar dan mengembalikan teks mentah model (dipakai pemeriksa
   * bukti transfer). Model penglihat tetap model platform, bukan rantai tenant:
   * tidak semua model di rantai bisa membaca gambar. Pemakaian dicatat lewat
   * onUsage seperti panggilan lain. Melempar bila gagal; pemanggil yang menelan.
   */
  async describeImage(args) {
    try {
      return await this._describeImageOpenRouter(args);
    } catch (err) {
      if (!(this.anthropic.enabled && isCreditExhausted(err))) throw err;
      const { system, text, imageDataUrl, extraImageUrls = [], companyId, purpose = 'vision' } = args;
      const reply = await this.anthropic.describe({
        system, text, imageUrls: [imageDataUrl, ...extraImageUrls], maxTokens: 600,
        onUsage: (usage) => this._recordUsage(this.anthropic.label, usage, { companyId, purpose }),
      });
      this._notifyProviderFallback(err);
      return reply;
    }
  }

  async _describeImageOpenRouter({ system, text, imageDataUrl, extraImageUrls = [], companyId, purpose = 'vision', model = 'openai/gpt-5.4-mini' }) {
    if (!this.enabled) throw new Error('LLM tidak aktif');
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(45_000),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
        'HTTP-Referer': 'https://agnee.agnive.co',
        'X-Title': 'Agnee Customer Service Bot',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: imageDataUrl } }, ...extraImageUrls.map((url) => ({ type: 'image_url', image_url: { url } }))] },
        ],
        temperature: 0,
        max_tokens: 600,
        usage: { include: true },
      }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw httpError(`OpenRouter API error (${model}): HTTP ${response.status} ${error.error?.message || response.statusText || ''}`.trim(), response.status);
    }
    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content;
    if (!reply) throw new Error(`No reply content from ${model}`);
    assertComplete(data.choices?.[0]?.finish_reason, model);
    if (this.onUsage) {
      try { this.onUsage({ model, usage: data.usage, context: { companyId, purpose } }); } catch { /* pencatatan tidak boleh menggagalkan */ }
    }
    return String(reply).trim();
  }

  /**
   * The same call, but the model may look things up first: `context.tools` is
   * a list of { name, description, parameters (JSON Schema), run(args) }.
   * The model asks for a tool, we run it and hand back the result, at most
   * `maxToolRounds` times; the last round forbids tools so it must answer.
   * Tool output goes back as data in a "tool" message, never as instructions.
   */
  /**
   * Balasan chat pendek cukup di batas platform (512). Pekerjaan yang
   * menulis ulang seluruh dokumen minta batas sendiri lewat `context.maxTokens`;
   * tanpa itu dokumen panjang terpotong dan balasannya ditolak sebagai "cut off".
   */
  maxTokensFor(context = {}) {
    const asked = Number(context.maxTokens);
    return Number.isInteger(asked) && asked > 0 ? Math.min(asked, 8000) : this.maxTokens;
  }

  async _callModelWithTools(model, userMessage, context) {
    const systemPrompt = context.systemPrompt || this.getDefaultSystemPrompt();
    const conversation = [
      { role: 'system', content: systemPrompt },
      ...this.buildMessages(userMessage, context),
      { role: 'user', content: userMessage },
    ];
    const specs = context.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    const byName = new Map(context.tools.map((t) => [t.name, t]));
    const rounds = Math.max(0, Math.min(context.maxToolRounds ?? 3, 5));
    // Alat cari cukup empat per putaran; pemanggil yang memang butuh banyak
    // sekaligus (asisten Latih AI) menaikkannya lewat `maxToolCalls`.
    const perRound = Number.isInteger(context.maxToolCalls) ? Math.min(Math.max(context.maxToolCalls, 1), 12) : 4;
    const toolCalls = [];
    const total = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0 };

    for (let round = 0; round <= rounds; round += 1) {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
          'HTTP-Referer': 'https://agnee.agnive.co',
          'X-Title': 'Agnee Customer Service Bot',
        },
        body: JSON.stringify({
          model,
          messages: conversation,
          tools: specs,
          tool_choice: round < rounds ? 'auto' : 'none',
          temperature: 0.7,
          max_tokens: this.maxTokensFor(context),
          top_p: 0.95,
          usage: { include: true },
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw httpError(`OpenRouter API error (${model}): HTTP ${response.status} ${error.error?.message || response.statusText || ''}`.trim(), response.status);
      }
      const data = await response.json();
      if (this.onUsage) {
        try {
          this.onUsage({ model, usage: data.usage, context });
        } catch { /* pencatatan tidak boleh menjatuhkan balasan */ }
      }
      for (const k of Object.keys(total)) total[k] += Number(data.usage?.[k] || 0);

      const message = data.choices?.[0]?.message || {};
      const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (!calls.length) {
        if (!message.content) throw emptyReplyError(model, data);
        assertComplete(data.choices?.[0]?.finish_reason, model);
        return { text: String(message.content).trim(), model, usage: total, toolCalls };
      }

      conversation.push({ role: 'assistant', content: message.content || '', tool_calls: calls });
      for (const call of calls.slice(0, perRound)) {
        let args = {};
        let content;
        try {
          args = JSON.parse(call.function?.arguments || '{}');
          content = await this._runTool(byName, call.function?.name, args);
        } catch (err) {
          content = JSON.stringify({ error: err.message });
        }
        toolCalls.push({ name: call.function?.name, args });
        conversation.push({ role: 'tool', tool_call_id: call.id, content });
      }
      // Calls beyond four in one turn are answered as refused, so the model
      // is not left waiting on a result that never comes.
      for (const call of calls.slice(perRound)) {
        conversation.push({ role: 'tool', tool_call_id: call.id, content: '{"error":"Too many tool calls in one turn"}' });
      }
    }
    throw new Error(`Tool loop did not finish (${model})`);
  }

  /**
   * Menjalankan satu alat dan mengembalikan hasilnya sebagai teks untuk model.
   * Field `rahasia` (alasan internal) tidak dikirim ke model; pemanggil tetap
   * punya hasil utuh (ctx.toolOutputs) untuk pagar bocoran internal.
   */
  async _runTool(byName, name, args) {
    const tool = byName.get(name);
    let output;
    try {
      output = tool ? await tool.run(args) : { error: `Unknown tool ${name}` };
    } catch (err) {
      output = { error: err.message };
    }
    const { visible } = leakGuard.splitSecret(output);
    return JSON.stringify(visible).slice(0, 8000);
  }

  _recordUsage(model, usage, context) {
    if (!this.onUsage) return;
    try {
      this.onUsage({ model, usage, context });
    } catch { /* pencatatan tidak boleh menjatuhkan balasan */ }
  }

  _notifyProviderFallback(err) {
    try { this.onProviderFallback?.({ message: String(err?.message || '') }); } catch { /* pemantau tidak boleh menjatuhkan balasan */ }
  }

  /**
   * Saldo OpenRouter habis: jawab lewat Claude dengan prompt, riwayat, dan alat
   * yang sama. Bila jalur beralat gagal, sekali lagi tanpa alat (dengan catatan
   * sistem yang sama seperti jalur OpenRouter), kecuali pemanggil mewajibkan alat.
   */
  async _replyViaAnthropic(userMessage, context, withTools, chain = []) {
    // Model cadangan mengikuti model utama pilihan company bila penyedia cadangan punya yang sama.
    const model = this.anthropic.modelFor(chain, { escalatedFrom: context.escalatedFrom });
    const systemPrompt = context.systemPrompt || this.getDefaultSystemPrompt();
    const build = (prompt) => [
      { role: 'system', content: prompt },
      ...this.buildMessages(userMessage, context),
      { role: 'user', content: userMessage },
    ];
    const onUsage = (usage, label) => this._recordUsage(label, usage, context);
    const maxTokens = this.maxTokensFor(context);
    if (withTools) {
      const byName = new Map(context.tools.map((t) => [t.name, t]));
      try {
        return await this.anthropic.replyWithTools({
          openAiMessages: build(systemPrompt),
          tools: context.tools,
          rounds: Math.max(0, Math.min(context.maxToolRounds ?? 3, 5)),
          perRound: Number.isInteger(context.maxToolCalls) ? Math.min(Math.max(context.maxToolCalls, 1), 12) : 4,
          maxTokens,
          onUsage,
          runCall: (name, args) => this._runTool(byName, name, args),
          model,
        });
      } catch (err) {
        console.warn(`Cadangan Claude beralat gagal: ${err.message}`);
        if (context.requireTools) throw err;
      }
      const reply = await this.anthropic.reply({ openAiMessages: build(`${systemPrompt}\n\n${FALLBACK_NOTE}`), maxTokens, onUsage, model });
      if (leaksToolCall(reply.text, context.tools)) throw new Error(`Fallback reply from ${reply.model} contained a raw tool call`);
      return reply;
    }
    return this.anthropic.reply({ openAiMessages: build(systemPrompt), maxTokens, onUsage, model });
  }

  async generateReply(userMessage, context = {}) {
    if (!this.enabled) {
      console.warn('LLM service disabled or API key not configured');
      return null;
    }

    // context.modelChain adalah setting company pemanggil (lihat
    // database.getAiSettings) — ia mengalahkan this.modelChain, yang sekarang
    // cuma fallback platform kalau company itu belum pernah menyetel chain-nya
    // sendiri. Tanpa ini, satu instance LlmService yang dipakai semua tenant
    // tidak bisa membedakan model pilihan tenant A dari tenant B.
    const companyChain = Array.isArray(context.modelChain) ? context.modelChain.filter(Boolean) : [];
    const chain = companyChain.length ? companyChain : (this.modelChain.length ? this.modelChain : [this.model]);
    let lastError;

    const withTools = Array.isArray(context.tools) && context.tools.length > 0;
    let blockedByProvider = false;
    let creditError = null;
    chainLoop: for (const model of chain) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          return withTools
            ? await this._callModelWithTools(model, userMessage, context)
            : await this._callModel(model, userMessage, context);
        } catch (err) {
          lastError = err;
          // Saldo OpenRouter habis: model lain di rantai akan ditolak sama.
          // Hanya bila cadangan Claude terpasang; tanpa itu jalannya seperti dulu.
          if (this.anthropic.enabled && isCreditExhausted(err)) {
            console.warn(`Saldo OpenRouter habis (${model}): ${err.message}; pindah ke cadangan ${this.anthropic.label}`);
            creditError = err;
            break chainLoop;
          }
          // Gangguan di tengah penyusunan balasan biasanya sesaat: satu kali
          // ulang pada model yang sama sebelum pindah ke model berikutnya.
          if (err.interrupted && attempt === 1) continue;
          // Jaringan putus-nyambung meninggalkan koneksi lama yang sudah mati;
          // percobaan kedua membuka koneksi baru. Hanya untuk kegagalan di
          // tingkat jaringan (TypeError "fetch failed"), bukan jawaban error
          // dari penyedia, yang tidak akan berubah kalau diulang.
          const cause = err.cause?.code || err.cause?.message;
          if (err instanceof TypeError && err.message === 'fetch failed' && attempt === 1) {
            console.warn(`Model ${model} network error${cause ? ` (${cause})` : ''}, retrying once`);
            continue;
          }
          console.warn(`Model ${model} failed: ${err.message}${cause ? ` (${cause})` : ''}${chain.length > 1 ? ', trying next...' : ''}`);
          if (withTools && isBlocked(err)) blockedByProvider = true;
          break;
        }
      }
    }

    if (creditError) {
      try {
        const result = await this._replyViaAnthropic(userMessage, context, withTools, chain);
        this._notifyProviderFallback(creditError);
        return result;
      } catch (err) {
        console.error('Cadangan Claude gagal:', err.message);
      }
      // Pesan kredit asli yang dilaporkan: alert saldo hanya mengenali galat kredit.
      lastError = creditError;
      console.error('All models in chain failed. Last error:', lastError.message);
      try { this.onChainFailure?.({ message: String(lastError.message || ''), context }); } catch { /* pemantau tidak boleh menjatuhkan balasan */ }
      return null;
    }

    // Permintaan beralat diblokir penyedia model: coba model lain DENGAN alat
    // yang sama sebelum menyerah ke jawaban tanpa alat, yang tidak bisa
    // mengecek ongkir, stok, atau alamat.
    if (withTools && blockedByProvider) {
      for (const model of this.toolFallbackModels.filter((m) => !chain.includes(m))) {
        try {
          const result = await this._callModelWithTools(model, userMessage, context);
          console.warn(`Permintaan beralat diblokir di ${chain.join(',')}; dijawab oleh ${model}`);
          return result;
        } catch (err) {
          lastError = err;
          console.warn(`Model cadangan beralat ${model} failed: ${err.message}`);
        }
      }
    }

    // A model or provider that cannot take tools should not leave the
    // customer unanswered: answer once more without them.
    // Kecuali pemanggil yang hasilnya HANYA berarti kalau alatnya jalan (asisten
    // Latih AI): jawaban tanpa alat di sana berarti usulan yang diklaim tapi tak ada.
    if (withTools && !context.requireTools) {
      const { tools: _ignored, ...plain } = context;
      const fallbackContext = { ...plain, systemPrompt: `${context.systemPrompt || this.getDefaultSystemPrompt()}\n\n${FALLBACK_NOTE}` };
      for (const model of chain) {
        try {
          const reply = await this._callModel(model, userMessage, fallbackContext);
          // Teks yang isinya pemanggilan alat tidak boleh sampai ke customer;
          // lebih baik tanpa balasan (jatuh ke agent manusia) daripada itu.
          if (leaksToolCall(reply?.text, context.tools)) {
            lastError = new Error(`Fallback reply from ${model} contained a raw tool call`);
            console.warn(lastError.message);
            continue;
          }
          return reply;
        } catch (err) {
          lastError = err;
        }
      }
    }

    console.error('All models in chain failed. Last error:', lastError?.message);
    try { this.onChainFailure?.({ message: String(lastError?.message || ''), context }); } catch { /* pemantau tidak boleh menjatuhkan balasan */ }
    return null;
  }

  buildMessages(userMessage, context = {}) {
    const messages = [];

    // Add conversation history (if available)
    if (context.history && Array.isArray(context.history)) {
      // Lima pesan cukup untuk obrolan pendek. Template yang berjenjang (KS)
      // butuh lebih panjang, supaya tingkat yang sudah ditolak tidak keluar dari
      // jendela lalu ditawarkan lagi; pemanggil menaikkannya lewat historyLimit.
      const limit = Number.isInteger(context.historyLimit) ? Math.min(Math.max(context.historyLimit, 1), 30) : 5;
      for (const msg of context.history.slice(-limit)) {
        if (msg.role === 'user' || msg.role === 'assistant') {
          messages.push({
            role: msg.role,
            content: msg.content,
          });
        }
      }
    }

    // Add relevant FAQ context
    if (context.relevantFaqs && context.relevantFaqs.length > 0) {
      const faqContext = context.relevantFaqs
        .map(faq => `Q: ${faq.intent.join(', ')}\nA: ${faq.answer}`)
        .join('\n\n');

      messages.push({
        role: 'system',
        content: `Relevant knowledge base entries:\n\n${faqContext}`,
      });
    }

    // Add lead context (if qualified)
    if (context.leadState) {
      const stateContext = Object.entries(context.leadState)
        .filter(([_, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');

      if (stateContext) {
        messages.push({
          role: 'system',
          content: `Current lead context:\n${stateContext}`,
        });
      }
    }

    return messages;
  }

  getDefaultSystemPrompt() {
    return `Anda adalah customer service Agnee yang membantu pelanggan lewat WhatsApp.

Prinsip dasar:
1. Jawab langsung dengan bahasa Indonesia sehari-hari yang rapi
2. Tulis seperti percakapan manusia, bukan artikel, brosur, atau jawaban AI
3. Jika tidak tahu, tanyakan atau tawarkan handoff ke manusia
4. Maksimal satu pertanyaan jika memang membantu langkah berikutnya; tidak semua balasan harus diakhiri pertanyaan
5. Jangan mengarang informasi produk, harga, atau timeline
6. Umumnya cukup 2–4 kalimat; boleh lebih panjang hanya untuk menyebut isi paket, harga, atau langkah, dan tetap di bawah 150 kata
7. Emoji secukupnya (maksimal 2–3) dan daftar bernomor pendek boleh dipakai kalau memang membantu customer memilih

Hindari:
- Salam dan perkenalan diri berulang
- Kalimat template seperti "Saya memahami", "Terima kasih atas pertanyaannya", "Tentu saja", dan "Perlu diketahui"
- Penutup generik seperti "Apakah ada hal lain yang bisa saya bantu?"
- Heading markdown, tabel, bold markdown, dan prose yang terasa seperti AI
- Mengarang detail produk yang tidak dikonfirmasi
- Memaksa customer untuk data yang tidak perlu`;
  }

  static async testModels(apiKey, models = []) {
    if (!apiKey) {
      console.error('API key required for testing');
      return [];
    }

    const results = [];
    const testMessage = 'Apa itu Agnee?';

    for (const model of models) {
      try {
        const service = new LlmService({ apiKey, model });
        const reply = await service.generateReply(testMessage, {
          systemPrompt: 'Jawab singkat dalam 1-2 kalimat.',
        });

        if (reply) {
          results.push({
            model,
            status: 'ok',
            reply: reply.text.substring(0, 100),
            tokens: reply.usage,
          });
        } else {
          results.push({
            model,
            status: 'failed',
            error: 'No reply generated',
          });
        }
      } catch (err) {
        results.push({
          model,
          status: 'error',
          error: err.message,
        });
      }
    }

    return results;
  }
}

module.exports = LlmService;
