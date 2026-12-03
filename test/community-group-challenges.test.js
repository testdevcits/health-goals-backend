const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.USE_MONGODB='true';
process.env.JWT_SECRET='test';process.env.JWT_REFRESH_SECRET='test';
const mongoose=require('mongoose');
const community=require('../src/models/community.model');
const health=require('../src/models/health.model');
test('new Mongo group challenges appear in the group listing',async(t)=>{
 const userId='6b0d0fee9f3552ac2dabbab4',groupId='6b0e5d033185839e56ca3560';
 const stored=[];
 t.mock.method(community.Group,'findOne',async()=>({members:[{userId:new mongoose.Types.ObjectId(userId),joinedAt:new Date('2026-12-01')}]}));
 t.mock.method(community.Challenge,'create',async input=>{const doc=new community.Challenge(input);stored.push(doc.toObject());return doc;});
 t.mock.method(community.Challenge,'aggregate',async pipeline=>{
  const match=pipeline[0].$match;
  assert.ok(match.groupId instanceof mongoose.Types.ObjectId);
  return stored.filter(row=>row.groupId.constructor===match.groupId.constructor&&row.groupId.equals(match.groupId)).map(row=>({...row,participantCount:row.participants.length,joined:row.participants.some(id=>String(id)===userId)}));
 });
 t.mock.method(health.HealthRecord,'find',()=>({select:()=>({lean:async()=>[]})}));
 const created=await community.createChallenge(userId,{title:'Team steps',metricType:'steps',targetValue:5000,startsAt:new Date('2026-12-03T14:00:00Z'),endsAt:new Date('2026-12-06T14:00:00Z'),groupId});
 assert.equal(created.joined,true);assert.equal(created.joinable,false);
 const listed=await community.listChallenges(userId,groupId,new Date('2026-12-03T15:00:00Z'));
 assert.equal(listed.length,1);assert.equal(listed[0].id,created.id);
 assert.equal(listed[0].groupId,groupId);assert.equal(listed[0].joined,true);assert.equal(listed[0].participants,1);
 await assert.rejects(community.listChallenges('6b0d0fee9f3552ac2dabbab5',groupId),error=>error.statusCode===403);
});
