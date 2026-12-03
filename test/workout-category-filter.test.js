const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.USE_MONGODB='false';process.env.JWT_SECRET='test';process.env.JWT_REFRESH_SECRET='test';
const env=require('../src/config/env');
const health=require('../src/models/health.model');
const {WORKOUT_CATEGORIES}=require('../src/services/workout-category-filter');
const {buildQuery,list}=require('../src/services/admin-query.service');
const {chart}=require('../src/services/record-chart.service');
test('all 16 categories filter records and charts within user and date boundaries',async()=>{
 const initial=health.healthRecords.length;
 try{
  for(const category of WORKOUT_CATEGORIES){
   for(const [suffix,user,day,metric] of [['session','category-user','2026-11-04','workout'],['legacy','category-user','2026-11-04',category],['other','another-user','2026-11-04','workout'],['old','category-user','2026-10-04','workout']]){
    health.healthRecords.push({id:`${category}-${suffix}`,user_id:user,metric_type:metric,activityType:category,value:10,unit:'min',recorded_at:`${day}T08:00:00Z`});
   }
  }
  for(const category of WORKOUT_CATEGORIES){
   const params={userId:'category-user',metricType:`workout:${category}`,from:'2026-11-04',to:'2026-11-04'};
   const records=await list('records',params);
   assert.equal(records.total,2,category);assert.ok(records.items.every(row=>row.activityType===category));
   const trends=await chart('category-user',params);
   assert.equal(trends.items.reduce((sum,row)=>sum+row.count,0),2,category);
  }
  for(const metricType of ['workout:unknown','workout:'])assert.throws(()=>buildQuery('records',{metricType}),{statusCode:400});
 }finally{health.healthRecords.splice(initial);}
});
test('Mongo category query combines with search and reaches chart pipeline',async()=>{
 const account=require('../src/services/account-activity.service');
 const originalStart=account.activityStart;account.activityStart=async()=>null;
 const original=health.HealthRecord.aggregate;env.useMongoDB=true;
 try{
  const userId='507f1f77bcf86cd799439011';
  const params={userId,metricType:'workout:hiit',q:'health',source:'health_connect',from:'2026-11-04'};
  const {query}=buildQuery('records',params);
  assert.deepEqual(query.$and,[{$or:[{metricType:'workout',activityType:'hiit'},{metricType:'hiit'}]}]);
  assert.ok(query.$or.length);assert.equal(query.source,'health_connect');
  let match;health.HealthRecord.aggregate=pipeline=>{match=pipeline[0].$match;return {option:async()=>[]};};
  await chart(userId,params);
  assert.deepEqual(match.$and,query.$and);assert.equal(String(match.userId),userId);
  assert.equal(match.deleted.$ne,true);assert.ok(match.recordedAt.$gte instanceof Date);
 }finally{health.HealthRecord.aggregate=original;account.activityStart=originalStart;env.useMongoDB=false;}
});
