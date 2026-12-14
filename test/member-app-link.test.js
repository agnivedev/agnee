'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const f = require('../src/member-wa-funnel.js');
const mf = require('../src/member-funnel.js');
const fu = require('../src/member-follow-up.js');

/*
 * 14 Des 2026 (Hanny): tiap kali Rosa menyebut "app", "Connect account" atau "wizard Hubungkan broker", link
 * https://app.bullbabecapital.com/#connect WAJIB ada di pesan yang sama, dengan penjelasan singkat bahwa itu web app di
 * browser (bukan aplikasi yang diunduh). Tes live 14 Des: "buka app lalu Connect account" tanpa link dikira aplikasi mobile.
 */

const LINK = 'https://app.bullbabecapital.com/#connect';
const MENTION = /\bapp\b|wizard Hubungkan broker|Connect (?:account|broker)/i;
const okApp = (t, why) => { assert.ok(t.includes(LINK) || t.includes(`${f.APP_LOGIN} (`) || /Login (?:di|at) https:\/\/app\.bullbabecapital\.com /.test(t), `tanpa link: ${why}: ${t.slice(0, 160)}`); assert.match(t, /browser/i, `tanpa kata browser: ${why}`); };
const checkAll = (texts, label) => { for (const t of texts) if (MENTION.test(t)) okApp(t, label); };
// "unduh/download/install" hanya boleh dalam catatan "bukan aplikasi yang diunduh"
const stripNote = (t) => t.replace(f.APP_NOTE.id, '').replace(f.APP_NOTE.en, '');

test('appLink: link + penjelasan web app di browser, ID dan EN', () => {
  for (const l of ['id', 'en']) okApp(f.appLink(l), l);
  assert.match(f.appLink('id'), /bukan aplikasi yang diunduh/);
  assert.match(f.appLink('en'), /not an app to download/);
});

test('withAppLink: menambahkan link bila hilang, tidak menggandakan bila sudah lengkap', () => {
  assert.ok(f.withAppLink('buka app lalu Connect account', 'id').includes(LINK));
  const full = f.withAppLink('buka app lalu Connect account', 'id');
  assert.equal(f.withAppLink(full, 'id'), full);
  assert.equal(f.withAppLink('halo kak, apa kabar', 'id'), 'halo kak, apa kabar');
  assert.match(f.withAppLink('open the app', 'en'), /browser/);
});

const brokers = ['valetax', 'vantage', 'puprime', 'vtmarkets', 'ultima', 'exness', 'hfm', 'kvb'];
function states() {
  const out = [];
  for (const lang of ['id', 'en']) for (const broker of brokers) {
    const b = { lang, broker, prefill: true, hasPhone: true, memberKnown: true, firstName: 'Tes', isFirstMessage: false };
    out.push({ ...b, answers: { jalur: 'new' }, wp: { stage: 'broker_signup', broker, broker_url: `https://bullbabecapital.com/go/${broker}/` } });
    out.push({ ...b, answers: { jalur: 'other_ib' } });
    for (const ib of [undefined, 'bull_babe', 'belum', 'tidak_bisa_dicek']) out.push({ ...b, answers: { jalur: 'unknown_ib', ...(ib ? { ib_status: ib } : {}) } });
    out.push({ ...b, answers: { jalur: 'other_ib', sudah_pindah_ib: 'sudah' } });
    out.push({ ...b, answers: { punya_akun: 'belum', paham_rebate: 'sudah', broker_biasa: 'x', frekuensi: 'harian' } });
    out.push({ ...b, answers: { punya_akun: 'sudah', paham_rebate: 'sudah', broker_biasa: 'x', frekuensi: 'harian' } });
    out.push({ ...b, answers: { punya_akun: 'sudah', paham_rebate: 'sudah', broker_biasa: 'x', frekuensi: 'harian' }, memberStage: 'processing' });
    for (const memberStage of ['connected', 'rebate']) out.push({ ...b, answers: { sudah_deposit: 'sudah' }, memberStage });
    out.push({ ...b, answers: {}, memberStage: 'rebate' });
  }
  return out;
}

test('semua langkah funnel (3 jalur, tanya-jawab, pasca-Connected): pesan dan arahan yang menyebut app memuat link + browser, ID dan EN', () => {
  let checked = 0;
  for (const s of states()) {
    const step = f.nextStep(s);
    const lines = [step.message || '', ...(step.guidance || [])].filter(Boolean);
    checkAll(lines, `${s.lang}/${s.broker}/${step.key}`);
    checked += lines.filter((l) => MENTION.test(l)).length;
    checkAll(f.contextSection(s).split('\n'), `contextSection ${s.lang}/${step.key}`);
  }
  assert.ok(checked > 100, `banyak kalimat diperiksa (${checked})`);
});

test('GUIDE funnel dan catatan konteks memuat aturan link app + larangan "buka app" tanpa link / download / install', () => {
  checkAll(f.GUIDE.split('\n'), 'GUIDE');
  assert.match(f.GUIDE, /ATURAN LINK APP/);
  assert.match(f.GUIDE, /Jangan bilang "buka app" tanpa link; jangan sebut "download" atau "install"/);
  const sec = f.contextSection({ lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, answers: { jalur: 'other_ib' } });
  assert.match(sec, /ATURAN LINK APP/);
  assert.match(sec, /Jangan bilang "buka app" tanpa link dan jangan menyebut "download" atau "install"/);
});

