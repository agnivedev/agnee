'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/member-wa-funnel.js');

/* Jalur broker_check diputuskan di kode (11 Des 2026): ekstraksi data, rencana, keputusan ib_status, larangan "kami cek". */

test('extractCheckData: email dan nomor akun terbaca; nomor HP panjang dan teks biasa tidak dianggap akun', () => {
  assert.deepEqual(f.extractCheckData('email saya hanny+tes7@gmail.com, nomor akun 12345678'), { email: true, account: '12345678' });
  assert.deepEqual(f.extractCheckData('hanny@mail.co'), { email: true, account: null });
  assert.deepEqual(f.extractCheckData('akun 5551234 ya'), { email: false, account: '5551234' });
  assert.deepEqual(f.extractCheckData('wa saya 6282123422800 atau 081234567890'), { email: false, account: null });
  assert.deepEqual(f.extractCheckData('halo, saya tidak tahu'), { email: false, account: null });
  // angka di dalam email bukan nomor akun
  assert.deepEqual(f.extractCheckData('a12345678@gmail.com'), { email: true, account: null });
});

test('brokerCheckPlan: data apa pun (lengkap atau sebagian) -> check tanpa meminta yang kurang; kosong -> none (15 Des 2026)', () => {
  assert.equal(f.brokerCheckPlan({ answers: {}, text: 'x@y.co 12345678' }).action, 'check');
  const e = f.brokerCheckPlan({ answers: {}, text: 'x@y.co' });
  assert.equal(e.action, 'check', 'email saja cukup: nomor akun boleh menyusul');
  assert.equal(e.answers.cek_email, 'ada');
  assert.equal(e.answers.cek_minta, undefined, 'tidak ada permintaan data tambahan');
  const n = f.brokerCheckPlan({ answers: {}, text: 'akun 12345678' });
  assert.equal(n.action, 'check');
  assert.equal(n.accountDigits, '12345678');
  assert.equal(f.brokerCheckPlan({ answers: {}, text: 'gak tau' }).action, 'none');
});

test('decideIbStatus: Connected broker itu = bull_babe; tak Connected / tak ditemukan = belum; gagal/tanpa data = tidak_bisa_dicek', () => {
  const ok = (accts) => ({ status: 'ok', akun_broker: accts });
  const C = (broker, akun = '•••5678') => ({ broker, status: 'Connected (sudah terhubung)', akun });
  assert.equal(f.decideIbStatus(ok([C('Vantage')]), { brokerKey: 'vantage' }), 'bull_babe');
  assert.equal(f.decideIbStatus(ok([C('VT Markets')]), { brokerKey: 'vtmarkets' }), 'bull_babe');
  assert.equal(f.decideIbStatus(ok([C('Valetax')]), { brokerKey: 'vantage' }), 'belum', 'broker lain tidak dihitung');
  assert.equal(f.decideIbStatus(ok([{ broker: 'Vantage', status: 'Processing (sedang dicek)', akun: '' }]), { brokerKey: 'vantage' }), 'belum');
  assert.equal(f.decideIbStatus(ok([]), { brokerKey: 'vantage' }), 'belum');
  assert.equal(f.decideIbStatus({ status: 'tidak_ditemukan' }, { brokerKey: 'vantage' }), 'belum');
  assert.equal(f.decideIbStatus(ok([C('Vantage')]), { brokerKey: 'vantage', accountDigits: '12345678' }), 'bull_babe', '4 digit akhir cocok');
  assert.equal(f.decideIbStatus(ok([C('Vantage')]), { brokerKey: 'vantage', accountDigits: '99990000' }), 'belum', 'nomor lain bukan akun Connected itu');
  for (const bad of [null, undefined, { status: 'gagal' }, { status: 'tidak_pasti' }]) assert.equal(f.decideIbStatus(bad, { brokerKey: 'vantage' }), 'tidak_bisa_dicek');
  assert.equal(f.decideIbStatus(ok([C('Vantage')]), { brokerKey: null }), 'tidak_bisa_dicek');
});

const base = (extra = {}) => ({ lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', isFirstMessage: false, answers: { jalur: 'unknown_ib' }, ...extra });

test('langkah broker_check: arahkan ke wizard Hubungkan broker, tanpa meminta email/nomor akun lewat chat; ID dan EN', () => {
  for (const answers of [{ jalur: 'unknown_ib' }, { jalur: 'unknown_ib', cek_email: 'ada', cek_minta: 'akun' }]) {
    const step = f.nextStep(base({ answers }));
    assert.equal(step.key, 'broker_check');
    assert.match(step.message, /app\.bullbabecapital\.com\/#connect/);
    assert.match(step.message, /nomor akun trading boleh menyusul/);
    assert.doesNotMatch(step.message, /boleh kirim email|kirim email login|nomor akun tradingnya\?/i);
    assert.ok(step.guidance.some((g) => /JANGAN meminta email login atau nomor akun dikirim ke chat/.test(g)));
  }
  const en = f.nextStep(base({ lang: 'en' }));
  assert.match(en.message, /Connect broker wizard/);
  assert.doesNotMatch(en.message, /could you send/i);
});

test('larangan: tidak ada langkah akun-broker yang menyuruh model menjawab "kami cek yah" tanpa tindak lanjut', () => {
  const states = [];
  for (const lang of ['id', 'en']) {
    for (const jalur of ['other_ib', 'unknown_ib']) {
      for (const ib of [undefined, 'bull_babe', 'belum', 'tidak_bisa_dicek']) {
        states.push(base({ lang, answers: { jalur, ...(ib ? { ib_status: ib } : {}) } }));
      }
    }
  }
  states.push(base({ answers: { jalur: 'unknown_ib', ib_status: 'belum', sudah_pindah_ib: 'sudah' } }));
  for (const s of states) {
    const step = f.nextStep(s);
    const all = [step.message || '', ...(step.guidance || [])].join('\n');
    // Larangan boleh disebut dalam arahan ("jangan menjanjikan ..."), tetapi tak boleh jadi kalimat yang diperintahkan.
    assert.doesNotMatch(all, /jawab "Siap kak, kami cek yah"/i, JSON.stringify(s.answers));
    assert.doesNotMatch(step.message || '', /kami cek|we will check|we'll check/i, JSON.stringify(s.answers));
  }
  const section = f.contextSection(base({ answers: { jalur: 'unknown_ib', ib_status: 'bull_babe' } }));
  assert.doesNotMatch(section, /jawab "Siap kak, kami cek yah"/);
});
