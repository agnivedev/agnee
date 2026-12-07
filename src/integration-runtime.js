'use strict';

/**
 * Runtime kontrak integrasi (docs/KONTRAK-INTEGRASI.md).
 *
 * Paket integrasi pihak ketiga tidak membawa kode. Ia hanya MENYATAKAN panggilan
 * HTTP (metode, URL bertemplat, query, header, body JSON) dan cara memetakan
 * jawabannya ke field bertipe. Yang menjalankan panggilan adalah modul ini,
 * dengan batas yang sama untuk semua vendor:
 *   - hanya https, hanya host di `network.allowedHosts`, bukan IP/alamat privat
 *     (dicek ulang lewat DNS sebelum tiap panggilan), tanpa mengikuti redirect;
 *   - batas waktu dan batas ukuran jawaban;
 *   - kredensial rahasia hanya boleh di header/body (URL ikut tercatat di log),
 *     dan nilainya disensor dari hasil yang dibaca AI;
 *   - galat apa pun menjadi `{ status: 'integration_error', kode }`, tanpa
 *     pesan mentah vendor, tanpa URL, tanpa kredensial.
 *
 * Modul ini murni kecuali `fetchImpl` dan `lookup` yang disuntik.
 */

const dns = require('node:dns');
const net = require('node:net');

const HARD_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 1_000;
const HARD_MAX_RESPONSE_BYTES = 1_000_000;
const MAX_ITEMS = 20;
const MAX_TEXT = 300;
const REDACTED = '[disembunyikan]';

// input = argumen dari model; credentials = kredensial company; context = disediakan Agnee per chat
// (nomor HP chat itu sendiri, zona waktu company), bukan dari model, supaya AI tak bisa membaca data orang lain.
const PLACEHOLDER = /\{\{\s*(input|credentials|context)\.([A-Za-z][A-Za-z0-9_]{0,39})\s*\}\}/g;
const ONLY_PLACEHOLDER = /^\{\{\s*(input|credentials|context)\.([A-Za-z][A-Za-z0-9_]{0,39})\s*\}\}$/;
const CONTEXT_KEYS = ['phone', 'timezone'];

const CURRENCY_SYMBOL = { IDR: 'Rp ', USD: '$', PHP: '₱', EUR: '€', SGD: 'S$', MYR: 'RM ' };

class IntegrationError extends Error {
  constructor(kode, detail) {
    super(detail || kode);
    this.kode = kode;
  }
}

// ── Host dan jaringan ───────────────────────────────────────────────────────

const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4ToInt = (ip) => ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;

function isPrivateAddress(address) {
  const ip = String(address || '').toLowerCase();
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (v4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(ip);
  }
  return true;
}

const BLOCKED_HOST = /(^|\.)(localhost|local|internal|intranet|home|lan|corp)$/;

/** `*.dealpos.co.id` cocok dengan `esbeje.dealpos.co.id`, tidak dengan `dealpos.co.id`. */
function hostAllowed(host, patterns = []) {
  const h = String(host || '').toLowerCase();
  if (!h || net.isIP(h) || BLOCKED_HOST.test(h)) return false;
  return patterns.some((pattern) => {
    const p = String(pattern).toLowerCase();
    if (p.startsWith('*.')) return h.endsWith(p.slice(1)) && h.length > p.length - 1;
    return h === p;
  });
}

async function assertPublicHost(host, lookup) {
  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new IntegrationError('dns', 'host tidak bisa di-resolve');
  }
  const list = Array.isArray(addresses) ? addresses : [addresses];
  if (!list.length || list.some((a) => isPrivateAddress(typeof a === 'string' ? a : a?.address))) {
    throw new IntegrationError('host_blocked', 'host mengarah ke alamat privat');
  }
}

const defaultLookup = (host, opts) => dns.promises.lookup(host, opts);

// ── Template ────────────────────────────────────────────────────────────────

function valueOf(scope, ns, key) {
  const bag = scope[ns] || {};
  return Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : undefined;
}

