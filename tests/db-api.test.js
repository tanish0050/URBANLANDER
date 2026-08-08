const test = require('node:test');
const assert = require('node:assert/strict');

const { initializeDatabase } = require('../server.js');

test('database initializer returns adapter with insert and list methods', async () => {
  const db = await initializeDatabase();

  assert.ok(db && typeof db.insertEnquiry === 'function');
  assert.ok(db && typeof db.getAllEnquiries === 'function');

  if (db && typeof db.close === 'function') {
    await db.close();
  }
});
