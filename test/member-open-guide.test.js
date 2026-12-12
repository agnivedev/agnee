'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const f = require('../src/member-wa-funnel.js');
const gimg = require('../src/member-guide-image.js');

/* 12 Des 2026: gambar "buka akun baru" (broker_signup) + rute Valetax Ganti Mitra. */

const BASE = 'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/';
const OPEN = [`${BASE}buka-akun/a.jpg`, `${BASE}buka-akun/b.jpg`];
const signup = (extra = {}) => ({
  lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', isFirstMessage: true, answers: {},
  wp: { stage: 'broker_signup', broker: 'vantage', broker_url: 'https://bullbabecapital.com/go/vantage/', guide_open_image_urls: OPEN }, ...extra,
});

test('wpStageInfo: guide_open_image_urls hanya untuk broker_signup, lolos aturan host, maks 3', () => {
  const ok = f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage', guide_open_image_urls: [...OPEN, 'https://evil.example/x.jpg', `${BASE}c.jpg`, `${BASE}d.jpg`] });
  assert.deepEqual(ok.guide_open_image_urls, [...OPEN, `${BASE}c.jpg`]);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_open_image_urls: OPEN }).guide_open_image_urls, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage' }).guide_open_image_urls, undefined);
});

test('broker_signup + gambar buka akun dari WP: rencana kirim sekali, penanda guide_open_sent terpisah, keterangan ID', () => {
  const plan = f.guideImagePlan(signup());
  assert.equal(plan.kind, 'open');
  assert.equal(plan.id, 'ib-open:vantage');
  assert.equal(plan.marker, 'guide_open_sent');
  assert.deepEqual(plan.urls, OPEN);
  assert.match(plan.caption, /Ini contoh halaman buka akun di portal Vantage/);
  assert.equal(f.guideImagePlan(signup({ answers: { guide_open_sent: 'vantage' } })), null, 'sudah dikirim');
  // penanda pindah IB tidak menghalangi gambar buka akun
  assert.ok(f.guideImagePlan(signup({ answers: { guide_image_sent: 'vantage' } })));
  // penanda broker lain tidak menghalangi broker ini
  assert.ok(f.guideImagePlan(signup({ answers: { guide_open_sent: 'valetax' } })));
});

test('broker_signup EN: keterangan English', () => {
  assert.match(f.guideImagePlan(signup({ lang: 'en' })).caption, /example of the account opening page in the Vantage portal/);
});

test('tanpa gambar WP dan tanpa fallback statis: tidak ada rencana (tidak menebak nama berkas)', () => {
  const s = signup(); delete s.wp.guide_open_image_urls;
  assert.equal(f.guideImagePlan(s), null);
  assert.deepEqual(f.STATIC_OPEN_GUIDES, {});
});

test('gambar buka akun tidak ikut di jalur pindah IB, dan gambar pindah IB tidak ikut di broker_signup', () => {
  const move = { lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', answers: { jalur: 'other_ib' }, wp: { stage: 'broker_move', broker: 'vantage', guide_open_image_urls: OPEN } };
  assert.equal(f.guideImagePlan(move).kind, 'move');
  const s = signup({ wp: { stage: 'broker_signup', broker: 'vantage', broker_url: 'https://bullbabecapital.com/go/vantage/', guide_image_urls: OPEN } });
  assert.equal(f.guideImagePlan(s), null);
});

test('contextSection menyebut gambar buka akun dikirim otomatis (tanpa menjanjikannya)', () => {
  assert.match(f.contextSection(signup()), /Contoh halaman buka akun baru dikirim otomatis sebagai gambar terpisah/);
});

test('captionText kind=open tidak menyebut pindah IB', () => {
  assert.doesNotMatch(gimg.captionText({ lang: 'id', broker: 'Vantage', kind: 'open' }), /pindah/i);
});

for (const lang of ['id', 'en']) {
  test(`Valetax pindah IB (${lang}): Ganti Mitra, kode IB, tanpa Tetapkan Akun, tanpa janji akun tetap sama`, () => {
    const msg = f.moveIbText({ lang, brokerKey: 'valetax', broker: 'Valetax', variant: 'move' });
    assert.match(msg, lang === 'id' ? /"Ganti Mitra"/ : /"Change Partner"/);
    assert.match(msg, /7583914/);
    assert.match(msg, lang === 'id' ? /seluruh aktivitas akunmu/ : /all of your Valetax account activity/);
    assert.doesNotMatch(msg, /Tetapkan Akun|Assign Account/);
    assert.doesNotMatch(msg, /tetap sama|stay the same/);
    // broker lain tetap boleh janji akun sama
    assert.match(f.moveIbText({ lang, brokerKey: 'vantage', broker: 'Vantage', variant: 'move' }), lang === 'id' ? /tetap sama/ : /stay the same/);
  });
}

test('playbook Bull Babe: Valetax = Ganti Mitra, Tetapkan Akun hanya akun baru', () => {
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  assert.match(md, /Di Valetax, pakai "Ganti Mitra"/);
  assert.match(md, /"Tetapkan Akun" di Valetax membuat akun trading BARU/);
  assert.doesNotMatch(md, /Di Valetax, pakai "Tetapkan Akun"/);
});
