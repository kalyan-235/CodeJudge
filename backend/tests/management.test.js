const test=require('node:test');
const assert=require('node:assert/strict');
const controller=require('../controllers/platformController');
const Assessment=require('../models/Assessment');
const AssessmentAttempt=require('../models/AssessmentAttempt');
const JudgeJob=require('../models/JudgeJob');
const Challenge=require('../models/Challenge');
const Submission=require('../models/Submission');
const User=require('../models/User');
const Catalog=require('../models/Catalog');
const catalog=require('../controllers/catalogController');

const id='507f1f77bcf86cd799439011';
const otherId='507f1f77bcf86cd799439012';
function response(){
  return {statusCode:200,status(code){this.statusCode=code;return this},json(body){this.body=body;return this}};
}
const next=error=>{throw error};

test('assessment edits update only supplied manageable fields',async t=>{
  t.mock.method(Challenge,'countDocuments',async()=>1);
  const count=t.mock.method(User,'countDocuments',async()=>1);
  const update=t.mock.method(Assessment,'findByIdAndUpdate',async(id,fields)=>({_id:id,...fields}));
  const res=response();
  await controller.updateAssessment({params:{id},body:{title:'Updated',challenges:[otherId],candidates:[id],createdBy:otherId}},res,next);
  assert.equal(res.statusCode,200);
  assert.deepEqual(count.mock.calls[0].arguments[0],{_id:{$in:[id]},role:'candidate'});
  assert.deepEqual(update.mock.calls[0].arguments[1],{$set:{title:'Updated',challenges:[otherId],candidates:[id]},$pull:{shortlistedCandidates:{$nin:[id]}}});
  assert.deepEqual(update.mock.calls[0].arguments[2],{new:true,runValidators:true});
});

test('assessment creation and editing reject invalid candidate assignments',async t=>{
  const count=t.mock.method(User,'countDocuments',async()=>0);
  const create=t.mock.method(Assessment,'create',async()=>{throw new Error('must not create')});
  const update=t.mock.method(Assessment,'findByIdAndUpdate',async()=>{throw new Error('must not update')});
  const missing=response();
  await controller.createAssessment({body:{title:'Test',candidates:[id]},user:{_id:otherId}},missing,next);
  assert.equal(missing.statusCode,400);
  const duplicate=response();
  await controller.updateAssessment({params:{id},body:{candidates:[id,id]}},duplicate,next);
  assert.equal(duplicate.statusCode,400);
  const malformed=response();
  await controller.updateAssessment({params:{id},body:{candidates:['not-an-id']}},malformed,next);
  assert.equal(malformed.statusCode,400);
  assert.equal(count.mock.callCount(),1);
  assert.equal(create.mock.callCount(),0);
  assert.equal(update.mock.callCount(),0);
});

test('published assessment can be assigned, and assignments can be cleared',async t=>{
  t.mock.method(User,'countDocuments',async filter=>filter._id.$in.length);
  const create=t.mock.method(Assessment,'create',async fields=>fields);
  const update=t.mock.method(Assessment,'findByIdAndUpdate',async(assessmentId,fields)=>({_id:assessmentId,...fields}));
  const created=response();
  await controller.createAssessment({body:{title:'Test',status:'published',candidates:[id]},user:{_id:otherId}},created,next);
  assert.equal(created.statusCode,201);
  assert.deepEqual(create.mock.calls[0].arguments[0].candidates,[id]);
  assert.equal(created.body.status,'published');
  const cleared=response();
  await controller.updateAssessment({params:{id},body:{candidates:[]}},cleared,next);
  assert.equal(cleared.statusCode,200);
  assert.deepEqual(update.mock.calls[0].arguments[1].$set.candidates,[]);
  assert.deepEqual(update.mock.calls[0].arguments[1].$pull,{shortlistedCandidates:{$nin:[]}});
});

test('candidates receive only their published assessments without candidate lists',async t=>{
  const calls=[];
  const query={
    populate(field,projection){calls.push(['populate',field,projection]);return this},
    select(fields){calls.push(['select',fields]);return this},
    then(resolve){resolve([])}
  };
  const find=t.mock.method(Assessment,'find',()=>query);
  const res=response();
  await controller.assessments({user:{role:'candidate',_id:id}},res,next);
  assert.deepEqual(find.mock.calls[0].arguments[0],{status:'published',candidates:{$in:[id]}});
  assert.deepEqual(calls,[['populate','challenges','title difficulty'],['select','-candidates -shortlistedCandidates']]);
});

