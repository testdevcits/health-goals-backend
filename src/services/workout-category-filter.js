const { AppError } = require('../middleware/error.middleware');
const WORKOUT_CATEGORIES = Object.freeze([
  'running', 'walking', 'cycling', 'strength', 'yoga', 'hiit', 'swimming',
  'circuit_training', 'hiking', 'weight_machines', 'bike_indoor', 'treadmill',
  'elliptical_trainer', 'dance', 'core', 'stretch',
]);
function workoutCategory(metricType) {
  if (typeof metricType !== 'string' || !metricType.startsWith('workout:')) return null;
  const category = metricType.slice(8);
  if (!WORKOUT_CATEGORIES.includes(category)) throw new AppError('Unsupported workout category', 400);
  return category;
}
function matchesMetric(row, metricType) {
  if (!metricType) return true;
  const category = workoutCategory(metricType);
  return category
    ? (row.metricType === 'workout' && row.activityType === category) || row.metricType === category
    : row.metricType === metricType;
}
module.exports = { WORKOUT_CATEGORIES, workoutCategory, matchesMetric };
