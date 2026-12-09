'use strict';

/*
 * Payload webhook Mayar -> pembeli. Bentuk persisnya BELUM diverifikasi dengan data asli
 * (lihat OUTSTANDING), jadi parser sengaja longgar: event, data.status, email, nama produk
 * dicari di beberapa tempat. Pembayaran yang belum lunas atau tanpa email diabaikan.
 */

const PAID = new Set(['success', 'paid', 'settled', 'completed', 'done']);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

function firstString(...values) {
  for (const v of values) if (typeof v === 'string' && v.trim()) return v.trim();
  return null;
}

/**
 * @returns {{ok:true,buyer:{email,name,product,txId}}|{ok:false,reason:string}}
 */
function parsePayment(payload, { productMatch = [] } = {}) {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'payload_kosong' };
  const event = String(payload.event || payload.type || '').toLowerCase();
  const data = (payload.data && typeof payload.data === 'object') ? payload.data : payload;
  if (event && !/payment|paid|received|success|settle/.test(event)) return { ok: false, reason: 'bukan_event_bayar' };
  const status = String(data.status || data.transactionStatus || '').toLowerCase();
  if (status ? !PAID.has(status) : !event) return { ok: false, reason: 'belum_lunas' };
  const email = firstString(data.customerEmail, data.email, data.customer?.email)?.toLowerCase();
  if (!email || !EMAIL.test(email)) return { ok: false, reason: 'tanpa_email' };
  const product = firstString(data.productName, data.product?.name, data.paymentLink?.name, data.items?.[0]?.name, data.name);
  const wanted = productMatch.map((m) => String(m).toLowerCase().trim()).filter(Boolean);
  if (wanted.length) {
    const haystack = `${product || ''} ${JSON.stringify(data)}`.toLowerCase();
    if (!wanted.some((m) => haystack.includes(m))) return { ok: false, reason: 'bukan_produk_ini' };
  }
  const txId = firstString(String(data.id ?? ''), String(data.transactionId ?? ''), String(data.paymentLinkTransactionId ?? ''));
  return { ok: true, buyer: { email, name: firstString(data.customerName, data.customer?.name), product, txId } };
}

module.exports = { parsePayment, EMAIL };