test('candidate assessment cards include each attempt status',async t=>{
  const secondId='507f1f77bcf86cd799439013';
  const records=[{_id:id,toObject:()=>({_id:id,title:'Completed exam'})},{_id:secondId,toObject:()=>({_id:secondId,title:'Active exam'})}];
  const query={
    populate(){return this},
    select(){return this},
    then(resolve){resolve(records)}
  };
  t.mock.method(Assessment,'find',()=>query);
  const attemptQuery={select:async()=>[{assessment:id,status:'completed'},{assessment:secondId,status:'in_progress'}]};
  const findAttempts=t.mock.method(AssessmentAttempt,'find',()=>attemptQuery);
  const res=response();
  await controller.assessments({user:{role:'candidate',_id:otherId}},res,next);
  assert.deepEqual(findAttempts.mock.calls[0].arguments[0],{candidate:otherId,assessment:{$in:[id,secondId]}});
  assert.deepEqual(res.body.map(assessment=>assessment.attemptStatus),['completed','in_progress']);
});

test('only assigned candidates can be manually shortlisted',async t=>{
  const update=t.mock.method(Assessment,'findOneAndUpdate',async()=>null);
  const res=response();
  await controller.shortlistCandidate({params:{id},body:{candidate:otherId,shortlisted:true}},res,next);
  assert.equal(res.statusCode,404);
  assert.deepEqual(update.mock.calls[0].arguments[0],{_id:id,candidates:otherId});
  assert.deepEqual(update.mock.calls[0].arguments[1],{$addToSet:{shortlistedCandidates:otherId}});
});

test('candidate directory returns only candidate identity and active status',async t=>{
  const calls=[];
  const query={
    select(fields){calls.push(['select',fields]);return this},
    sort(fields){calls.push(['sort',fields]);return this},
    then(resolve){resolve([])}
  };
  const find=t.mock.method(User,'find',()=>query);
  const res=response();
  await controller.candidates({},res,next);
  assert.deepEqual(find.mock.calls[0].arguments[0],{role:'candidate'});
  assert.deepEqual(calls,[['select','name email isActive'],['sort',{name:1,email:1}]]);
});

test('assessment edits reject missing challenges and invalid duration',async t=>{
  t.mock.method(Challenge,'countDocuments',async()=>0);
  const update=t.mock.method(Assessment,'findByIdAndUpdate',async()=>{throw new Error('must not update')});
  const missing=response();
  await controller.updateAssessment({params:{id},body:{challenges:[otherId]}},missing,next);
  assert.equal(missing.statusCode,400);
  const invalid=response();
  await controller.updateAssessment({params:{id},body:{durationMinutes:0}},invalid,next);
  assert.equal(invalid.statusCode,400);
  assert.equal(update.mock.callCount(),0);
});

test('assessment creation saves selected challenges and rejects invalid selections',async t=>{
  const count=t.mock.method(Challenge,'countDocuments',async filter=>filter._id.$in.includes(otherId)?1:0);
  const create=t.mock.method(Assessment,'create',async fields=>fields);
  const created=response();
  await controller.createAssessment({body:{title:'Test',challenges:[id,otherId]},user:{_id:id}},created,next);
  assert.equal(created.statusCode,400);
  const selected=response();
  await controller.createAssessment({body:{title:'Test',challenges:[otherId]},user:{_id:id}},selected,next);
  assert.equal(selected.statusCode,201);
  assert.deepEqual(create.mock.calls[0].arguments[0].challenges,[otherId]);
  const duplicate=response();
  await controller.createAssessment({body:{title:'Test',challenges:[otherId,otherId]},user:{_id:id}},duplicate,next);
  assert.equal(duplicate.statusCode,400);
  const empty=response();
  await controller.createAssessment({body:{title:'Test',challenges:[]},user:{_id:id}},empty,next);
  assert.equal(empty.statusCode,201);
  assert.deepEqual(create.mock.calls[1].arguments[0].challenges,[]);
  assert.equal(count.mock.callCount(),3);
});

