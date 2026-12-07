'use strict';

/**
 * Registri integrasi: satu tempat yang menjawab "integrasi apa yang aktif untuk
 * company ini, alat apa yang boleh ditawarkan ke AI, data apa yang dijaga, dan
 * apa yang terjadi bila integrasi galat". Dipakai buildReplyContext (gating
 * alat + panduan prompt) dan guardContract di server.js (penjaga generik +
 * jalur galat standar). Spesifikasi: docs/KONTRAK-INTEGRASI.md.
 *
 * Saklar (mati bawaan):
 *   INTEGRATION_CONTRACT=off|shadow|on       off = tidak ada yang berubah
 *   INTEGRATION_CONTRACT_COMPANIES=id,slug   company yang ikut; "*" = semua; kosong = tidak ada
 * shadow: alat deklaratif ditawarkan dan penjaga menilai, tetapi balasan tidak
 * diubah (hanya dicatat). on: penjaga membuang kalimat tanpa sumber dan jalur
 * galat mengirim kabar tunggu + bertanya ke departemen.
 *
 * Dua jenis integrasi:
 *   native       integrasi lama yang kodenya di repo (DealPOS). Manifestnya
 *                hanya mendaftarkan data + nama alat bawaannya; alat, prompt,
 *                dan penjaganya TIDAK diubah registri (price-guard/stock-guard tetap).
 *   declarative  paket kontrak (zip) yang dijalankan integration-runtime.js.
 */

const fs = require('node:fs');
const path = require('node:path');
const contractLib = require('./integration-contract.js');
const runtime = require('./integration-runtime.js');
const guard = require('./integration-guard.js');

const BUILTIN_DIR = path.join(__dirname, '..', 'integrations');
const MODES = ['off', 'shadow', 'on'];
const tokenCache = new Map();
const TOKEN_CACHE_MAX = 500;

const DEFAULT_WAITING = {
  id: 'Baik kak, datanya sedang saya pastikan dulu ke tim supaya akurat. Mohon ditunggu sebentar ya 🙏',
  en: "Thanks for waiting, I'm double-checking this with our team so the information is accurate. I'll get back to you shortly 🙏",
};

/**
 * Saklar kontrak (keputusan Hanny 7 Des: langsung berlaku). `INTEGRATION_CONTRACT_COMPANIES`
 * memilih company (`id`, `slug`, atau `*`); company yang diikutkan langsung `on`.
 * `slug:shadow` di daftar itu = mode uji manual untuk debug company tersebut.
 * `INTEGRATION_CONTRACT` opsional: `off` = saklar darurat untuk semua, `shadow`/`on` = mode
 * untuk semua company di daftar (entri `:mode` tetap menang).
 */
