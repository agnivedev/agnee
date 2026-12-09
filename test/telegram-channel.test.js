'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChannel, CHANNEL_RULES } = require('../src/telegram-channel.js');

const BOT = {
  companyId: 'co-A', botId: 777, botUsername: 'fera_bot', token: 'T', enabled: true, dmEnabled: true, groupEnabled: true,
  vipChannelId: '-1001', vipInviteTtlHours: 24, postChannelId: '-1002', postHours: [9, 19], postTimezone: 'Asia/Jakarta',
  mixTips: 60, mixEbook: 25, mixAffiliate: 15, lastPostSlot: null, greeting: null,
};

/** Store memori dengan semantik yang sama dengan store Postgres. */
function memoryStore({ bots = [BOT] } = {}) {
  const buyers = new Map(); const queue = []; const bs = bots.map((b) => ({ ...b }));
  const key = (c, e) => `${c}|${e}`;
  return {
    buyers, queue, bots: bs,
    addBuyer(c, email) { buyers.set(key(c, email), { email, claimedBy: null, inviteCount: 0 }); },
    async claimBuyer(c, email, uid) {
      const b = buyers.get(key(c, email));
      if (!b) return { status: 'not_found' };
      if (b.claimedBy && b.claimedBy !== String(uid)) return { status: 'taken' };
      if (b.inviteCount >= 3) return { status: 'limit' };
      const first = !b.claimedBy; b.claimedBy = String(uid); b.inviteCount += 1;
      return { status: first ? 'claimed' : 'again' };
    },
    async releaseClaim(c, email, uid, { wasFirst }) { const b = buyers.get(key(c, email)); b.inviteCount -= 1; if (wasFirst) b.claimedBy = null; },
    async listPostingBots() { return bs.filter((b) => b.enabled); },
    async stockByKind(c) { const o = {}; for (const i of queue) if (i.companyId === c && i.status === 'queued') o[i.kind] = (o[i.kind] || 0) + 1; return o; },
    async recentPostedKinds(c, n) { return queue.filter((i) => i.companyId === c && i.status === 'posted').slice(-n).map((i) => i.kind); },
    async claimPostSlot(c, slot) { const b = bs.find((x) => x.companyId === c); if (b.lastPostSlot === slot) return false; b.lastPostSlot = slot; return true; },
    async takeNext(c, kind) { const i = queue.find((x) => x.companyId === c && x.kind === kind && x.status === 'queued'); if (!i) return null; i.status = 'posting'; i.attempts = (i.attempts || 0) + 1; return i; },
    async markPosted(c, id) { queue.find((x) => x.id === id).status = 'posted'; },
    async markFailed(c, id, msg, attempts) { const i = queue.find((x) => x.id === id); i.status = attempts >= 3 ? 'failed' : 'queued'; },
    async setStatus() {},
    chats: new Map(),
    async rememberChat(c, b, chat) { this.chats.set(String(chat.id), { ...chat }); },
    async forgetChat(c, b, id) { this.chats.delete(String(id)); },
  };
}

function setup({ store = memoryStore(), reply = 'Halo, aku asisten AI.', linkFails = false } = {}) {
  const sent = []; const escalations = []; const inbound = new Set(); const outbound = []; const aiCalls = [];
  const clientFor = () => ({
    async sendMessage(m) { sent.push({ kind: 'message', ...m }); return { message_id: sent.length + 100 }; },
    async sendPhoto(m) { sent.push({ kind: 'photo', ...m }); return { message_id: sent.length + 100 }; },
    async sendChatAction() {},
    async createInviteLink(m) { if (linkFails) throw new Error('chat not found'); sent.push({ kind: 'invite', ...m }); return { invite_link: 'https://t.me/+ONCE' }; },
  });
  const channel = createChannel({
    store, clientFor,
    generateAutoReply: async (message, companyId, meta) => { aiCalls.push({ message, companyId, meta }); return reply; },
    recordInbound: async (row) => { if (inbound.has(row.waMessageId)) return false; inbound.add(row.waMessageId); return true; },
    recordOutbound: async (row) => { outbound.push(row); },
    escalate: async (e) => { escalations.push(e); },
    log: { warn() {} },
  });
  return { channel, store, sent, escalations, aiCalls, outbound };
}

