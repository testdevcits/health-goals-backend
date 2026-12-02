const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.USE_MONGODB='false';process.env.JWT_SECRET='test';process.env.JWT_REFRESH_SECRET='test';
const model=require('../src/models/challenge.model');
const community=require('../src/models/community.model');
test('public challenges remain visible to users who never joined, with joining restricted',async()=>{
 const now=new Date('2026-12-02T12:00:00Z');
 const base={title:'Visibility',metric:'STEPS',targetValue:100,month:'2026-11',startsAt:new Date('2026-11-01'),endsAt:new Date('2026-12-01'),participants:[{userId:'joined-user'}]};
 try {
  for(const status of ['PUBLISHED','PAUSED','ENDED','DRAFT'])model.memoryChallenges.push({...base,id:`visibility-${status}`,status});
  community.memoryChallenges.push({id:'legacy-ended',title:'Legacy',status:'ENDED',metricType:'steps',targetValue:100,startsAt:base.startsAt,endsAt:base.endsAt,participants:[]});
  const items=await model.communityChallengesForUser('new-user',now);
  for(const status of ['PUBLISHED','PAUSED','ENDED']){
   const item=items.find(row=>row.id===`visibility-${status}`);
   assert.ok(item);assert.equal(item.joined,false);assert.equal(item.joinable,false);assert.equal(item.currentValue,0);
   assert.ok(await model.getUserChallenge(item.id,'new-user',now));
  }
  assert.equal(items.some(row=>row.id==='visibility-DRAFT'),false);
  assert.ok(items.some(row=>row.id==='legacy-ended'));
  assert.equal((await model.join('visibility-PUBLISHED','new-user',now)).error,'This challenge is outside its join period');
 } finally {model.memoryChallenges.length=0;community.memoryChallenges.length=0;}
});
