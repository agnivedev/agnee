'use strict';

/**
 * Kontrak integrasi Agnee v1: parser + validator paket integrasi (zip atau
 * folder) dan penjalan fixture. Spesifikasi lengkap: docs/KONTRAK-INTEGRASI.md.
 *
 * Paket dari pihak ketiga TIDAK TEPERCAYA. Validator ini menolak:
 *   - kode apa pun (hanya .json, .md, .png yang boleh ada di paket),
 *   - zip berbahaya (bom zip, path traversal, symlink, terlalu banyak/terlalu besar),
 *   - host di luar allow-list, URL non-https, kredensial rahasia di URL,
 *   - alat yang menulis (v1 hanya membaca), nama alat yang bisa menimpa alat bawaan,
 *   - pesan kabar tunggu yang membawa link/angka/kontak,
 *   - fixture yang tidak lulus.
 * Semua pesan galat berbahasa Indonesia dan menunjuk lokasinya
 * (mis. `manifest.tools[0].request.url`), supaya vendor bisa memperbaikinya sendiri.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const runtime = require('./integration-runtime.js');

const CONTRACT_MAJOR = 1;
const CONTRACT_MINOR = 0;
const CONTRACT_VERSION = `${CONTRACT_MAJOR}.${CONTRACT_MINOR}`;

const LIMITS = Object.freeze({
  zipBytes: 2 * 1024 * 1024,
  entries: 64,
  fileBytes: 1024 * 1024,
  totalBytes: 4 * 1024 * 1024,
  ratio: 100,
  depth: 3,
  guideChars: 6000,
  iconBytes: 64 * 1024,
  tools: 10,
  fixtures: 40,
  hosts: 5,
});

const ALLOWED_EXT = new Set(['.json', '.md', '.png']);

// Tanda tangan Ed25519 per vendor: diverifikasi mulai fase vendor-pasang-sendiri (docs bagian 15).
const SIGNATURE_ALG = 'ed25519';
const SIGNATURE_KEY_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SIGNATURE_VALUE_RE = /^[A-Za-z0-9+/_-]{85,86}={0,2}$/;
const ID_RE = /^[a-z][a-z0-9-]{2,39}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const CATEGORIES = ['pos', 'delivery', 'payment', 'membership', 'crm', 'marketplace', 'booking', 'other'];
const SCOPES = [
  'read:price', 'read:stock', 'read:catalog', 'read:shipping', 'read:order_status', 'read:payment_status',
  'read:member', 'read:balance', 'read:hours', 'read:location', 'read:other',
];
const DATA_TYPES = ['money', 'number', 'percent', 'time', 'date', 'status', 'text', 'boolean'];
const CREDENTIAL_TYPES = ['string', 'secret', 'host'];
const AUTH_TYPES = ['none', 'bearer', 'header', 'basic', 'oauth2_client_credentials'];
const CURRENCY_RE = /^[A-Z]{3}$/;
const BINDINGS = ['declarative', 'native'];
// Nama alat bawaan Agnee yang tidak boleh ditiru paket mana pun.
const RESERVED_TOOL = /^(ask_|cek_|buat_|susun_|ajukan_|daftar_|catat_|handoff|serah)/;
const PUBLIC_SUFFIX = new Set(['com', 'net', 'org', 'id', 'co', 'io', 'app', 'dev', 'co.id', 'my.id', 'web.id', 'ac.id', 'go.id', 'or.id', 'biz.id', 'co.uk', 'com.ph', 'com.sg', 'com.my', 'com.au']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

class ContractError extends Error {
  constructor(errors) {
    super(errors.join('\n'));
    this.errors = errors;
  }
}

// ── Utilitas ────────────────────────────────────────────────────────────────

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isText = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const bilingual = (v, max) => isObj(v) && isText(v.id, max) && (v.en === undefined || isText(v.en, max));

function forbiddenKey(value, at = '', depth = 0) {
  if (depth > 20) return `${at || 'root'}: terlalu dalam`;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = forbiddenKey(value[i], `${at}[${i}]`, depth + 1);
      if (hit) return hit;
    }
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) return `${at}.${key}: kunci terlarang`;
      const hit = forbiddenKey(value[key], `${at}.${key}`, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function parseJson(buffer, label) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer);
  let value;
  try {
    value = JSON.parse(text.replace(/^﻿/, ''));
  } catch (error) {
    throw new ContractError([`${label}: bukan JSON yang sah (${error.message.slice(0, 120)})`]);
  }
  const bad = forbiddenKey(value, label);
  if (bad) throw new ContractError([bad]);
  return value;
}

function hostPatternProblem(pattern) {
  const p = String(pattern || '').toLowerCase();
  if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(p)) return 'harus nama domain (boleh diawali "*.")';
  if (/^\d+(\.\d+){3}$/.test(p.replace(/^\*\./, ''))) return 'IP tidak boleh';
  if (/(^|\.)(localhost|local|internal|intranet|lan|corp|home)$/.test(p)) return 'domain lokal tidak boleh';
  if (p.startsWith('*.') && PUBLIC_SUFFIX.has(p.slice(2))) return 'wildcard terlalu luas';
  return null;
}

function placeholders(template) {
  return [...String(template ?? '').matchAll(runtime.PLACEHOLDER)].map((m) => ({ ns: m[1], key: m[2] }));
}

function templatesIn(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach((x) => templatesIn(x, out));
  else if (isObj(node)) Object.values(node).forEach((x) => templatesIn(x, out));
  return out;
}

// ── Validasi manifest ───────────────────────────────────────────────────────

function validateRequest(req, at, ctx, { allowInput }) {
  const { errors, manifest, secretKeys, credentialKeys, inputKeys } = ctx;
  if (!isObj(req)) { errors.push(`${at}: wajib objek`); return; }
  const method = String(req.method || 'GET').toUpperCase();
  if (!['GET', 'POST'].includes(method)) errors.push(`${at}.method: hanya GET atau POST`);
  if (typeof req.url !== 'string' || !/^https:\/\/[^/?#\s]+(\/[^?#\s]*)?$/.test(req.url)) {
    errors.push(`${at}.url: harus https, tanpa query (pakai "query") dan tanpa fragmen`);
  } else {
    const hostPart = /^https:\/\/([^/?#]+)/.exec(req.url)[1];
    const hostRefs = placeholders(hostPart);
    if (!hostRefs.length) {
      if (!runtime.hostAllowed(hostPart.toLowerCase(), manifest.network?.allowedHosts || [])) {
        errors.push(`${at}.url: host "${hostPart}" tidak ada di network.allowedHosts`);
      }
    } else {
      for (const ref of hostRefs) {
        const field = (manifest.credentials?.fields || []).find((f) => f.key === ref.key);
        if (ref.ns !== 'credentials' || field?.type !== 'host') errors.push(`${at}.url: host hanya boleh dari field kredensial bertipe "host"`);
      }
    }
  }
  for (const [k, v] of Object.entries(req.query || {})) {
    if (typeof v !== 'string') errors.push(`${at}.query.${k}: harus teks`);
  }
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,60}$/.test(k)) errors.push(`${at}.headers.${k}: nama/isi header tidak sah`);
    if (/^(host|cookie|content-length|transfer-encoding|connection)$/i.test(k)) errors.push(`${at}.headers.${k}: header ini diatur runtime`);
  }
  if (req.body !== undefined && method === 'GET') errors.push(`${at}.body: GET tidak boleh punya body`);
  if (req.form !== undefined && (!isObj(req.form) || method !== 'POST')) errors.push(`${at}.form: hanya objek pada POST`);
  if (req.auth !== undefined && typeof req.auth !== 'boolean') errors.push(`${at}.auth: true/false`);
  // Placeholder: hanya yang dikenal; kredensial rahasia tidak boleh di URL/query (URL masuk log).
  const urlTemplates = [req.url, ...Object.values(req.query || {})];
  const allTemplates = [...urlTemplates, ...Object.values(req.headers || {}), ...templatesIn(req.body), ...Object.values(req.form || {})];
  for (const t of allTemplates) {
    for (const ref of placeholders(t)) {
      if (ref.ns === 'input' && (!allowInput || !inputKeys.has(ref.key))) errors.push(`${at}: placeholder {{input.${ref.key}}} tidak ada di input alat`);
      if (ref.ns === 'credentials' && !credentialKeys.has(ref.key)) errors.push(`${at}: placeholder {{credentials.${ref.key}}} tidak ada di credentials.fields`);
      if (ref.ns === 'context' && (!allowInput || !runtime.CONTEXT_KEYS.includes(ref.key))) errors.push(`${at}: placeholder {{context.${ref.key}}} tidak dikenal (tersedia: ${runtime.CONTEXT_KEYS.join(', ')})`);
    }
    if (/\{\{(?!\s*(input|credentials|context)\.[A-Za-z][A-Za-z0-9_]{0,39}\s*\}\})/.test(String(t))) errors.push(`${at}: placeholder tidak dikenal di "${String(t).slice(0, 60)}"`);
  }
  for (const t of urlTemplates) {
    for (const ref of placeholders(t)) {
      if (ref.ns === 'credentials' && secretKeys.has(ref.key)) errors.push(`${at}: kredensial rahasia "${ref.key}" tidak boleh di URL/query (pakai header atau body)`);
    }
  }
}

function validateInputSchema(schema, at, errors) {
  if (!isObj(schema) || schema.type !== 'object' || !isObj(schema.properties)) {
    errors.push(`${at}: wajib JSON Schema { type: "object", properties: {...} }`);
    return new Set();
  }
  if (schema.additionalProperties !== false) errors.push(`${at}.additionalProperties: wajib false`);
  const keys = new Set();
  for (const [key, prop] of Object.entries(schema.properties)) {
    if (!KEY_RE.test(key)) errors.push(`${at}.properties.${key}: nama tidak sah`);
    if (!isObj(prop) || !['string', 'number', 'integer', 'boolean'].includes(prop.type)) errors.push(`${at}.properties.${key}: tipe hanya string/number/integer/boolean`);
    if (prop?.type === 'string' && !(Number(prop.maxLength) > 0 && Number(prop.maxLength) <= 300)) errors.push(`${at}.properties.${key}.maxLength: wajib 1..300`);
    if (!isText(prop?.description, 300)) errors.push(`${at}.properties.${key}.description: wajib`);
    keys.add(key);
  }
  for (const r of schema.required || []) if (!keys.has(r)) errors.push(`${at}.required: "${r}" tidak ada di properties`);
  return keys;
}

function validateOutput(output, at, ctx) {
  const { errors, dataKeys } = ctx;
  if (!isObj(output) || !isObj(output.fields) || !Object.keys(output.fields).length) { errors.push(`${at}.fields: wajib minimal satu field`); return; }
  if (output.list !== undefined && typeof output.list !== 'string' && !Array.isArray(output.list)) errors.push(`${at}.list: path teks atau daftar path`);
  if (output.maxItems !== undefined && !(Number.isInteger(output.maxItems) && output.maxItems >= 1 && output.maxItems <= runtime.MAX_ITEMS)) errors.push(`${at}.maxItems: 1..${runtime.MAX_ITEMS}`);
  for (const [name, spec] of Object.entries(output.fields)) {
    const f = `${at}.fields.${name}`;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) errors.push(`${f}: nama field huruf kecil/angka/garis bawah`);
    if (!isObj(spec)) { errors.push(`${f}: wajib objek`); continue; }
    if (!(typeof spec.from === 'string' || (Array.isArray(spec.from) && spec.from.length && spec.from.every((p) => typeof p === 'string')))) errors.push(`${f}.from: path atau daftar path`);
    if (!DATA_TYPES.includes(spec.type)) errors.push(`${f}.type: salah satu ${DATA_TYPES.join('/')}`);
    if (spec.type === 'money' && !CURRENCY_RE.test(spec.currency || '')) errors.push(`${f}.currency: wajib kode ISO 4217 (mis. IDR, USD)`);
    if (spec.type === 'status' && !(Array.isArray(spec.values) && spec.values.length && spec.values.every((v) => isText(v, 40) && v === v.toLowerCase()))) errors.push(`${f}.values: daftar status huruf kecil wajib`);
    if (['money', 'number', 'percent', 'time', 'status'].includes(spec.type) && !dataKeys.has(spec.data)) errors.push(`${f}.data: angka/status wajib menunjuk kunci di manifest.data`);
    if (spec.data !== undefined && !dataKeys.has(spec.data)) errors.push(`${f}.data: "${spec.data}" tidak ada di manifest.data`);
  }
  for (const r of output.require || []) if (!output.fields[r]) errors.push(`${at}.require: "${r}" bukan field`);
}

/**
 * @param {object} manifest
 * @param {{ trusted?: boolean }} [opts] trusted = paket bawaan repo Agnee (boleh binding native)
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
function validateManifest(manifest, { trusted = false } = {}) {
  const errors = [];
  const warnings = [];
  if (!isObj(manifest)) return { ok: false, errors: ['manifest: wajib objek JSON'], warnings };
  const bad = forbiddenKey(manifest, 'manifest');
  if (bad) return { ok: false, errors: [bad], warnings };

  const version = String(manifest.contractVersion || '');
  const vm = /^(\d+)\.(\d+)$/.exec(version);
  if (!vm) errors.push('manifest.contractVersion: wajib, mis. "1.0"');
  else if (Number(vm[1]) !== CONTRACT_MAJOR) errors.push(`manifest.contractVersion: ${version} tidak didukung (runtime ini ${CONTRACT_VERSION})`);
  else if (Number(vm[2]) > CONTRACT_MINOR) warnings.push(`manifest.contractVersion: ${version} lebih baru dari runtime (${CONTRACT_VERSION}); field baru diabaikan`);

  if (!ID_RE.test(manifest.id || '')) errors.push('manifest.id: huruf kecil/angka/strip, 3-40 karakter, diawali huruf');
  if (!isText(manifest.name, 60)) errors.push('manifest.name: wajib, maks 60 karakter');
  if (!SEMVER_RE.test(manifest.version || '')) errors.push('manifest.version: wajib semver, mis. "1.0.0"');
  if (!CATEGORIES.includes(manifest.category)) errors.push(`manifest.category: salah satu ${CATEGORIES.join('/')}`);
  if (!isObj(manifest.owner) || !isText(manifest.owner.name, 100) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manifest.owner.email || '')) errors.push('manifest.owner: wajib { name, email }');
  // Tanda tangan vendor (keputusan Hanny 7 Des): tempatnya disediakan sekarang supaya format paket tidak
  // berubah saat vendor boleh memasang sendiri. v1 hanya memeriksa bentuknya; keaslian = digest sha256.
  if (manifest.signature !== undefined) {
    const sig = manifest.signature;
    if (!isObj(sig) || sig.alg !== SIGNATURE_ALG || !SIGNATURE_KEY_RE.test(sig.keyId || '') || !SIGNATURE_VALUE_RE.test(sig.value || '')) {
      errors.push(`manifest.signature: bentuk { alg: "${SIGNATURE_ALG}", keyId, value (base64 64 byte) }`);
    } else {
      warnings.push('manifest.signature: belum diverifikasi di kontrak v1 (keaslian paket = digest sha256 yang dicatat saat dipasang)');
    }
  }

  const binding = manifest.binding?.type || 'declarative';
  if (!BINDINGS.includes(binding)) errors.push('manifest.binding.type: declarative atau native');
  if (binding === 'native' && !trusted) errors.push('manifest.binding: "native" hanya untuk integrasi bawaan Agnee, bukan paket unggahan');
  if (binding === 'native' && !(Array.isArray(manifest.binding.tools) && manifest.binding.tools.every((t) => isText(t, 60)))) errors.push('manifest.binding.tools: daftar nama alat bawaan wajib');

  if (!isObj(manifest.ui) || !bilingual(manifest.ui.label, 40) || !bilingual(manifest.ui.description, 300)) errors.push('manifest.ui: wajib label { id, en } dan description { id, en }');
  if (manifest.ui?.icon !== undefined && !/^[a-z0-9_-]+\.png$/.test(manifest.ui.icon)) errors.push('manifest.ui.icon: berkas .png di akar paket');

  if (!Array.isArray(manifest.scopes) || !manifest.scopes.length) errors.push('manifest.scopes: wajib minimal satu');
  for (const s of manifest.scopes || []) if (!SCOPES.includes(s)) errors.push(`manifest.scopes: "${s}" tidak dikenal (v1 hanya membaca: ${SCOPES.join(', ')})`);

  const hosts = manifest.network?.allowedHosts;
  if (!Array.isArray(hosts) || !hosts.length || hosts.length > LIMITS.hosts) errors.push(`manifest.network.allowedHosts: 1-${LIMITS.hosts} domain`);
  for (const h of hosts || []) {
    const problem = hostPatternProblem(h);
    if (problem) errors.push(`manifest.network.allowedHosts: "${h}" ${problem}`);
  }
  const net = manifest.network || {};
  if (net.timeoutMs !== undefined && !(Number.isInteger(net.timeoutMs) && net.timeoutMs >= 1000 && net.timeoutMs <= runtime.HARD_TIMEOUT_MS)) errors.push(`manifest.network.timeoutMs: 1000..${runtime.HARD_TIMEOUT_MS}`);
  if (net.maxResponseBytes !== undefined && !(Number.isInteger(net.maxResponseBytes) && net.maxResponseBytes >= 1000 && net.maxResponseBytes <= runtime.HARD_MAX_RESPONSE_BYTES)) errors.push(`manifest.network.maxResponseBytes: 1000..${runtime.HARD_MAX_RESPONSE_BYTES}`);

  // Kredensial
  const creds = manifest.credentials;
  const credentialKeys = new Set();
  const secretKeys = new Set();
  if (!isObj(creds) || !Array.isArray(creds.fields)) errors.push('manifest.credentials: wajib { fields: [...], auth, test }');
  for (const [i, f] of (creds?.fields || []).entries()) {
    const at = `manifest.credentials.fields[${i}]`;
    if (!isObj(f) || !KEY_RE.test(f.key || '')) { errors.push(`${at}.key: nama tidak sah`); continue; }
    if (credentialKeys.has(f.key)) errors.push(`${at}.key: "${f.key}" dobel`);
    if (!CREDENTIAL_TYPES.includes(f.type)) errors.push(`${at}.type: ${CREDENTIAL_TYPES.join('/')}`);
    if (!bilingual(f.label, 60)) errors.push(`${at}.label: wajib { id, en }`);
    credentialKeys.add(f.key);
    if (f.type === 'secret' || f.secret === true) secretKeys.add(f.key);
  }
  const auth = creds?.auth || { type: 'none' };
  if (!AUTH_TYPES.includes(auth.type)) errors.push(`manifest.credentials.auth.type: ${AUTH_TYPES.join('/')}`);
  const needField = (key, at) => { if (!credentialKeys.has(key)) errors.push(`manifest.credentials.auth.${at}: "${key}" tidak ada di fields`); };
  if (auth.type === 'bearer') needField(auth.field, 'field');
  if (auth.type === 'header') {
    needField(auth.field, 'field');
    if (!/^[A-Za-z0-9-]{1,60}$/.test(auth.header || '') || /^(host|cookie)$/i.test(auth.header)) errors.push('manifest.credentials.auth.header: nama header tidak sah');
  }
  if (auth.type === 'basic') { needField(auth.userField, 'userField'); needField(auth.passwordField, 'passwordField'); }
  if (['bearer', 'header'].includes(auth.type) && !secretKeys.has(auth.field)) errors.push('manifest.credentials.auth.field: kunci API wajib bertipe "secret"');
  if (auth.type === 'basic' && !secretKeys.has(auth.passwordField)) errors.push('manifest.credentials.auth.passwordField: wajib bertipe "secret"');

  const baseCtx = { errors, manifest, secretKeys, credentialKeys, inputKeys: new Set() };
  if (auth.type === 'oauth2_client_credentials') {
    validateRequest(auth.tokenRequest, 'manifest.credentials.auth.tokenRequest', baseCtx, { allowInput: false });
    if (String(auth.tokenRequest?.method || 'GET').toUpperCase() !== 'POST') errors.push('manifest.credentials.auth.tokenRequest.method: wajib POST');
  }
  if (!isObj(creds?.test) || !isObj(creds.test.request)) errors.push('manifest.credentials.test: wajib { request, expect } untuk uji koneksi');
  else validateRequest(creds.test.request, 'manifest.credentials.test.request', baseCtx, { allowInput: false });

  // Data yang disediakan
  const dataKeys = new Set();
  if (!Array.isArray(manifest.data) || !manifest.data.length) errors.push('manifest.data: wajib minimal satu jenis data');
  for (const [i, d] of (manifest.data || []).entries()) {
    const at = `manifest.data[${i}]`;
    if (!isObj(d) || !/^[a-z][a-z0-9_]{1,39}$/.test(d.key || '')) { errors.push(`${at}.key: nama tidak sah`); continue; }
    if (dataKeys.has(d.key)) errors.push(`${at}.key: "${d.key}" dobel`);
    dataKeys.add(d.key);
    if (!bilingual(d.label, 60)) errors.push(`${at}.label: wajib { id, en }`);
    if (!DATA_TYPES.includes(d.type)) errors.push(`${at}.type: ${DATA_TYPES.join('/')}`);
    if (d.type === 'money' && !CURRENCY_RE.test(d.currency || '')) errors.push(`${at}.currency: wajib ISO 4217`);
    if (d.type === 'status' && !(Array.isArray(d.values) && d.values.length)) errors.push(`${at}.values: daftar status wajib`);
    if (d.type === 'number' && !(Array.isArray(d.keywords) && d.keywords.length)) errors.push(`${at}.keywords: angka biasa wajib punya kata kunci (mis. "stok") supaya penjaga tahu kalimat mana yang menyebutnya`);
    if (!(Number.isInteger(d.freshnessSeconds) && d.freshnessSeconds >= 0)) errors.push(`${at}.freshnessSeconds: wajib bilangan bulat >= 0 (0 = selalu langsung)`);
    if (!SCOPES.includes(d.scope) || !(manifest.scopes || []).includes(d.scope)) errors.push(`${at}.scope: wajib salah satu dari manifest.scopes`);
  }

  // Alat AI
  const toolNames = new Set();
  if (!Array.isArray(manifest.tools) || !manifest.tools.length || manifest.tools.length > LIMITS.tools) errors.push(`manifest.tools: 1-${LIMITS.tools} alat`);
  for (const [i, t] of (manifest.tools || []).entries()) {
    const at = `manifest.tools[${i}]`;
    if (!isObj(t)) { errors.push(`${at}: wajib objek`); continue; }
    const prefix = `${String(manifest.id || '').replace(/-/g, '_')}_`;
    if (!/^[a-z][a-z0-9_]{2,59}$/.test(t.name || '') || !t.name.startsWith(prefix)) errors.push(`${at}.name: wajib diawali "${prefix}" (huruf kecil/angka/garis bawah)`);
    else if (RESERVED_TOOL.test(t.name)) errors.push(`${at}.name: menyerupai alat bawaan Agnee`);
    if (toolNames.has(t.name)) errors.push(`${at}.name: dobel`);
    toolNames.add(t.name);
    if (!isText(t.description, 500)) errors.push(`${at}.description: wajib, maks 500 karakter`);
    if (t.effect !== 'read') errors.push(`${at}.effect: kontrak v1 hanya "read" (alat yang menulis menunggu kontrak v2)`);
    const inputKeys = validateInputSchema(t.input, `${at}.input`, errors);
    validateRequest(t.request, `${at}.request`, { ...baseCtx, inputKeys }, { allowInput: true });
    validateOutput(t.output, `${at}.output`, { errors, dataKeys });
  }

  // Teks untuk AI dan customer
  if (!isObj(manifest.guide) || !/^[a-z0-9_.-]+\.md$/.test(manifest.guide.id || '')) errors.push('manifest.guide.id: wajib berkas .md panduan prompt (Bahasa Indonesia)');
  if (manifest.guide?.en !== undefined && !/^[a-z0-9_.-]+\.md$/.test(manifest.guide.en)) errors.push('manifest.guide.en: berkas .md');
  const waiting = manifest.messages?.waiting;
  if (!isObj(waiting) || !isText(waiting.id, 240) || !isText(waiting.en, 240)) errors.push('manifest.messages.waiting: wajib { id, en }, maks 240 karakter');
  for (const lang of ['id', 'en']) {
    const text = String(waiting?.[lang] || '');
    if (/https?:|www\.|@|\d/.test(text)) errors.push(`manifest.messages.waiting.${lang}: tanpa link, angka, atau kontak (teks ini dikirim ke customer)`);
  }
  if (manifest.fallback?.department !== undefined && !isText(manifest.fallback.department, 60)) errors.push('manifest.fallback.department: teks');

  return { ok: errors.length === 0, errors, warnings };
}

// ── Zip ─────────────────────────────────────────────────────────────────────

function safeEntryName(name) {
  const n = String(name || '');
  if (!n || n.length > 200) return 'nama terlalu panjang/kosong';
  if (/[\x00-\x1f\\:]/.test(n)) return 'karakter tidak sah';
  if (n.startsWith('/') || n.split('/').some((seg) => seg === '..' || seg === '.')) return 'path keluar folder';
  if (n.split('/').filter(Boolean).length > LIMITS.depth) return 'folder terlalu dalam';
  return null;
}

/**
 * Membuka zip paket dengan pengaman sebelum satu byte pun didekompresi:
 * ukuran zip, jumlah entri, nama (traversal), symlink, ekstensi, ukuran
 * terdeklarasi per berkas dan total, rasio kompresi. Sesudah didekompresi,
 * ukuran nyata dicek lagi (daftar isi zip bisa berbohong).
 *
 * @returns {Promise<Map<string, Buffer>>}
 */
