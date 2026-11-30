const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.USE_MONGODB='false';process.env.JWT_SECRET='test';process.env.JWT_REFRESH_SECRET='test';
const service=require('../src/services/challenge.service');
const model=require('../src/models/challenge.model');
const health=require('../src/models/health.model');
test('challenge metrics validate, retain units and calculate rankings without rounding distance to whole km',async()=>{
 const definitions=[['steps','steps',100000,100000],['distance','km',50,25.25],['calories','kcal',15000,15000],['active_minutes','mins',600,600]];
 for(const [metric,unit,target,value] of definitions){
  const input={title:`Test ${metric}`,metric,targetValue:target,month:'2026-11',winnerMode:'TOP_N',winnersCount:1};
  const row=await service.create(input,'admin');
  assert.equal(row.metric,metric.toUpperCase());assert.equal(row.unit,unit);assert.equal(row.metricType,metric);
  const stored=model.memoryChallenges.find(item=>String(item.id)===row.id);
  stored.participants=[{userId:'metric-user'},{userId:'empty-user'}];
  health.healthRecords.push({id:`metric-${metric}`,user_id:'metric-user',metric_type:metric,value,unit,source:'health_connect',metadata:{aggregation:'daily_total'},recorded_at:'2026-11-15T07:00:00Z'});
  health.healthRecords.push({id:`deleted-${metric}`,user_id:'metric-user',metric_type:metric,value:999999,unit,deleted:true,recorded_at:'2026-11-15T07:00:00Z'});
  const result=await model.progressFor([stored],new Date('2026-11-30T12:00:00Z'));
  assert.equal(result.get(`${row.id}:metric-user`),value);
  const ranking=result.get(`${row.id}:leaderboard`);
  assert.equal(ranking[0].userId,'metric-user');assert.equal(ranking[1].value,0);
  assert.equal(ranking[0].achieved,value>=target);
  stored.status='PUBLISHED';stored.rewardPoints=3;
 }
 const notices=[];
 const finalized=await model.finalizeDue(new Date('2026-12-01T00:00:00Z'),async(userId,input)=>notices.push({userId,...input}));
 assert.equal(finalized.finalized,4);
 assert.equal(notices.filter(item=>item.title.startsWith('You won')).length,4);
 assert.equal((await require('../src/models/wallet.model').findWallet('metric-user')).availablePoints,12);
 await model.finalizeDue(new Date('2026-12-01T00:00:00Z'));
 assert.equal((await require('../src/models/wallet.model').findWallet('metric-user')).availablePoints,12);
 assert.equal(service.validate({metric:'distance',targetValue:0.25},true).targetValue,0.25);
 assert.equal(service.validate({metric:' distance '},true).metric,'DISTANCE');
 assert.throws(()=>service.validate({metric:'invalid'},true),error=>error.message.includes('Distance (km)')&&error.details.supportedMetrics.includes('DISTANCE'));
 assert.throws(()=>service.validate({metric:'unknown'},true));
 assert.throws(()=>service.validate({targetValue:0},true));
});
