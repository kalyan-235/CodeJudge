const mongoose=require('mongoose');
const Assessment=require('../models/Assessment');
const AssessmentAttempt=require('../models/AssessmentAttempt');
const Challenge=require('../models/Challenge');
const JudgeJob=require('../models/JudgeJob');
const assessmentCases=require('../services/assessmentCases');

const supported=require('../config/languages').map(language=>language.key);
const validId=id=>typeof id==='string'&&mongoose.isValidObjectId(id);
const challengeExamples=challenge=>challenge.examples?.length?challenge.examples:(challenge.sampleInput||challenge.sampleOutput?[{input:challenge.sampleInput||'',expectedOutput:challenge.sampleOutput||''}]:[]);
const publicAttempt=attempt=>{
  const answer=attempt.status==='in_progress'?attempt.answers[attempt.currentIndex]:null;
  const question=answer?{challenge:answer.challenge,title:answer.title,description:answer.description,difficulty:answer.difficulty,examples:answer.examples?.length?answer.examples:(answer.sampleInput||answer.sampleOutput?[{input:answer.sampleInput||'',expectedOutput:answer.sampleOutput||''}]:[]),languages:answer.languages,language:answer.language,sourceCode:answer.sourceCode,revision:answer.revision}:null;
  return {_id:attempt._id,title:attempt.title,startedAt:attempt.startedAt,endsAt:attempt.endsAt,serverTime:new Date(),status:attempt.status,currentIndex:attempt.currentIndex,questionsCount:attempt.answers.length,question};
};
const publicJob=job=>({_id:job._id,status:job.status,passedTests:job.passedTests,totalTests:job.totalTests,message:job.message,...(job.status==='completed'?{caseResults:job.caseResults}:{})});