async function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new ContractError(['zip: berkas kosong']);
  if (buffer.length > LIMITS.zipBytes) throw new ContractError([`zip: maks ${LIMITS.zipBytes / 1024 / 1024} MB`]);
  const JSZip = require('jszip');
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  } catch {
    throw new ContractError(['zip: berkas rusak atau bukan zip']);
  }
  const entries = Object.values(zip.files).filter((e) => !e.dir && !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(e.name));
  if (!entries.length) throw new ContractError(['zip: tidak berisi berkas']);
  if (entries.length > LIMITS.entries) throw new ContractError([`zip: maks ${LIMITS.entries} berkas`]);
  const errors = [];
  let total = 0;
  for (const e of entries) {
    // JSZip merapikan "../" di `name`; nama asli di arsip ada di `unsafeOriginalName`.
    const original = e.unsafeOriginalName || e.name;
    const bad = safeEntryName(original) || (original !== e.name ? 'path keluar folder' : null);
    if (bad) { errors.push(`zip: "${original.slice(0, 80)}" ${bad}`); continue; }
    const mode = Number(e.unixPermissions) || 0;
    if ((mode & 0o170000) === 0o120000) errors.push(`zip: "${e.name}" symlink tidak boleh`);
    const ext = path.posix.extname(e.name).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) errors.push(`zip: "${e.name}" tidak diizinkan; paket hanya boleh berisi .json, .md, .png (tidak ada kode yang dijalankan)`);
    const size = Number(e._data?.uncompressedSize) || 0;
    const packed = Number(e._data?.compressedSize) || 0;
    total += size;
    if (size > LIMITS.fileBytes) errors.push(`zip: "${e.name}" lebih dari ${LIMITS.fileBytes / 1024} KB`);
    if (packed > 0 && size / packed > LIMITS.ratio) errors.push(`zip: "${e.name}" rasio kompresi tidak wajar (bom zip?)`);
  }
  if (total > LIMITS.totalBytes) errors.push(`zip: isi total lebih dari ${LIMITS.totalBytes / 1024 / 1024} MB setelah dibuka`);
  if (errors.length) throw new ContractError(errors);

  // Satu folder induk (vendor sering men-zip foldernya) dilepas.
  const tops = new Set(entries.map((e) => e.name.split('/')[0]));
  const strip = tops.size === 1 && entries.every((e) => e.name.includes('/')) ? `${[...tops][0]}/` : '';
  const files = new Map();
  for (const e of entries) {
    const name = e.name.slice(strip.length);
    const data = Buffer.from(await e.async('uint8array'));
    if (data.length > LIMITS.fileBytes || data.length !== (Number(e._data?.uncompressedSize) || data.length)) {
      throw new ContractError([`zip: ukuran "${e.name}" tidak sesuai daftar isi`]);
    }
    const key = name.toLowerCase();
    if ([...files.keys()].some((k) => k.toLowerCase() === key)) throw new ContractError([`zip: "${name}" dobel`]);
    files.set(name, data);
  }
  return files;
}