let uid = 1000;
const dm = (text, from = { id: 42, first_name: 'Budi' }) => ({ update_id: ++uid, message: { message_id: uid, date: 1, text, chat: { id: from.id, type: 'private' }, from } });
const grp = (text, extra = {}) => ({ update_id: ++uid, message: { message_id: uid, date: 1, text, chat: { id: -500, type: 'supergroup' }, from: { id: 9, first_name: 'Sari' }, ...extra } });

test('DM dibalas lewat generateAutoReply dengan chatId bernamespace, company dari bot, dan aturan kanal', async () => {
  const { channel, sent, aiCalls, outbound } = setup();
  assert.equal(await channel.handleUpdate(BOT, dm('Ebook ini isinya apa?')), 'handled');
  assert.equal(aiCalls.length, 1);
  assert.equal(aiCalls[0].companyId, 'co-A');
  assert.equal(aiCalls[0].message.from, 'tg:42');
  assert.equal(aiCalls[0].meta.provider, 'telegram');
  assert.equal(aiCalls[0].meta.channelRules, CHANNEL_RULES);
  assert.match(CHANNEL_RULES, /asisten AI/);
  assert.deepEqual(sent.map((m) => m.text), ['Halo, aku asisten AI.']);
  assert.equal(outbound[0].chatId, 'tg:42');
});

test('bot dijadikan admin channel -> channel dicatat dengan izinnya; dikeluarkan -> dihapus', async () => {
  const store = memoryStore();
  const { channel, aiCalls } = setup({ store });
  const change = (status, rights = {}) => ({ update_id: ++uid, my_chat_member: {
    chat: { id: -1009, type: 'channel', title: 'VIP Tahan Lama' },
    new_chat_member: { status, user: { id: 777, is_bot: true }, ...rights } } });
  // Bot nonaktif tetap mencatat: supervisor biasanya menyiapkan channel sebelum menyalakan bot.
  assert.equal(await channel.handleUpdate({ ...BOT, enabled: false }, change('administrator', { can_post_messages: true, can_invite_users: false })), 'membership');
  assert.deepEqual(store.chats.get('-1009'), { id: -1009, type: 'channel', title: 'VIP Tahan Lama', username: null, canPost: true, canInvite: false });
  await channel.handleUpdate(BOT, change('administrator', { can_post_messages: true, can_invite_users: true }));
  assert.equal(store.chats.get('-1009').canInvite, true, 'izin diperbarui');
  await channel.handleUpdate(BOT, change('left'));
  assert.equal(store.chats.has('-1009'), false);
  const priv = { update_id: ++uid, my_chat_member: { chat: { id: 42, type: 'private' }, new_chat_member: { status: 'kicked' } } };
  assert.equal(await channel.handleUpdate(BOT, priv), 'ignored', 'blokir di DM bukan channel');
  assert.equal(aiCalls.length, 0);
});

test('/start memperkenalkan asisten AI tanpa memanggil model', async () => {
  const { channel, sent, aiCalls } = setup();
  await channel.handleUpdate(BOT, dm('/start'));
  assert.equal(aiCalls.length, 0);
  assert.match(sent[0].text, /asisten AI/);
  const custom = setup();
  await custom.channel.handleUpdate({ ...BOT, greeting: 'Hai, aku asisten AI Fera.' }, dm('/start'));
  assert.equal(custom.sent[0].text, 'Hai, aku asisten AI Fera.');
});

