'use strict';

/**
 * Topik bawaan (playbook_products.is_default, migrasi 124).
 *
 * Aturan harga 7 Des 2026: harga hanya dari Topik atau integrasi. Company yang menjual satu paket
 * (mis. TM, Bull Babe) menaruh harganya di satu Topik dan masih punya playbook Umum. Customer yang
 * langsung bertanya "berapa harganya?" belum menunjuk Topik apa pun, jadi tanpa Topik bawaan AI tidak
 * melihat harganya dan penjaga harga membuangnya. Diuji lewat simulator dan jalur chat asli.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./support/behavior-harness');

const P1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const P2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const GENERAL = '## PLAYBOOK YANG DITULIS PEMILIK BISNIS INI\n### Pertanyaan & jawaban\nSebut harga Paket Kursus dari Topik.';
const TOPICS = {
  [P1]: '## PLAYBOOK TOPIK: Paket Kursus\n### Pertanyaan & jawaban\nHarga Paket Kursus Rp99.000.',
  [P2]: '## PLAYBOOK TOPIK: Mentoring\n### Pertanyaan & jawaban\nHarga Mentoring Rp900.000.',
};
const SAYS = 'Harga Paket Kursus Rp99.000 kak, sudah termasuk ebook.';

function contractOn(t) {
  const saved = { mode: process.env.INTEGRATION_CONTRACT, companies: process.env.INTEGRATION_CONTRACT_COMPANIES };
  delete process.env.INTEGRATION_CONTRACT;
  process.env.INTEGRATION_CONTRACT_COMPANIES = '*';
  t.after(() => {
    if (saved.mode === undefined) delete process.env.INTEGRATION_CONTRACT; else process.env.INTEGRATION_CONTRACT = saved.mode;
    if (saved.companies === undefined) delete process.env.INTEGRATION_CONTRACT_COMPANIES; else process.env.INTEGRATION_CONTRACT_COMPANIES = saved.companies;
  });
}

async function setup(t, { products, pick = '0', says = SAYS }) {
  const asked = { productDetect: 0, contextFor: [] };
  const h = await harness(t, {
    playbook: GENERAL,
    script: async (_text, opts) => {
      if (opts.purpose === 'product_detect') { asked.productDetect += 1; return pick; }
      return says;
    },
    extra: {
      async listPlaybookProducts() { return products.map((p) => ({ active: true, description: '', ...p })); },
      async listPlaybookDocs(_c, productId) { return productId ? [] : [{ kind: 'qna', contentLength: GENERAL.length }]; },
      async getChatProduct() { return null; },
      async setChatProduct(change) { return { ...change, updatedAt: null }; },
      async getPlaybookContextParts(_c, { productId } = {}) {
        asked.contextFor.push(productId || null);
        const topicText = productId ? (TOPICS[productId] || '') : '';
        return { text: [GENERAL, topicText].filter(Boolean).join('\n\n'), topicText };
      },
    },
  });
  return { h, asked };
}

test('satu Topik bawaan + playbook Umum: "berapa harganya?" di pesan pertama memakai Topik, harga lolos penjaga (simulator)', async (t) => {
  contractOn(t);
  const { h, asked } = await setup(t, { products: [{ id: P1, name: 'Paket Kursus', isDefault: true }] });
  const res = await h.simulate('berapa harganya?');
  assert.equal(res.statusCode, 200);
  assert.match(res.json().reply, /Rp99\.000/);
  assert.equal(asked.productDetect, 0, 'satu Topik bawaan tidak perlu model penebak');
  assert.ok(asked.contextFor.includes(P1));
  assert.match(h.state.prompts.at(-1).systemPrompt, /PLAYBOOK TOPIK: Paket Kursus/);
});

test('satu Topik bawaan: jalur chat asli (generateAutoReply) sama dengan simulator', async (t) => {
  contractOn(t);
  const { h } = await setup(t, { products: [{ id: P1, name: 'Paket Kursus', isDefault: true }] });
  const sent = await h.chat('berapa harganya?');
  assert.match(sent, /Rp99\.000/);
});

test('satu Topik TANPA tanda bawaan + playbook Umum (template khusus sebagian lawan bicara): perilaku lama, model menilai, tidak yakin = tanpa Topik', async (t) => {
  contractOn(t);
  const { h, asked } = await setup(t, { products: [{ id: P1, name: 'Paket Kursus', isDefault: false }] });
  const res = await h.simulate('berapa harganya?');
  assert.equal(res.statusCode, 200);
  assert.equal(asked.productDetect, 1);
  assert.ok(!asked.contextFor.includes(P1));
  assert.doesNotMatch(res.json().reply, /Rp99\.000/, 'tanpa Topik aktif, harga dari luar sumber dibuang saat kontrak on');
});

test('beberapa Topik + satu bawaan: model tidak yakin → Topik bawaan; model memilih → Topik itu', async (t) => {
  contractOn(t);
  const products = [{ id: P1, name: 'Paket Kursus', isDefault: true }, { id: P2, name: 'Mentoring', isDefault: false }];
  const unsure = await setup(t, { products, pick: '0' });
  const a = await unsure.h.simulate('berapa harganya?');
  assert.match(a.json().reply, /Rp99\.000/);
  assert.equal(unsure.asked.productDetect, 1);
  assert.ok(unsure.asked.contextFor.includes(P1));

  const chosen = await setup(t, { products, pick: '2', says: 'Mentoring Rp900.000 kak.' });
  const b = await chosen.h.simulate('mentoringnya berapa?');
  assert.match(b.json().reply, /Rp900\.000/);
  assert.ok(chosen.asked.contextFor.includes(P2));
  assert.ok(!chosen.asked.contextFor.includes(P1));
});

test('beberapa Topik tanpa bawaan: tidak berubah, model tidak yakin = tanpa Topik', async (t) => {
  contractOn(t);
  const products = [{ id: P1, name: 'Paket Kursus' }, { id: P2, name: 'Mentoring' }];
  const { h, asked } = await setup(t, { products, pick: '0' });
  const res = await h.simulate('berapa harganya?');
  assert.doesNotMatch(res.json().reply, /Rp99\.000/);
  assert.deepEqual(asked.contextFor.filter(Boolean), []);
});