function digestOf(files) {
  const hash = crypto.createHash('sha256');
  const checksums = {};
  for (const name of [...files.keys()].sort()) {
    checksums[name] = crypto.createHash('sha256').update(files.get(name)).digest('hex');
    hash.update(`${name}\0${checksums[name]}\n`);
  }
  return { digest: hash.digest('hex'), checksums };
}

// ── Fixture ─────────────────────────────────────────────────────────────────

const FIXTURE_IP = '93.184.216.34';

function partialMatch(actual, expected, at = 'expect') {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return `${at}: bukan daftar`;
    if (actual.length < expected.length) return `${at}: ${actual.length} baris, diharapkan minimal ${expected.length}`;
    for (let i = 0; i < expected.length; i += 1) {
      const miss = partialMatch(actual[i], expected[i], `${at}[${i}]`);
      if (miss) return miss;
    }
    return null;
  }
  if (isObj(expected)) {
    if (!isObj(actual)) return `${at}: bukan objek`;
    for (const [k, v] of Object.entries(expected)) {
      const miss = partialMatch(actual[k], v, `${at}.${k}`);
      if (miss) return miss;
    }
    return null;
  }
  return actual === expected ? null : `${at}: ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`;
}

function fixtureFetch(responses) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, init });
    const hit = responses.find((r) => !r.used && String(url).includes(r.match || ''))
      || responses.find((r) => String(url).includes(r.match || ''));
    if (!hit) return new Response(JSON.stringify({ error: 'tidak ada fixture' }), { status: 404 });
    hit.used = true;
    if (hit.timeout) {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    }
    const body = typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body ?? null);
    return new Response(body, { status: hit.status || 200, headers: { 'content-type': 'application/json', ...(hit.headers || {}) } });
  };
  return { impl, calls };
}

