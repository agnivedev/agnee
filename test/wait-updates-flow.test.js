'use strict';

/**
 * Kabar tunggu (P2 / F1) dari ujung ke ujung: kalimat tunggu "besok jam X" di luar jam kerja, penyapu kabar
 * tunggu ke customer, dan penyapu kabar staf diam. Jam sistem dipalsukan supaya jam kerja bisa ditentukan.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, CHAT } = require('./support/behavior-harness');
const waitUpdates = require('../src/wait-updates');
const humanSilence = require('../src/human-silence');

const MONDAY_20_WIB = Date.parse('2026-12-07T20:00:00+07:00');
const MONDAY_10_WIB = Date.parse('2026-12-07T10:00:00+07:00');
const INVENTED = async () => 'MU 480 Rp 300.000 per sak ya kak.';
const INVENTED_EN = async () => 'The MU 480 is Rp 300.000 per bag.';

const at = (t, now) => t.mock.timers.enable({ apis: ['Date'], now });

test('luar jam kerja + saklar nyala: customer diberi "besok (Selasa) mulai jam 09.00"', async (t) => {
  at(t, MONDAY_20_WIB);
  const { chat, state } = await harness(t, { behavior: { waitUpdates: [5, 60] }, script: INVENTED });
  const reply = await chat('harga MU 480 berapa?');
  assert.match(reply, /besok \(Selasa\) mulai jam 09\.00/);
  assert.doesNotMatch(reply, /Segera kami get back/);
  assert.equal(state.questions.length, 1, 'Management tetap ditanya');
});

test('luar jam kerja tetapi saklar mati: kalimat tunggu lama', async (t) => {
  at(t, MONDAY_20_WIB);
  const { chat } = await harness(t, { behavior: { waitUpdates: null }, script: INVENTED });
  const reply = await chat('harga MU 480 berapa?');
  assert.match(reply, /Segera kami get back/);
  assert.doesNotMatch(reply, /besok/);
});

test('jam kerja + saklar nyala: kalimat tunggu biasa', async (t) => {
  at(t, MONDAY_10_WIB);
  const { chat } = await harness(t, { behavior: { waitUpdates: [5, 60] }, script: INVENTED });
  const reply = await chat('harga MU 480 berapa?');
  assert.match(reply, /Segera kami get back/);
});

test('customer berbahasa Inggris di luar jam kerja: template en', async (t) => {
  at(t, MONDAY_20_WIB);
  const { chat } = await harness(t, { behavior: { waitUpdates: [5, 60] }, script: INVENTED_EN });
  const reply = await chat('how much is the MU 480 price please');
  assert.match(reply, /Our team is outside working hours now\. We'll get back to you tomorrow from 9:00\./);
});

test('identitas chatbot memakai "kami" pada kalimat jam kerja', async (t) => {
  at(t, MONDAY_20_WIB);
  const { chat } = await harness(t, { behavior: { waitUpdates: [5, 60] }, aiIdentity: 'chatbot', script: INVENTED });
  assert.match(await chat('harga MU 480 berapa?'), /Jawabannya kami kabari besok \(Selasa\)/);
});

const row = (over = {}) => ({
  id: 'aaaaaa00-0000-4000-8000-000000000001', companyId: 'co-1', chatId: CHAT, customerText: 'harga MU 480 berapa kak?',
  createdAt: new Date('2026-12-07T03:00:00Z'), index: 0, last: false, ...over,
});

test('penyapu kabar tunggu: template id ke customer, dicatat sebagai balasan AI + jejak', async (t) => {
  const { server, state } = await harness(t, { captureSend: true, waitRows: [row()] });
  await server.sweepCustomerWaitUpdatesForTest();
  assert.equal(state.outbound.length, 1);
  assert.equal(state.outbound[0].author, 'ai');
  assert.equal(state.outbound[0].body, waitUpdates.message({ index: 0, topic: waitUpdates.topicPhrase('harga MU 480 berapa kak?'), lang: 'id' }));
  assert.equal(state.behaviorEvents[0].kind, 'wait_update');
  assert.equal(state.behaviorEvents[0].detail.index, 0);
});

test('penyapu kabar tunggu: customer Inggris mendapat template en', async (t) => {
  const { server, state } = await harness(t, { captureSend: true, waitRows: [row({ customerText: 'how much is the MU 480 price please' })] });
  await server.sweepCustomerWaitUpdatesForTest();
  assert.match(state.outbound[0].body, /We're still checking/);
});

test('penyapu kabar tunggu: chat dipegang manusia atau sudah dibalas staf: tidak dikirim', async (t) => {
  const human = await harness(t, { captureSend: true, waitRows: [row()], routingMode: 'human' });
  await human.server.sweepCustomerWaitUpdatesForTest();
  assert.equal(human.state.outbound.length, 0);
  const replied = await harness(t, { captureSend: true, waitRows: [row()], lastHumanAt: new Date('2026-12-07T03:30:00Z') });
  await replied.server.sweepCustomerWaitUpdatesForTest();
  assert.equal(replied.state.outbound.length, 0);
});

test('penyapu kabar tunggu: kabar terakhir juga melonceng supervisor', async (t) => {
  const notified = [];
  const { server, state } = await harness(t, { captureSend: true, waitRows: [row({ index: 1, last: true })], extra: { async notifyCredit(_c, body) { notified.push(body); return []; } } });
  await server.sweepCustomerWaitUpdatesForTest();
  assert.match(state.outbound[0].body, /Mohon maaf menunggu/);
  assert.equal(notified.length, 1);
  assert.match(notified[0], /masih menunggu jawaban tim/);
});

test('penyapu kabar staf diam: template ke customer, lonceng ke assignee dan supervisor', async (t) => {
  const silent = { companyId: 'co-1', chatId: CHAT, assigneeUserId: '22222222-2222-4222-8222-222222222222', lastInboundAt: new Date(), body: 'halo kak, ada yang bisa bantu?', timezone: 'Asia/Jakarta' };
  const { server, state } = await harness(t, { captureSend: true, silentRows: [silent] });
  await server.sweepHumanSilenceForTest();
  assert.equal(state.outbound[0].body, humanSilence.message('id'));
  assert.equal(state.outbound[0].author, 'ai');
  assert.equal(state.behaviorEvents[0].kind, 'human_silence');
  assert.equal(state.bell.length, 2);
  assert.equal(state.bell[0].userId, silent.assigneeUserId);
  assert.equal(state.bell[1].userId, undefined, 'supervisor: tanpa userId');
});

test('penyapu kabar staf diam: customer Inggris mendapat template en', async (t) => {
  const silent = { companyId: 'co-1', chatId: CHAT, assigneeUserId: null, lastInboundAt: new Date(), body: 'hello, is anyone there please', timezone: 'Asia/Jakarta' };
  const { server, state } = await harness(t, { captureSend: true, silentRows: [silent] });
  await server.sweepHumanSilenceForTest();
  assert.equal(state.outbound[0].body, humanSilence.message('en'));
});