test('grup: hanya dibalas bila bot disebut atau pesannya dibalas', async () => {
  const { channel, sent, aiCalls } = setup();
  assert.equal(await channel.handleUpdate(BOT, grp('obrolan biasa antar anggota')), 'ignored');
  assert.equal(aiCalls.length, 0);
  const mention = grp('@fera_bot ebooknya berapa?', { entities: [{ type: 'mention', offset: 0, length: 9 }] });
  assert.equal(await channel.handleUpdate(BOT, mention), 'handled');
  assert.equal(aiCalls[0].message.body, 'ebooknya berapa?', 'sebutan bot dibuang dari teks');
  assert.equal(sent[0].replyTo, mention.message.message_id, 'dibalas sebagai reply di grup');
  const reply = grp('lanjut dong', { reply_to_message: { from: { id: 777, is_bot: true } } });
  assert.equal(await channel.handleUpdate(BOT, reply), 'handled');
  // Sebutan bot lain tidak dihitung.
  const other = grp('@bot_lain halo', { entities: [{ type: 'mention', offset: 0, length: 9 }] });
  assert.equal(await channel.handleUpdate(BOT, other), 'ignored');
  // Membalas pesan orang (bukan bot) tidak memicu.
  assert.equal(await channel.handleUpdate(BOT, grp('setuju', { reply_to_message: { from: { id: 5 } } })), 'ignored');
});

test('grup tidak pernah memproses email pembelian (tidak membocorkan link ke ruang publik)', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent } = setup({ store });
  const msg = grp('@fera_bot email saya budi@contoh.com', { entities: [{ type: 'mention', offset: 0, length: 9 }] });
  await channel.handleUpdate(BOT, msg);
  assert.ok(!sent.some((m) => m.kind === 'invite'));
  assert.equal(store.buyers.get('co-A|budi@contoh.com').claimedBy, null);
});

test('update ganda, pesan bot, pesan non-teks, dan bot nonaktif diabaikan', async () => {
  const { channel, aiCalls } = setup();
  const u = dm('halo');
  assert.equal(await channel.handleUpdate(BOT, u), 'handled');
  assert.equal(await channel.handleUpdate(BOT, u), 'duplicate');
  assert.equal(await channel.handleUpdate(BOT, dm('halo', { id: 5, is_bot: true })), 'ignored');
  assert.equal(await channel.handleUpdate(BOT, { update_id: 1, message: { message_id: 1, chat: { id: 1, type: 'private' }, from: { id: 1 }, photo: [] } }), 'ignored');
  assert.equal(await channel.handleUpdate({ ...BOT, enabled: false }, dm('halo lagi')), 'ignored');
  assert.equal(await channel.handleUpdate({ ...BOT, dmEnabled: false }, dm('halo dm mati')), 'ignored');
  assert.equal(aiCalls.length, 1);
});

test('AI diam (mati, kuota, dipegang manusia) -> tidak ada balasan, bukan galat', async () => {
  const { channel, sent } = setup({ reply: null });
  assert.equal(await channel.handleUpdate(BOT, dm('halo')), 'handled');
  assert.equal(sent.length, 0);
});

test('klaim: bayar -> kirim email -> link sekali pakai 24 jam dari channel VIP company itu', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent, aiCalls } = setup({ store });
  await channel.handleUpdate(BOT, dm('email saya Budi@Contoh.com ya'));
  const invite = sent.find((m) => m.kind === 'invite');
  assert.deepEqual([invite.chatId, invite.ttlHours], ['-1001', 24]);
  assert.match(sent.at(-1).text, /https:\/\/t\.me\/\+ONCE/);
  assert.equal(aiCalls.length, 0, 'klaim tidak melewati model');
  assert.equal(store.buyers.get('co-A|budi@contoh.com').claimedBy, '42');
});

test('klaim: satu email hanya untuk satu akun Telegram; akun lain ditolak dan staf diberi tahu', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent, escalations } = setup({ store });
  await channel.handleUpdate(BOT, dm('budi@contoh.com'));
  sent.length = 0;
  await channel.handleUpdate(BOT, dm('budi@contoh.com', { id: 99, first_name: 'Orang Lain' }));
  assert.ok(!sent.some((m) => m.kind === 'invite'));
  assert.match(sent[0].text, /akun Telegram lain/);
  assert.equal(escalations.length, 1);
  assert.equal(escalations[0].companyId, 'co-A');
  assert.equal(store.buyers.get('co-A|budi@contoh.com').claimedBy, '42');
});