test('assessment languages are restricted to languages supported by each selected challenge',async t=>{
  const selectedChallenges=[{_id:id,language:['javascript']},{_id:otherId,language:['python']}];
  t.mock.method(Challenge,'countDocuments',async filter=>filter._id.$in.length);
  t.mock.method(Challenge,'find',async()=>selectedChallenges);
  const create=t.mock.method(Assessment,'create',async fields=>fields);
  const update=t.mock.method(Assessment,'findByIdAndUpdate',async(assessmentId,fields)=>({_id:assessmentId,...fields}));
  const incompatible=response();
  await controller.createAssessment({body:{title:'Test',challenges:[id,otherId],languages:['javascript']},user:{_id:id}},incompatible,next);
  assert.equal(incompatible.statusCode,400);
  const mixed=response();
  await controller.createAssessment({body:{title:'Test',challenges:[id,otherId],languages:['javascript','python']},user:{_id:id}},mixed,next);
  assert.equal(mixed.statusCode,201);
  assert.deepEqual(create.mock.calls[0].arguments[0].languages,['javascript','python']);
  const unsupported=response();
  await controller.createAssessment({body:{title:'Test',challenges:[id],languages:['ruby']},user:{_id:id}},unsupported,next);
  assert.equal(unsupported.statusCode,400);
  const empty=response();
  await controller.createAssessment({body:{title:'Test',challenges:[id],languages:[]},user:{_id:id}},empty,next);
  assert.equal(empty.statusCode,400);
  const editIncompatible=response();
  await controller.updateAssessment({params:{id},body:{challenges:[id,otherId],languages:['javascript']}},editIncompatible,next);
  assert.equal(editIncompatible.statusCode,400);
  assert.equal(update.mock.callCount(),0);
});

test('challenge deletion preserves referenced assessments and submissions',async t=>{
  const assessments=t.mock.method(Assessment,'exists',async()=>true);
  t.mock.method(AssessmentAttempt,'exists',async()=>false);
  const submissions=t.mock.method(Submission,'exists',async()=>false);
  const remove=t.mock.method(Challenge,'findByIdAndDelete',async()=>({_id:id}));
  const linked=response();
  await controller.deleteChallenge({params:{id}},linked,next);
  assert.equal(linked.statusCode,409);
  assessments.mock.mockImplementation(async()=>false);
  submissions.mock.mockImplementation(async()=>true);
  const submitted=response();
  await controller.deleteChallenge({params:{id}},submitted,next);
  assert.equal(submitted.statusCode,409);
  assert.equal(remove.mock.callCount(),0);
});

test('assessment deletion preserves submissions and reports missing records',async t=>{
  const submissions=t.mock.method(Submission,'exists',async()=>true);
  t.mock.method(AssessmentAttempt,'exists',async()=>false);
  const remove=t.mock.method(Assessment,'findByIdAndDelete',async()=>null);
  const linked=response();
  await controller.deleteAssessment({params:{id}},linked,next);
  assert.equal(linked.statusCode,409);
  assert.equal(remove.mock.callCount(),0);
  submissions.mock.mockImplementation(async()=>false);
  const missing=response();
  await controller.deleteAssessment({params:{id}},missing,next);
  assert.equal(missing.statusCode,404);
});

test('assessment submissions cannot bypass the timed attempt',async t=>{
  t.mock.method(Challenge,'findById',async()=>({language:['javascript']}));
  const create=t.mock.method(Submission,'create',async fields=>fields);
  const request={params:{},user:{_id:id},body:{assessment:otherId,challenge:id,language:'javascript',sourceCode:'console.log(1)'}};
  const denied=response();
  await controller.submit(request,denied,next);
  assert.equal(denied.statusCode,400);
  assert.equal(create.mock.callCount(),0);
  delete request.body.assessment;
  const accepted=response();
  await controller.submit(request,accepted,next);
  assert.equal(accepted.statusCode,201);
  assert.equal(create.mock.calls[0].arguments[0].assessment,undefined);
});

