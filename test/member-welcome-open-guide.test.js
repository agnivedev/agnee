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
