const store=require('../models/discover.model');
const {content}=require('./discover-validation');
const audit=require('../models/audit.model');
const env=require('../config/env');
const program=(id,title,days,metric,target,minutes,goal)=>({kind:'programs',id,body:{slug:id.replace(/^starter-/,''),title,emoji:metric==='workout'?'🧘':'🚶',subtitle:`A ${days}-day journey with a daily activity goal`,description:'Build a consistent routine. Sync your Health Connect activity each day and complete the scheduled task to earn bonus points.',buttonText:'Start Program',color:'#43765C',durationDays:days,dailyMinutes:minutes,dailyLabel:`${minutes}m`,level:'Beginner',goalTag:goal,included:['A daily activity target','Health Connect verification','Bonus points for completed days'],isPublished:true,sortOrder:days,days:Array.from({length:days},(_,i)=>({dayNumber:i+1,title:metric==='steps'?`Day ${i+1}: Walk ${target.toLocaleString()} steps`:`Day ${i+1}: Complete ${target} workout minutes`,description:'Record today’s activity in Health Connect, sync, then mark this task complete.',verificationType:'health_connect',metricType:metric,targetValue:target,unit:metric==='steps'?'steps':'minutes',rewardCoins:10}))}});
const catalog=[
 program('starter-daily-walking-7d','7-Day Walking Starter',7,'steps',5000,20,'general_fitness'),
 program('starter-habit-builder-21d','21-Day Walking Habit',21,'steps',8000,35,'general_fitness'),
 program('starter-movement-7d','7-Day Movement & Mobility',7,'workout',15,15,'stress_relief'),
 {kind:'habits',id:'starter-hydration',body:{emoji:'💧',title:'Daily Hydration Goal',subtitle:'Confirm your daily hydration goal',tag:'Daily',durationMinutes:5,verificationType:'manual_check',metricType:'hydration_liters',targetValue:2.5,unit:'liters',rewardCoins:5,goalTags:['general_fitness'],isActive:true,sortOrder:1}},
 {kind:'habits',id:'starter-short-walk',body:{emoji:'🚶',title:'Daily 2,000-Step Walk',subtitle:'Build movement into your day',tag:'Daily',durationMinutes:15,verificationType:'health_connect',metricType:'steps',targetValue:2000,unit:'steps',rewardCoins:10,goalTags:['general_fitness','lose_weight'],isActive:true,sortOrder:2}},
 {kind:'habits',id:'starter-movement-break',body:{emoji:'🌅',title:'10-Minute Movement Break',subtitle:'Complete a short workout recorded in Health Connect',tag:'Daily',durationMinutes:10,verificationType:'health_connect_workout',metricType:'active_minutes',targetValue:10,unit:'minutes',rewardCoins:10,goalTags:['general_fitness'],isActive:true,sortOrder:3}},
 {kind:'clubs',id:'starter-daily-walkers',body:{name:'Daily Walkers',description:'A public club for members building a regular walking routine.',category:'goal',goalTag:'general_fitness',maxMembers:500,isFeatured:true,isActive:true,status:'ACTIVE'}},
 {kind:'clubs',id:'starter-delhi-walkers',body:{name:'Delhi Walking Club',description:'Connect with members who enjoy walking in Delhi.',category:'city',city:'Delhi',goalTag:'walking',maxMembers:500,isFeatured:true,isActive:true,status:'ACTIVE'}}
];
async function seed(adminId){return store.transaction(async session=>{
 const created={programs:0,habits:0,clubs:0},skipped={programs:0,habits:0,clubs:0};
 for(const item of catalog){if(await store.get(item.kind,item.id,session)){skipped[item.kind]++;continue;}
  // Preserve an existing program with the same slug, including archived content.
  if(item.kind==='programs'&&(await store.list('programs',{slug:item.body.slug},session)).length){skipped.programs++;continue;}
  await store.put(item.kind,{...content(item.kind,item.body),_id:item.id,createdBy:adminId,updatedBy:adminId,archived:false,...(item.kind==='clubs'?{memberCount:0}:{})},session);created[item.kind]++;
 }
 if(env.useMongoDB)await audit.AuditLog.create([{userId:adminId,action:'DISCOVER_STARTER_CONTENT_ADDED',metadata:{created,skipped}}],{session});
 return {created,skipped};
});}
module.exports={seed,catalog};
