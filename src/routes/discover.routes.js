const express=require('express');
const service=require('../services/discover.service');
const {authenticate}=require('../middleware/auth.middleware');
const {successResponse}=require('../utils/response');
const {redemptionLimiter,adminWriteLimiter}=require('../middleware/rate-limit.middleware');
const {AppError}=require('../middleware/error.middleware');
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(error){next(error);}};
const router=express.Router();
router.use(authenticate);
router.get('/home',wrap(async(req,res)=>successResponse(res,200,'Discover feed fetched',await service.home(req.user.id,req.query))));
for(const kind of ['programs','habits','clubs'])router.get(`/${kind}`,wrap(async(req,res)=>successResponse(res,200,`Discover ${kind} fetched`,await service.list(kind,req.query,req.user.id))));
router.get('/programs/:id',wrap(async(req,res)=>successResponse(res,200,'Program details fetched',await service.detail(req.params.id,req.user.id))));
router.post('/programs/:id/start',redemptionLimiter,wrap(async(req,res)=>{const result=await service.start(req.params.id,req.user.id,req.body||{});successResponse(res,result.created?201:200,'Program started successfully',result);}));
router.post('/programs/:id/days/:day/complete',redemptionLimiter,wrap(async(req,res)=>successResponse(res,200,'Program day completed',await service.complete('program',req.params.id,req.user.id,Number(req.params.day),req.body))));
router.post('/habits/:id/complete',redemptionLimiter,wrap(async(req,res)=>successResponse(res,200,'Habit completed',await service.complete('habit',req.params.id,req.user.id,null,req.body))));
for(const action of ['join','leave'])router.post(`/clubs/:id/${action}`,redemptionLimiter,wrap(async(req,res)=>successResponse(res,200,action==='join'?'Joined Discover club':'Left Discover club',await service.membership(req.params.id,req.user.id,action==='join'))));
// Mounted inside the existing admin router, after authentication and permission checks.
const admin=express.Router();
admin.use((req,res,next)=>req.adminRole==='ADMIN'?next():next(new AppError('Full admin access required',403)));
admin.get('/analytics',wrap(async(req,res)=>successResponse(res,200,'Discover analytics',await service.analytics())));
admin.post('/starter-content',adminWriteLimiter,wrap(async(req,res)=>successResponse(res,200,'Discover starter content ready',await require('../services/discover-starter.service').seed(req.user.id))));
admin.get('/settings',wrap(async(req,res)=>successResponse(res,200,'Discover coin caps',await service.settings())));
admin.patch('/settings',adminWriteLimiter,wrap(async(req,res)=>successResponse(res,200,'Discover coin caps updated',await service.updateSettings(req.body,req.user.id))));
for(const kind of ['programs','habits','clubs']){
 admin.get(`/${kind}`,wrap(async(req,res)=>successResponse(res,200,`Discover ${kind} fetched`,await service.list(kind,req.query,null,true))));
 admin.post(`/${kind}`,adminWriteLimiter,wrap(async(req,res)=>successResponse(res,201,'Discover item created',await service.adminSave(kind,null,req.body,req.user.id))));
 admin.patch(`/${kind}/:id`,adminWriteLimiter,wrap(async(req,res)=>successResponse(res,200,'Discover item updated',await service.adminSave(kind,req.params.id,req.body,req.user.id))));
 admin.delete(`/${kind}/:id`,adminWriteLimiter,wrap(async(req,res)=>successResponse(res,200,'Discover item archived',await service.archive(kind,req.params.id,req.user.id))));
}
admin.put('/programs/:id/days',adminWriteLimiter,wrap(async(req,res)=>successResponse(res,200,'Program days updated',await service.replaceDays(req.params.id,req.body,req.user.id))));
module.exports={router,admin};