test('klaim: pemilik email boleh minta link lagi, dibatasi tiga kali lalu eskalasi', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent, escalations } = setup({ store });
  for (let i = 0; i < 3; i += 1) await channel.handleUpdate(BOT, dm('budi@contoh.com'));
  assert.equal(sent.filter((m) => m.kind === 'invite').length, 3);
  await channel.handleUpdate(BOT, dm('budi@contoh.com'));
  assert.equal(sent.filter((m) => m.kind === 'invite').length, 3);
  assert.equal(escalations.length, 1);
});

test('klaim: email belum terbayar tidak diberi link dan tidak membocorkan apa pun', async () => {
  const { channel, sent, escalations } = setup();
  await channel.handleUpdate(BOT, dm('belum@bayar.com'));
  assert.ok(!sent.some((m) => m.kind === 'invite'));
  assert.match(sent[0].text, /belum ketemu/);
  assert.equal(escalations.length, 0);
});

test('klaim: link gagal dibuat -> jatah dikembalikan, pembeli diberi kabar, staf dieskalasi', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent, escalations } = setup({ store, linkFails: true });
  await channel.handleUpdate(BOT, dm('budi@contoh.com'));
  assert.match(sent[0].text, /link masuknya belum bisa dibuat/);
  assert.equal(escalations.length, 1);
  const b = store.buyers.get('co-A|budi@contoh.com');
  assert.deepEqual([b.claimedBy, b.inviteCount], [null, 0]);
});

test('klaim: channel VIP belum diatur -> eskalasi, bukan link kosong', async () => {
  const store = memoryStore(); store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent, escalations } = setup({ store });
  await channel.handleUpdate({ ...BOT, vipChannelId: null }, dm('budi@contoh.com'));
  assert.ok(!sent.some((m) => m.kind === 'invite'));
  assert.equal(escalations.length, 1);
});

test('klaim: percobaan beruntun dibatasi per akun (cegah menebak email)', async () => {
  const { channel, escalations } = setup();
  for (let i = 0; i < 9; i += 1) await channel.handleUpdate(BOT, dm(`tebak${i}@contoh.com`));
  assert.equal(escalations.length, 1);
  assert.match(escalations[0].reason, /Terlalu banyak/);
});

test('isolasi company: bot company B tidak bisa mengklaim pembeli company A', async () => {
  const store = memoryStore({ bots: [BOT, { ...BOT, companyId: 'co-B', botId: 888, vipChannelId: '-2001' }] });
  store.addBuyer('co-A', 'budi@contoh.com');
  const { channel, sent } = setup({ store });
  await channel.handleUpdate({ ...BOT, companyId: 'co-B', botId: 888, vipChannelId: '-2001' }, dm('budi@contoh.com'));
  assert.ok(!sent.some((m) => m.kind === 'invite'));
  assert.match(sent[0].text, /belum ketemu/);
  assert.equal(store.buyers.get('co-A|budi@contoh.com').claimedBy, null);
});

test('eskalasi: refund / gagal bayar / akses gagal -> balasan tetap tanpa janji + staf diberi tahu, model tidak dipanggil', async () => {
  for (const text of ['Saya mau refund', 'pembayaran gagal bayar terus', 'tidak bisa akses channelnya', 'link expired']) {
    const { channel, sent, escalations, aiCalls } = setup();
    await channel.handleUpdate(BOT, dm(text));
    assert.equal(aiCalls.length, 0, text);
    assert.equal(escalations.length, 1, text);
    assert.equal(escalations[0].companyId, 'co-A');
    assert.equal(escalations[0].chatId, 'tg:42');
    assert.doesNotMatch(sent[0].text, /pasti|dijamin|uang kembali/i);
  }
});