test('submission details include final code and test-case results',async t=>{
  const submissionId=id,attemptId=otherId;
  t.mock.method(Submission,'findById',async()=>({_id:submissionId,attempt:attemptId,challenge:id,sourceCode:'console.log(1)',language:'javascript',status:'accepted',passedTests:1,totalTests:1}));
  const attemptQuery={select:async()=>({answers:[{challenge:id}]})};
  t.mock.method(AssessmentAttempt,'findById',()=>attemptQuery);
  t.mock.method(JudgeJob,'findOne',async()=>({status:'completed',cases:[{input:'1',expectedOutput:'1'}],caseResults:['passed']}));
  const res=response();
  await controller.submissionDetails({params:{id:submissionId}},res,next);
  assert.equal(res.statusCode,200);
  assert.deepEqual(res.body,{sourceCode:'console.log(1)',language:'javascript',status:'accepted',passedTests:1,totalTests:1,output:undefined,testCases:[{input:'1',expectedOutput:'1',result:'passed'}]});
});

test('recruiter submission lists group all questions from one assessment attempt',async t=>{
  const attemptId='507f1f77bcf86cd799439014',secondQuestionId='507f1f77bcf86cd799439015',startedAt=new Date('2026-01-01T10:00:00Z');
  const records=[
    {_id:'507f1f77bcf86cd799439016',attempt:attemptId,assessment:{title:'Test 3'},candidate:{name:'Sid'},challenge:{title:'Question 1'},language:'javascript',status:'accepted',passedTests:1,totalTests:1,createdAt:startedAt},
    {_id:'507f1f77bcf86cd799439017',attempt:attemptId,assessment:{title:'Test 3'},candidate:{name:'Sid'},challenge:{title:'Question 2'},language:'javascript',status:'accepted',passedTests:2,totalTests:2,createdAt:startedAt},
    {_id:'507f1f77bcf86cd799439018',assessment:null,candidate:{name:'Sid'},challenge:{title:'Practice'},language:'javascript',status:'ungraded',createdAt:new Date('2026-01-02T10:00:00Z')}
  ];
  const submissionQuery={populate(){return this},sort(){return this},then(resolve){resolve(records)}};
  t.mock.method(Submission,'find',()=>submissionQuery);
  const attemptQuery={select:async()=>[{_id:attemptId,startedAt,answers:[{challenge:id},{challenge:secondQuestionId}]}]};
  t.mock.method(AssessmentAttempt,'find',()=>attemptQuery);
  const res=response();
  await controller.submissions({user:{role:'recruiter'}},res,next);
  assert.equal(res.body.length,2);
  const grouped=res.body.find(item=>item.groupType==='assessment');
  assert.equal(grouped._id,attemptId);
  assert.equal(grouped.questionCount,2);
  assert.equal(grouped.passedTests,3);
  assert.equal(grouped.totalTests,3);
  assert.equal(grouped.status,'accepted');
  assert.equal(res.body.find(item=>item.groupType==='practice').challenge.title,'Practice');
});

test('assessment attempt details return every question in attempt order',async t=>{
  const attemptId='507f1f77bcf86cd799439014',secondQuestionId='507f1f77bcf86cd799439015';
  const attempt={
    _id:attemptId,title:'Test 3',assessment:{title:'Test 3'},candidate:{name:'Sid'},status:'completed',startedAt:new Date(),
    answers:[
      {challenge:id,title:'Median of Two Sorted Arrays',language:'javascript',sourceCode:'console.log(2.5)',testCases:[{input:'data',expectedOutput:'2.5'}]},
      {challenge:secondQuestionId,title:'Example challenge',language:'javascript',sourceCode:'',testCases:[{input:'2 3',expectedOutput:'5'}]}
    ]
  };
  const attemptQuery={populate(){return this},then(resolve){resolve(attempt)}};
  t.mock.method(AssessmentAttempt,'findById',()=>attemptQuery);
  const submissionQuery={populate(){return this},then(resolve){resolve([{challenge:{_id:id,title:'Median of Two Sorted Arrays'},sourceCode:'console.log(2.5)',language:'javascript',status:'accepted',passedTests:1,totalTests:1}])}};
  t.mock.method(Submission,'find',()=>submissionQuery);
  t.mock.method(JudgeJob,'find',async()=>[{answerIndex:0,status:'completed',cases:[{input:'data',expectedOutput:'2.5'}],caseResults:['passed'],totalTests:1}]);
  const res=response();
  await controller.assessmentSubmissionDetails({params:{id:attemptId}},res,next);
  assert.equal(res.statusCode,200);
  assert.deepEqual(res.body.questions.map(question=>question.title),['Median of Two Sorted Arrays','Example challenge']);
  assert.equal(res.body.questions[0].testCases[0].result,'passed');
  assert.equal(res.body.questions[1].status,'not_submitted');
  assert.equal(res.body.questions[1].testCases[0].result,null);
});

