const store = require('../models/discover.model');
const v = require('./discover-validation');
const env = require('../config/env');
const { AppError } = require('../middleware/error.middleware');
const { dayKey } = require('./daily-rules');
const wallet = require('../models/wallet.model');
const users = require('../models/user.model');
const audit = require('../models/audit.model');
const DAY = 86400000;
const defaults = { dailyUserCap: 200, dailyGlobalCap: 100000 };
const error = (message,status=400) => { throw new AppError(message,status); };
const dto = row => { if (!row) return null; const { _id, __v, ...rest } = row; return { id: _id, ...rest }; };
const key = (...parts) => parts.join(':');
const midnight = date => new Date(`${date}T00:00:00+05:30`);
async function required(kind,id,session) { const row=await store.get(kind,id,session); if(!row || row.archived)error('Discover item not found',404);return row; }
async function adminSave(kind,id,body,adminId) {
  v.object(body);
  return store.transaction(async session => {
    const previous=id?await required(kind,id,session):null;
    // Only editable content is merged; request metadata cannot overwrite ownership/counters.
    let merged=body;
    if(previous){const { _id,__v,createdAt,updatedAt,createdBy,updatedBy,archived,memberCount,rewardCoinsTotal,...editable }=previous;merged={...editable,...body};}
    const data=v.content(kind,merged);
    if(kind==='programs'){
      const duplicate=(await store.list(kind,{slug:data.slug},session)).find(row=>row._id!==id);
      if(duplicate)error('Program slug already exists',409);
    }
    if(kind==='clubs' && previous && data.maxMembers<(previous.memberCount||0))error('maxMembers cannot be below current membership',409);
    const row=await store.put(kind,{...previous,...data,_id:id||store.id(),createdBy:previous?.createdBy||adminId,updatedBy:adminId,archived:false,...(kind==='clubs'?{memberCount:previous?.memberCount||0}:{})},session);
    if(env.useMongoDB)await audit.AuditLog.create([{userId:adminId,action:`DISCOVER_${kind.toUpperCase()}_SAVED`,metadata:{id:row._id}}],{session});
    return {...dto(row),...(kind==='programs'&&!previous?{totalEnrollments:0}:{})};
  });
}
async function archive(kind,id,adminId){return store.transaction(async session=>{const row=await required(kind,id,session);await store.put(kind,{...row,archived:true,isPublished:false,isActive:false,updatedBy:adminId},session);if(env.useMongoDB)await audit.AuditLog.create([{userId:adminId,action:'DISCOVER_ARCHIVED',metadata:{kind,id}}],{session});return {id};});}
async function replaceDays(id,body,adminId){v.object(body);if(Object.keys(body).some(k=>k!=='days'))v.fail('Only days is accepted');return adminSave('programs',id,{days:body.days},adminId);}
function enrollmentInfo(enrollment,now){
 if(!enrollment)return {isEnrolled:false,status:null,currentDay:0,completedDays:0,startedAt:null};
 const elapsed=Math.max(0,Math.floor((+midnight(dayKey(now)) - +midnight(enrollment.startDate))/DAY));
 const currentDay=Math.min(enrollment.durationDays,elapsed+1);
 return {isEnrolled:true,status:enrollment.completedDays.length===enrollment.durationDays?'COMPLETED':'ACTIVE',currentDay,completedDays:enrollment.completedDays.length,startedAt:enrollment.startedAt};
}
async function programView(row,userId,detail=false,now=new Date()){
 const enrollment=await store.get('enrollments',key(userId,row._id));
 const info=enrollmentInfo(enrollment,now);
 const data=dto(row);delete data.days;
 if(enrollment){data.durationDays=enrollment.durationDays;data.rewardCoinsTotal=enrollment.days.reduce((n,d)=>n+d.rewardCoins,0);}
 if(detail)data.days=(enrollment?.days||row.days).map(day=>{const completed=enrollment?.completedDays.find(item=>item.dayNumber===day.dayNumber);const scheduled=enrollment?dayKey(new Date(+midnight(enrollment.startDate)+(day.dayNumber-1)*DAY)):null;return {...day,status:completed?'COMPLETED':scheduled===dayKey(now)?'AVAILABLE':'LOCKED',completedAt:completed?.completedAt||null,activityDate:scheduled};});
 return {...data,enrollment:info};
}
function paginate(items,params){const {page,limit}=v.page(params);const total=items.length;return {items:items.slice((page-1)*limit,page*limit),pagination:{page,limit,total,hasMore:page*limit<total}};}
async function list(kind,params={},userId=null,admin=false){
 for(const field of ['city','goal','goalTag','q','level','category','status'])if(params[field]!==undefined)v.text(params[field],field,200);
 let rows=(await store.list(kind,{archived:false})).filter(row=>admin || (kind==='programs'?row.isPublished:kind==='habits'?row.isActive:row.isActive&&row.status==='ACTIVE'));
 rows=rows.filter(row=>(!params.city||row.city===params.city)&&(!params.level||row.level===params.level)&&(!params.category||params.category==='all'||row.category===params.category)&&(!params.goalTag&&!params.goal||row.goalTag===(params.goalTag||params.goal)||row.goalTags?.includes(params.goalTag||params.goal))&&(!params.q||`${row.name||row.title} ${row.description||''}`.toLowerCase().includes(params.q.toLowerCase())));
 if(admin&&params.status&&params.status!=='all'){
  if(kind==='programs'&&!['published','draft'].includes(params.status.toLowerCase()))v.fail('Invalid program status');
  rows=rows.filter(row=>kind==='programs'?(params.status.toLowerCase()==='published'?row.isPublished:!row.isPublished):row.status===params.status);
 }
 rows.sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0)||String(a._id).localeCompare(String(b._id)));
 const result=paginate(rows,params);
 result.items=await Promise.all(result.items.map(async row=>{
  if(admin){const item=dto(row);if(kind==='programs'){const enrollments=await store.list('enrollments',{programId:row._id});const completions=await store.list('completions',{entityId:row._id,kind:'program'});item.enrollmentsCount=enrollments.length;item.totalEnrollments=enrollments.length;item.activeEnrollments=enrollments.filter(e=>e.completedDays.length<e.durationDays).length;item.completionRate=enrollments.length?100*enrollments.filter(e=>e.completedDays.length===e.durationDays).length/enrollments.length:0;item.coinsDistributed=completions.reduce((sum,c)=>sum+c.rewardCoins,0);}if(kind==='habits')item.completionsToday=(await store.list('completions',{entityId:row._id,kind:'habit',activityDate:dayKey(new Date())})).length;return item;}
  if(kind==='programs')return programView(row,userId);
  if(kind==='habits')return {...dto(row),completedToday:Boolean(await store.get('completions',key('habit',userId,row._id,dayKey(new Date()))))};
  const membership=await store.get('memberships',key(userId,row._id));return {...dto(row),isJoined:Boolean(membership?.active),weeklyStepsAvg:await clubAverage(row._id)};
 }));
 return result;
}
async function clubAverage(clubId){
 const members=(await store.list('memberships',{clubId,active:true}));if(!members.length)return 0;
 const ids=members.map(m=>m.userId),from=new Date(Date.now()-7*DAY);
 const health=require('../models/health.model');
 let records;
 if(env.useMongoDB){const mongoose=require('mongoose');records=await health.HealthRecord.find({userId:{$in:ids.map(id=>new mongoose.Types.ObjectId(id))},metricType:'steps',recordedAt:{$gte:from,$lte:new Date()},deleted:{$ne:true}}).select('value').lean();}
 else records=(await health.listAdmin()).filter(row=>ids.includes(String(row.userId))&&row.metricType==='steps'&&!row.deleted&&new Date(row.recordedAt)>=from&&new Date(row.recordedAt)<=new Date());
 return Math.round(records.reduce((sum,r)=>sum+Number(r.value),0)/members.length);
}
async function detail(id,userId){const row=await required('programs',id);if(!row.isPublished)error('Program not found',404);return programView(row,userId,true);}
async function start(id,userId,body={}){
 v.object(body);if(Object.keys(body).some(k=>k!=='startDate'))v.fail('Unsupported start field');
 return store.transaction(async session=>{
  const row=await required('programs',id,session);if(!row.isPublished)error('Program is not published',409);
  const enrollmentId=key(userId,id);let enrollment=await store.get('enrollments',enrollmentId,session);const created=!enrollment;
  if(!enrollment){const startDate=v.date(body.startDate||dayKey(new Date()));if(startDate!==dayKey(new Date()))error('Programs must start today (Asia/Kolkata)');if(row.days.length!==row.durationDays)error('Program tasks are incomplete',409);enrollment=await store.put('enrollments',{_id:enrollmentId,userId,programId:id,startDate,startedAt:new Date(),durationDays:row.durationDays,days:row.days,completedDays:[]},session);}
  const info=enrollmentInfo(enrollment,new Date());const task=enrollment.days.find(item=>item.dayNumber===info.currentDay);
  return {created,enrollmentId,programId:id,...info,todayTask:task};
 });
}
async function membership(id,userId,join){return store.transaction(async session=>{
 // Leaving an inactive/archived club remains possible.
 const club=await store.get('clubs',id,session);if(!club)error('Club not found',404);
 if(join&&(club.archived||!club.isActive||club.status!=='ACTIVE'))error('Club is unavailable',409);
 const memberId=key(userId,id),old=await store.get('memberships',memberId,session);
 if(Boolean(old?.active)!==join){if(join&&club.memberCount>=club.maxMembers)error('Club is full',409);club.memberCount=Math.max(0,(club.memberCount||0)+(join?1:-1));await store.put('clubs',club,session);await store.put('memberships',{...old,_id:memberId,userId,clubId:id,active:join,joinedAt:join?new Date():old?.joinedAt,leftAt:join?null:new Date()},session);if(join)await store.put('clubJoins',{_id:store.id(),userId,clubId:id},session);}
 return {clubId:id,isJoined:join,memberCount:club.memberCount||0};
});}
async function settings(){return dto(await store.get('settings','global'))||{id:'global',...defaults};}
async function updateSettings(body,adminId){v.object(body);if(!Object.keys(body).length||Object.keys(body).some(k=>!Object.hasOwn(defaults,k)))v.fail('Use dailyUserCap and dailyGlobalCap');for(const [field,n]of Object.entries(body))v.number(n,field,0,100000000,true);return store.transaction(async session=>{const old=await store.get('settings','global',session);const row=await store.put('settings',{...defaults,...old,...body,_id:'global',updatedBy:adminId},session);if(env.useMongoDB)await audit.AuditLog.create([{userId:adminId,action:'DISCOVER_CAPS_UPDATED',metadata:body}],{session});return dto(row);});}
async function verify(task,userId,date,body,session){
 if(body.source!==undefined&&!['health_connect','manual_check','app'].includes(body.source))v.fail('Invalid source');
 if(body.observedValue!==undefined)v.number(body.observedValue,'observedValue',0,100000000);
 if(body.unit!==undefined){const unit={min:'minutes',mins:'minutes',count:'steps'}[body.unit]||body.unit;if(unit!==task.unit)v.fail(`unit must be ${task.unit}`);}
 if(task.verificationType==='manual_check')return;
 if(body.source!=='health_connect')error('Health Connect source is required');
 const health=require('../models/health.model');const from=midnight(date),to=new Date(+from+DAY);
 const metric=task.verificationType==='health_connect_workout'?'workout':task.metricType;
 let rows;
 if(env.useMongoDB)rows=(await health.HealthRecord.find({userId,metricType:metric,source:'health_connect',deleted:{$ne:true},recordedAt:{$gte:from,$lt:to}}).session(session).lean()).map(health.toHealthRecord);
 else rows=(await health.listAdmin()).filter(row=>String(row.userId)===userId&&row.metricType===metric&&row.source==='health_connect'&&!row.deleted&&new Date(row.recordedAt)>=from&&new Date(row.recordedAt)<to);
 if(body.healthRecordIds!==undefined){if(!Array.isArray(body.healthRecordIds)||body.healthRecordIds.length>100||body.healthRecordIds.some(id=>typeof id!=='string')||new Set(body.healthRecordIds).size!==body.healthRecordIds.length)v.fail('Invalid healthRecordIds');const ids=new Set(body.healthRecordIds);if(ids.size&&rows.filter(row=>ids.has(String(row.id))).length!==ids.size)error('Health records must belong to this user, activity date and metric');if(ids.size)rows=rows.filter(row=>ids.has(String(row.id)));}
 const observed=rows.reduce((sum,row)=>sum+(metric==='workout'&&row.startTime&&row.endTime?Math.max(0,+new Date(row.endTime)-+new Date(row.startTime))/60000:Number(row.value)),0);
 if(observed<task.targetValue)error('Synced Health Connect activity has not reached the target',409);
}
async function reserve(userId,date,amount,session){
 if(!amount)return;
 const current=await store.get('settings','global',session);
 const caps={...defaults,...current};
 // Writing settings serializes cap edits with awards, including the first award.
 await store.put('settings',{...caps,_id:'global',revision:(current?.revision||0)+1},session);
 for(const [scope,limit]of [[`user:${userId}`,caps.dailyUserCap],['global',caps.dailyGlobalCap]]){
  const id=key(scope,date),budget=await store.get('budgets',id,session)||{_id:id,amount:0};if(budget.amount+amount>limit)error('Discover daily coin cap reached',409);await store.put('budgets',{...budget,amount:budget.amount+amount},session);
 }
}
async function complete(kind,id,userId,dayNumber,body){
 v.object(body);
 if(Object.keys(body).some(k=>!['activityDate','source','observedValue','unit','healthRecordIds','idempotencyKey'].includes(k)))v.fail('Unsupported completion field');
 v.text(body.idempotencyKey,'idempotencyKey',200,true);
 const date=v.date(body.activityDate);
 if(date!==dayKey(new Date()))error('Only today\'s activity can be completed (Asia/Kolkata)');
 if(kind==='program')v.number(dayNumber,'dayNumber',1,90,true);
 const accountStart=await require('./account-activity.service').activityStart(userId);if(!accountStart)error('User not found',404);if(midnight(date)<accountStart)error('Activity predates registration');
 return store.transaction(async session=>{
  const completionId=key(kind,userId,id,kind==='program'?dayNumber:date);
  const existing=await store.get('completions',completionId,session);
  if(existing)return {...existing.result,coinsCredited:0,duplicate:true,walletBalance:(await wallet.findWallet(userId)).availablePoints};
  const row=await required(kind==='program'?'programs':'habits',id,session);
  if(kind==='program'?!row.isPublished:!row.isActive)error('Discover activity is unavailable',409);
  let task=row,enrollment;
  if(kind==='program'){
   enrollment=await store.get('enrollments',key(userId,id),session);if(!enrollment)error('Enroll in the program first',409);
   const scheduled=dayKey(new Date(+midnight(enrollment.startDate)+(dayNumber-1)*DAY));
   task=enrollment.days.find(d=>d.dayNumber===dayNumber);if(!task||scheduled!==date)error('This program day is locked',409);
  }
  await verify(task,userId,date,body,session);
  await reserve(userId,date,task.rewardCoins,session);
  const completedAt=new Date();
  if(enrollment){enrollment.completedDays.push({dayNumber,completedAt,activityDate:date});await store.put('enrollments',enrollment,session);}
  let balance=(await wallet.findWallet(userId)).availablePoints;
  if(task.rewardCoins){const credit=await wallet.createTransaction({userId,type:'BONUS',amount:task.rewardCoins,referenceType:kind==='program'?'DISCOVER_PROGRAM':'DISCOVER_HABIT',referenceId:completionId,description:kind==='program'?`Completed Day ${dayNumber}: ${row.title}`:`Completed habit: ${row.title}`,idempotencyKey:`discover:${completionId}`},session);balance=credit.transaction.balanceAfter;}
  const result=kind==='program'?{programId:id,dayNumber,status:'COMPLETED',coinsCredited:task.rewardCoins,walletBalance:balance,nextDay:dayNumber<enrollment.durationDays?dayNumber+1:null,programCompleted:enrollment.completedDays.length===enrollment.durationDays}:{habitId:id,activityDate:date,completedToday:true,coinsCredited:task.rewardCoins,walletBalance:balance};
  await store.put('completions',{_id:completionId,userId,kind,entityId:id,slot:String(kind==='program'?dayNumber:date),activityDate:date,rewardCoins:task.rewardCoins,clientKey:body.idempotencyKey,result},session);
  return result;
 });
}
async function analytics(){
 const [enrollments,completions,joins]=await Promise.all([store.list('enrollments'),store.list('completions'),store.list('clubJoins')]);
 const today=dayKey(new Date());return {totalProgramEnrollments:enrollments.length,dailyHabitCompletionsToday:completions.filter(c=>c.kind==='habit'&&c.activityDate===today).length,publicGroupJoins7d:joins.filter(m=>new Date(m.createdAt)>=new Date(Date.now()-7*DAY)).length,totalBonusCoinsIssued:completions.reduce((n,c)=>n+c.rewardCoins,0),caps:await settings()};
}
async function home(userId,params){const [programs,clubs,habits]=await Promise.all([list('programs',{goal:params.goal,limit:10},userId),list('clubs',{city:params.city,goal:params.goal,limit:10},userId),list('habits',{goal:params.goal,limit:10},userId)]);return {programs:programs.items,publicGroups:clubs.items,quickHabits:habits.items};}
module.exports={adminSave,archive,replaceDays,list,detail,start,membership,settings,updateSettings,complete,analytics,home};
