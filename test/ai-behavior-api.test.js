'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');

const call = (server, cookie, method, url, payload) => server.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

test('GET /v1/ai-behavior/settings: semua mati bawaan, anggota biasa boleh membaca', async (t) => {
  const { server, loginAs, agent } = await harness(t);
  const res = await call(server, await loginAs(agent), 'GET', '/v1/ai-behavior/settings');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { searchFirst: false, webGeneral: false, promiseGuard: false, waitUpdates: null, humanSilenceMinutes: null, webAvailable: false });
});

test('webAvailable mengikuti SERPER_API_KEY', async (t) => {
  const { server, login } = await harness(t, { serperKey: 'k-test' });
  assert.equal((await call(server, login, 'GET', '/v1/ai-behavior/settings')).json().webAvailable, true);
});

test('PUT: supervisor menyimpan, audit tercatat, kunci lain tetap', async (t) => {
  const { server, login, state } = await harness(t);
  const res = await call(server, login, 'PUT', '/v1/ai-behavior/settings', { waitUpdates: [5, 60] });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().waitUpdates, [5, 60]);
  assert.equal(res.json().searchFirst, false);
  const audit = state.audit.find((a) => a.action === 'ai_behavior.changed');
  assert.ok(audit, 'audit ai_behavior.changed');
  assert.deepEqual(audit.metadata.changed, ['waitUpdates']);
  const both = await call(server, login, 'PUT', '/v1/ai-behavior/settings', { searchFirst: true, humanSilenceMinutes: 30 });
  assert.deepEqual([both.json().searchFirst, both.json().humanSilenceMinutes, both.json().waitUpdates], [true, 30, [5, 60]]);
  const off = await call(server, login, 'PUT', '/v1/ai-behavior/settings', { waitUpdates: null, humanSilenceMinutes: null });
  assert.deepEqual([off.json().waitUpdates, off.json().humanSilenceMinutes], [null, null]);
});

test('PUT: validasi menit kabar tunggu dan staf diam', async (t) => {
  const { server, login } = await harness(t);
  const bad = async (payload) => (await call(server, login, 'PUT', '/v1/ai-behavior/settings', payload)).statusCode;
  assert.equal(await bad({ waitUpdates: [60, 5] }), 400);
  assert.equal(await bad({ waitUpdates: [5, 10, 15, 20] }), 400);
  assert.equal(await bad({ waitUpdates: [4] }), 400);
  assert.equal(await bad({ waitUpdates: [500] }), 400);
  assert.equal(await bad({ humanSilenceMinutes: 5 }), 400);
  assert.equal(await bad({ humanSilenceMinutes: 600 }), 400);
  assert.equal(await bad({ foo: 1 }), 400);
  const res = await call(server, login, 'PUT', '/v1/ai-behavior/settings', { waitUpdates: [60, 5] });
  assert.equal(res.json().error, 'Menit kabar tunggu harus naik, mis. 15 lalu 60.');
});

test('PUT dan stats: selain supervisor ditolak 403', async (t) => {
  const { server, loginAs, agent } = await harness(t);
  const cookie = await loginAs(agent);
  assert.equal((await call(server, cookie, 'PUT', '/v1/ai-behavior/settings', { searchFirst: true })).statusCode, 403);
  assert.equal((await call(server, cookie, 'GET', '/v1/ai-behavior/stats')).statusCode, 403);
});

test('GET stats: supervisor membaca angka 30 hari', async (t) => {
  const { server, login } = await harness(t);
  const res = await call(server, login, 'GET', '/v1/ai-behavior/stats?days=30');
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().deflect, 3);
  assert.equal((await call(server, login, 'GET', '/v1/ai-behavior/stats?days=0')).statusCode, 400);
});
