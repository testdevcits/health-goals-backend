const mongoose=require('mongoose');
const env=require('../config/env');
const crypto=require('crypto');
const activity=new mongoose.Schema({type:{type:String,enum:['steps','workout','distance','calories']},value:Number,unit:String},{_id:false});
const media=new mongoose.Schema({type:{type:String,enum:['image']},url:String},{_id:false});
const schema=new mongoose.Schema({
 userId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
 authorName:{type:String,required:true},initials:String,color:String,
 groupId:{type:mongoose.Schema.Types.ObjectId,ref:'CommunityGroup',default:null},
 message:{type:String,required:true,maxlength:1000},emoji:{type:String,default:''},
 visibility:{type:String,enum:['public','group'],default:'public'},
 activity:{type:activity,default:null},media:{type:[media],default:[]}
},{timestamps:true});
schema.index({visibility:1,createdAt:-1,_id:-1});
schema.index({groupId:1,createdAt:-1,_id:-1});
const FeedPost=mongoose.model('CommunityFeedPost',schema);
const memory=[];
const id=value=>String(value?._id||value?.id||value);
function dto(row,groupName=null){return {id:id(row),userId:id(row.userId),authorName:row.authorName,initials:row.initials,color:row.color,groupId:row.groupId?id(row.groupId):null,message:row.message,emoji:row.emoji||'',visibility:row.visibility,activity:row.activity?{type:row.activity.type,value:row.activity.value,unit:row.activity.unit}:null,media:(row.media||[]).map(m=>({type:m.type,url:m.url})),createdAt:row.createdAt,name:row.authorName,time:row.createdAt,group:groupName,kudos:0,comments:0};}
async function create(data){if(env.useMongoDB)return FeedPost.create(data);const row={...data,id:data.id||crypto.randomUUID(),createdAt:new Date()};memory.push(row);return row;}
module.exports={FeedPost,memory,dto,create};
