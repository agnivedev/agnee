'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fu = require('../src/member-follow-up.js');
const { createMemoryStore } = require('../src/member-wa-funnel-store.js');

/*
 * Tindak lanjut per tahap funnel member Bull Babe: maks 3 per tahap, 08.00-20.00 WIB, jeda
 * acak tapi stabil, berhenti saat STOP / dipegang manusia. Templat tetap ID/EN.
 */

const H = 3600 * 1000;
// 1 Des 2026 10.00 WIB = 03.00 UTC
const WIB10 = new Date('2026-12-01T03:00:00Z');
const at = (base, ms) => new Date(base.getTime() + ms);

const row = (over = {}) => ({
  chatId: '6281@c.us', lang: 'id', broker: 'valetax', answers: {}, memberStatus: 'unknown', memberStage: null,
  memberStageAt: null, welcomes: [], followUps: {}, connectSubmitted: false, lastInboundAt: WIB10, ...over,
});

test('tahap macet per kondisi (plan 4.2)', () => {
  assert.equal(fu.resolveStage(row()), 'no_email');
  assert.equal(fu.resolveStage(row({ memberStatus: 'email_taken' })), null);
  assert.equal(fu.resolveStage(row({ chatId: '123456789@lid' })), null, '@lid tidak bisa dibuatkan akun dari chat');
  assert.equal(fu.resolveStage(row({ chatId: '123456789@lid', memberStage: 'connected' })), 'connected_no_trade');
  assert.equal(fu.resolveStage(row({ memberStatus: 'created' })), 'no_broker_signup');
  assert.equal(fu.resolveStage(row({ memberStatus: 'created', answers: { punya_akun: 'sudah' } })), 'no_account_number');
  assert.equal(fu.resolveStage(row({ memberStatus: 'created', connectSubmitted: true })), null);
  assert.equal(fu.resolveStage(row({ memberStage: 'processing' })), null);
  assert.equal(fu.resolveStage(row({ memberStage: 'connected' })), 'connected_no_trade');
  assert.equal(fu.resolveStage(row({ memberStage: 'connected', answers: { sudah_deposit: 'sudah' } })), 'connected_no_trade');
  assert.equal(fu.resolveStage(row({ memberStage: 'connected', answers: { sudah_posisi: 'sudah' } })), null);
  assert.equal(fu.resolveStage(row({ memberStage: 'connected', answers: { wp: { stage: 'trading' } } })), null, 'WP membaca trade pertama: berhenti');
  assert.equal(fu.resolveStage(row({ memberStage: 'connected', welcomes: ['first_trade'] })), null);
  assert.equal(fu.resolveStage(row({ memberStage: 'rebate' })), 'rebate_no_share');
  assert.equal(fu.resolveStage(row({ memberStage: 'connected', welcomes: ['first_rebate'] })), 'rebate_no_share');
  assert.equal(fu.resolveStage(row({ memberStage: 'rebate', answers: { sudah_share: 'sudah' } })), null);
  // Nomor yang sudah punya tahap member (lewat situs) dianggap member walau belum dibuat dari chat.
  assert.equal(fu.resolveStage(row({ memberStage: 'signup' })), 'no_broker_signup');
});

test('jadwal: jeda per sentuhan + jitter stabil <= 45 menit; belum waktunya ditahan', () => {
  const r = row();
  assert.equal(fu.decide(r, at(WIB10, 1 * H)).reason, 'not_due');
  const j = fu.jitterMs(r.chatId, 'no_email', 0);
  assert.equal(j, fu.jitterMs(r.chatId, 'no_email', 0));
  assert.ok(j >= 0 && j <= 45 * 60 * 1000);
  const d = fu.decide(r, at(WIB10, 2 * H + 46 * 60 * 1000));
  assert.deepEqual([d.send, d.stageKey, d.attempt], [true, 'no_email', 1]);
});

test('jendela 08.00-20.00 WIB: malam ditahan', () => {
  const night = new Date('2026-12-01T14:30:00Z'); // 21.30 WIB
  assert.equal(fu.decide(row({ lastInboundAt: at(night, -10 * H) }), night).reason, 'outside_window');
  const morning = new Date('2026-12-02T01:30:00Z'); // 08.30 WIB
  assert.equal(fu.decide(row({ lastInboundAt: at(morning, -10 * H) }), morning).send, true);
});

test('maks 3 per tahap; jarak 20 jam lintas tahap; balasan member menggeser jangkar', () => {
  assert.equal(fu.decide(row({ followUps: { no_email: { count: 3, at: at(WIB10, -100 * H) } } }), WIB10).reason, 'exhausted');
  const recent = row({ memberStatus: 'created', lastInboundAt: at(WIB10, -50 * H), followUps: { no_email: { count: 1, at: at(WIB10, -5 * H) } } });
  assert.equal(fu.decide(recent, WIB10).reason, 'chat_gap');
  // Member baru membalas: hitungan jeda mulai lagi dari balasannya.
  assert.equal(fu.decide(row({ lastInboundAt: at(WIB10, -1 * H) }), WIB10).reason, 'not_due');
});

