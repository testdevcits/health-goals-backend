require('dotenv').config();
const env=require('../src/config/env');
const mongoose=require('mongoose');
const users=require('../src/models/user.model');
const {seed}=require('../src/services/discover-starter.service');
(async()=>{
 if(!env.useMongoDB)throw new Error('Persistent MongoDB is required');
 if(env.nodeEnv==='production'&&!process.argv.includes('--allow-production'))throw new Error('Production requires --allow-production');
 if(!process.argv.includes('--execute')){console.log('Preview only: 3 published programs, 3 active habits and 2 empty clubs. Existing starter entries are preserved. Run npm run db:seed:discover -- --execute to create missing content.');return;}
 await mongoose.connect(env.mongoUri,{serverSelectionTimeoutMS:10000});
 await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
 const admin=await users.User.findOne({$or:[{role:'ADMIN'},{email:{$in:env.adminEmails}}]}).lean();if(!admin)throw new Error('Create an admin account before seeding Discover');
 console.log(JSON.stringify({database:mongoose.connection.db.databaseName,...await seed(String(admin._id))},null,2));
})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
