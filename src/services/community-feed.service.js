const crypto=require('crypto');
const env=require('../config/env');
const {AppError}=require('../middleware/error.middleware');
const model=require('../models/feed-post.model');
const groups=require('../models/community.model');
const users=require('../models/user.model');
const MAX_IMAGE=1536*1024,MAX_TOTAL=4608*1024;
const fail=(message,status=400,code='VALIDATION_ERROR')=>{throw new AppError(message,status,{code});};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function validate(body,scopedGroup){
 if(!object(body))fail('A post object is required');
 if(Object.keys(body).some(key=>!['message','emoji','groupId','visibility','activity','media'].includes(key)))fail('Unsupported post field');
 if(typeof body.message!=='string'||!body.message.trim())fail('Post message is required');
 if(body.message.trim().length>1000)fail('Post message must be at most 1000 characters');
 if(body.emoji!==undefined&&(typeof body.emoji!=='string'||[...body.emoji].length>16))fail('emoji must be a string of at most 16 Unicode characters');
 if(body.groupId!==undefined&&(typeof body.groupId!=='string'||!body.groupId.trim()||body.groupId.length>100))fail('Invalid groupId');
 if(scopedGroup&&body.groupId!==undefined&&body.groupId!==scopedGroup)fail('groupId must match the group in the URL');
 const groupId=scopedGroup||body.groupId||null;
 const visibility=body.visibility??(scopedGroup?'group':'public');
 if(!['public','group'].includes(visibility))fail('visibility must be public or group');
 if(visibility==='group'&&!groupId)fail('groupId is required for group visibility');
 let activity=null;
 if(body.activity!==undefined){const value=body.activity;
  if(!object(value)||Object.keys(value).some(key=>!['type','value','unit'].includes(key))||!['steps','workout','distance','calories'].includes(value.type)||typeof value.value!=='number'||!Number.isFinite(value.value)||value.value<=0||value.value>100000000)fail('activity requires a supported type and positive numeric value');
  const units={steps:'steps',workout:'mins',distance:'km',calories:'kcal'},aliases={count:'steps',min:'mins',minutes:'mins'};
  if(typeof value.unit!=='string'||(aliases[value.unit]||value.unit)!==units[value.type])fail(`activity unit must be ${units[value.type]}`);
  if(value.type==='steps'&&!Number.isSafeInteger(value.value))fail('Step milestone must be a whole number');
  activity={type:value.type,value:value.value,unit:units[value.type]};
 }
 if(body.media!==undefined&&(!Array.isArray(body.media)||body.media.length>3))fail('At most 3 image attachments are allowed');
 let total=0;
 const media=(body.media||[]).map(item=>{
  if(!object(item)||Object.keys(item).some(key=>!['type','url'].includes(key))||item.type!=='image'||typeof item.url!=='string')fail('Media must contain image objects with a URL');
  if(item.url.startsWith('data:')){
   const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item.url);
   if(!match||match[2].length%4!==0)fail('Image must be a valid JPEG, PNG or WebP base64 data URI');
   const bytes=Buffer.from(match[2],'base64');
   if(bytes.toString('base64')!==match[2])fail('Invalid base64 image');
   const mime=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg':bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':null;
   if(mime!==match[1])fail('Image content does not match its MIME type');
   if(bytes.length>MAX_IMAGE)fail('Each image must be at most 1.5 MiB');total+=bytes.length;
   return {type:'image',url:item.url};
  }
  let url;try{url=new URL(item.url);}catch{fail('Media URL must use HTTPS or a supported image data URI');}
  if(url.protocol!=='https:'||url.username||url.password||item.url.length>2048)fail('Media URL must use HTTPS without credentials, up to 2048 characters');
  const extension=/\.([a-z0-9]+)$/i.exec(url.pathname)?.[1]?.toLowerCase();
  if(extension&&!['jpg','jpeg','png','webp'].includes(extension))fail('Only JPEG, PNG or WebP image URLs are supported');
  return {type:'image',url:url.href};
 });
 if(total>MAX_TOTAL)fail('Total image data must be at most 4.5 MiB');
 return {message:body.message.trim(),emoji:(body.emoji||'').trim(),groupId,visibility,activity,media};
}
async function membership(groupId,userId){
 try{const group=await groups.getGroup(groupId,userId);if(!group.joined)fail('Join the group before viewing or publishing its feed',403,'FORBIDDEN');return group;}
 catch(error){if(error instanceof AppError){if(error.statusCode===404)error.details={code:'NOT_FOUND'};if(error.statusCode===403)error.details={code:'FORBIDDEN'};}throw error;}
}
async function create(userId,body,scopedGroup=null){
 const data=validate(body,scopedGroup);
 const group=data.groupId?await membership(data.groupId,userId):null;
 if(group?.private&&data.visibility==='public')fail('Private group posts must use group visibility',400);
 const author=await users.findUserById(userId);if(!author)fail('User not found',401,'UNAUTHENTICATED');
 const palette=['#4F46E5','#087F5B','#B45309','#BE185D','#0369A1'];
 const color=palette[crypto.createHash('sha256').update(String(userId)).digest()[0]%palette.length];
 const postId=env.useMongoDB?new(require('mongoose').Types.ObjectId)():crypto.randomUUID();
 const media=[];
 for(const [index,item]of data.media.entries()){
  if(item.url.startsWith('data:')){const uploaded=await require('./cloudinary.service').uploadFeedImage(item.url,`${postId}-${index}`);if(typeof uploaded.url!=='string'||!uploaded.url.startsWith('https://'))throw new AppError('Image upload did not return a secure URL',502);media.push({type:'image',url:uploaded.url});}
  else media.push(item);
 }
 // Recheck authorization after network uploads; do not persist after membership changes.
 if(data.groupId){const latest=await membership(data.groupId,userId);if(latest.private&&data.visibility==='public')fail('Private group posts must use group visibility');}
 const row=await model.create({...data,...(env.useMongoDB?{_id:postId}:{id:postId}),media,userId,authorName:author.name,initials:author.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase(),color});
 return model.dto(row,group?.name||null);
}
async function list(userId,params={},scopedGroup=null){
 const number=(value,fallback,max)=>{const n=value===undefined?fallback:Number(value);if(!Number.isSafeInteger(n)||n<1||n>max)fail('Invalid feed pagination');return n;};
 const page=number(params.page,1,100000),limit=number(params.limit,50,100);
 if(params.groupId!==undefined&&(typeof params.groupId!=='string'||!params.groupId||params.groupId.length>100))fail('Invalid groupId');
 if(scopedGroup&&params.groupId&&params.groupId!==scopedGroup)fail('groupId must match the group in the URL');
 const groupId=scopedGroup||params.groupId||null;
 const group=groupId?await membership(groupId,userId):null;
 const groupNames=new Map(group?[[groupId,group.name]]:[]);
 let rows;
 if(env.useMongoDB){
  let query;
  if(groupId)query={groupId};
  else{const publicGroups=await groups.Group.find({deletedAt:null,isPrivate:false}).select('_id name').lean();for(const g of publicGroups)groupNames.set(String(g._id),g.name);query={visibility:'public',$or:[{groupId:null},{groupId:{$in:publicGroups.map(g=>g._id)}}]};}
  rows=await model.FeedPost.find(query).sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit+1).lean().maxTimeMS(10000);
 }else{
  const activePublic=new Set(groups.memoryGroups.filter(g=>!g.deletedAt&&!g.isPrivate).map(g=>String(g.id)));
  for(const g of groups.memoryGroups)if(activePublic.has(String(g.id)))groupNames.set(String(g.id),g.name);
  rows=model.memory.filter(row=>groupId?String(row.groupId)===groupId:row.visibility==='public'&&(!row.groupId||activePublic.has(String(row.groupId)))).sort((a,b)=>+new Date(b.createdAt)-+new Date(a.createdAt)||String(b.id).localeCompare(String(a.id))).slice((page-1)*limit,page*limit+1);
 }
 return {posts:rows.slice(0,limit).map(row=>model.dto(row,groupNames.get(String(row.groupId))||null)),pagination:{page,limit,hasMore:rows.length>limit,nextPage:rows.length>limit?page+1:null}};
}
module.exports={create,list,validate};
