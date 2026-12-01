const { AppError } = require('../middleware/error.middleware');
const { dayKey } = require('./daily-rules');
const fail = message => { throw new AppError(message, 400, { code: 'VALIDATION_ERROR' }); };
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value)) fail('A JSON object is required'); }
function text(value, field, max = 100, required = false) {
  if (typeof value !== 'string' || value.length > max || required && !value.trim()) fail(`${field} must be ${required ? 'a non-empty' : 'a'} string up to ${max} characters`);
  return value.trim();
}
function number(value, field, min, max, integer = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || integer && !Number.isSafeInteger(value)) fail(`${field} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
  return value;
}
const metrics = { steps: 'steps', active_minutes: 'minutes', distance: 'km', workout: 'minutes', sleep: 'minutes', hydration_liters: 'liters' };
function task(body, day = false) {
  object(body);
  const allowed = ['title','description','verificationType','metricType','targetValue','unit','rewardCoins',...(day ? ['dayNumber'] : [])];
  if (Object.keys(body).some(key => !allowed.includes(key))) fail('Unsupported task field');
  const out = { title: text(body.title, 'title', 120, true), description: text(body.description || '', 'description', 1000), verificationType: body.verificationType, metricType: body.metricType, targetValue: number(body.targetValue,'targetValue',0.001,100000000), rewardCoins: number(body.rewardCoins,'rewardCoins',0,10000,true) };
  if (!['health_connect','health_connect_workout','manual_check'].includes(out.verificationType)) fail('Invalid verificationType');
  if (!Object.hasOwn(metrics,out.metricType)) fail('Unsupported metricType');
  const aliases = { count: 'steps', min: 'minutes', mins: 'minutes' };
  out.unit = aliases[body.unit] || body.unit;
  if (out.unit !== metrics[out.metricType]) fail(`unit must be ${metrics[out.metricType]}`);
  if (out.metricType === 'hydration_liters' && out.verificationType !== 'manual_check') fail('Hydration supports manual_check only');
  if (out.verificationType === 'health_connect_workout' && !['workout','active_minutes'].includes(out.metricType)) fail('Workout verification requires workout or active_minutes');
  if (out.metricType === 'steps' && !Number.isSafeInteger(out.targetValue)) fail('Step target must be a whole number');
  if (day) out.dayNumber = number(body.dayNumber,'dayNumber',1,90,true);
  return out;
}
function content(kind, body) {
  object(body);
  const common = ['title','subtitle','emoji','sortOrder'];
  const allowed = kind === 'programs' ? [...common,'slug','description','buttonText','color','durationDays','dailyMinutes','dailyLabel','level','goalTag','included','isPublished','days'] : kind === 'habits' ? [...common,'description','tag','durationMinutes','verificationType','metricType','targetValue','unit','rewardCoins','goalTags','isActive'] : ['sortOrder','name','description','category','city','goalTag','imageUrl','isFeatured','maxMembers','isActive','status'];
  if (Object.keys(body).some(key => !allowed.includes(key))) fail('Unsupported Discover field');
  const out = {};
  for (const key of ['title','name','slug','subtitle','emoji','description','buttonText','dailyLabel','goalTag','tag','imageUrl']) if (body[key] !== undefined) out[key] = text(body[key],key,key === 'description' ? 2000 : key === 'imageUrl' ? 2048 : 200,['title','name','slug'].includes(key));
  for (const key of ['isPublished','isActive','isFeatured']) if (body[key] !== undefined) { if (typeof body[key] !== 'boolean') fail(`${key} must be boolean`); out[key] = body[key]; }
  out.sortOrder = number(body.sortOrder ?? 0,'sortOrder',0,100000,true);
  if (kind === 'programs') {
    text(out.title,'title',120,true);text(out.slug,'slug',100,true);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(out.slug)) fail('slug must use lowercase letters, numbers and hyphens');
    out.durationDays = number(body.durationDays,'durationDays',1,90,true);
    out.dailyMinutes = number(body.dailyMinutes ?? 0,'dailyMinutes',0,1440,true);
    if (!['Easy','Beginner','Intermediate','All levels'].includes(body.level)) fail('Invalid level'); out.level = body.level;
    if (body.color !== undefined && (typeof body.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(body.color))) fail('color must be a hex color'); out.color = body.color || '#4F46E5';
    if (!Array.isArray(body.included || []) || (body.included || []).length > 20) fail('included must contain at most 20 bullets'); out.included = (body.included || []).map(item => text(item,'included',300,true));
    if (!Array.isArray(body.days) || body.days.length > out.durationDays) fail('days must fit durationDays');
    out.days = body.days.map(item => task(item,true)).sort((a,b) => a.dayNumber-b.dayNumber);
    if (out.days.some((item,index) => item.dayNumber !== index+1)) fail('Days must be consecutive starting at 1');
    out.isPublished = body.isPublished ?? false;
    if (out.isPublished && out.days.length !== out.durationDays) fail('Published programs require a task for every day');
    out.rewardCoinsTotal = out.days.reduce((sum,item) => sum+item.rewardCoins,0);
  } else if (kind === 'habits') {
    Object.assign(out,task(Object.fromEntries(['title','verificationType','metricType','targetValue','unit','rewardCoins'].map(key => [key,body[key]]))));
    out.durationMinutes = number(body.durationMinutes,'durationMinutes',1,1440,true);
    if (!Array.isArray(body.goalTags || []) || (body.goalTags || []).length > 20) fail('Invalid goalTags'); out.goalTags = (body.goalTags || []).map(value => text(value,'goalTags',80,true)); out.isActive = body.isActive ?? true;
  } else {
    text(out.name,'name',120,true);
    if (!['city','goal'].includes(body.category)) fail('category must be city or goal'); out.category=body.category;
    out.city = body.city == null ? null : text(body.city,'city',100,true);
    if (out.category === 'city' && !out.city) fail('City is required for city clubs');
    out.status = body.status || 'ACTIVE'; if (!['ACTIVE','SUSPENDED'].includes(out.status)) fail('Invalid club status');
    out.maxMembers = number(body.maxMembers ?? 500,'maxMembers',1,100000,true); out.isActive=body.isActive ?? true; out.isFeatured=body.isFeatured ?? false;
    if (out.imageUrl && !/^https:\/\//i.test(out.imageUrl)) fail('imageUrl must use HTTPS');
  }
  return out;
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+new Date(value)) || dayKey(`${value}T00:00:00+05:30`) !== value) fail('Invalid activity date');
  return value;
}
function page(params={}) {
  const read=(value,fallback,max)=>{const n=value===undefined?fallback:Number(value);if(!Number.isSafeInteger(n)||n<1||n>max)fail('Invalid pagination');return n;};
  return {page:read(params.page,1,100000),limit:read(params.limit,20,100)};
}
module.exports={content,task,date,page,number,text,object,fail};
