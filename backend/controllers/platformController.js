const mongoose=require('mongoose'),bcrypt=require('bcryptjs'),User=require('../models/User'),Challenge=require('../models/Challenge'),Assessment=require('../models/Assessment'),AssessmentAttempt=require('../models/AssessmentAttempt'),JudgeJob=require('../models/JudgeJob'),Submission=require('../models/Submission'),Catalog=require('../models/Catalog');
const supportedLanguages=require('../config/languages').map(language=>language.key);
exports.stats=async(req,res)=>{const [users,challenges,assessments,submissions]=await Promise.all([User.countDocuments(),Challenge.countDocuments(),Assessment.countDocuments(),Submission.countDocuments()]);res.json({users,challenges,assessments,submissions});};
exports.reports=async(req,res,next)=>{try{
const group=field=>[{$group:{_id:`$${field}`,count:{$sum:1}}},{$sort:{_id:1}}];
const [users,challenges,assessments,submissions]=await Promise.all([User.aggregate(group('role')),Challenge.aggregate(group('difficulty')),Assessment.aggregate(group('status')),Submission.aggregate(group('status'))]);
res.json({users,challenges,assessments,submissions});
}catch(e){next(e)}};
exports.users=async(req,res)=>res.json(await User.find().select('-password').sort({createdAt:-1}));
exports.candidates=async(req,res,next)=>{try{res.json(await User.find({role:'candidate'}).select('name email isActive').sort({name:1,email:1}));}catch(e){next(e)}};
exports.createUser=async(req,res,next)=>{try{
const {name,email,password,role}=req.body;
if(typeof name!=='string'||!name.trim()||typeof email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<8||!['admin','recruiter','candidate'].includes(role))return res.status(400).json({message:'Provide a name, valid email, role and password of at least 8 characters.'});
const user=await User.create({name:name.trim(),email:email.trim().toLowerCase(),password:await bcrypt.hash(password,12),role});
const result=user.toObject();delete result.password;res.status(201).json(result);
}catch(e){if(e.code===11000)return res.status(409).json({message:'Email already registered.'});if(e.name==='ValidationError')return res.status(400).json({message:e.message});next(e)}};
exports.setUser=async(req,res,next)=>{try{
const {name,email,password,role,isActive}=req.body;
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid user ID.'});
if(role!==undefined&&!['admin','recruiter','candidate'].includes(role))return res.status(400).json({message:'Invalid role.'});
if(name!==undefined&&(typeof name!=='string'||!name.trim()))return res.status(400).json({message:'Name is required.'});
if(email!==undefined&&(typeof email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return res.status(400).json({message:'A valid email is required.'});
if(password!==undefined&&(typeof password!=='string'||password.length<8))return res.status(400).json({message:'Password must be at least 8 characters.'});
if(isActive!==undefined&&typeof isActive!=='boolean')return res.status(400).json({message:'Invalid access status.'});
if(String(req.user._id)===req.params.id&&(role!==undefined&&role!=='admin'||isActive===false))return res.status(400).json({message:'You cannot disable or demote your own account.'});
const updates={};if(name!==undefined)updates.name=name.trim();if(email!==undefined)updates.email=email.trim().toLowerCase();if(password!==undefined)updates.password=await bcrypt.hash(password,12);if(role!==undefined)updates.role=role;if(isActive!==undefined)updates.isActive=isActive;
const u=await User.findByIdAndUpdate(req.params.id,updates,{new:true,runValidators:true}).select('-password');if(!u)return res.status(404).json({message:'User not found.'});res.json(u);
}catch(e){if(e.code===11000)return res.status(409).json({message:'Email already registered.'});if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.deleteUser=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid user ID.'});
if(String(req.user._id)===req.params.id)return res.status(400).json({message:'You cannot delete your own account.'});
const [challenge,assessment,submission]=await Promise.all([Challenge.exists({createdBy:req.params.id}),Assessment.exists({$or:[{createdBy:req.params.id},{candidates:req.params.id}]}),Submission.exists({candidate:req.params.id})]);
if(challenge||assessment||submission)return res.status(409).json({message:'This user has platform history or assignments. Disable the account instead.'});
const user=await User.findByIdAndDelete(req.params.id);if(!user)return res.status(404).json({message:'User not found.'});res.json({message:'Deleted'});
}catch(e){next(e)}};
exports.challenges=async(req,res)=>res.json(await Challenge.find().populate('createdBy','name').sort({createdAt:-1}));
async function validateChallengeOptions(fields){
if(fields.examples!==undefined&&(!Array.isArray(fields.examples)||fields.examples.length>20||fields.examples.some(example=>!example||typeof example.input!=='string'||typeof example.expectedOutput!=='string'||example.input.length>10000||example.expectedOutput.length>10000)))return 'Provide up to 20 sample examples with text input and expected output (10,000 characters maximum each).';
if(fields.language!==undefined){
if(!Array.isArray(fields.language)||!fields.language.length||fields.language.some(value=>typeof value!=='string')||new Set(fields.language).size!==fields.language.length)return 'Select at least one valid language.';
if(await Catalog.countDocuments({kind:'languages',key:{$in:fields.language},active:true})!==fields.language.length)return 'One or more selected languages are unavailable.';
}
if(fields.category!==undefined&&(typeof fields.category!=='string'||fields.category&&!await Catalog.exists({kind:'categories',key:fields.category,active:true})))return 'The selected category is unavailable.';
return null;
}
function normalizeChallengeExamples(fields){
if(fields.examples===undefined)return fields;
const examples=fields.examples.filter(example=>example.input.trim()||example.expectedOutput.trim()).map(({input,expectedOutput})=>({input,expectedOutput}));
return {...fields,examples,sampleInput:examples[0]?.input||'',sampleOutput:examples[0]?.expectedOutput||''};
}
exports.createChallenge=async(req,res,next)=>{try{const {testCases,...requestFields}=req.body;const error=await validateChallengeOptions(requestFields);if(error)return res.status(400).json({message:error});const fields=normalizeChallengeExamples(requestFields);if(fields.language===undefined)fields.language=['javascript','python'];const challenge=await Challenge.create({...fields,createdBy:req.user._id});const result=challenge.toObject();delete result.testCases;res.status(201).json(result);}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.updateChallenge=async(req,res,next)=>{try{const {testCases,...requestFields}=req.body;const error=await validateChallengeOptions(requestFields);if(error)return res.status(400).json({message:error});const fields=normalizeChallengeExamples(requestFields);const c=await Challenge.findByIdAndUpdate(req.params.id,fields,{new:true,runValidators:true});if(!c)return res.status(404).json({message:'Not found'});res.json(c);}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.challengeTestCases=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid challenge ID.'});
const challenge=await Challenge.findById(req.params.id).select('+testCases');
if(!challenge)return res.status(404).json({message:'Challenge not found.'});
res.json({testCases:challenge.testCases});
}catch(e){next(e)}};
exports.updateChallengeTestCases=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid challenge ID.'});
const {testCases}=req.body;
if(!Array.isArray(testCases)||testCases.length>100||testCases.some(c=>!c||typeof c.input!=='string'||typeof c.expectedOutput!=='string'||c.input.length>10000||c.expectedOutput.length>10000))return res.status(400).json({message:'Provide up to 100 test cases with text input and expected output (10,000 characters maximum each).'});
const challenge=await Challenge.findByIdAndUpdate(req.params.id,{testCases:testCases.map(({input,expectedOutput})=>({input,expectedOutput}))},{new:true,runValidators:true}).select('+testCases');
if(!challenge)return res.status(404).json({message:'Challenge not found.'});
res.json({testCases:challenge.testCases});
}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.deleteChallenge=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid challenge ID.'});
if(await Assessment.exists({challenges:req.params.id}))return res.status(409).json({message:'Remove this challenge from its assessments before deleting it.'});
if(await AssessmentAttempt.exists({'answers.challenge':req.params.id}))return res.status(409).json({message:'Cannot delete a challenge with assessment attempts.'});
if(await Submission.exists({challenge:req.params.id}))return res.status(409).json({message:'Cannot delete a challenge with submissions.'});
const challenge=await Challenge.findByIdAndDelete(req.params.id);if(!challenge)return res.status(404).json({message:'Challenge not found'});res.json({message:'Deleted'});
}catch(e){next(e)}};
exports.assessments=async(req,res,next)=>{try{
const isCandidate=req.user.role==='candidate',q=isCandidate?{status:'published',candidates:{$in:[req.user._id]}}:{};
const query=Assessment.find(q).populate('challenges','title difficulty');
if(isCandidate)query.select('-candidates -shortlistedCandidates');else query.populate('candidates','name email role isActive');
const assessments=await query;
if(!isCandidate||!assessments.length)return res.json(assessments);
const attempts=await AssessmentAttempt.find({candidate:req.user._id,assessment:{$in:assessments.map(assessment=>assessment._id)}}).select('assessment status');
const attemptStatuses=new Map(attempts.map(attempt=>[String(attempt.assessment),attempt.status]));
res.json(assessments.map(assessment=>({...assessment.toObject(),attemptStatus:attemptStatuses.get(String(assessment._id))||null})));
}catch(e){next(e)}};
async function validateCandidates(candidates){
if(candidates===undefined)return null;
if(!Array.isArray(candidates)||candidates.some(id=>typeof id!=='string'||!mongoose.isValidObjectId(id))||new Set(candidates.map(id=>id.toLowerCase())).size!==candidates.length)return 'Invalid candidate selection.';
if(await User.countDocuments({_id:{$in:candidates},role:'candidate'})!==candidates.length)return 'One or more selected users are not registered candidates.';
return null;
}
async function validateChallenges(challenges){
if(challenges===undefined)return null;
if(!Array.isArray(challenges)||challenges.some(id=>typeof id!=='string'||!mongoose.isValidObjectId(id))||new Set(challenges.map(id=>id.toLowerCase())).size!==challenges.length)return 'Invalid challenge selection.';
if(await Challenge.countDocuments({_id:{$in:challenges}})!==challenges.length)return 'A selected challenge no longer exists.';
return null;
}
async function validateAssessmentLanguages(languages,challenges){
if(languages===undefined)return null;
if(!Array.isArray(languages)||languages.some(language=>typeof language!=='string'||!supportedLanguages.includes(language))||new Set(languages).size!==languages.length)return 'Select valid supported programming languages.';
if(!Array.isArray(challenges)||!challenges.length)return languages.length?'Select at least one challenge before choosing languages.':null;
if(!languages.length)return 'Select at least one language for the assigned challenges.';
const selectedChallenges=await Challenge.find({_id:{$in:challenges}},'language');
if(selectedChallenges.length!==challenges.length)return 'A selected challenge no longer exists.';
const available=new Set(selectedChallenges.flatMap(challenge=>challenge.language.filter(language=>supportedLanguages.includes(language))));
if(languages.some(language=>!available.has(language)))return 'One or more languages are not available for the selected challenges.';
if(selectedChallenges.some(challenge=>!challenge.language.some(language=>languages.includes(language))))return 'Every selected challenge must support at least one chosen language.';
return null;
}
exports.createAssessment=async(req,res,next)=>{try{
const error=await validateCandidates(req.body.candidates);if(error)return res.status(400).json({message:error});
const challengeError=await validateChallenges(req.body.challenges);if(challengeError)return res.status(400).json({message:challengeError});
const languageError=await validateAssessmentLanguages(req.body.languages,req.body.challenges);if(languageError)return res.status(400).json({message:languageError});
const {shortlistedCandidates,...fields}=req.body;
res.status(201).json(await Assessment.create({...fields,createdBy:req.user._id}));
}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.updateAssessment=async(req,res,next)=>{try{
const {title,description,durationMinutes,status,challenges,languages,candidates}=req.body;
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid assessment ID.'});
if(title!==undefined&&(typeof title!=='string'||!title.trim()))return res.status(400).json({message:'Assessment title is required.'});
if(description!==undefined&&typeof description!=='string')return res.status(400).json({message:'Description must be text.'});
if(durationMinutes!==undefined&&(!Number.isInteger(durationMinutes)||durationMinutes<5))return res.status(400).json({message:'Duration must be at least 5 minutes.'});
const challengeError=await validateChallenges(challenges);if(challengeError)return res.status(400).json({message:challengeError});
const candidateError=await validateCandidates(candidates);if(candidateError)return res.status(400).json({message:candidateError});
let languageChallenges=challenges;
if(languages!==undefined&&languageChallenges===undefined){
const existing=await Assessment.findById(req.params.id).select('challenges');
if(!existing)return res.status(404).json({message:'Assessment not found'});
languageChallenges=existing.challenges.map(id=>String(id));
}
const languageError=await validateAssessmentLanguages(languages,languageChallenges);if(languageError)return res.status(400).json({message:languageError});
const updates={};for(const [key,value] of Object.entries({title,description,durationMinutes,status,challenges,languages,candidates}))if(value!==undefined)updates[key]=value;
const update=candidates!==undefined?{$set:updates,$pull:{shortlistedCandidates:{$nin:candidates}}}:updates;
const assessment=await Assessment.findByIdAndUpdate(req.params.id,update,{new:true,runValidators:true});
if(!assessment)return res.status(404).json({message:'Assessment not found'});res.json(assessment);
}catch(e){if(e.name==='ValidationError'||e.name==='CastError')return res.status(400).json({message:e.message});next(e)}};
exports.shortlistCandidate=async(req,res,next)=>{try{
const {candidate,shortlisted}=req.body;
if(!mongoose.isValidObjectId(req.params.id)||!mongoose.isValidObjectId(candidate)||typeof shortlisted!=='boolean')return res.status(400).json({message:'Provide a valid assessment, candidate and shortlist status.'});
const update=shortlisted?{$addToSet:{shortlistedCandidates:candidate}}:{$pull:{shortlistedCandidates:candidate}};
const assessment=await Assessment.findOneAndUpdate({_id:req.params.id,candidates:candidate},update,{new:true});
if(!assessment)return res.status(404).json({message:'Assessment or assigned candidate not found.'});
res.json({message:shortlisted?'Candidate shortlisted.':'Candidate removed from shortlist.'});
}catch(e){next(e)}};
exports.deleteAssessment=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid assessment ID.'});
if(await Submission.exists({assessment:req.params.id}))return res.status(409).json({message:'Cannot delete an assessment with submissions.'});
if(await AssessmentAttempt.exists({assessment:req.params.id}))return res.status(409).json({message:'Cannot delete an assessment with attempts.'});
const assessment=await Assessment.findByIdAndDelete(req.params.id);if(!assessment)return res.status(404).json({message:'Assessment not found'});res.json({message:'Deleted'});
}catch(e){next(e)}};
const submissionObject=submission=>submission.toObject?submission.toObject():submission;
function summarizeSubmissionGroup(group,attempt){
const statuses=group.submissions.map(submission=>submission.status);
const status=statuses.every(value=>value==='accepted')?'accepted':['compile_error','runtime_error','wrong_answer','queued','ungraded'].find(value=>statuses.includes(value))||'ungraded';
const languages=[...new Set(group.submissions.map(submission=>submission.language))];
const createdAt=attempt?.startedAt||group.submissions.reduce((earliest,submission)=>submission.createdAt<earliest?submission.createdAt:earliest,group.submissions[0].createdAt);
return {_id:group.id,groupType:'assessment',attemptId:group.id,assessment:group.submissions[0].assessment,candidate:group.submissions[0].candidate,questionCount:group.submissions.length,passedTests:group.submissions.reduce((total,submission)=>total+(submission.passedTests||0),0),totalTests:group.submissions.reduce((total,submission)=>total+(submission.totalTests||0),0),language:languages.length===1?languages[0]:'Multiple languages',status,createdAt};
}
exports.submissions=async(req,res,next)=>{try{
const isCandidate=req.user.role==='candidate',q=isCandidate?{candidate:req.user._id}:{};
const records=await Submission.find(q).populate('candidate','name email').populate('challenge','title').populate('assessment','title').sort({createdAt:-1});
if(isCandidate)return res.json(records);
const practices=[],groups=new Map();
for(const record of records){
const submission=submissionObject(record);
if(!submission.attempt){practices.push({...submission,groupType:'practice'});continue}
const id=String(submission.attempt);
if(!groups.has(id))groups.set(id,{id,submissions:[]});
groups.get(id).submissions.push(submission);
}
const attempts=groups.size?await AssessmentAttempt.find({_id:{$in:[...groups.keys()]}}).select('answers.challenge startedAt'):[];
const attemptById=new Map(attempts.map(attempt=>[String(attempt._id),attempt]));
res.json([...practices,...[...groups.values()].map(group=>summarizeSubmissionGroup(group,attemptById.get(group.id)))]
  .sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)));
}catch(e){next(e)}};
exports.submissionDetails=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid submission ID.'});
const submission=await Submission.findById(req.params.id);
if(!submission)return res.status(404).json({message:'Submission not found.'});
let testCases=[];
if(submission.attempt){
const attempt=await AssessmentAttempt.findById(submission.attempt).select('answers.challenge');
const answerIndex=attempt?.answers.findIndex(answer=>String(answer.challenge)===String(submission.challenge));
if(answerIndex>=0){
const job=await JudgeJob.findOne({attempt:submission.attempt,answerIndex,kind:'final'});
if(job)testCases=job.cases.map((test,index)=>({input:test.input,expectedOutput:test.expectedOutput,result:job.status==='completed'?job.caseResults[index]:null}));
}
}
res.json({sourceCode:submission.sourceCode,language:submission.language,status:submission.status,passedTests:submission.passedTests,totalTests:submission.totalTests,output:submission.output,testCases});
}catch(e){next(e)}};
exports.assessmentSubmissionDetails=async(req,res,next)=>{try{
if(!mongoose.isValidObjectId(req.params.id))return res.status(400).json({message:'Invalid assessment attempt ID.'});
const attemptQuery=AssessmentAttempt.findById(req.params.id).populate('candidate','name email').populate('assessment','title');
const attempt=await attemptQuery;
if(!attempt)return res.status(404).json({message:'Assessment attempt not found.'});
const [submissions,jobs]=await Promise.all([Submission.find({attempt:attempt._id}).populate('challenge','title'),JudgeJob.find({attempt:attempt._id,kind:'final'})]);
const submissionByChallenge=new Map(submissions.map(submission=>[String(submission.challenge?._id||submission.challenge),submission]));
const jobByIndex=new Map(jobs.map(job=>[job.answerIndex,job]));
const questions=attempt.answers.map((answer,index)=>{
const submission=submissionByChallenge.get(String(answer.challenge)),job=jobByIndex.get(index);
const cases=job?.cases?.length?job.cases:answer.testCases?.length?answer.testCases:answer.examples||[];
return {title:answer.title||submission?.challenge?.title||'Question',language:submission?.language||answer.language||'',sourceCode:submission?.sourceCode||answer.sourceCode||'',status:submission?.status||(answer.sourceCode?.trim()?'ungraded':'not_submitted'),passedTests:submission?.passedTests||0,totalTests:submission?.totalTests||job?.totalTests||0,output:submission?.output,testCases:cases.map((test,caseIndex)=>({input:test.input,expectedOutput:test.expectedOutput,result:job?.status==='completed'?job.caseResults?.[caseIndex]||null:null}))};
});
res.json({_id:attempt._id,title:attempt.title,assessment:attempt.assessment,candidate:attempt.candidate,status:attempt.status,startedAt:attempt.startedAt,questions});
}catch(e){next(e)}};
exports.submit=async(req,res,next)=>{try{
const{challenge,assessment,language,sourceCode}=req.body;
if(assessment)return res.status(400).json({message:'Assessment solutions must be submitted through the timed assessment.'});
if(!mongoose.isValidObjectId(challenge)||typeof language!=='string'||typeof sourceCode!=='string'||!sourceCode.trim())return res.status(400).json({message:'A valid challenge, language and source code are required.'});
const problem=await Challenge.findById(challenge);
if(!problem)return res.status(404).json({message:'Challenge not found.'});
if(!problem.language.includes(language))return res.status(400).json({message:'Language is not available for this challenge.'});
const s=await Submission.create({candidate:req.user._id,challenge,language,sourceCode});res.status(201).json({message:'Practice submission saved without grading.',submission:s});
}catch(e){next(e)}};
