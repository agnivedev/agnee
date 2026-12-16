'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { conversationRules } = require('../src/reply-style.js');

test('aturan bawaan semua company: tanpa "tidak ada di data", kata-kata formulir positif dan generik', () => {
  for (const identity of ['team_member', 'chatbot']) {
    const rules = conversationRules(identity);
    assert.match(rules, /22\. Jangan pernah bilang ke customer bahwa sesuatu tidak ada di data/);
    assert.match(rules, /23\. Kalau customer minta kata-kata untuk diisi di formulir[\s\S]*isinya bebas asal singkat/);
    // Generik: tidak ada yang khusus satu company.
    assert.doesNotMatch(rules, /Bull Babe|rebate|Transfer IB/i);
  }
});
