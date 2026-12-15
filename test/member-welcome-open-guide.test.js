'use strict';

/*
 * Sambutan pendaftar baru dari popup situs (UAT T2, 14 Des 2026): template WP terkirim, lalu foto buka akun broker yang
 * dipilih dengan keterangan "app = web app di browser", sekali per broker per chat, tanpa foto = tanpa kirim.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/member-wa-funnel.js');
const gimg = require('../src/member-guide-image.js');

const lead = (o = {}) => ({ broker: 'Vantage', accountStatus: 'new', language: 'id', ...o });

test('pendaftar baru + broker bertoto foto buka akun: 1-2 foto, keterangan web app di browser + login email/password Sign up', () => {
  const plan = f.welcomeOpenGuidePlan(lead());
  assert.equal(plan.key, 'vantage');
  assert.ok(plan.urls.length >= 1 && plan.urls.length <= 2);
  for (const u of plan.urls) assert.ok(gimg.safeImageUrl(u), u);
  assert.match(plan.caption, /Contoh halaman buka akun di portal Vantage/);
  assert.match(plan.caption, /web app Bull Babe di browser \(Chrome\/Safari, tidak ada yang perlu diunduh\)/);
  assert.ok(plan.caption.includes(f.APP_CONNECT));
  assert.match(plan.caption, /email dan password yang Kakak buat saat Sign up/);
  assert.doesNotMatch(plan.caption, /email atur password|cari email/i);
  const en = f.welcomeOpenGuidePlan(lead({ language: 'en' }));
  assert.match(en.caption, /Example of the account opening page in the Vantage portal/);
  assert.match(en.caption, /in your browser \(Chrome\/Safari, nothing to download\)/);
  assert.match(en.caption, /email and password you created when you signed up/);
});

test('sekali per broker per chat; broker lain tetap terkirim', () => {
  assert.deepEqual(f.welcomeOpenGuidePlan(lead(), { guide_open_sent: 'vantage' }), { skip: 'already_sent' });
  assert.equal(f.welcomeOpenGuidePlan(lead({ broker: 'PU Prime' }), { guide_open_sent: 'vantage' }).key, 'puprime');
});

test('tanpa tebakan: bukan pendaftar baru, ada step, broker tak dikenal/kosong, atau broker tanpa foto = tidak kirim', () => {
  assert.deepEqual(f.welcomeOpenGuidePlan(lead({ accountStatus: 'have' })), { skip: 'not_applicable' });
  assert.deepEqual(f.welcomeOpenGuidePlan(lead({ step: 'password' })), { skip: 'not_applicable' });
  assert.deepEqual(f.welcomeOpenGuidePlan(lead({ broker: 'Broker Asing XYZ' })), { skip: 'no_broker' });
  assert.deepEqual(f.welcomeOpenGuidePlan(lead({ broker: '' })), { skip: 'no_broker' });
  assert.deepEqual(f.welcomeOpenGuidePlan(lead({ broker: 'belum tahu' })), { skip: 'no_broker' });
  const noPhoto = Object.keys(f.BROKERS).filter((k) => !f.STATIC_OPEN_GUIDES[k]);
  assert.ok(noPhoto.length > 0, 'ada broker tanpa foto buka akun');
  for (const k of noPhoto) assert.deepEqual(f.welcomeOpenGuidePlan(lead({ broker: f.BROKERS[k].name })), { skip: 'no_images' }, k);
});

test('foto dari WP (guide_open_image_urls di payload lead) menang atas fallback; URL di luar host situs dibuang', () => {
  const wp = 'https://bullbabecapital.com/wp-content/uploads/x/buka.jpg';
  const plan = f.welcomeOpenGuidePlan(lead({ guide_open_image_urls: [wp, 'https://evil.example/a.jpg'] }));
  assert.deepEqual(plan.urls, [wp]);
});

const memberStore = require('../src/member-wa-funnel-store.js');

test('penanda bersama lintas alamat chat: klaim di c.us terbaca jalur AI di @lid (guideImagePlan) dan sebaliknya', async () => {
  const st = memberStore.createMemoryStore();
  const CUS = '6281234@c.us';
  const LID = '276213792813094@lid';
  await st.ensure('co', LID, { broker: 'valetax' }); // baris chat @lid yang dipakai AI sudah ada
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'valetax', { broker: 'valetax' }), true);
  for (const id of [CUS, LID]) assert.equal((await st.get('co', id)).answers.guide_open_sent, 'valetax', id);
  // jalur AI: state baris @lid sekarang tidak merencanakan foto buka akun lagi
  const aiState = { lang: 'id', broker: 'valetax', hasPhone: true, prefill: true, memberKnown: true, firstName: 'Tes', answers: (await st.get('co', LID)).answers, wp: { stage: 'broker_signup', broker: 'valetax' } };
  assert.equal(f.guideImagePlan(aiState), null);
  // sebelum klaim, AI memang akan mengirimnya (kontrol)
  assert.ok(f.guideImagePlan({ ...aiState, answers: {} }));
  // klaim kedua (welcome ulang) ditolak; broker lain boleh
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'valetax'), false);
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'puprime'), true);
});

test('sebaliknya: AI sudah mengirim (penanda di baris @lid) -> sambutan tidak klaim; gagal kirim = penanda dilepas', async () => {
  const st = memberStore.createMemoryStore();
  const CUS = '6281234@c.us';
  const LID = '276213792813094@lid';
  await st.ensure('co', LID, {});
  await st.patch('co', LID, { answers: { guide_open_sent: 'vantage' } });
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'vantage'), false);
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'exness'), true);
  await f.releaseOpenGuide(st, 'co', [CUS, LID], 'exness');
  assert.equal((await st.get('co', CUS)).answers.guide_open_sent, undefined);
  assert.equal((await st.get('co', LID)).answers.guide_open_sent, undefined, 'penanda satu nilai (broker terakhir), sama dengan jalur AI');
  assert.equal(await f.claimOpenGuide(st, 'co', [CUS, LID], 'exness'), true, 'bisa dicoba lagi setelah dilepas');
});

test('bahasa caption foto mengikuti bahasa chat: deteksi yakin berganti di tengah percakapan, pesan netral tidak mengubah', () => {
  assert.equal(f.detectLanguageConfident('I already have an account, how do I move it?'), 'en');
  assert.equal(f.detectLanguageConfident('saya sudah punya akun, gimana pindahnya kak'), 'id');
  for (const neutral of ['ok', 'ya', '12345', 'PU Prime', 'thanks', '']) assert.equal(f.detectLanguageConfident(neutral), null, neutral);
  // caption foto pindah IB dan buka akun mengikuti state.lang
  const move = { lang: 'en', broker: 'puprime', answers: { jalur: 'other_ib' }, hasPhone: true, prefill: true, memberKnown: true, firstName: 'Tes', wp: { stage: 'broker_move', broker: 'puprime', guide_image_url: 'https://bullbabecapital.com/wp-content/uploads/ib/pu.jpg' } };
  const plan = f.guideImagePlan(move);
  assert.match(plan.caption, /^Here is an example of the IB transfer page in the PU Prime portal/);
  assert.doesNotMatch(plan.caption, /Kak|contoh halaman/);
  assert.match(f.guideImagePlan({ ...move, lang: 'id' }).caption, /Ini contoh halaman pindah IB di portal PU Prime, Kak/);
  assert.match(f.welcomeOpenGuidePlan({ broker: 'PU Prime', accountStatus: 'new', language: 'en' }).caption, /^Example of the account opening page/);
});
