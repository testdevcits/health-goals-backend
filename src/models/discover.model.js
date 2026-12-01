const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../config/env');
// Separate collections keep Discover independent of community groups.
const definitions = {
  programs: { slug: { type: String, unique: true }, archived: Boolean, isPublished: Boolean, sortOrder: Number },
  habits: { archived: Boolean, isActive: Boolean, sortOrder: Number },
  clubs: { archived: Boolean, isActive: Boolean, status: String },
  enrollments: { userId: String, programId: String },
  completions: { userId: String, kind: String, entityId: String, slot: String, activityDate: String, rewardCoins: Number },
  memberships: { userId: String, clubId: String, joinedAt: Date, active: Boolean },
  clubJoins: { userId: String, clubId: String },
  budgets: { amount: Number }, settings: { dailyUserCap: Number, dailyGlobalCap: Number }
};
const models = {}, memory = {};
for (const [name, fields] of Object.entries(definitions)) {
  const schema = new mongoose.Schema({ _id: { type: String, default: () => crypto.randomUUID() }, ...fields }, { strict: false, timestamps: true });
  if (name === 'enrollments') schema.index({ userId: 1, programId: 1 }, { unique: true });
  if (name === 'completions') { schema.index({ userId: 1, kind: 1, entityId: 1, slot: 1 }, { unique: true }); schema.index({ activityDate: 1, kind: 1 }); }
  if (name === 'memberships') schema.index({ userId: 1, clubId: 1 }, { unique: true });
  if (name === 'clubJoins') schema.index({ createdAt: -1 });
  if (['programs','habits','clubs'].includes(name)) schema.index({ archived: 1, createdAt: -1 });
  models[name] = mongoose.model(`Discover_${name}`, schema, `discover_${name}`);
  memory[name] = new Map();
}
const clone = value => value == null ? value : structuredClone(value);
async function get(name, id, session) {
  return env.useMongoDB ? models[name].findById(id).session(session || null).lean() : clone(memory[name].get(id) || null);
}
async function list(name, filter = {}, session) {
  if (env.useMongoDB) return models[name].find(filter).session(session || null).lean().maxTimeMS(10000);
  return [...memory[name].values()].filter(row => Object.entries(filter).every(([key,value]) => row[key] === value)).map(clone);
}
async function put(name, row, session) {
  row = { ...row, updatedAt: new Date(), createdAt: row.createdAt || new Date() };
  if (env.useMongoDB) await models[name].replaceOne({ _id: row._id }, row, { upsert: true, session, runValidators: true });
  else memory[name].set(row._id, clone(row));
  return row;
}
let queue = Promise.resolve();
async function transaction(run) {
  if (env.useMongoDB) {
    try { return await mongoose.connection.transaction(run); }
    catch (error) { if (error.code !== 11000) throw error; return mongoose.connection.transaction(run); }
  }
  const previous = queue; let release; queue = new Promise(resolve => { release = resolve; });
  await previous;
  const snapshots = Object.fromEntries(Object.entries(memory).map(([name,rows]) => [name, clone(rows)]));
  try { return await run(null); }
  catch (error) { for (const name of Object.keys(memory)) memory[name] = snapshots[name]; throw error; }
  finally { release(); }
}
module.exports = { models, get, list, put, transaction, id: () => crypto.randomUUID() };