function readConfig(env = process.env) {
  const raw = String(env.INTEGRATION_CONTRACT || '').trim().toLowerCase();
  const companies = [];
  const modes = {};
  for (const entry of String(env.INTEGRATION_CONTRACT_COMPANIES || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [key, entryMode] = entry.split(':').map((s) => s.trim());
    if (!key) continue;
    companies.push(key);
    if (MODES.includes(String(entryMode || '').toLowerCase())) modes[key] = entryMode.toLowerCase();
  }
  const mode = MODES.includes(raw) ? raw : (companies.length ? 'on' : 'off');
  return { mode, companies, modes };
}

function matchKey(cfg, { companyId, slug } = {}) {
  if (!cfg || !cfg.companies.length) return null;
  if (slug && cfg.companies.includes(String(slug))) return String(slug);
  if (companyId && cfg.companies.includes(String(companyId))) return String(companyId);
  return cfg.companies.includes('*') ? '*' : null;
}

/** Mode efektif untuk satu company: 'off' bila tidak diikutkan atau saklar darurat mati. */
function modeFor(cfg, ids = {}) {
  if (!cfg || cfg.mode === 'off') return 'off';
  const key = matchKey(cfg, ids);
  if (!key) return 'off';
  return cfg.modes?.[key] || cfg.mode;
}

function enabledFor(cfg, ids = {}) {
  return modeFor(cfg, ids) !== 'off';
}

let builtinCache = null;
/** Manifest bawaan repo (`integrations/<id>/manifest.json`), divalidasi sinkron (fixture dijalankan di npm test). */
function builtins() {
  if (builtinCache) return builtinCache;
  const out = [];
  const dirs = fs.existsSync(BUILTIN_DIR) ? fs.readdirSync(BUILTIN_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const dir of dirs) {
    try {
      const manifest = contractLib.parseJson(fs.readFileSync(path.join(BUILTIN_DIR, dir.name, 'manifest.json')), `${dir.name}/manifest.json`);
      const verdict = contractLib.validateManifest(manifest, { trusted: true });
      if (verdict.ok) out.push(manifest);
    } catch { /* manifest bawaan rusak: tes integration-contract menangkapnya */ }
  }
  builtinCache = out;
  return out;
}

const labelOf = (manifest, lang = 'id') => manifest.ui?.label?.[lang] || manifest.ui?.label?.id || manifest.name;

function credentialsComplete(manifest, credentials = {}) {
  return (manifest.credentials?.fields || []).every((f) => f.required === false || (credentials[f.key] !== undefined && String(credentials[f.key]).trim() !== ''));
}

/** Pemasangan yang boleh dipakai: tersambung, aktif, manifest sah, kredensial lengkap. */
function usableInstall(install) {
  const manifest = install?.package?.manifest;
  if (!manifest || install.enabled === false || install.status !== 'connected') return false;
  if ((manifest.binding?.type || 'declarative') !== 'declarative') return false;
  if (!contractLib.validateManifest(manifest).ok) return false;
  return credentialsComplete(manifest, install.credentials || {});
}

function toolsForData(manifest) {
  const byData = new Map();
  for (const tool of manifest.tools || []) {
    for (const field of Object.values(tool.output?.fields || {})) {
      if (!field.data) continue;
      if (!byData.has(field.data)) byData.set(field.data, new Set());
      byData.get(field.data).add(tool.name);
    }
  }
  return byData;
}

function describeData(d) {
  if (d.type === 'money') return `uang ${d.currency}`;
  if (d.type === 'status') return `status: ${d.values.join(', ')}`;
  if (d.type === 'time') return 'jam';
  if (d.type === 'percent') return 'persen';
  return d.type;
}

function guideBlock(active) {
  if (!active.length) return '';
  const lines = [
    '## DATA INTEGRASI (aturan baku Agnee)',
    'Urutan kebenaran: hasil alat integrasi > playbook bagian Topik > playbook bagian Umum. Bila berbeda, pakai hasil alat.',
  ];
  for (const { manifest } of active) {
    const byData = toolsForData(manifest);
    for (const d of manifest.data || []) {
      const tools = [...(byData.get(d.key) || [])];
      if (!tools.length) continue;
      lines.push(`- ${d.label.id} (${describeData(d)}): HANYA dari alat ${tools.join(', ')} (${labelOf(manifest)}). Jangan menyebutnya dari playbook, contoh, atau ingatan.`);
    }
  }
  lines.push(
    'Bila alat menjawab status "integration_error": jangan menebak dan jangan diam. Sampaikan bahwa datanya sedang dipastikan; sistem meneruskannya ke tim.',
    'Bila "tidak_ditemukan": tanyakan detail yang kurang ke customer, jangan mengarang.',
  );
  for (const { manifest, guides } of active) {
    if (guides?.id) lines.push('', `### Panduan ${labelOf(manifest)} (dari paket integrasi, ditinjau tim Agnive)`, guides.id);
  }
  return lines.join('\n');
}

/**
 * Konteks kontrak untuk satu giliran balasan. Null bila saklar mati untuk company ini.
 *
 * @param {object} p
 * @param {{mode:string, companies:string[]}} p.cfg
 * @param {string} p.companyId
 * @param {string} [p.slug]
 * @param {object[]} [p.installs]  baris pemasangan: { id, status, enabled, credentials, package: { manifest, guides } }
 * @param {object} [p.nativeActive] { dealpos: true } untuk integrasi bawaan yang sedang dipakai
 * @param {object} [p.chatContext] { phone, timezone } chat ini, untuk placeholder {{context.*}}
 * @param {object} [p.product]     produk/topik playbook; `integrations: [...]` membatasi integrasi (kelak dari centang "Sumber data")
 * @param {Function} [p.onError]   dipanggil (integrationId, kode) saat alat galat, untuk dicatat ke pemasangan; galatnya ditelan
 */
function forCompany({ cfg, companyId, slug = null, installs = [], nativeActive = {}, product = null, chatContext = {}, fetchImpl = fetch, lookup, log = null, onError = null }) {
  const mode = modeFor(cfg, { companyId, slug });
  if (mode === 'off') return null;
  const topicFilter = Array.isArray(product?.integrations) ? new Set(product.integrations) : null;
  const allowed = (id) => !topicFilter || topicFilter.has(id);

  const native = builtins()
    .filter((m) => m.binding?.type === 'native' && nativeActive[m.id] && allowed(m.id))
    .map((m) => ({ id: m.id, name: labelOf(m), tools: [...m.binding.tools] }));
  const declarative = (installs || [])
    .filter((install) => usableInstall(install) && allowed(install.package.manifest.id))
    .map((install) => ({ install, manifest: install.package.manifest, guides: install.package.guides || {} }));

  const contract = {
    mode, companyId, native, declarative, outputs: [], errors: [], tools: [],
    specs: guard.specsFrom(declarative.map((d) => d.manifest)),
    guide: guideBlock(declarative),
  };
  for (const { install, manifest } of declarative) {
    for (const tool of manifest.tools) {
      contract.tools.push({
        name: tool.name,
        description: tool.description,
        parameters: tool.input,
        integration: manifest.id,
        run: async (args = {}) => {
          if (tokenCache.size > TOKEN_CACHE_MAX) tokenCache.clear();
          const out = await runtime.callTool(manifest, tool.name, args, {
            credentials: install.credentials || {}, context: chatContext, fetchImpl, lookup, tokenCache, cacheKey: `${companyId}:${install.id || manifest.id}`,
          });
          contract.outputs.push(out);
          if (out.status === 'integration_error') {
            contract.errors.push({ integration: manifest.id, name: labelOf(manifest), tool: tool.name, kode: out.kode, at: new Date().toISOString() });
            // Tanpa kredensial, URL, atau isi jawaban vendor: hanya kode pendek.
            log?.warn?.({ companyId, integration: manifest.id, tool: tool.name, kode: out.kode }, 'Integrasi galat; AI diarahkan ke kabar tunggu');
            if (onError) Promise.resolve().then(() => onError(manifest.id, out.kode)).catch(() => {});
          }
          return out;
        },
      });
    }
  }
  return contract;
}

/** Pesan kabar tunggu: dari manifest integrasi yang galat (sudah divalidasi tanpa link/angka), atau bawaan Agnee. */
function waitingMessage(contract, lang = 'id') {
  const failed = contract.errors[0] && contract.declarative.find((d) => d.manifest.id === contract.errors[0].integration);
  return failed?.manifest.messages?.waiting?.[lang] || DEFAULT_WAITING[lang] || DEFAULT_WAITING.id;
}

/** Departemen tujuan: `fallback.department` manifest bila ada di company, lalu Management/Admin, lalu yang pertama. */
function pickDepartment(contract, departmentNames = []) {
  const wanted = contract.errors.map((e) => contract.declarative.find((d) => d.manifest.id === e.integration)?.manifest.fallback?.department)
    .concat(contract.declarative.map((d) => d.manifest.fallback?.department)).filter(Boolean);
  for (const name of wanted) {
    const hit = departmentNames.find((n) => n.toLowerCase() === String(name).toLowerCase());
    if (hit) return hit;
  }
  return departmentNames.find((n) => /management|manajemen|admin|operasional|cs\b/i.test(n)) || departmentNames[0] || null;
}

/**
 * Menilai balasan terhadap kontrak: galat integrasi giliran ini dan angka/status
 * tanpa sumber (penjaga generik). Murni.
 * @returns {{ errors: object[], violations: object[], kept: string }}
 */
function assess(contract, { text = '', history = [] } = {}) {
  if (!contract || !contract.declarative.length) return { errors: [], violations: [], kept: text };
  const said = (history || []).filter((t) => !['user', 'customer'].includes(t?.role)).map((t) => t?.content ?? t?.text ?? '').filter(Boolean);
  const values = guard.valuesFrom(contract.outputs, said);
  const { violations, kept } = guard.check(text, contract.specs, values);
  return { errors: [...contract.errors], violations, kept };
}

function departmentQuestion(contract, { customerText = '', verdict }) {
  const names = [...new Set([...verdict.errors.map((e) => `${e.name} (galat ${e.kode})`), ...contract.declarative.map((d) => labelOf(d.manifest))])];
  const why = verdict.errors.length
    ? `Data dari ${names.slice(0, 2).join(', ')} tidak bisa dibaca otomatis.`
    : `AI hampir menyebut angka/status yang tidak ada di data ${names.slice(0, 2).join(', ')}.`;
  return `${why} Customer bertanya: "${String(customerText).slice(0, 400)}". Mohon jawaban yang benar supaya bisa diteruskan ke customer.`;
}

/** Untuk tes. */
function resetForTest() { builtinCache = null; tokenCache.clear(); }

module.exports = {
  readConfig, enabledFor, modeFor, builtins, forCompany, assess, waitingMessage, pickDepartment, departmentQuestion,
  usableInstall, credentialsComplete, guideBlock, resetForTest, DEFAULT_WAITING, BUILTIN_DIR, MODES,
};
