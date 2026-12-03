const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.USE_MONGODB='false';process.env.JWT_SECRET='test';process.env.JWT_REFRESH_SECRET='test';
const users=require('../src/models/user.model');
const community=require('../src/models/community.model');
const {attachChatGateway}=require('../src/socket/chat.gateway');
test('socket create/list/join shares validation and enforces group membership',async t=>{
 const owner=await users.createUser({name:'Owner',email:'socket-challenge@test.invalid',passwordHash:'test'});
 const group=await community.createGroup(owner.id,{name:'Socket team'});
 const events=new Map(),notifications=[];
 let connect;
 const io={use(){},on(event,handler){connect=handler;},to(room){return {emit(event,payload){notifications.push({room,event,payload});}};}};
 attachChatGateway(io);
 const socket={data:{claims:{sub:owner.id,authVersion:0,sessionExpiresAt:Math.floor(Date.now()/1000)+3600}},on(event,handler){events.set(event,handler);}};
 connect(socket);
 async function request(event,payload){let result;await events.get(event)(payload,data=>{result=data;});return result;}
 const payload={groupId:group.id,title:'Team walk',metricType:'steps',targetValue:5000,startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+86400000).toISOString()};
 const invalid=await request('group:challenge:create',{...payload,targetValue:0});assert.equal(invalid.ok,false);
 const created=await request('group:challenge:create',payload);assert.equal(created.ok,true);assert.equal(created.challenge.joined,true);
 const listed=await request('group:challenges',{groupId:group.id});assert.equal(listed.ok,true);assert.equal(listed.challenges[0].id,created.challenge.id);
 const joined=await request('group:challenge:join',{groupId:group.id,challengeId:created.challenge.id});assert.equal(joined.ok,true);
 assert.equal((await request('group:challenge:join',{groupId:group.id,challengeId:'missing'})).ok,false);
 assert.equal(notifications.length,2);assert.equal(notifications[0].event,'group:challenges:updated');
 t.mock.method(community,'getGroup',async()=>({joined:false}));
 for(const event of ['group:challenges','group:challenge:create','group:challenge:join'])assert.equal((await request(event,payload)).ok,false);
});
