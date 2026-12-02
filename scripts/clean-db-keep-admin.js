#!/usr/bin/env node
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

// Register every app model so the cleanup covers collections used by models
// even when a collection is empty or is not returned by a stale collection
// inventory. MongoDB's live inventory is also included to catch legacy data.
for (const modulePath of [
  '../src/models/user.model',
  '../src/models/health.model',
  '../src/models/device.model',
  '../src/models/daily-activity.model',
  '../src/models/wallet.model',
  '../src/models/discover.model',
  '../src/models/feed-post.model',
  '../src/models/task.model',
  '../src/models/reward.model',
  '../src/models/community.model',
  '../src/models/challenge.model',
  '../src/models/ticket-claim.model',
  '../src/models/partner.model',
  '../src/models/notification.model',
  '../src/models/audit.model',
  '../src/models/profile-question.model',
  '../src/services/coin-rules.service',
  '../src/services/otp.service',
  '../src/services/activity-ingestion.service',
  '../src/services/reward-engine.service',
  '../src/services/reward-rule.service'
]) require(modulePath);

const args = new Set(process.argv.slice(2));
const execute = args.has('--execute');
const allowProduction = args.has('--allow-production');
const allowNoAdmin = args.has('--allow-no-admin');
const confirmArg = process.argv.slice(2).find(value => value.startsWith('--confirm-db='));
const confirmedDatabase = confirmArg?.slice('--confirm-db='.length) || '';
const uri = process.env.MONGODB_URI;
const configuredAdminEmails = (process.env.ADMIN_EMAILS || '')
  .split(',').map(email => email.trim().toLowerCase()).filter(Boolean);

function getDatabaseName() {
  if (!uri) throw new Error('MONGODB_URI is missing. Add it to backend/.env.');
  const parsed = new URL(uri);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  if (!name) throw new Error('MONGODB_URI must include an explicit database name in its path.');
  return { name, host: parsed.hostname };
}

async function main() {
  const target = getDatabaseName();
  if (process.env.USE_MONGODB === 'false') throw new Error('USE_MONGODB=false; refusing to run against a non-MongoDB setup.');
  if (process.env.NODE_ENV === 'production' && !allowProduction) {
    throw new Error('NODE_ENV=production. Refusing to clean; --allow-production is additionally required.');
  }
  if (execute && confirmedDatabase !== target.name) {
    throw new Error(`Execution needs --confirm-db=${target.name} to match the selected database.`);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const existingCollections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map(collection => collection.name)
    .filter(name => !name.startsWith('system.'));
  const modelCollections = mongoose.modelNames()
    .map(modelName => mongoose.model(modelName).collection.collectionName);
  const collections = [...new Set([...existingCollections, ...modelCollections])].sort();
  const adminFilter = {
    $or: [
      { role: { $in: ['ADMIN', 'SUB_ADMIN'] } },
      ...(configuredAdminEmails.length ? [{ email: { $in: configuredAdminEmails } }] : [])
    ]
  };
  const userCollectionName = mongoose.model('User').collection.collectionName;
  const userCollectionExists = collections.includes(userCollectionName);
  const users = userCollectionExists ? db.collection(userCollectionName) : null;
  const adminCount = users ? await users.countDocuments(adminFilter) : 0;
  const nonAdminCount = users ? await users.countDocuments({ $nor: [adminFilter] }) : 0;

  console.log(`Target MongoDB: ${target.host}/${target.name}`);
  console.log(`Mode: ${execute ? 'EXECUTE' : 'DRY RUN (no data will be changed)'}`);
  console.log(`Admin accounts to preserve: ${adminCount}`);
  console.log(`Non-admin user accounts to delete: ${nonAdminCount}`);
  if (!adminCount && !allowNoAdmin) {
    throw new Error('No admin account matched. To explicitly clean a database without admins (all users will be deleted), add --allow-no-admin.');
  }

  const dataCollections = collections.filter(name => name !== userCollectionName);
  for (const name of dataCollections) {
    const count = await db.collection(name).countDocuments({});
    console.log(`  ${name}: ${count} document(s)${execute ? '' : ' (would clear)'}`);
  }

  if (!execute) {
    console.log('\nPREVIEW ONLY: nothing was deleted, including wallet history.');
    console.log('Review the collections above before executing.');
    console.log(`Run: node scripts/clean-db-keep-admin.js --execute --confirm-db=${target.name}${allowNoAdmin ? ' --allow-no-admin' : ''}`);
    return;
  }

  for (const name of dataCollections) {
    const result = await db.collection(name).deleteMany({});
    console.log(`Cleared ${name}: ${result.deletedCount} document(s).`);
  }
  const removedUsers = await users.deleteMany({ $nor: [adminFilter] });
  console.log(`Deleted non-admin users: ${removedUsers.deletedCount}.`);
  // Verify the live database rather than reporting success from delete counts.
  // A running sync/settlement worker can insert records during cleanup.
  const remaining = [];
  for (const name of dataCollections) {
    const count = await db.collection(name).countDocuments({});
    if (count) remaining.push(`${name}: ${count}`);
  }
  const remainingUsers = await users.countDocuments({ $nor: [adminFilter] });
  if (remainingUsers) remaining.push(`non-admin users: ${remainingUsers}`);
  if (remaining.length) {
    throw new Error(`Cleanup incomplete. Records remain or were recreated: ${remaining.join(', ')}. Pause API sync, settlement workers and seed jobs, then rerun cleanup against this same database.`);
  }
  console.log('Verified: wallets=0, wallettransactions=0, dailyactivities=0; all app data collections are empty.');
  console.log(`Preserved admin accounts: ${await users.countDocuments(adminFilter)}.`);
  console.log('Database clean completed. Matching admin accounts remain; every other app and legacy collection was cleared.');
}

main()
  .catch(error => {
    console.error(`Database clean stopped: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