test('challenge examples accept multiple input and expected-output pairs',async t=>{
  const create=t.mock.method(Challenge,'create',async fields=>({toObject:()=>fields}));
  const res=response();
  const examples=[{input:'2 3',expectedOutput:'5'},{input:'-2 5',expectedOutput:'3'},{input:'0 0',expectedOutput:'0'}];
  await controller.createChallenge({body:{title:'Add numbers',description:'Add two integers.',examples},user:{_id:id}},res,next);
  assert.equal(res.statusCode,201);
  assert.deepEqual(create.mock.calls[0].arguments[0].examples,examples);
  assert.equal(create.mock.calls[0].arguments[0].sampleInput,'2 3');
  assert.equal(create.mock.calls[0].arguments[0].sampleOutput,'5');
  const invalid=response();
  await controller.createChallenge({body:{title:'Invalid',description:'Bad example.',examples:[{input:3,expectedOutput:'3'}]},user:{_id:id}},invalid,next);
  assert.equal(invalid.statusCode,400);
  assert.equal(create.mock.callCount(),1);
});

test('hidden test cases are excluded by default and validate inputs',async t=>{
  assert.equal(Challenge.schema.path('testCases').options.select,false);
  const update=t.mock.method(Challenge,'findByIdAndUpdate',()=>{throw new Error('must not update')});
  const res=response();
  await controller.updateChallengeTestCases({params:{id},body:{testCases:[{input:3,expectedOutput:'3'}]}},res,next);
  assert.equal(res.statusCode,400);
  assert.equal(update.mock.callCount(),0);
});

test('ordinary challenge updates cannot change hidden test cases',async t=>{
  const update=t.mock.method(Challenge,'findByIdAndUpdate',async(challengeId,fields)=>({_id:challengeId,...fields}));
  const res=response();
  await controller.updateChallenge({params:{id},body:{title:'Edited',testCases:[{input:'secret',expectedOutput:'secret'}]}},res,next);
  assert.equal(res.statusCode,200);
  assert.deepEqual(update.mock.calls[0].arguments[1],{title:'Edited'});
});

test('challenge updates reject unavailable languages',async t=>{
  t.mock.method(Catalog,'countDocuments',async()=>0);
  const update=t.mock.method(Challenge,'findByIdAndUpdate',()=>{throw new Error('must not update')});
  const res=response();
  await controller.updateChallenge({params:{id},body:{language:['unavailable']}},res,next);
  assert.equal(res.statusCode,400);
  assert.equal(update.mock.callCount(),0);
});

test('new submissions are ungraded without an execution service',()=>{
  assert.equal(new Submission().status,'ungraded');
});

test('catalog entries used by challenges cannot be deleted',async t=>{
  t.mock.method(Catalog,'findOne',async()=>({_id:id,key:'arrays'}));
  t.mock.method(Challenge,'exists',async()=>true);
  const remove=t.mock.method(Catalog,'deleteOne',async()=>{throw new Error('must not delete')});
  const res=response();
  await catalog.remove({params:{id,kind:'categories'}},res,next);
  assert.equal(res.statusCode,409);
  assert.equal(remove.mock.callCount(),0);
});

test('language catalog only accepts runtimes provided by the isolated worker',async t=>{
  const create=t.mock.method(Catalog,'create',async fields=>fields);
  const supported=response();
  await catalog.create({params:{kind:'languages'},body:{key:'cpp',label:'C++'},user:{_id:id}},supported,next);
  assert.equal(supported.statusCode,201);
  assert.deepEqual(supported.body,{kind:'languages',key:'cpp',label:'C++'});
  const unsupported=response();
  await catalog.create({params:{kind:'languages'},body:{key:'ruby',label:'Ruby'},user:{_id:id}},unsupported,next);
  assert.equal(unsupported.statusCode,400);
  assert.equal(create.mock.callCount(),1);
});