function renderString(template, scope, encode = (v) => v) {
  return String(template).replace(PLACEHOLDER, (_m, ns, key) => {
    const v = valueOf(scope, ns, key);
    return v === undefined || v === null ? '' : encode(String(v));
  });
}

/** Body JSON: string yang isinya persis satu placeholder mempertahankan tipe aslinya. */
function renderJson(node, scope, depth = 0) {
  if (depth > 8) throw new IntegrationError('bad_request', 'body terlalu dalam');
  if (typeof node === 'string') {
    const only = ONLY_PLACEHOLDER.exec(node);
    if (only) {
      const v = valueOf(scope, only[1], only[2]);
      return v === undefined ? null : v;
    }
    return renderString(node, scope);
  }
  if (Array.isArray(node)) return node.map((x) => renderJson(x, scope, depth + 1));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = renderJson(v, scope, depth + 1);
    return out;
  }
  return node;
}

function renderUrl(template, scope, allowedHosts) {
  const m = /^https:\/\/([^/?#]+)(\/[^?#]*)?$/.exec(String(template));
  if (!m) throw new IntegrationError('bad_request', 'URL harus https tanpa query/fragmen');
  const host = renderString(m[1], scope).trim().toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host) || host.includes('..')) throw new IntegrationError('host_blocked', 'host tidak sah');
  if (!hostAllowed(host, allowedHosts)) throw new IntegrationError('host_blocked', 'host di luar allow-list');
  const path = renderString(m[2] || '/', scope, encodeURIComponent);
  if (/(^|\/)\.\.?(\/|$)/.test(path)) throw new IntegrationError('bad_request', 'path tidak sah');
  return { host, url: `https://${host}${path}` };
}

function renderHeaders(headers = {}, scope) {
  const out = {};
  for (const [name, template] of Object.entries(headers || {})) {
    const value = renderString(template, scope);
    if (/[\r\n]/.test(value)) throw new IntegrationError('bad_request', 'header berisi baris baru');
    out[name.toLowerCase()] = value;
  }
  return out;
}

// ── Pemanggilan ─────────────────────────────────────────────────────────────

async function readCapped(response, maxBytes) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new IntegrationError('too_large', 'jawaban terlalu besar');
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        reader.cancel().catch(() => {});
        throw new IntegrationError('too_large', 'jawaban terlalu besar');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const text = typeof response.text === 'function' ? await response.text() : '';
  if (Buffer.byteLength(text) > maxBytes) throw new IntegrationError('too_large', 'jawaban terlalu besar');
  return text;
}

function limitsOf(manifest) {
  const network = manifest.network || {};
  return {
    timeoutMs: Math.max(MIN_TIMEOUT_MS, Math.min(Number(network.timeoutMs) || 10_000, HARD_TIMEOUT_MS)),
    maxBytes: Math.max(1_000, Math.min(Number(network.maxResponseBytes) || 500_000, HARD_MAX_RESPONSE_BYTES)),
    allowedHosts: network.allowedHosts || [],
  };
}

function requestTemplates(spec) {
  const out = [spec.url, ...Object.values(spec.query || {}), ...Object.values(spec.headers || {}), ...Object.values(spec.form || {})];
  const walk = (n) => { if (typeof n === 'string') out.push(n); else if (n && typeof n === 'object') Object.values(n).forEach(walk); };
  walk(spec.body);
  return out;
}

