const test = require('node:test');
const assert = require('node:assert/strict');
const { isNonConversationSender } = require('../src/whatsapp-manager');

test('Saluran, siaran, dan Status bukan percakapan: AI tidak boleh membalas', () => {
  for (const id of ['120363025246125063@newsletter', '1234567890@broadcast', 'status@broadcast', '', null, undefined]) {
    assert.equal(isNonConversationSender(id), true, String(id));
  }
});

test('chat pribadi, LID, dan grup tetap diproses', () => {
  for (const id of ['6281234567890@c.us', '219876723861@lid', '120363000000000000@g.us']) {
    assert.equal(isNonConversationSender(id), false, id);
  }
});
