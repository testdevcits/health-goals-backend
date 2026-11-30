const users = require('../models/user.model');
const { dayKey } = require('./daily-rules');
const { AppError } = require('../middleware/error.middleware');

async function activityStart(userId) {
  const user = await users.findUserById(userId);
  if (!user?.createdAt) return null;
  return new Date(`${dayKey(user.createdAt)}T00:00:00+05:30`);
}

function assertActivityStart(payload, start) {
  if (start && [payload.recordedAt, payload.startTime].filter(Boolean).some(value => new Date(value) < start)) {
    throw new AppError('Activity cannot be earlier than the account registration day (Asia/Kolkata)', 400, { earliestActivityDate: dayKey(start) });
  }
}

module.exports = { activityStart, assertActivityStart };
