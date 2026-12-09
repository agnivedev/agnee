'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const html = require('../src/telegram-html.js');
const s = require('../src/telegram-schedule.js');

const SETUP_OK = `🟡 <b>bZone Setup #1 · XAUUSD</b>
🟢 <b>BUY</b> LIMIT

Entry : <code>4210.50</code>
SL    : <code>4205.00</code>
TP1   : <code>4216.00</code>

<i>Edukasi, bukan saran investasi. Trading berisiko.</i>`;

test('HTML Telegram: tag yang diizinkan lolos, tag asing/tak tertutup/& lepas ditolak', () => {
  assert.equal(html.checkHtml('<b>tebal</b> <i>miring</i> <code>4210.50</code> <a href="https://x.co/a?b=1&amp;c=2">link</a>'), null);
  assert.equal(html.checkHtml('<pre><code class="language-txt">x</code></pre><blockquote>k</blockquote>'), null);
  assert.equal(html.checkHtml('<div>x</div>').code, 'tag');
  assert.equal(html.checkHtml('<b>x').code, 'unclosed');
  assert.equal(html.checkHtml('<b><i>x</b></i>').code, 'mismatch');
  assert.equal(html.checkHtml('R&D').code, 'entity');
  assert.equal(html.checkHtml('harga < 5').code, 'entity');
  assert.equal(html.checkHtml('<a href="javascript:alert(1)">x</a>').code, 'href');
  assert.equal(html.checkHtml('<span style="x">x</span>').code, 'tag');
});

test('teks terlihat, escape, templat dengan daftar; nilai di-escape supaya tidak bisa menyisipkan tag', () => {
  assert.equal(html.visibleText('<b>A &amp; B</b> &lt;3'), 'A & B <3');
  const out = html.renderTemplate('📚 <b>{{TEMA}}</b>\n{{#DAFTAR}}{{NO}}. {{JUDUL}}\n👉 {{LINK}}\n{{/DAFTAR}}PDF', {
    TEMA: 'Akun kecil', DAFTAR: [{ JUDUL: 'Lot <b>&</b> MC', LINK: 'https://a.co/1' }, { JUDUL: 'RR', LINK: 'https://a.co/2' }],
  });
  assert.equal(out, '📚 <b>Akun kecil</b>\n1. Lot &lt;b&gt;&amp;&lt;/b&gt; MC\n👉 https://a.co/1\n2. RR\n👉 https://a.co/2\nPDF');
  assert.equal(html.checkHtml(out), null);
  assert.deepEqual(html.placeholders(html.renderTemplate('Entry {{ENTRY}} SL {{SL}}', { ENTRY: '1' })), ['SL']);
  assert.deepEqual(html.placeholders('Entry : <code>____</code>'), ['____']);
});

test('setup: wajib entry, SL, TP, dan kalimat risiko; placeholder dan janji hasil menahan posting', () => {
  assert.deepEqual(s.contentProblems({ kind: 'setup', body: SETUP_OK, parseMode: 'html' }), []);
  const codes = (body, rules) => s.contentProblems({ kind: 'setup', body, parseMode: 'html' }, rules).map((p) => p.code);
  assert.ok(codes(SETUP_OK.replace(/SL .*\n/, '')).includes('setup_sl'), 'setup tanpa SL ditolak');
  assert.ok(codes(SETUP_OK.replace('<i>Edukasi, bukan saran investasi. Trading berisiko.</i>', '')).includes('setup_disclaimer'));
  assert.ok(codes(SETUP_OK.replace('4205.00', '____')).includes('placeholder'));
  assert.ok(codes(`${SETUP_OK}\nPasti PROFIT!`).includes('banned_term'));
  // Kalimat risiko per company menggantikan bawaan.
  assert.ok(codes(SETUP_OK, { setupDisclaimer: 'Edukasi bZone saja.' }).includes('setup_disclaimer'));
});

test('kata terlarang company dicocokkan utuh pada teks terlihat (tidak termasuk tag/URL di atribut)', () => {
  const rules = { bannedTerms: ['broker', 'rebate', 'cashback'] };
  const codes = (body) => s.contentProblems({ kind: 'promo', body, parseMode: 'html' }, rules).filter((p) => p.code === 'banned_term').map((p) => p.detail);
  assert.deepEqual(codes('Daftar di <b>Broker</b> ini'), ['broker']);
  assert.deepEqual(codes('Program cashback 10%'), ['cashback']);
  assert.deepEqual(codes('Daftar di BK Valetax 👉 https://ma.valetax-indonesia.com/p/2738429'), []);
  assert.deepEqual(codes('brokerage'), [], 'bukan kata utuh');
});

