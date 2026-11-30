const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.USE_MONGODB = 'false';
process.env.JWT_SECRET = 'test';
process.env.JWT_REFRESH_SECRET = 'test';
const users = require('../src/models/user.model');
const health = require('../src/models/health.model');
const service = require('../src/services/health.service');
const { chart } = require('../src/services/record-chart.service');
const { activityStart } = require('../src/services/account-activity.service');

test('registration day limits charts and reads, and old sync batches write nothing', async () => {
  const user = await users.createUser({ name: 'New user', email: 'new@example.test', passwordHash: 'test' });
  const start = await activityStart(user.id);
  const old = new Date(+start - 1).toISOString();
  const today = start.toISOString();
  const record = (time, id) => ({ metricType: 'steps', value: 10, unit: 'count', recordedAt: time, source: 'health_connect', sourceRecordId: id });
  await health.createHealthRecord({ userId: user.id, ...record(old, 'legacy') });
  await service.syncRecords(user.id, { records: [record(today, 'today')] });
  assert.equal((await chart(user.id)).items.length, 1);
  assert.equal((await chart(user.id, { to: old.slice(0, 10) })).items.length, 0);
  assert.equal((await service.getRecords(user.id)).length, 1);
  assert.equal((await service.getSummary(user.id)).steps, 10);
  assert.equal((await service.getDashboard(user.id)).latestRecords.length, 1);
  await assert.rejects(service.syncRecords(user.id, { records: [record(today, 'unwritten'), record(old, 'too-old')] }), /registration day/);
  assert.equal(await health.findBySourceRecord(user.id, 'health_connect', 'unwritten'), null);
  await assert.rejects(service.createRecord(user.id, record(old, 'single')), /registration day/);
  await assert.rejects(service.syncDailySteps(user.id, { date: require('../src/services/daily-rules').dayKey(new Date(+start - 86400000)), steps: 20, dataOrigin: 'phone' }), /registration day/);
});
