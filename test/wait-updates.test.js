'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const waitUpdates = require('../src/wait-updates');
const humanSilence = require('../src/human-silence');
const reminderSchedule = require('../src/reminder-schedule');

const ZONE = 'Asia/Jakarta';
const WINDOWS = reminderSchedule.defaultWindows(); // 09–18 Senin–Sabtu
// 2026-12-07 adalah hari Senin. WIB = UTC+7.
const wib = (day, hh, mm) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+07:00`);
const due = (createdMs, nowMs, sentCount = 0, minutes = [5, 60]) => waitUpdates.isDue({ createdMs, sentCount, minutes, nowMs, zone: ZONE, windows: WINDOWS });

test('isDue: menit jam kerja sejak dibuat', () => {
  assert.equal(due(wib(7, 10, 0), wib(7, 10, 4)), false);
  assert.equal(due(wib(7, 10, 0), wib(7, 10, 5)), true);
  assert.equal(due(wib(7, 10, 0), wib(7, 10, 59), 1), false);
  assert.equal(due(wib(7, 10, 0), wib(7, 11, 0), 1), true);
  assert.equal(due(wib(7, 10, 0), wib(7, 15, 0), 2), false, 'kabar ke-3 tidak ada pada [5,60]');
  assert.equal(due(wib(7, 10, 0), wib(7, 15, 0), 0, null), false);
});

test('isDue: tidak di luar jam kerja; dihitung lintas hari', () => {
  assert.equal(due(wib(7, 17, 58), wib(7, 19, 0)), false);
  assert.equal(due(wib(7, 17, 58), wib(8, 9, 3)), true, '2 menit kerja Senin + 3 menit Selasa');
  assert.equal(due(wib(7, 20, 0), wib(8, 9, 4)), false);
  assert.equal(due(wib(7, 20, 0), wib(8, 9, 5)), true);
});

test('nextOpening: besok atau hari buka berikutnya', () => {
  assert.deepEqual(waitUpdates.nextOpening({ nowMs: wib(7, 20, 0), zone: ZONE, windows: WINDOWS }), { dayLabel: 'Selasa', time: '09.00', tomorrow: true });
  assert.deepEqual(waitUpdates.nextOpening({ nowMs: wib(12, 19, 0), zone: ZONE, windows: WINDOWS }), { dayLabel: 'Senin', time: '09.00', tomorrow: false }, 'Sabtu malam, Minggu tutup');
  assert.deepEqual(waitUpdates.nextOpening({ nowMs: wib(7, 20, 0), zone: ZONE, windows: WINDOWS, lang: 'en' }), { dayLabel: 'Tuesday', time: '9:00', tomorrow: true });
  assert.equal(waitUpdates.nextOpening({ nowMs: wib(7, 6, 0), zone: ZONE, windows: WINDOWS }).tomorrow, false, 'pagi sebelum buka: hari ini');
});

test('offHoursHolding: template id/en persis', () => {
  const tomorrow = { dayLabel: 'Selasa', time: '09.00', tomorrow: true };
  assert.equal(waitUpdates.offHoursHolding({ opening: tomorrow, lang: 'id' }), 'Tim kami sudah di luar jam kerja, Kak. Jawabannya aku kabari besok (Selasa) mulai jam 09.00 ya.');
  assert.equal(waitUpdates.offHoursHolding({ opening: tomorrow, lang: 'id', we: true }), 'Tim kami sudah di luar jam kerja, Kak. Jawabannya kami kabari besok (Selasa) mulai jam 09.00 ya.');
  assert.equal(waitUpdates.offHoursHolding({ opening: { dayLabel: 'Senin', time: '09.00', tomorrow: false }, lang: 'id' }), 'Tim kami sudah di luar jam kerja, Kak. Jawabannya aku kabari Senin mulai jam 09.00 ya.');
  assert.equal(waitUpdates.offHoursHolding({ opening: { dayLabel: 'Tuesday', time: '9:00', tomorrow: true }, lang: 'en' }), "Our team is outside working hours now. We'll get back to you tomorrow from 9:00.");
  assert.equal(waitUpdates.offHoursHolding({ opening: { dayLabel: 'Monday', time: '9:00', tomorrow: false }, lang: 'en' }), "Our team is outside working hours now. We'll get back to you on Monday from 9:00.");
});

test('topicPhrase', () => {
  assert.match(waitUpdates.topicPhrase('harga MU 480 berapa kak?'), /MU 480/);
  assert.match(waitUpdates.topicPhrase('MU 480 harganya berapa'), /MU 480/);
  assert.equal(waitUpdates.topicPhrase('ok'), null);
  assert.equal(waitUpdates.topicPhrase(''), null);
  assert.ok(waitUpdates.topicPhrase('stok semen tiga roda 40 kg ready tidak kak untuk pengiriman besok pagi ke bekasi').length <= 60);
});

test('message: template id dan en persis', () => {
  assert.equal(waitUpdates.message({ index: 0, topic: 'MU 480', lang: 'id' }), 'Soal MU 480 lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.');
  assert.equal(waitUpdates.message({ index: 0, topic: null, lang: 'id' }), 'Pertanyaan kakak lagi aku cek sama tim ya Kak, sebentar lagi aku kabari di sini.');
  assert.equal(waitUpdates.message({ index: 1, topic: 'MU 480', lang: 'id' }), 'Mohon maaf menunggu ya Kak, kami masih berkoordinasi dengan tim soal MU 480. Begitu ada kepastian langsung kami kabari.');
  assert.equal(waitUpdates.message({ index: 1, topic: null, lang: 'id' }), 'Mohon maaf menunggu ya Kak, kami masih berkoordinasi dengan tim untuk pertanyaan kakak. Begitu ada kepastian langsung kami kabari.');
  assert.equal(waitUpdates.message({ index: 2, lang: 'id' }), 'Terima kasih sudah menunggu, Kak. Tim kami masih menindaklanjuti dan akan segera mengabari di sini.');
  assert.equal(waitUpdates.message({ index: 0, topic: 'MU 480', lang: 'en' }), "We're still checking MU 480 with our team, we'll update you here shortly.");
  assert.equal(waitUpdates.message({ index: 0, lang: 'en' }), "We're still checking your question with our team, we'll update you here shortly.");
  assert.equal(waitUpdates.message({ index: 1, topic: 'MU 480', lang: 'en' }), "Sorry for the wait. We're still coordinating with our team on MU 480 and will update you as soon as it's confirmed.");
  assert.equal(waitUpdates.message({ index: 3, lang: 'en' }), 'Thanks for waiting. Our team is still on it and will get back to you here.');
});

test('validateMinutes', () => {
  assert.equal(waitUpdates.validateMinutes([5, 60]), null);
  assert.match(waitUpdates.validateMinutes([60, 5]), /harus naik/);
  assert.match(waitUpdates.validateMinutes([5, 10, 15, 20]), /1 sampai 3/);
  assert.ok(waitUpdates.validateMinutes([4]));
  assert.ok(waitUpdates.validateMinutes([500]));
  assert.equal(humanSilence.validateMinutes(null), null);
  assert.equal(humanSilence.validateMinutes(30), null);
  assert.ok(humanSilence.validateMinutes(5));
});

test('human-silence: template id/en persis', () => {
  assert.equal(humanSilence.message('id'), 'Mohon maaf menunggu ya Kak, pesan kakak sudah kami terima dan tim kami akan segera membalas di sini.');
  assert.equal(humanSilence.message('en'), "Sorry for the wait. We've received your message and our team will reply here shortly.");
});
