'use strict';

/**
 * scripts/move-prices-to-topic.js: memindahkan harga dari playbook Umum ke Topik dari file rencana.
 * Bagian murni (perencanaan, seed) tanpa database; bagian tulis/cadangan/rollback butuh Postgres.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('../src/database.js');
const mover = require('../scripts/move-prices-to-topic.js');

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL && 'butuh DATABASE_URL (Postgres)';
const PLANS = path.join(__dirname, '..', 'playbooks', 'harga-ke-topik');

const GENERAL_QNA = '*Berapa harganya?* Paket Kursus Rp99.000, sudah termasuk ebook.\n\n*Jam layanan?* 08.00-20.00.';
const GENERAL_CLOSING = 'Tutup dengan link checkout. Harga normal Rp1.900.000 hanya kalau ditanya.';

function state({ products = [], extraDocs = [], facts = [] } = {}) {
  return {
    products,
    docs: [
      { kind: 'qna', productId: null, contentMd: GENERAL_QNA },
      { kind: 'closing', productId: null, contentMd: GENERAL_CLOSING },
      ...extraDocs,
    ],
    facts,
  };
}

const PLAN = {
  company: 'uji',
  topic: { name: 'Paket Kursus', description: 'Paket utama.', isDefault: true },
  edits: [
    { kind: 'qna', find: 'Paket Kursus Rp99.000, sudah', replace: 'Sebut harga Paket Kursus dari Topik; sudah' },
    { kind: 'closing', find: 'Harga normal Rp1.900.000 hanya', replace: 'Harga normal (di Topik) hanya' },
  ],
  topicDocs: {
    qna: 'Harga Paket Kursus Rp99.000, sudah termasuk ebook.',
    closing: 'Harga normal Rp1.900.000 hanya kalau ditanya.',
  },
};

test('moneyTokens: rupiah (termasuk Rp0) dan dolar, angka biasa tidak', () => {
  const keys = mover.moneyTokens('Rp99.000, 150rb, Fee Rp0, $20 per lot, 200 USD, 4.200 bata, jam 15.00').map((t) => t.key);
  assert.deepEqual(keys.sort(), ['idr:0', 'idr:150000', 'idr:99000', 'usd:20', 'usd:200'].sort());
  assert.deepEqual(mover.moneyTokens('saldonya $0,03').map((t) => t.key), ['usd:0.03']);
});

test('planChanges: Umum bersih dari angka, Topik baru memuat angkanya, isi lain tidak berubah', () => {
  const result = mover.planChanges(state(), PLAN);
  assert.deepEqual(result.errors, []);
  const qna = result.general.find((c) => c.kind === 'qna');
  assert.equal(qna.after, '*Berapa harganya?* Sebut harga Paket Kursus dari Topik; sudah termasuk ebook.\n\n*Jam layanan?* 08.00-20.00.');
  assert.equal(result.topic.status, 'baru');
  assert.equal(result.topic.isDefault, true);
  assert.deepEqual(result.topicDocs.map((d) => [d.kind, d.status]), [['qna', 'baru'], ['closing', 'baru']]);
  assert.deepEqual(result.report.moved.map((m) => m.key).sort(), ['idr:1900000', 'idr:99000']);
  const dry = mover.renderDryRun('uji', result);
  assert.match(dry, /- \*Berapa harganya\?\* Paket Kursus Rp99\.000/);
  assert.match(dry, /\+ \*Berapa harganya\?\* Sebut harga Paket Kursus dari Topik/);
});

test('planChanges menolak: angka tersisa di Umum, angka lenyap, find ganda, Topik yang sudah berisi lain', () => {
  const leftover = mover.planChanges(state(), { ...PLAN, edits: [PLAN.edits[0]] });
  assert.ok(leftover.errors.some((e) => /masih ada angka uang di closing: "Rp1\.900\.000"/.test(e)));

  const lost = mover.planChanges(state(), { ...PLAN, topicDocs: { qna: 'Paket Kursus tanpa angka.' } });
  assert.ok(lost.errors.some((e) => /idr:99000 dihapus .* tidak ada di topicDocs/.test(e)));
  assert.ok(lost.errors.some((e) => /idr:1900000/.test(e)));

  const twice = mover.planChanges(
    { ...state(), docs: [{ kind: 'qna', productId: null, contentMd: 'Rp99.000 dan Rp99.000' }] },
    { ...PLAN, edits: [{ kind: 'qna', find: 'Rp99.000', replace: 'harga di Topik' }], topicDocs: { qna: 'Rp99.000' } },
  );
  assert.ok(twice.errors.some((e) => /muncul 2 kali/.test(e)));

  const existing = { id: 'p1', name: 'paket kursus', description: 'Paket utama.', active: true, isDefault: true };
  const taken = mover.planChanges(state({ products: [existing], extraDocs: [{ kind: 'qna', productId: 'p1', contentMd: 'Tulisan supervisor.' }] }), PLAN);
  assert.ok(taken.errors.some((e) => /sudah ada dengan isi lain/.test(e)));

  const otherDefault = mover.planChanges(state({ products: [{ id: 'p9', name: 'Lain', description: '', active: true, isDefault: true }] }), PLAN);
  assert.ok(otherDefault.errors.some((e) => /Topik bawaan sudah ada: "Lain"/.test(e)));
});

test('planChanges: keep dan drop wajib beralasan; Fakta (jawaban dan pertanyaan) ikut diperiksa', () => {
  const facts = [{ id: 'f1', question: 'Kenapa cuma Rp99.000?', answer: 'Harga Rp99.000 untuk akses awal.' }];
  const missing = mover.planChanges(state({ facts }), PLAN);
  assert.ok(missing.errors.some((e) => /Fakta "|fact:Kenapa cuma Rp99\.000\?/.test(e)));

  const withFacts = mover.planChanges(state({ facts }), {
    ...PLAN,
    facts: [
      { question: 'Kenapa cuma Rp99.000?', find: 'Harga Rp99.000 untuk', replace: 'Harga Paket Kursus untuk' },
      { question: 'Kenapa cuma Rp99.000?', field: 'question', find: 'Kenapa cuma Rp99.000?', replace: 'Kenapa harganya murah?' },
    ],
  });
  assert.deepEqual(withFacts.errors, []);
  assert.equal(withFacts.facts[0].questionAfter, 'Kenapa harganya murah?');
  assert.equal(withFacts.facts[0].after, 'Harga Paket Kursus untuk akses awal.');

  const threshold = { ...state(), docs: [{ kind: 'handoff', productId: null, contentMd: 'Order di atas Rp 5 juta diserahkan ke tim.' }] };
  const noReason = mover.planChanges(threshold, { company: 'uji', edits: [], keep: [{ kind: 'handoff', text: 'di atas Rp 5 juta' }] });
  assert.ok(noReason.errors.some((e) => /keep\[0\]: butuh kind, text, reason/.test(e)));
  const kept = mover.planChanges(threshold, { company: 'uji', edits: [], keep: [{ kind: 'handoff', text: 'di atas Rp 5 juta', reason: 'ambang internal' }] });
  assert.deepEqual(kept.errors, []);

  const example = { ...state(), docs: [{ kind: 'persona', productId: null, contentMd: 'Sebut harga persis (mis. "Rp 104.000 per zak").' }] };
  const dropPlan = { company: 'uji', edits: [{ kind: 'persona', find: 'Rp 104.000 per zak', replace: 'Rp <harga DealPOS> per zak' }] };
  assert.ok(mover.planChanges(example, dropPlan).errors.some((e) => /idr:104000/.test(e)));
  assert.deepEqual(mover.planChanges(example, { ...dropPlan, drop: [{ key: 'idr:104000', reason: 'contoh format' }] }).errors, []);
});

test('planChanges idempoten: rencana yang sudah diterapkan tidak mengubah apa pun', () => {
  const first = mover.planChanges(state(), PLAN);
  const after = {
    products: [{ id: 'p1', name: 'Paket Kursus', description: 'Paket utama.', active: true, isDefault: true }],
    docs: [
      ...first.general.map((c) => ({ kind: c.kind, productId: null, contentMd: c.after })),
      ...first.topicDocs.map((d) => ({ kind: d.kind, productId: 'p1', contentMd: d.contentMd })),
    ],
    facts: [],
  };
  const again = mover.planChanges(after, PLAN);
  assert.deepEqual(again.errors, []);
  assert.equal(again.general.length, 0);
  assert.equal(again.topic.status, 'sama');
  assert.ok(again.topicDocs.every((d) => d.status === 'sama'));

  // Fakta yang pertanyaannya diganti tetap ditemukan di jalan kedua.
  const factPlan = {
    ...PLAN,
    facts: [
      { question: 'Kenapa cuma Rp99.000?', find: 'Harga Rp99.000 untuk', replace: 'Harga Paket Kursus untuk' },
      { question: 'Kenapa cuma Rp99.000?', field: 'question', find: 'Kenapa cuma Rp99.000?', replace: 'Kenapa harganya murah?' },
    ],
  };
  const firstFacts = mover.planChanges(state({ facts: [{ id: 'f1', question: 'Kenapa cuma Rp99.000?', answer: 'Harga Rp99.000 untuk akses awal.' }] }), factPlan);
  assert.deepEqual(firstFacts.errors, []);
  const secondFacts = mover.planChanges({ ...after, facts: [{ id: 'f1', question: firstFacts.facts[0].questionAfter, answer: firstFacts.facts[0].after }] }, factPlan);
  assert.deepEqual(secondFacts.errors, []);
  assert.equal(secondFacts.facts.length, 0);
});

test('rencana di repo valid dan seed playbooks/<slug>/ sudah sama dengan hasil rencana', () => {
  for (const file of fs.readdirSync(PLANS).filter((f) => f.endsWith('.json'))) {
    const plan = JSON.parse(fs.readFileSync(path.join(PLANS, file), 'utf8'));
    assert.deepEqual(mover.validatePlan(plan), [], file);
    const seed = path.join(__dirname, '..', 'playbooks', plan.company);
    if (!fs.existsSync(path.join(seed, 'produk.json'))) continue;
    const out = mover.planSeed(seed, plan);
    assert.deepEqual(out.errors, [], file);
    for (const f of out.files) {
      assert.equal(fs.readFileSync(path.join(seed, f.file), 'utf8'), f.text, `${plan.company}/${f.file} belum sama dengan rencana`);
    }
  }
});

test('seed: tidak ada angka uang di umum.md seed kecuali yang tercatat di keep rencana', () => {
  const { parsePlaybookFile } = require('../scripts/load-playbooks.js');
  for (const file of fs.readdirSync(PLANS).filter((f) => f.endsWith('.json'))) {
    const plan = JSON.parse(fs.readFileSync(path.join(PLANS, file), 'utf8'));
    const seed = path.join(__dirname, '..', 'playbooks', plan.company);
    if (!fs.existsSync(path.join(seed, 'produk.json'))) continue;
    const manifest = JSON.parse(fs.readFileSync(path.join(seed, 'produk.json'), 'utf8'));
    const audit = mover.auditState({
      products: manifest.produk.map((p) => ({ name: p.name, active: true, isDefault: Boolean(p.default) })),
      docs: [...parsePlaybookFile(path.join(seed, manifest.umum))].map(([kind, contentMd]) => ({ kind, productId: null, contentMd })),
      facts: [],
    });
    const keeps = (plan.keep || []).map((k) => k.text);
    for (const hit of audit.hits) assert.ok(keeps.some((k) => k.includes(hit.raw)), `${plan.company}: ${hit.where} ${hit.raw}`);
  }
});

// ── Postgres: tulis, cadangan, idempoten, rollback ───────────────────────────

async function withCompany(t, fn) {
  const db = new Database({ connectionString: DB_URL, logger: { info() {}, warn() {} } });
  await db.connect();
  const { rows } = await db.pool.query('INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id, slug',
    ['Uji pindah harga', `uji-pindah-harga-${Date.now()}-${Math.floor(Math.random() * 1000)}`]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harga-ke-topik-'));
  t.after(async () => {
    await db.pool.query('DELETE FROM companies WHERE id = $1', [rows[0].id]);
    fs.rmSync(dir, { recursive: true, force: true });
    await db.close();
  });
  await fn(db, rows[0], dir);
}

test('runPlan di Postgres: dry-run tidak menulis; apply mencadangkan lalu menulis; ulang = tidak ada perubahan; rollback memulihkan', { skip }, async (t) => {
  await withCompany(t, async (db, company, dir) => {
    await db.savePlaybookDoc({ kind: 'qna', contentMd: GENERAL_QNA }, null, company.id);
    await db.savePlaybookDoc({ kind: 'closing', contentMd: GENERAL_CLOSING }, null, company.id);
    await db.pool.query('INSERT INTO playbook_facts (company_id, category, question, answer) VALUES ($1, $2, $3, $4)',
      [company.id, 'pricing', 'Berapa harga paket?', 'Paket Kursus Rp99.000.']);
    const plan = {
      ...PLAN,
      company: company.slug,
      facts: [{ question: 'Berapa harga paket?', find: 'Paket Kursus Rp99.000.', replace: 'Harganya di Topik Paket Kursus.' }],
    };

    const dry = await mover.runPlan(db.pool, plan);
    assert.deepEqual(dry.result.errors, []);
    assert.equal((await db.listPlaybookProducts(company.id)).length, 0, 'dry-run tidak membuat Topik');
    assert.equal((await db.getPlaybookDoc('qna', company.id)).contentMd, GENERAL_QNA);

    await assert.rejects(mover.runPlan(db.pool, plan, { apply: true }), /--backup-dir/);

    const applied = await mover.runPlan(db.pool, plan, { apply: true, backupDir: dir });
    assert.ok(fs.existsSync(applied.backupFile));
    const backup = JSON.parse(fs.readFileSync(applied.backupFile, 'utf8'));
    assert.equal(backup.docs.find((d) => d.kind === 'qna').contentMd, GENERAL_QNA);
    assert.equal(backup.facts[0].answer, 'Paket Kursus Rp99.000.');

    const [topic] = await db.listPlaybookProducts(company.id);
    assert.equal(topic.name, 'Paket Kursus');
    assert.equal(topic.isDefault, true);
    const qna = await db.getPlaybookDoc('qna', company.id);
    assert.doesNotMatch(qna.contentMd, /99\.000/);
    assert.equal(qna.version, 2, 'versi naik, versi lama masuk riwayat');
    const history = await db.pool.query('SELECT content_md FROM playbook_doc_versions WHERE doc_id = $1', [qna.id]);
    assert.equal(history.rows[0].content_md, GENERAL_QNA);
    assert.match((await db.getPlaybookDoc('qna', company.id, topic.id)).contentMd, /Rp99\.000/);
    const parts = await db.getPlaybookContextParts(company.id, { productId: topic.id });
    assert.match(parts.topicText, /Rp99\.000/);

    const again = await mover.runPlan(db.pool, plan, { apply: true, backupDir: dir });
    assert.deepEqual(again.result.errors, []);
    assert.equal(again.result.general.length, 0);
    assert.equal(again.result.facts.length, 0);
    assert.equal((await db.getPlaybookDoc('qna', company.id)).version, 2, 'jalan kedua tidak menulis ulang');

    const preview = await mover.rollback(db.pool, backup, { apply: false });
    assert.ok(preview.actions.some((a) => /hapus Topik baru "Paket Kursus"/.test(a)));
    assert.equal((await db.listPlaybookProducts(company.id)).length, 1, 'simulasi rollback tidak menulis');

    await mover.rollback(db.pool, backup, { apply: true });
    assert.equal((await db.listPlaybookProducts(company.id)).length, 0);
    assert.equal((await db.getPlaybookDoc('qna', company.id)).contentMd, GENERAL_QNA);
    assert.equal((await db.getPlaybookDoc('closing', company.id)).contentMd, GENERAL_CLOSING);
    const fact = await db.pool.query('SELECT answer FROM playbook_facts WHERE company_id = $1', [company.id]);
    assert.equal(fact.rows[0].answer, 'Paket Kursus Rp99.000.');
  });
});

test('runPlan di Postgres: rencana ditolak = tidak ada yang ditulis dan tidak ada cadangan', { skip }, async (t) => {
  await withCompany(t, async (db, company, dir) => {
    await db.savePlaybookDoc({ kind: 'qna', contentMd: GENERAL_QNA }, null, company.id);
    await db.savePlaybookDoc({ kind: 'closing', contentMd: GENERAL_CLOSING }, null, company.id);
    const out = await mover.runPlan(db.pool, { ...PLAN, company: company.slug, edits: [PLAN.edits[0]] }, { apply: true, backupDir: dir });
    assert.ok(out.result.errors.length > 0);
    assert.equal(out.backupFile, undefined);
    assert.equal(fs.readdirSync(dir).length, 0);
    assert.equal((await db.listPlaybookProducts(company.id)).length, 0);
    assert.equal((await db.getPlaybookDoc('qna', company.id)).contentMd, GENERAL_QNA);
  });
});

test('Topik bawaan di Postgres: paling banyak satu per company; menandai yang baru melepas yang lama', { skip }, async (t) => {
  await withCompany(t, async (db, company) => {
    const a = await db.createPlaybookProduct({ name: 'A' }, null, company.id);
    const b = await db.createPlaybookProduct({ name: 'B' }, null, company.id);
    assert.equal(a.isDefault, false);
    await db.updatePlaybookProduct(a.id, { isDefault: true }, company.id);
    await db.updatePlaybookProduct(b.id, { isDefault: true }, company.id);
    const list = await db.listPlaybookProducts(company.id);
    assert.deepEqual(list.map((p) => [p.name, p.isDefault]), [['A', false], ['B', true]]);
    await assert.rejects(db.pool.query('UPDATE playbook_products SET is_default = true WHERE id = $1', [a.id]), /playbook_products_one_default_idx/);
    assert.equal((await db.updatePlaybookProduct(b.id, { isDefault: false }, company.id)).isDefault, false);
  });
});