async function expire(attempt){
  if(attempt.status==='in_progress'&&attempt.endsAt<=new Date()){
    const updated=await AssessmentAttempt.findOneAndUpdate({_id:attempt._id,status:'in_progress',endsAt:{$lte:new Date()}},{$set:{status:'completed'}},{new:true});
    return updated||await AssessmentAttempt.findById(attempt._id);
  }
  return attempt;
}
async function ownedAttempt(req,res){
  if(!validId(req.params.id)){res.status(400).json({message:'Invalid attempt ID.'});return null}
  const attempt=await AssessmentAttempt.findOne({_id:req.params.id,candidate:req.user._id});
  if(!attempt){res.status(404).json({message:'Assessment attempt not found.'});return null}
  if(!await Assessment.exists({_id:attempt.assessment,status:'published',candidates:req.user._id})){res.status(403).json({message:'This assessment is no longer available to you.'});return null}
  return expire(attempt);
}
exports.start=async(req,res,next)=>{try{
  if(!validId(req.params.id))return res.status(400).json({message:'Invalid assessment ID.'});
  const assessment=await Assessment.findOne({_id:req.params.id,status:'published',candidates:req.user._id});
  if(!assessment)return res.status(404).json({message:'This assessment is not available or assigned to you.'});
  const existing=await AssessmentAttempt.findOne({assessment:req.params.id,candidate:req.user._id});
  if(existing)return res.json(publicAttempt(await expire(existing)));
  if(!assessment.challenges.length)return res.status(400).json({message:'This assessment has no questions.'});
  const challenges=await Challenge.find({_id:{$in:assessment.challenges}}).select('+testCases');
  const ordered=assessment.challenges.map(id=>challenges.find(c=>String(c._id)===String(id)));
  const answers=ordered.map(c=>c?{challenge:c._id,title:c.title,description:c.description,difficulty:c.difficulty,examples:challengeExamples(c),sampleInput:c.sampleInput||'',sampleOutput:c.sampleOutput||'',languages:c.language.filter(language=>supported.includes(language)&&(!assessment.languages?.length||assessment.languages.includes(language))),testCases:c.testCases,language:c.language.find(language=>supported.includes(language)&&(!assessment.languages?.length||assessment.languages.includes(language))),sourceCode:c.starterCode||''}:null);
  if(answers.some(answer=>!answer||!answer.languages.length))return res.status(400).json({message:'A question has no language allowed by this assessment. Contact your recruiter.'});
  const now=new Date();
  try{
    const attempt=await AssessmentAttempt.create({assessment:assessment._id,candidate:req.user._id,title:assessment.title,startedAt:now,endsAt:new Date(now.getTime()+assessment.durationMinutes*60000),answers});
    return res.status(201).json(publicAttempt(attempt));
  }catch(error){
    if(error.code!==11000)throw error;
    return res.json(publicAttempt(await expire(await AssessmentAttempt.findOne({assessment:req.params.id,candidate:req.user._id}))));
  }
}catch(error){next(error)}};
exports.get=async(req,res,next)=>{try{const attempt=await ownedAttempt(req,res);if(attempt)res.json(publicAttempt(attempt))}catch(error){next(error)}};
exports.save=async(req,res,next)=>{try{
  const attempt=await ownedAttempt(req,res);if(!attempt)return;
  const {index,language,sourceCode,revision}=req.body;
  if(attempt.status!=='in_progress')return res.status(409).json({message:'The assessment has ended.'});
  if(!Number.isInteger(index)||index!==attempt.currentIndex||!attempt.answers[index]||!attempt.answers[index].languages.includes(language)||!Number.isInteger(revision)||revision<0||typeof sourceCode!=='string'||sourceCode.length>100000)return res.status(400).json({message:'Invalid question, language or source code.'});
  const update={$set:{[`answers.${index}.language`]:language,[`answers.${index}.sourceCode`]:sourceCode},$inc:{[`answers.${index}.revision`]:1}};
  const updated=await AssessmentAttempt.findOneAndUpdate({_id:attempt._id,candidate:req.user._id,status:'in_progress',currentIndex:index,endsAt:{$gt:new Date()},[`answers.${index}.revision`]:revision},update,{new:true});
  if(!updated)return res.status(409).json({message:'The assessment ended or this answer was changed in another session. Copy your code before reloading.'});
  res.json(publicAttempt(updated));
}catch(error){next(error)}};
exports.submit=async(req,res,next)=>{try{
  const attempt=await ownedAttempt(req,res);if(!attempt)return;
  const {index,language,sourceCode,revision}=req.body;
  if(attempt.status!=='in_progress')return res.status(409).json({message:'The assessment has ended.'});
  if(!Number.isInteger(index)||index!==attempt.currentIndex||!attempt.answers[index]||!attempt.answers[index].languages.includes(language)||!Number.isInteger(revision)||revision<0||typeof sourceCode!=='string'||!sourceCode.trim()||sourceCode.length>100000)return res.status(400).json({message:'Enter code in a supported language for the current question.'});
  const last=index===attempt.answers.length-1;
  const update={$set:{[`answers.${index}.language`]:language,[`answers.${index}.sourceCode`]:sourceCode,[`answers.${index}.submitted`]:true,currentIndex:index+1,...(last?{status:'completed'}:{})},$inc:{[`answers.${index}.revision`]:1}};
  const updated=await AssessmentAttempt.findOneAndUpdate({_id:attempt._id,candidate:req.user._id,status:'in_progress',currentIndex:index,endsAt:{$gt:new Date()},[`answers.${index}.revision`]:revision},update,{new:true});
  if(!updated)return res.status(409).json({message:'The assessment ended or this answer was changed in another session. Copy your code before reloading.'});
  res.json(publicAttempt(updated));
}catch(error){next(error)}};
exports.test=async(req,res,next)=>{try{
  const attempt=await ownedAttempt(req,res);if(!attempt)return;
  const index=req.body.index,answer=attempt.answers[index];
  if(attempt.status!=='in_progress')return res.status(409).json({message:'The assessment has ended.'});
  if(!Number.isInteger(index)||index!==attempt.currentIndex||!answer||!answer.sourceCode.trim())return res.status(400).json({message:'Save code for the current question before testing.'});
  const cases=assessmentCases(answer);
  if(!cases.length)return res.status(400).json({message:'No test cases are configured for this question.'});
  if(await JudgeJob.exists({attempt:attempt._id,kind:'test',status:{$in:['queued','running']}}))return res.status(409).json({message:'A test is already running.'});
  let job;
  try{job=await JudgeJob.create({attempt:attempt._id,candidate:req.user._id,answerIndex:index,kind:'test',language:answer.language,sourceCode:answer.sourceCode,cases})}
  catch(error){if(error.code===11000)return res.status(409).json({message:'A test is already running.'});throw error}
  res.status(202).json(publicJob(job));
}catch(error){next(error)}};
exports.job=async(req,res,next)=>{try{
  const attempt=await ownedAttempt(req,res);if(!attempt)return;
  if(!validId(req.params.jobId))return res.status(400).json({message:'Invalid test ID.'});
  const job=await JudgeJob.findOne({_id:req.params.jobId,attempt:attempt._id,candidate:req.user._id});
  if(!job)return res.status(404).json({message:'Test not found.'});
  res.json(publicJob(job));
}catch(error){next(error)}};
