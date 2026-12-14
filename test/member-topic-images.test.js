'use strict';

/*
 * Link dan gambar per topik dari WP (PR situs #140, 14 Des 2026): pembaca field, rencana kirim sekali per topik per broker
 * per chat, WP kosong = tanpa gambar/link, dan teks tidak menyebut link yang tidak ada. Tanpa jaringan, tanpa model.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const gimg = require('../src/member-guide-image.js');
const f = require('../src/member-wa-funnel.js');
const mf = require('../src/member-funnel.js');

const IMG = (n) => `https://bullbabecapital.com/wp-content/uploads/guide/${n}.jpg`;
const body = {
  stage: 'broker_move', broker: 'vantage',
  guide_portal_url: 'https://portal.vantage.example/login',
  guide_account_number_link_url: 'https://portal.vantage.example/accounts', guide_account_number_image_urls: [IMG('an1')],
  guide_kyc_link_url: '', guide_kyc_image_urls: [],
  guide_deposit_link_url: 'https://portal.vantage.example/deposit', guide_deposit_image_urls: [IMG('dp1'), IMG('dp2')],
  guide_app_url: 'https://app.bullbabecapital.com/',
  guide_app_withdraw_image_urls: [IMG('wd')], guide_app_broker_image_urls: [], guide_app_friends_image_urls: [IMG('fr')],
  guide_app_ganti_akun_image_urls: [], guide_app_connect_image_urls: [IMG('cn')],
};

test('topicsFrom: hanya yang tidak kosong dan lolos aturan; semua kosong = null', () => {
  const t = gimg.topicsFrom(body);
  assert.equal(t.portal_url, 'https://portal.vantage.example/login');
  assert.deepEqual(t.account_number, { link: 'https://portal.vantage.example/accounts', images: [IMG('an1')] });
  assert.equal(t.kyc, undefined);
  assert.deepEqual(t.deposit.images, [IMG('dp1'), IMG('dp2')]);
  assert.deepEqual(Object.keys(t.app).sort(), ['connect', 'friends', 'url', 'withdraw']);
  assert.equal(gimg.topicsFrom({}), null);
  assert.equal(gimg.topicsFrom({ guide_kyc_link_url: '', guide_kyc_image_urls: [], guide_app_url: '' }), null);
  // URL gambar di luar host situs dan link tanpa https dibuang
  const bad = gimg.topicsFrom({ guide_deposit_image_urls: ['https://evil.example/x.jpg'], guide_deposit_link_url: 'http://x.example/d', guide_portal_url: 'javascript:alert(1)' });
  assert.equal(bad, null);
});

test('wpStageInfo dan cek_member membawa guide_topics; tidak tampil di hasil alat model', () => {
  assert.deepEqual(f.wpStageInfo(body).guide_topics, gimg.topicsFrom(body));
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'vantage' }).guide_topics, undefined);
  const shaped = mf.shapeResult({ ok: true, found: true, member: { ...body, accounts: [] } });
  assert.deepEqual(shaped.guideTopics, gimg.topicsFrom(body));
  assert.doesNotMatch(JSON.stringify(shaped), /guide_|guideTopics|uploads|portal\.vantage/);
});

const base = { lang: 'id', broker: 'vantage', answers: { jalur: 'other_ib' }, hasPhone: true, prefill: true, memberKnown: true, firstName: 'Tes', wp: f.wpStageInfo(body) };

test('topicImagePlans: hanya saat topik memang dijelaskan (pesan member atau langkah), sekali per topik per broker', () => {
  assert.deepEqual(f.topicImagePlans(base, 'halo kak'), []);
  const dep = f.topicImagePlans(base, 'cara deposit gimana kak?');
  assert.equal(dep.length, 1);
  assert.equal(dep[0].topic, 'deposit');
  assert.deepEqual(dep[0].urls, [IMG('dp1'), IMG('dp2')]);
  assert.equal(dep[0].id, 'topic:deposit:vantage');
  assert.match(dep[0].caption, /Contoh halaman deposit \(portal /);
  // sudah terkirim untuk broker ini: tidak diulang; broker lain: terkirim lagi
  const sent = { ...base, answers: { ...base.answers, guide_topic_sent: { deposit: ['vantage'] } } };
  assert.deepEqual(f.topicImagePlans(sent, 'cara deposit?'), []);
  const other = { ...sent, broker: 'puprime', wp: f.wpStageInfo({ ...body, broker: 'puprime' }) };
  assert.equal(f.topicImagePlans(other, 'cara deposit?').length, 1);
  // KYC kosong di WP: tidak ada gambar walau ditanya
  assert.deepEqual(f.topicImagePlans(base, 'kyc nya gimana?'), []);
});

test('topicImagePlans: menu app tak tergantung broker, sekali per chat; keterangan EN; maksimal 2 topik per giliran', () => {
  const wd = f.topicImagePlans(base, 'cara withdraw rebate?');
  assert.equal(wd[0].topic, 'withdraw');
  assert.equal(wd[0].brokerKey, 'app');
  assert.match(wd[0].caption, /Contoh menu Withdraw di app, Kak/);
  assert.deepEqual(f.topicImagePlans({ ...base, answers: { guide_topic_sent: { withdraw: ['app'] } } }, 'withdraw?'), []);
  const en = f.topicImagePlans({ ...base, lang: 'en' }, 'how do I withdraw?');
  assert.match(en[0].caption, /Example of the Withdraw menu in the app/);
  const many = f.topicImagePlans(base, 'cara deposit, nomor akun, withdraw dan friends');
  assert.equal(many.length, 2);
  // tanpa broker dikenali: topik broker dilewati, menu app tetap
  const nb = f.topicImagePlans({ ...base, broker: null }, 'cara deposit dan withdraw?');
  assert.deepEqual(nb.map((p) => p.topic), ['withdraw']);
});

test('WP kosong atau tanpa topik = tanpa gambar dan tanpa catatan link (tanpa tebakan, tanpa fallback statis)', () => {
  const empty = { ...base, wp: f.wpStageInfo({ stage: 'broker_move', broker: 'vantage' }) };
  assert.deepEqual(f.topicImagePlans(empty, 'cara deposit, kyc, nomor akun, withdraw?'), []);
  assert.deepEqual(f.topicImagePlans({ ...base, wp: null }, 'cara deposit?'), []);
  assert.equal(f.topicNote(empty, []), '');
});

test('topicNote: link hanya yang tidak kosong; gambar terjadwal disebut "menyusul"; tanpa gambar tidak dijanjikan', () => {
  const plans = f.topicImagePlans(base, 'cara deposit?');
  const note = f.topicNote(base, plans);
  assert.match(note, /login portal broker https:\/\/portal\.vantage\.example\/login/);
  assert.match(note, /halaman nomor akun https:\/\/portal\.vantage\.example\/accounts/);
  assert.match(note, /halaman deposit https:\/\/portal\.vantage\.example\/deposit/);
  assert.match(note, /web app https:\/\/app\.bullbabecapital\.com\//);
  assert.doesNotMatch(note, /KYC/, 'link KYC kosong tidak disebut');
  assert.match(note, /topik deposit dikirim otomatis.*menyusul.*topik lain TIDAK ada gambarnya/);
  assert.doesNotMatch(f.topicNote(base, []), /dikirim otomatis/);
});

test('langkah funnel memicu topik: nomor_akun / hubungkan / share tanpa perlu kata kunci', () => {
  const st = (answers, wp) => ({ ...base, answers, wp: f.wpStageInfo({ ...body, ...wp }) });
  const nomor = st({ jalur: 'other_ib', ib_status: 'bull_babe' }, { stage: 'broker_move' });
  const key = f.nextStep(nomor).key;
  const triggered = f.topicImagePlans(nomor, '').map((p) => p.topic);
  if (['nomor_akun', 'broker_check'].includes(key)) assert.ok(triggered.includes('account_number'));
  assert.ok(f.TOPIC_TRIGGERS.account_number.steps.includes('nomor_akun'));
  assert.ok(f.TOPIC_TRIGGERS.connect.steps.includes('hubungkan'));
  assert.ok(f.TOPIC_TRIGGERS.friends.steps.includes('share'));
});