test('persetujuan: setup selalu draft walau templatnya disetujui; jenis lain jalan otomatis dari templat yang disetujui', () => {
  const tpl = { key: 'ajakan_ib', kind: 'promo', body: '📌 Daftar BK lewat link tim 👉 {{LINK}}' };
  tpl.approvedHash = s.templateHash(tpl);
  const promo = { kind: 'promo', parseMode: 'html', body: html.renderTemplate(tpl.body, { LINK: 'https://ma.valetax-indonesia.com/p/2738429' }) };
  assert.deepEqual(s.initialStatus(promo, { template: tpl }), { status: 'queued', approvalSource: 'template', problems: [] });
  // Templat diubah setelah disetujui -> sidik beda -> draft lagi.
  assert.equal(s.initialStatus(promo, { template: { ...tpl, body: `${tpl.body}!` } }).status, 'draft');
  // Tanpa templat -> draft.
  assert.equal(s.initialStatus(promo).status, 'draft');
  // Templat disetujui tapi isi hasil kena kata terlarang -> draft.
  assert.equal(s.initialStatus({ ...promo, body: `${promo.body} broker` }, { template: tpl, rules: { bannedTerms: ['broker'] } }).status, 'draft');
  // Setup: bahkan dengan templat "disetujui" dan isi bersih.
  const setupTpl = { key: 'setup_baru', kind: 'setup', body: SETUP_OK }; setupTpl.approvedHash = s.templateHash(setupTpl);
  assert.equal(s.initialStatus({ kind: 'setup', parseMode: 'html', body: SETUP_OK }, { template: setupTpl }).status, 'draft');
  // Kind templat beda dengan item -> draft.
  assert.equal(s.initialStatus({ ...promo, kind: 'info' }, { template: tpl }).status, 'draft');
});

test('approvalBlocker: tanpa jadwal, kedaluwarsa, isi bermasalah, atau status salah', () => {
  const base = { kind: 'setup', body: SETUP_OK, parseMode: 'html', status: 'draft', scheduledAt: new Date(Date.now() + 3600_000) };
  assert.equal(s.approvalBlocker(base), null);
  assert.equal(s.approvalBlocker({ ...base, status: 'posted' }), 'status');
  assert.equal(s.approvalBlocker({ ...base, scheduledAt: null }), 'no_schedule');
  assert.equal(s.approvalBlocker({ ...base, expiresAt: new Date(Date.now() - 1000) }), 'expired');
  assert.equal(s.approvalBlocker({ ...base, body: SETUP_OK.replace('4205.00', '____') }), 'content');
});

test('batas laju: album dihitung per foto, urutan dijaga, sisa anggaran menit ini dihormati', () => {
  const items = [{ id: 'a', media: [] }, { id: 'b', media: [1, 2, 3, 4, 5] }, { id: 'c', media: [] }];
  assert.deepEqual(s.pickDue(items, { ratePerMinute: 15 }).map((i) => i.id), ['a', 'b', 'c']);
  assert.deepEqual(s.pickDue(items, { ratePerMinute: 5 }).map((i) => i.id), ['a'], 'album 5 tidak muat di sisa 4, c tidak melompati b');
  assert.deepEqual(s.pickDue(items, { ratePerMinute: 15, usedLastMinute: 15 }), []);
  assert.equal(s.messageCount({ media: [] }), 1);
});

test('gagal kirim: diulang dengan jeda, 429 ikut retry_after, 400/403 dan percobaan ke-3 berhenti', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  assert.deepEqual(s.afterFailure({ attempts: 1, now }), { status: 'queued', nextAttemptAt: new Date('2026-12-11T00:02:00Z') });
  assert.deepEqual(s.afterFailure({ attempts: 1, telegramCode: 429, retryAfter: 30, now }), { status: 'queued', nextAttemptAt: new Date('2026-12-11T00:00:31Z') });
  assert.equal(s.afterFailure({ attempts: 1, telegramCode: 400, now }).status, 'failed');
  assert.equal(s.afterFailure({ attempts: 1, telegramCode: 403, now }).status, 'failed');
  assert.equal(s.afterFailure({ attempts: 3, now }).status, 'failed');
});

test('jam lokal WIB -> UTC, dan rentang satu hari', () => {
  assert.equal(s.localTimeToDate('2026-12-11', '07:30', 'Asia/Jakarta').toISOString(), '2026-12-11T00:30:00.000Z');
  assert.deepEqual(s.dayRange('2026-12-11', 'Asia/Jakarta'), { from: new Date('2026-12-10T17:00:00Z'), to: new Date('2026-12-11T17:00:00Z') });
  assert.equal(s.dayRange('11-12-2026'), null);
  assert.equal(s.expiryFor({ kind: 'setup', scheduledAt: '2026-12-11T00:30:00Z' }).toISOString(), '2026-12-11T02:30:00.000Z');
});

test('caption album dibatasi 1024 karakter terlihat, teks biasa 4096', () => {
  const long = 'a'.repeat(1100);
  assert.ok(s.contentProblems({ kind: 'ebook', body: long, parseMode: 'html', media: [{ url: 'https://x.co/1.png' }, { url: 'https://x.co/2.png' }] }).some((p) => p.code === 'caption_long'));
  assert.ok(!s.contentProblems({ kind: 'ebook', body: long, parseMode: 'html' }).some((p) => p.code.endsWith('_long')));
  assert.ok(s.contentProblems({ kind: 'ebook', body: 'isi album', media: [{ url: 'http://x.co/1.png' }] }).some((p) => p.code === 'media_https'));
});
