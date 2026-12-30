const mongoose=require('mongoose'),Catalog=require('../models/Catalog'),Challenge=require('../models/Challenge');
const languages=require('../config/languages');

const validKind=kind=>['languages','categories'].includes(kind);
exports.list=async(req,res,next)=>{try{
  if(!validKind(req.params.kind))return res.status(404).json({message:'Catalog not found.'});
  res.json(await Catalog.find({kind:req.params.kind}).sort({label:1}));
}catch(e){next(e)}};
exports.create=async(req,res,next)=>{try{
  const {kind}=req.params,{key,label}=req.body;
  if(!validKind(kind))return res.status(404).json({message:'Catalog not found.'});
  if(typeof key!=='string'||!/^[a-z0-9][a-z0-9-]{0,39}$/.test(key)||typeof label!=='string'||!label.trim()||label.length>80)return res.status(400).json({message:'Provide a lowercase key (letters, numbers or hyphens) and a label.'});
  if(kind==='languages'&&!languages.some(language=>language.key===key))return res.status(400).json({message:'Only languages with an isolated execution runtime can be added.'});
  res.status(201).json(await Catalog.create({kind,key,label:label.trim()}));
}catch(e){if(e.code===11000)return res.status(409).json({message:'That key already exists.'});if(e.name==='ValidationError')return res.status(400).json({message:e.message});next(e)}};
exports.update=async(req,res,next)=>{try{
  const {kind,id}=req.params,{label,active}=req.body;
  if(!validKind(kind))return res.status(404).json({message:'Catalog not found.'});
  if(!mongoose.isValidObjectId(id)||label!==undefined&&(typeof label!=='string'||!label.trim()||label.length>80)||active!==undefined&&typeof active!=='boolean')return res.status(400).json({message:'Invalid catalog entry.'});
  const updates={};if(label!==undefined)updates.label=label.trim();if(active!==undefined)updates.active=active;
  const item=await Catalog.findOneAndUpdate({_id:id,kind},updates,{new:true,runValidators:true});
  if(!item)return res.status(404).json({message:'Catalog entry not found.'});res.json(item);
}catch(e){next(e)}};
exports.remove=async(req,res,next)=>{try{
  const {kind,id}=req.params;
  if(!validKind(kind))return res.status(404).json({message:'Catalog not found.'});
  if(!mongoose.isValidObjectId(id))return res.status(400).json({message:'Invalid catalog ID.'});
  const item=await Catalog.findOne({_id:id,kind});
  if(!item)return res.status(404).json({message:'Catalog entry not found.'});
  if(kind==='languages'&&languages.some(language=>language.key===item.key))return res.status(409).json({message:'Supported languages cannot be deleted; disable them instead.'});
  if(await Challenge.exists(kind==='languages'?{language:item.key}:{category:item.key}))return res.status(409).json({message:'This entry is used by a challenge. Disable it instead.'});
  await Catalog.deleteOne({_id:id});res.json({message:'Deleted'});
}catch(e){next(e)}};