/**
 * Menjalankan satu fixture lewat runtime sungguhan dengan jaringan tiruan.
 * Selain mencocokkan hasil, memastikan rahasia tidak bocor ke hasil yang dibaca AI.
 */
async function runFixture(manifest, fixture, label) {
  const responses = (fixture.responses || (fixture.response ? [{ match: '', ...fixture.response }] : [])).map((r) => ({ ...r }));
  const { impl } = fixtureFetch(responses);
  const deps = {
    credentials: fixture.credentials || {},
    context: fixture.context || {},
    fetchImpl: impl,
    lookup: async () => [{ address: FIXTURE_IP, family: 4 }],
    tokenCache: new Map(),
    cacheKey: 'fixture',
    now: () => Date.parse('2026-12-07T03:00:00Z'),
  };
  if (fixture.tool === '$connection') {
    const res = await runtime.testConnection(manifest, deps.credentials, deps);
    const want = fixture.expect || {};
    if (res.ok !== want.ok || (want.kode && res.kode !== want.kode)) return `${label}: uji koneksi ${JSON.stringify(res)}, diharapkan ${JSON.stringify(want)}`;
    return null;
  }
  const result = await runtime.callTool(manifest, fixture.tool, fixture.input || {}, deps);
  const miss = partialMatch(result, fixture.expect || {});
  if (miss) return `${label}: ${miss}`;
  const text = JSON.stringify(result);
  for (const secret of runtime.secretValues(manifest, deps.credentials)) {
    if (text.includes(secret)) return `${label}: rahasia kredensial bocor ke hasil alat`;
  }
  return null;
}