test('template pesan: T1 dua langkah, pindah IB, selesai pindah, tanpa kata download/install di luar catatan', () => {
  const texts = [];
  for (const lang of ['id', 'en']) {
    texts.push(f.brokerSignupText({ lang, name: 'Tes', broker: 'VT Markets', url: 'https://bullbabecapital.com/go/vt-markets/' }));
    for (const variant of ['move', 'belum', 'tidak_bisa_dicek']) for (const key of ['valetax', 'puprime', 'vantage', 'vtmarkets', 'ultima', 'exness']) texts.push(f.moveIbText({ lang, name: 'Tes', brokerKey: key, broker: key, variant, guideLink: 'https://bullbabecapital.com/x' }));
    for (const already of [true, false]) texts.push(f.moveDoneText({ lang, broker: 'VT Markets', already }));
  }
  for (const t of texts) {
    if (MENTION.test(t)) okApp(t, t.slice(0, 40));
    assert.doesNotMatch(stripNote(t), /\b(download|install)\b|unduh/i);
  }
  // T1 persis dari laporan tes 14 Des: "Connect account"/wizard tanpa link tidak boleh lagi
  assert.match(texts.find((t) => /^Hi Tes, your Bull Babe account is ready/.test(t)), /Open the web app and follow the Connect broker wizard: https:\/\/app\.bullbabecapital\.com\/#connect \(a web app/);
});

test('teks sambutan bertahap (member-funnel) dan tindak lanjut: link + browser di tiap kalimat yang menyebut app', () => {
  for (const step of Object.keys(mf.STEP_TEXT || {})) for (const language of ['id', 'en']) {
    const t = mf.welcomeText({ step, name: 'Tes', language, chatCreated: true });
    if (MENTION.test(t)) okApp(t, `welcome ${step}/${language}`);
  }
  let n = 0;
  for (const stageKey of Object.keys(fu.TEXT)) for (const lang of ['id', 'en']) for (let attempt = 1; attempt <= 3; attempt += 1) {
    const msg = fu.messageFor({ lang, broker: 'vtmarkets' }, stageKey, attempt);
    if (msg && MENTION.test(msg)) { okApp(msg, `follow-up ${stageKey}/${lang}/${attempt}`); n += 1; }
  }
  assert.ok(n >= 4, `pesan tindak lanjut yang menyebut app diperiksa (${n})`);
});

test('playbook Bull Babe: aturan link app ada, dan contoh kalimat "buka app"/Connect account membawa link web app', () => {
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  assert.match(md, /ATURAN LINK APP \(14 Des 2026\)/);
  assert.match(md, /Jangan menulis "buka app" tanpa link\. Jangan menyebut "download" atau "install"/);
  for (const line of md.split('\n')) {
    if (/^- (Belum punya akun|Sudah punya akun broker di IB lain|Sudah punya akun di IB Bull Babe|Sudah daftar, belum hubungkan|Sudah Connected|Rebate sudah tercatat): "/.test(line) && MENTION.test(line)) {
      assert.match(line, /app\.bullbabecapital\.com/, line.slice(0, 80));
      assert.match(line, /browser|bukan aplikasi/i, line.slice(0, 80));
    }
  }
});

test('aturan umum link dan gambar (14 Des): ada di konteks, GUIDE, dan playbook; gambar disebut "menyusul", tanpa tebak URL', () => {
  assert.match(f.LINK_RULE_ID, /URL langsung ke halaman itu/);
  assert.match(f.LINK_RULE_ID, /Aku teruskan ke tim ya/);
  assert.match(f.LINK_RULE_ID, /jangan menebak URL portal broker/);
  const sec = f.contextSection({ lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, answers: { jalur: 'other_ib' } });
  assert.ok(sec.includes('ATURAN LINK DAN GAMBAR'));
  assert.match(sec, /contoh gambarnya menyusul \(jangan "di bawah"\)/);
  assert.ok(f.GUIDE.includes('ATURAN LINK DAN GAMBAR'));
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  assert.match(md, /ATURAN LINK DAN GAMBAR \(14 Des 2026\)/);
  assert.match(md, /jangan mengarang URL/);
  assert.match(md, /English: same rules/);
});

test('deposit ke akun broker: Rosa boleh mengarahkan caranya; larangan mendesak/nominal/janji tetap; playbook memuat bagian cara deposit', () => {
  assert.match(f.DEPOSIT_RULE_ID, /menyetor ke akun trading di BROKER/);
  assert.match(f.DEPOSIT_RULE_ID, /jangan menebak URL/);
  assert.match(f.DEPOSIT_RULE_ID, /HANYA bila gambarnya memang ada/);
  assert.match(f.DEPOSIT_RULE_ID, /Aku teruskan ke tim ya/);
  assert.match(f.DEPOSIT_RULE_ID, /Tanpa nominal, tanpa mendesak setor, tanpa janji profit/);
  const sec = f.contextSection({ lang: 'id', broker: 'vantage', prefill: true, hasPhone: true, memberKnown: true, answers: { jalur: 'other_ib' } });
  assert.ok(sec.includes('ATURAN DEPOSIT'));
  assert.ok(f.GUIDE.includes('ATURAN DEPOSIT'));
  const md = fs.readFileSync(path.join(__dirname, '../playbooks/bull-babe-capital/umum.md'), 'utf8');
  assert.match(md, /### Cara deposit ke akun broker/);
  assert.match(md, /Rosa BOLEH dan harus mengarahkan/);
  assert.doesNotMatch(md, /Jangan mendorong member menambah deposit atau menyebut nominal deposit\. Kalau saldo/);
  assert.match(md, /mendesak atau mendorong member menambah deposit, menyebut nominal deposit, menjanjikan hasil/);
});