function queueItem(id, kind) { return { id, companyId: 'co-A', kind, body: `isi ${id}`, linkUrl: kind === 'tips' ? null : 'https://x.co/' + id, status: 'queued', attempts: 0 }; }
const at = (iso) => ({ at: new Date(iso) });

test('posting: jam tiba -> satu item, label affiliate, tidak diulang di slot yang sama maupun item yang sama', async () => {
  const store = memoryStore();
  store.queue.push(queueItem('a1', 'affiliate'));
  const { channel, sent } = setup({ store });
  const nine = '2026-12-09T02:10:00Z'; // 09.10 WIB
  const r1 = await channel.postingTick(at(nine));
  assert.equal(r1[0].status, 'posted');
  assert.equal(sent[0].chatId, '-1002');
  assert.match(sent[0].text, /link affiliate/i);
  assert.deepEqual(await channel.postingTick(at('2026-12-09T02:40:00Z')), [], 'jam yang sama tidak memposting dua kali');
  store.queue.length = 0;
  assert.equal(store.bots[0].lastPostSlot, '2026-12-09T09');
  // Slot 19.00 berikutnya dengan antrean kosong: tidak ada yang diulang.
  const r2 = await channel.postingTick(at('2026-12-09T12:05:00Z'));
  assert.equal(r2[0].status, 'empty');
  assert.equal(sent.length, 1);
});

test('posting: di luar jam posting tidak ada yang keluar', async () => {
  const store = memoryStore(); store.queue.push(queueItem('t1', 'tips'));
  const { channel, sent } = setup({ store });
  assert.deepEqual(await channel.postingTick(at('2026-12-09T05:00:00Z')), []); // 12.00 WIB
  assert.equal(sent.length, 0);
  assert.equal(store.queue[0].status, 'queued');
});

test('posting: 20 slot mengikuti bauran 60/25/15 dan tiap item hanya keluar sekali', async () => {
  const store = memoryStore();
  for (let i = 0; i < 30; i += 1) store.queue.push(queueItem(`t${i}`, 'tips'));
  for (let i = 0; i < 10; i += 1) store.queue.push(queueItem(`e${i}`, 'ebook'));
  for (let i = 0; i < 10; i += 1) store.queue.push(queueItem(`a${i}`, 'affiliate'));
  const { channel, sent } = setup({ store });
  store.bots[0].postHours = Array.from({ length: 24 }, (_, h) => h);
  for (let n = 0; n < 20; n += 1) await channel.postingTick({ at: new Date(Date.UTC(2026, 11, 1 + Math.floor(n / 24), n % 24, 5)) });
  const posted = store.queue.filter((i) => i.status === 'posted');
  assert.equal(posted.length, 20);
  assert.equal(new Set(posted.map((i) => i.id)).size, 20);
  const count = (k) => posted.filter((i) => i.kind === k).length;
  assert.deepEqual([count('tips'), count('ebook'), count('affiliate')], [12, 5, 3]);
  assert.equal(sent.length, 20);
});

test('posting gagal kirim: item kembali ke antrean, tiga kali gagal -> failed, tidak memblokir item lain', async () => {
  const store = memoryStore(); store.queue.push(queueItem('t1', 'tips'));
  const sentFail = createChannel({
    store, clientFor: () => ({ sendMessage: async () => { throw new Error('forbidden'); } }),
    generateAutoReply: async () => null, recordInbound: async () => true, recordOutbound: async () => {}, escalate: async () => {}, log: { warn() {} },
  });
  store.bots[0].postHours = Array.from({ length: 24 }, (_, h) => h);
  const r = await sentFail.postingTick({ at: new Date('2026-12-09T02:10:00Z') });
  assert.equal(r[0].status, 'failed');
  assert.equal(store.queue[0].status, 'queued');
  await sentFail.postingTick({ at: new Date('2026-12-09T03:10:00Z') });
  await sentFail.postingTick({ at: new Date('2026-12-09T04:10:00Z') });
  assert.equal(store.queue[0].status, 'failed');
});