test('templat: ID pakai Kak + link /go/, EN full English, STOP disebut di sentuhan pertama, tanpa kata terlarang', () => {
  for (const [stage, texts] of Object.entries(fu.TEXT)) {
    for (const lang of ['id', 'en']) {
      assert.equal(texts[lang].length, 3, `${stage} ${lang}`);
      for (let i = 1; i <= 3; i += 1) {
        const t = fu.messageFor(row({ lang }), stage, i);
        assert.doesNotMatch(t, /\{broker\}|\{link\}|gagal|ditolak|\bkamu\b|sinyal entry|pasti profit|guaranteed/i, `${stage} ${lang} ${i}`);
        if (i === 1) assert.match(t, /STOP/, `${stage} ${lang}`);
        if (lang === 'en') assert.doesNotMatch(t, /\bKak\b|Kakak|\bsudah\b|\bakun\b/, `${stage} ${i}`);
      }
    }
  }
  assert.match(fu.messageFor(row(), 'no_broker_signup', 1), /https:\/\/bullbabecapital\.com\/go\/valetax\//);
  assert.match(fu.messageFor(row({ broker: 'tmgm' }), 'no_broker_signup', 1), /bullbabecapital\.com\/#broker/);
  assert.equal(fu.messageFor(row(), 'no_email', 4), null);
});

function runnerWith(store, extra = {}, over = {}) {
  const sent = [];
  const runner = fu.createRunner({
    store, resolveCompanyId: async () => 'c1', optedOut: async () => false, isHumanHandled: async () => false,
    sendMessage: async (companyId, chatId, text) => { sent.push({ chatId, text }); }, ...over,
  });
  return { runner, sent, tick: (now) => runner.tick(now) };
}

test('runner: tiga sentuhan lalu berhenti; hitungan dipesan sebelum kirim; STOP dan manusia menahan', async () => {
  const store = createMemoryStore();
  await store.ensure('c1', 'a@c.us', { broker: 'exness' });
  await store.patch('c1', 'a@c.us', { lastInboundAt: at(WIB10, -100 * H) });
  const { tick, sent } = runnerWith(store);
  let now = WIB10;
  for (let hour = 0; hour < 24 * 14; hour += 1) { await tick(now); now = at(now, H); }
  assert.equal(sent.length, 3);
  assert.equal(new Set(sent.map((m) => m.text)).size, 3);
  assert.match(sent[0].text, /Exness/);
  assert.equal(store.followUps.get('c1|a@c.us|no_email').count, 3);

  const s2 = createMemoryStore();
  await s2.ensure('c1', 'b@c.us', {});
  await s2.patch('c1', 'b@c.us', { lastInboundAt: at(WIB10, -100 * H) });
  const stop = runnerWith(s2, {}, { optedOut: async () => true });
  await stop.tick(WIB10);
  assert.equal(stop.sent.length, 0);
  const human = runnerWith(s2, {}, { isHumanHandled: async () => true });
  await human.tick(WIB10);
  assert.equal(human.sent.length, 0);
  const unreadable = runnerWith(s2, {}, { optedOut: async () => { throw new Error('db'); } });
  await unreadable.tick(WIB10);
  assert.equal(unreadable.sent.length, 0, 'daftar STOP tak terbaca = anggap berhenti');
  // Gagal kirim tidak diulang (sudah dipesan).
  const broken = runnerWith(s2, {}, { sendMessage: async () => { throw new Error('wa down'); } });
  await broken.tick(WIB10);
  const ok = runnerWith(s2);
  await ok.tick(at(WIB10, 10 * 60 * 1000));
  assert.equal(ok.sent.length, 0);
  assert.equal(s2.followUps.get('c1|b@c.us|no_email').count, 1);
});

test('runner: mati tanpa company, dan tidak jalan di luar jendela', async () => {
  const store = createMemoryStore();
  const off = fu.createRunner({ store, resolveCompanyId: async () => null });
  assert.deepEqual(await off.tick(WIB10), { skipped: 'no_company' });
  const { tick } = runnerWith(store);
  assert.deepEqual(await tick(new Date('2026-12-01T15:00:00Z')), { skipped: 'outside_window' });
});

test('tiap sentuhan tindak lanjut: paling banyak satu link dan berakhir dengan satu aksi konkret', () => {
  const ACTION = /(nama lengkap|full name|\/go\/|#connect|youtu\.be|SUDAH DEPOSIT|DEPOSIT DONE|SUDAH TRADING|TRADING DONE|menu Friends|Friends menu|app\.bullbabecapital\.com)/i;
  // Link dihitung termasuk yang ditulis tanpa https (wizard app, video), seperti template T1.
  const LINK = /https?:\/\/|(?:^|\s)(?:app\.bullbabecapital\.com|youtu\.be)\//g;
  for (const [stage, texts] of Object.entries(fu.TEXT)) {
    for (const lang of ['id', 'en']) {
      for (let i = 1; i <= 3; i += 1) {
        const t = fu.messageFor(row({ lang }), stage, i);
        assert.ok((t.match(LINK) || []).length <= 1, `${stage} ${lang} ${i}: maks satu link`);
        assert.match(t, ACTION, `${stage} ${lang} ${i}: harus ada aksi`);
        assert.ok((t.match(/\?/g) || []).length <= 1, `${stage} ${lang} ${i}: maks satu pertanyaan`);
      }
    }
  }
});

test('tidak dobel dengan pesan dari WordPress: 20 jam sesudah event member (sambutan/nudge) Rosa menahan pengingat', () => {
  const base = row({ memberStatus: 'created', lastInboundAt: at(WIB10, -100 * H) });
  assert.equal(fu.decide({ ...base, memberLastEventAt: at(WIB10, -3 * H) }, WIB10).reason, 'wp_message_gap');
  assert.equal(fu.decide({ ...base, memberLastEventAt: at(WIB10, -21 * H) }, WIB10).send, true);
});

test('connect lewat wizard app, bukan nomor akun ke chat: no_broker_signup #2 dan tahap no_account_number', () => {
  const ASK_NUMBER = /(kirim (?:email login|nomor akun)[^.]*ke sini|send (?:your )?(?:trading account number|.*login email)[^.]*here|ajukan Connect|submit the Connect)/i;
  for (const lang of ['id', 'en']) {
    const r = row({ lang });
    const signup2 = fu.messageFor(r, 'no_broker_signup', 2);
    assert.match(signup2, /app\.bullbabecapital\.com\/#connect/, `no_broker_signup ${lang} 2: arahkan ke wizard`);
    assert.doesNotMatch(signup2, ASK_NUMBER);
    for (let i = 1; i <= 3; i += 1) {
      const t = fu.messageFor(r, 'no_account_number', i);
      assert.doesNotMatch(t, ASK_NUMBER, `no_account_number ${lang} ${i}: jangan minta nomor akun ke chat`);
      assert.match(t, /app\.bullbabecapital\.com\/#connect|youtu\.be\/EHt2E3863M4/, `no_account_number ${lang} ${i}: wizard atau video`);
      assert.doesNotMatch(t, /\{(app|video|link|broker)\}/, 'penanda terisi');
      assert.doesNotMatch(t, /gagal/i);
    }
  }
  assert.match(fu.messageFor(row({ lang: 'id' }), 'no_account_number', 2), /youtu\.be\/EHt2E3863M4/);
  assert.match(fu.messageFor(row({ lang: 'id' }), 'no_account_number', 3), /balas chat ini/);
});

test('tahap 4 dorong trading: hari ke-1, ke-3, ke-7 sesudah Connected, lalu berhenti', () => {
  const connectedAt = at(WIB10, -24 * H);
  const base = row({ memberStage: 'connected', memberStageAt: connectedAt, lastInboundAt: at(WIB10, -100 * H), broker: 'exness' });
  // Hari ke-1 (+ jitter maks 45 menit).
  assert.equal(fu.decide(base, at(connectedAt, 23 * H)).reason, 'not_due');
  const d1 = fu.decide(base, at(connectedAt, 25 * H));
  assert.equal(d1.send, true);
  assert.equal(d1.stageKey, 'connected_no_trade');
  // Sentuhan ke-2 dua hari sesudah sentuhan pertama (hari ke-3), ke-3 empat hari sesudahnya (hari ke-7).
  const s1 = at(connectedAt, 24 * H);
  const after1 = { ...base, followUps: { connected_no_trade: { count: 1, at: s1 } } };
  assert.equal(fu.decide(after1, at(s1, 47 * H)).reason, 'not_due');
  assert.equal(fu.decide(after1, at(s1, 49 * H)).send, true);
  const s2 = at(connectedAt, 72 * H);
  const after2 = { ...base, followUps: { connected_no_trade: { count: 2, at: s2 } } };
  assert.equal(fu.decide(after2, at(s2, 95 * H)).reason, 'not_due');
  assert.equal(fu.decide(after2, at(s2, 97 * H)).send, true);
  assert.equal(fu.decide({ ...base, followUps: { connected_no_trade: { count: 3, at: at(connectedAt, 168 * H) } } }, at(connectedAt, 400 * H)).reason, 'exhausted');
  // Ada trade: tidak ada pengingat lagi.
  assert.equal(fu.decide({ ...after1, welcomes: ['first_trade'] }, at(s1, 49 * H)).reason, 'no_stage');
  assert.equal(fu.decide({ ...after1, answers: { wp: { stage: 'trading' } } }, at(s1, 49 * H)).reason, 'no_stage');
  // Isi: broker + app, tanpa nominal deposit atau janji.
  const t = fu.messageFor(base, 'connected_no_trade', 1);
  assert.match(t, /sudah coba trading di akun Exness\?/);
  assert.match(t, /app\.bullbabecapital\.com/);
  assert.doesNotMatch(t, /#connect|deposit|profit|untung|pasti/i);
  assert.match(fu.messageFor({ ...base, lang: 'en' }, 'connected_no_trade', 1), /tried trading on your Exness account/);
});