async function httpJson(spec, scope, manifest, deps) {
  const { timeoutMs, maxBytes, allowedHosts } = limitsOf(manifest);
  // Konteks chat (mis. nomor HP) yang dipakai tapi kosong: jangan memanggil dengan nilai kosong.
  for (const t of requestTemplates(spec)) {
    for (const m of String(t ?? '').matchAll(PLACEHOLDER)) {
      if (m[1] === 'context' && !String(valueOf(scope, 'context', m[2]) ?? '').trim()) throw new IntegrationError('no_context', `konteks ${m[2]} tidak tersedia`);
    }
  }
  const { host, url } = renderUrl(spec.url, scope, allowedHosts);
  await assertPublicHost(host, deps.lookup || defaultLookup);
  const target = new URL(url);
  for (const [k, template] of Object.entries(spec.query || {})) {
    const v = renderString(template, scope);
    if (v !== '') target.searchParams.set(k, v);
  }
  const headers = { accept: 'application/json', ...renderHeaders(spec.headers, scope), ...(deps.authHeaders || {}) };
  const method = (spec.method || 'GET').toUpperCase();
  const init = { method, headers, redirect: 'manual' };
  if (spec.form) {
    const form = new URLSearchParams();
    for (const [k, template] of Object.entries(spec.form)) form.set(k, renderString(template, scope));
    init.body = form.toString();
    headers['content-type'] = 'application/x-www-form-urlencoded';
  } else if (spec.body !== undefined && method !== 'GET') {
    init.body = JSON.stringify(renderJson(spec.body, scope));
    headers['content-type'] = 'application/json';
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  let text;
  try {
    response = await (deps.fetchImpl || fetch)(target.toString(), { ...init, signal: controller.signal });
    if (response.status >= 300 && response.status < 400) throw new IntegrationError('redirect', 'redirect tidak diikuti');
    text = await readCapped(response, maxBytes);
  } catch (error) {
    if (error instanceof IntegrationError) throw error;
    if (controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') throw new IntegrationError('timeout', 'batas waktu habis');
    throw new IntegrationError('network', 'jaringan gagal');
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 429) throw new IntegrationError('rate_limited', 'dibatasi vendor');
  if (!response.ok) throw new IntegrationError(`http_${response.status}`, `HTTP ${response.status}`);
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new IntegrationError('bad_response', 'jawaban bukan JSON');
  }
}

// ── Autentikasi ─────────────────────────────────────────────────────────────

function readPath(value, path) {
  if (path === '' || path === '$' || path === undefined || path === null) return value;
  let node = value;
  for (const key of String(path).split('.')) {
    if (node === null || node === undefined || typeof node !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

function firstPath(value, paths) {
  for (const p of Array.isArray(paths) ? paths : [paths]) {
    const v = readPath(value, p);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

async function authHeadersFor(manifest, credentials, deps) {
  const auth = manifest.credentials?.auth || { type: 'none' };
  switch (auth.type) {
    case 'none': return {};
    case 'bearer': return { authorization: `Bearer ${credentials[auth.field] ?? ''}` };
    case 'header': return { [String(auth.header).toLowerCase()]: `${auth.prefix || ''}${credentials[auth.field] ?? ''}` };
    case 'basic': {
      const raw = `${credentials[auth.userField] ?? ''}:${credentials[auth.passwordField] ?? ''}`;
      return { authorization: `Basic ${Buffer.from(raw).toString('base64')}` };
    }
    case 'oauth2_client_credentials': {
      const cache = deps.tokenCache;
      const key = deps.cacheKey ? `${deps.cacheKey}:${manifest.id}` : null;
      const hit = cache && key ? cache.get(key) : null;
      if (hit && hit.expiresAt > (deps.now || Date.now)()) return { authorization: `Bearer ${hit.token}` };
      const data = await httpJson(auth.tokenRequest, { credentials, input: {} }, manifest, { ...deps, authHeaders: {} });
      const token = firstPath(data, auth.tokenPath || 'access_token');
      if (typeof token !== 'string' || !token) throw new IntegrationError('auth_failed', 'token tidak diterima');
      const ttl = Number(firstPath(data, auth.expiresInPath || 'expires_in')) || 3600;
      if (cache && key) cache.set(key, { token, expiresAt: (deps.now || Date.now)() + Math.max(60, ttl - 60) * 1000 });
      return { authorization: `Bearer ${token}` };
    }
    default: throw new IntegrationError('bad_manifest', 'jenis autentikasi tidak dikenal');
  }
}

// ── Pemetaan keluaran ───────────────────────────────────────────────────────

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

function formatMoney(amount, currency) {
  const code = String(currency || '').toUpperCase();
  if (code === 'IDR') return `Rp ${amount.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
  const body = amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
  return CURRENCY_SYMBOL[code] ? `${CURRENCY_SYMBOL[code]}${body} (${code})` : `${code} ${body}`;
}

function normalizeTime(v) {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(String(v ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Satu field -> pasangan kunci tampilan untuk AI. `null` = field tidak terbaca. */
function mapField(name, spec, raw, out) {
  if (raw === undefined || raw === null || raw === '') return false;
  switch (spec.type) {
    case 'money': {
      const n = toNumber(raw);
      if (n === null) return false;
      out[name] = formatMoney(n, spec.currency);
      out[`${name}_angka`] = n;
      out[`${name}_mata_uang`] = spec.currency;
      return true;
    }
    case 'number':
    case 'percent': {
      const n = toNumber(raw);
      if (n === null) return false;
      out[name] = n;
      if (spec.unit) out[`${name}_satuan`] = spec.unit;
      return true;
    }
    case 'time': {
      const t = normalizeTime(raw);
      if (!t) return false;
      out[name] = t;
      return true;
    }
    case 'status': {
      const s = String(raw).trim().toLowerCase();
      out[name] = (spec.values || []).includes(s) ? s : 'tidak_dikenal';
      return true;
    }
    case 'boolean':
      out[name] = raw === true || raw === 'true' || raw === 1;
      return true;
    case 'date': {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return false;
      out[name] = d.toISOString();
      return true;
    }
    default:
      out[name] = String(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
      return true;
  }
}

function mapRecord(record, output) {
  const out = {};
  for (const [name, spec] of Object.entries(output.fields || {})) mapField(name, spec, firstPath(record, spec.from), out);
  const required = output.require || [];
  return required.every((name) => out[name] !== undefined) ? out : null;
}

function redactSecrets(value, secrets) {
  if (!secrets.length) return value;
  const clean = (s) => secrets.reduce((acc, secret) => acc.split(secret).join(REDACTED), s);
  const walk = (node) => {
    if (typeof node === 'string') return clean(node);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    return node;
  };
  return walk(value);
}

function secretValues(manifest, credentials = {}) {
  return (manifest.credentials?.fields || [])
    .filter((f) => f.secret || f.type === 'secret')
    .map((f) => credentials[f.key])
    .filter((v) => typeof v === 'string' && v.length >= 4);
}

// ── Validasi input alat ─────────────────────────────────────────────────────

function checkInput(schema = {}, args = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'input harus objek';
  const props = schema.properties || {};
  for (const key of Object.keys(args)) {
    if (!props[key]) return `input "${key}" tidak dikenal`;
  }
  for (const key of schema.required || []) {
    if (args[key] === undefined || args[key] === null || args[key] === '') return `input "${key}" wajib`;
  }
  for (const [key, prop] of Object.entries(props)) {
    const v = args[key];
    if (v === undefined) continue;
    if (prop.type === 'string' && (typeof v !== 'string' || v.length > (prop.maxLength || 200))) return `input "${key}" harus teks pendek`;
    if ((prop.type === 'number' || prop.type === 'integer') && (typeof v !== 'number' || !Number.isFinite(v) || (prop.type === 'integer' && !Number.isInteger(v)))) return `input "${key}" harus angka`;
    if (prop.type === 'boolean' && typeof v !== 'boolean') return `input "${key}" harus ya/tidak`;
    if (prop.enum && !prop.enum.includes(v)) return `input "${key}" di luar pilihan`;
  }
  return null;
}

// ── Pintu utama ─────────────────────────────────────────────────────────────

function errorResult(manifest, toolName, kode) {
  const name = manifest.ui?.label?.id || manifest.name;
  return {
    status: 'integration_error',
    integrasi: manifest.id,
    sumber: name,
    alat: toolName,
    kode,
    pesan: `Data dari ${name} sedang tidak bisa dibaca. JANGAN menebak angka atau status; sampaikan kabar tunggu ke customer, tim akan memastikan.`,
  };
}

/**
 * Menjalankan satu alat deklaratif. Tidak pernah melempar: galat apa pun
 * menjadi `status: 'integration_error'` dengan `kode` pendek.
 *
 * @param {object} manifest  manifest yang sudah lolos validasi
 * @param {string} toolName
 * @param {object} input     argumen dari model
 * @param {object} deps      { credentials, fetchImpl, lookup, tokenCache, cacheKey, now }
 */
async function callTool(manifest, toolName, input = {}, deps = {}) {
  const tool = (manifest.tools || []).find((t) => t.name === toolName);
  if (!tool) return errorResult(manifest, toolName, 'unknown_tool');
  const problem = checkInput(tool.input, input);
  if (problem) return { status: 'input_tidak_sah', integrasi: manifest.id, alat: toolName, pesan: problem };
  const credentials = deps.credentials || {};
  const secrets = secretValues(manifest, credentials);
  try {
    const authHeaders = tool.request.auth === false ? {} : await authHeadersFor(manifest, credentials, deps);
    const data = await httpJson(tool.request, { input, credentials, context: deps.context || {} }, manifest, { ...deps, authHeaders });
    const output = tool.output || {};
    const now = new Date((deps.now || Date.now)()).toISOString();
    const base = { integrasi: manifest.id, sumber: manifest.ui?.label?.id || manifest.name, alat: toolName, diambil_pada: now };
    if (output.list !== undefined) {
      const rows = firstPath(data, output.list);
      const list = Array.isArray(rows) ? rows : [];
      const mapped = list.map((r) => mapRecord(r, output)).filter(Boolean).slice(0, Math.min(output.maxItems || MAX_ITEMS, MAX_ITEMS));
      if (!mapped.length) return { status: 'tidak_ditemukan', ...base, pesan: `Tidak ada data yang cocok di ${base.sumber}.` };
      return redactSecrets({ status: 'ok', ...base, data: mapped }, secrets);
    }
    const one = data && typeof data === 'object' ? mapRecord(data, output) : null;
    if (!one) return { status: 'tidak_ditemukan', ...base, pesan: `Tidak ada data yang cocok di ${base.sumber}.` };
    return redactSecrets({ status: 'ok', ...base, data: one }, secrets);
  } catch (error) {
    return errorResult(manifest, toolName, error instanceof IntegrationError ? error.kode : 'internal');
  }
}

/** Uji koneksi saat kredensial disimpan: `{ ok, kode? }`. */
async function testConnection(manifest, credentials, deps = {}) {
  const test = manifest.credentials?.test;
  if (!test) return { ok: false, kode: 'no_test' };
  try {
    const authHeaders = test.request.auth === false ? {} : await authHeadersFor(manifest, credentials, { ...deps, tokenCache: null });
    const data = await httpJson(test.request, { input: {}, credentials }, manifest, { ...deps, authHeaders });
    if (test.expect?.path !== undefined) {
      const v = readPath(data, test.expect.path);
      const type = test.expect.type;
      const okType = type === 'array' ? Array.isArray(v) : (type ? typeof v === type : v !== undefined);
      if (!okType) return { ok: false, kode: 'unexpected_response' };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, kode: error instanceof IntegrationError ? error.kode : 'internal' };
  }
}

module.exports = {
  callTool, testConnection, hostAllowed, isPrivateAddress, renderUrl, renderString, renderJson,
  readPath, firstPath, formatMoney, normalizeTime, checkInput, secretValues, IntegrationError,
  HARD_TIMEOUT_MS, HARD_MAX_RESPONSE_BYTES, MAX_ITEMS, REDACTED, PLACEHOLDER, CONTEXT_KEYS,
};