async function runFixtures(manifest, fixtures) {
  const errors = [];
  const kinds = new Map();
  for (const { name, value } of fixtures) {
    const label = `fixture ${name}`;
    if (!isObj(value) || typeof value.tool !== 'string' || !isObj(value.expect)) { errors.push(`${label}: wajib { tool, expect }`); continue; }
    if (value.tool !== '$connection' && !(manifest.tools || []).some((t) => t.name === value.tool)) { errors.push(`${label}: alat "${value.tool}" tidak ada`); continue; }
    const miss = await runFixture(manifest, value, label);
    if (miss) errors.push(miss);
    const set = kinds.get(value.tool) || new Set();
    set.add(value.tool === '$connection' ? (value.expect.ok ? 'ok' : 'integration_error') : value.expect.status);
    kinds.set(value.tool, set);
  }
  for (const t of manifest.tools || []) {
    const set = kinds.get(t.name) || new Set();
    if (!set.has('ok')) errors.push(`fixture: alat "${t.name}" wajib punya contoh sukses (expect.status "ok")`);
    if (!set.has('integration_error')) errors.push(`fixture: alat "${t.name}" wajib punya contoh galat (expect.status "integration_error")`);
  }
  if (!(kinds.get('$connection') || new Set()).has('ok')) errors.push('fixture: wajib ada uji koneksi sukses (tool "$connection")');
  return errors;
}

