const {test}=require('node:test');
const assert=require('node:assert/strict');
const uri=process.env.DISCOVER_TEST_MONGO_URI;
if(!uri)test('Discover Mongo transactions require DISCOVER_TEST_MONGO_URI',{skip:true},()=>{});
else {
 process.env.USE_MONGODB='true';process.env.JWT_SECRET='discover-mongo';process.env.JWT_REFRESH_SECRET='discover-mongo-refresh';
 const mongoose=require('mongoose');
 const crypto=require('crypto');
 const service=require('../src/services/discover.service');
 const store=require('../src/models/discover.model');
 const users=require('../src/models/user.model');
 const wallet=require('../src/models/wallet.model');
 const {dayKey}=require('../src/services/daily-rules');
 test('Mongo completion rollback, concurrent retry uniqueness, cap atomicity and club capacity',async()=>{
  // Always allocate a fresh test database, regardless of the URI's database path.
  const database=`discover_test_${crypto.randomBytes(8).toString('hex')}`;
  await mongoose.connect(uri,{dbName:database,serverSelectionTimeoutMS:10000});
  try {
   await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
   const user=await users.createUser({name:'Test',email:'discover@example.test',passwordHash:'test'});
   const second=await users.createUser({name:'Second',email:'second@example.test',passwordHash:'test'});
   const habit=await service.adminSave('habits',null,{title:'Water',durationMinutes:5,verificationType:'manual_check',metricType:'hydration_liters',targetValue:2.5,unit:'liters',rewardCoins:10},user.id);
   const body={activityDate:dayKey(new Date()),idempotencyKey:'mongo-test'};
   const put=store.put;let injected=false;
   store.put=async(name,...args)=>{if(name==='completions'&&!injected){injected=true;throw new Error('Injected post-wallet failure');}return put(name,...args);};
   try{await assert.rejects(service.complete('habit',habit.id,user.id,null,body),/Injected/);}finally{store.put=put;}
   assert.equal((await wallet.findWallet(user.id)).availablePoints,0);
   assert.equal(await store.models.completions.countDocuments({}),0);
   assert.equal(await store.models.budgets.countDocuments({}),0);
   const results=await Promise.all([1,2,3,4].map(n=>service.complete('habit',habit.id,user.id,null,{...body,idempotencyKey:`retry-${n}`})));
   assert.equal(results.reduce((sum,r)=>sum+r.coinsCredited,0),10);
   assert.equal(await wallet.WalletTransaction.countDocuments({userId:user.id}),1);
   await service.updateSettings({dailyUserCap:10},user.id);
   const another=await service.adminSave('habits',null,{title:'Second',durationMinutes:5,verificationType:'manual_check',metricType:'hydration_liters',targetValue:2.5,unit:'liters',rewardCoins:10},user.id);
   await assert.rejects(service.complete('habit',another.id,user.id,null,body),/cap reached/);
   const club=await service.adminSave('clubs',null,{name:'One seat',category:'goal',maxMembers:1},user.id);
   const joins=await Promise.allSettled([service.membership(club.id,user.id,true),service.membership(club.id,second.id,true)]);
   assert.equal(joins.filter(r=>r.status==='fulfilled').length,1);
   assert.equal((await store.get('clubs',club.id)).memberCount,1);
  } finally {
   if(mongoose.connection.db?.databaseName===database)await mongoose.connection.db.dropDatabase();
   await mongoose.disconnect();
  }
 });
}