test('admin user creation hashes passwords and excludes them from responses',async t=>{
  const create=t.mock.method(User,'create',async fields=>({toObject:()=>({...fields})}));
  const res=response();
  await controller.createUser({body:{name:'Example',email:'example@example.test',password:'test-password',role:'recruiter'}},res,next);
  assert.equal(res.statusCode,201);
  assert.equal(await require('bcryptjs').compare('test-password',create.mock.calls[0].arguments[0].password),true);
  assert.equal('password' in res.body,false);
});

test('users with platform history cannot be deleted',async t=>{
  t.mock.method(Challenge,'exists',async()=>false);
  t.mock.method(Assessment,'exists',async()=>true);
  t.mock.method(Submission,'exists',async()=>false);
  const remove=t.mock.method(User,'findByIdAndDelete',async()=>null);
  const res=response();
  await controller.deleteUser({params:{id},user:{_id:otherId}},res,next);
  assert.equal(res.statusCode,409);
  assert.equal(remove.mock.callCount(),0);
});

test('admins cannot disable their own account',async t=>{
  const update=t.mock.method(User,'findByIdAndUpdate',()=>{throw new Error('must not update')});
  const res=response();
  await controller.setUser({params:{id},user:{_id:id},body:{isActive:false}},res,next);
  assert.equal(res.statusCode,400);
  assert.equal(update.mock.callCount(),0);
});

test('management routes allow recruiters and reject candidates',async t=>{
  const express=require('express'),jwt=require('jsonwebtoken');
  const previousSecret=process.env.JWT_SECRET;
  process.env.JWT_SECRET='management-test-secret';
  t.after(()=>{if(previousSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previousSecret});
  t.mock.method(User,'findById',async userId=>({_id:userId,isActive:true,role:userId===id?'recruiter':'candidate'}));
  t.mock.method(Assessment,'findByIdAndUpdate',async(assessmentId,fields)=>({_id:assessmentId,...fields}));
  const app=express();app.use(express.json());app.use('/api',require('../routes/platformRoutes'));
  const server=await new Promise(resolve=>{const instance=app.listen(0,'127.0.0.1',()=>resolve(instance))});
  t.after(()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
  const url=`http://127.0.0.1:${server.address().port}/api/assessments/${id}`;
  const token=roleId=>jwt.sign({id:roleId},process.env.JWT_SECRET);
  const request=roleId=>fetch(url,{method:'PATCH',headers:{Authorization:`Bearer ${token(roleId)}`,'Content-Type':'application/json'},body:JSON.stringify({title:'Edited'})});
  const candidate=await request(otherId);
  assert.equal(candidate.status,403);
  const candidateList=await fetch(`http://127.0.0.1:${server.address().port}/api/candidates`,{headers:{Authorization:`Bearer ${token(otherId)}`}});
  assert.equal(candidateList.status,403);
  const groupedSubmissionDetails=await fetch(`http://127.0.0.1:${server.address().port}/api/submission-attempts/${id}`,{headers:{Authorization:`Bearer ${token(otherId)}`}});
  assert.equal(groupedSubmissionDetails.status,403);
  const hiddenCases=await fetch(`http://127.0.0.1:${server.address().port}/api/challenges/${id}/test-cases`,{headers:{Authorization:`Bearer ${token(otherId)}`}});
  assert.equal(hiddenCases.status,403);
  const submissionDetails=await fetch(`http://127.0.0.1:${server.address().port}/api/submissions/${id}`,{headers:{Authorization:`Bearer ${token(otherId)}`}});
  assert.equal(submissionDetails.status,403);
  const catalogEdit=await fetch(`http://127.0.0.1:${server.address().port}/api/catalog/languages`,{method:'POST',headers:{Authorization:`Bearer ${token(otherId)}`,'Content-Type':'application/json'},body:JSON.stringify({key:'test',label:'Test'})});
  assert.equal(catalogEdit.status,403);
  const shortlist=await fetch(`${url}/shortlist`,{method:'PATCH',headers:{Authorization:`Bearer ${token(otherId)}`,'Content-Type':'application/json'},body:JSON.stringify({candidate:otherId,shortlisted:true})});
  assert.equal(shortlist.status,403);
  const recruiter=await request(id);
  assert.equal(recruiter.status,200);
  assert.equal((await recruiter.json()).title,'Edited');
});