// ── Paket ───────────────────────────────────────────────────────────────────

/**
 * Memvalidasi isi paket (dari zip atau folder) dan menjalankan fixture-nya.
 * @param {Map<string, Buffer>} files
 * @param {{ trusted?: boolean, runFixtures?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, errors: string[], warnings: string[], package: object|null }>}
 */
async function loadPackage(files, { trusted = false, runFixtures: run = true } = {}) {
  const errors = [];
  const warnings = [];
  const fail = () => ({ ok: false, errors, warnings, package: null });
  if (!files.has('manifest.json')) { errors.push('paket: manifest.json wajib di akar paket'); return fail(); }
  let manifest;
  try {
    manifest = parseJson(files.get('manifest.json'), 'manifest.json');
  } catch (error) {
    errors.push(...(error.errors || [error.message]));
    return fail();
  }
  const verdict = validateManifest(manifest, { trusted });
  errors.push(...verdict.errors);
  warnings.push(...verdict.warnings);

  const guides = {};
  for (const lang of ['id', 'en']) {
    const name = manifest.guide?.[lang];
    if (!name) continue;
    const buf = files.get(name);
    if (!buf) { errors.push(`paket: ${name} (manifest.guide.${lang}) tidak ada`); continue; }
    const text = buf.toString('utf8');
    if (text.includes('�')) errors.push(`paket: ${name} bukan UTF-8`);
    if (text.length > LIMITS.guideChars) errors.push(`paket: ${name} maks ${LIMITS.guideChars} karakter`);
    guides[lang] = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim();
  }
  let icon = null;
  if (manifest.ui?.icon) {
    const buf = files.get(manifest.ui.icon);
    if (!buf) errors.push(`paket: ${manifest.ui.icon} tidak ada`);
    else if (buf.length > LIMITS.iconBytes || !buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) errors.push(`paket: ${manifest.ui.icon} harus PNG maks ${LIMITS.iconBytes / 1024} KB`);
    else icon = buf;
  }
  const fixtures = [];
  for (const [name, buf] of files) {
    if (!/^fixtures\/[^/]+\.json$/.test(name)) continue;
    try {
      fixtures.push({ name, value: parseJson(buf, name) });
    } catch (error) {
      errors.push(...(error.errors || [error.message]));
    }
  }
  if (fixtures.length > LIMITS.fixtures) errors.push(`paket: maks ${LIMITS.fixtures} fixture`);
  const known = new Set(['manifest.json', manifest.guide?.id, manifest.guide?.en, manifest.ui?.icon, 'README.md', 'CHANGELOG.md'].filter(Boolean));
  for (const name of files.keys()) if (!known.has(name) && !name.startsWith('fixtures/')) warnings.push(`paket: ${name} tidak dipakai`);

  if (!errors.length && run) errors.push(...await runFixtures(manifest, fixtures));
  if (errors.length) return fail();
  const { digest, checksums } = digestOf(files);
  return {
    ok: true,
    errors,
    warnings,
    package: { manifest, guides, icon, digest, checksums, fixtures: fixtures.length, contractVersion: CONTRACT_VERSION },
  };
}

/** Zip unggahan -> paket tervalidasi. Tidak pernah melempar; galat di `errors`. */
async function parsePackageZip(buffer, opts = {}) {
  try {
    const files = await readZip(buffer);
    return await loadPackage(files, { ...opts, trusted: false });
  } catch (error) {
    return { ok: false, errors: error.errors || [`zip: ${error.message}`], warnings: [], package: null };
  }
}

/** Paket bawaan repo (folder `integrations/<id>/`), ditandai tepercaya. */
function readPackageDir(dir) {
  const files = new Map();
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile() && ALLOWED_EXT.has(path.extname(entry.name).toLowerCase())) files.set(name, fs.readFileSync(path.join(dir, name)));
    }
  };
  walk('');
  return files;
}

async function loadPackageDir(dir, opts = {}) {
  return loadPackage(readPackageDir(dir), { trusted: true, ...opts });
}

module.exports = {
  CONTRACT_VERSION, CONTRACT_MAJOR, LIMITS, SCOPES, DATA_TYPES, CATEGORIES,
  ContractError, validateManifest, readZip, loadPackage, parsePackageZip, readPackageDir, loadPackageDir,
  runFixtures, partialMatch, digestOf, hostPatternProblem, parseJson, SIGNATURE_ALG,
};
