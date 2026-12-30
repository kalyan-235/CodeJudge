require('dotenv').config();
const {spawn,execFile}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {promisify}=require('node:util');
const connectDB=require('../config/db');
const AssessmentAttempt=require('../models/AssessmentAttempt');
const JudgeJob=require('../models/JudgeJob');
const Submission=require('../models/Submission');
const assessmentCases=require('./assessmentCases');
const execFileAsync=promisify(execFile);

const runtimes={
  javascript:{image:'node:22-alpine',command:'node',flag:'-e',script:"const fs=require('fs'),cp=require('child_process');let b=Buffer.alloc(1),s='';while(fs.readSync(0,b,0,1,null)&&b[0]!==10)s+=String.fromCharCode(b[0]);fs.writeFileSync('/tmp/main.js',Buffer.from(s,'base64'));const p=cp.spawnSync(process.execPath,['/tmp/main.js'],{stdio:'inherit'});process.exit(p.status===null?1:p.status);"},
  python:{image:'python:3.13-alpine',command:'python',flag:'-c',script:"import os,base64\ns=b''\nwhile True:\n b=os.read(0,1)\n if not b or b==b'\\n': break\n s+=b\nopen('/tmp/main.py','wb').write(base64.b64decode(s))\nos.execlp('python','python','/tmp/main.py')"},
  java:{image:'eclipse-temurin:21-jdk-alpine',command:'sh',flag:'-c',compile:true,script:"set -eu\nIFS= read -r encoded\nprintf '%s' \"$encoded\" | base64 -d > /tmp/Main.java\ncat > /tmp/input\nif ! javac -J-Xmx128m /tmp/Main.java >/dev/null 2>&1; then printf '%s' \"$1\" >&2; exit 42; fi\nexec java -Xmx128m -Xss512k -XX:ActiveProcessorCount=1 -cp /tmp Main < /tmp/input"},
  c:{image:'gcc:14',command:'sh',flag:'-c',compile:true,executableTmpfs:true,script:"set -eu\nIFS= read -r encoded\nprintf '%s' \"$encoded\" | base64 -d > /work/main.c\ncat > /work/input\nif ! gcc -std=c17 -O1 -pipe /work/main.c -o /work/main >/dev/null 2>&1; then printf '%s' \"$1\" >&2; exit 42; fi\nexec /work/main < /work/input"},
  cpp:{image:'gcc:14',command:'sh',flag:'-c',compile:true,executableTmpfs:true,script:"set -eu\nIFS= read -r encoded\nprintf '%s' \"$encoded\" | base64 -d > /work/main.cpp\ncat > /work/input\nif ! g++ -std=c++20 -O1 -pipe /work/main.cpp -o /work/main >/dev/null 2>&1; then printf '%s' \"$1\" >&2; exit 42; fi\nexec /work/main < /work/input"}
};

async function runCase(language,sourceCode,input){
  const runtime=runtimes[language];
  if(!runtime)throw new Error('Unsupported execution language.');
  const name=`codejudge-${randomUUID()}`;
  const compileMarker=randomUUID(),tmpfs=['/tmp:rw,noexec,nosuid,size=16m,mode=1777'];
  if(runtime.executableTmpfs)tmpfs.push('/work:rw,exec,nosuid,size=32m,mode=1777');
  const args=['run','--rm','--pull=never','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','32','--memory','512m','--cpus','0.5','--user','65534:65534',...tmpfs.flatMap(mount=>['--tmpfs',mount]),'--ulimit','nofile=64:64','-i',runtime.image,'timeout','5',runtime.command,runtime.flag,runtime.script,...(runtime.compile?['codejudge-runner',compileMarker]:[])];
  let proc,timeout,output='',errorOutput='',limited=false,timedOut=false;
  try{
    const result=await new Promise((resolve,reject)=>{
      proc=spawn('docker',args,{windowsHide:true});
      proc.on('error',reject);
      proc.stdout.on('data',data=>{output+=data.toString();if(output.length>65536){limited=true;proc.kill()}});
      proc.stderr.on('data',data=>{errorOutput+=data.toString();if(errorOutput.length>65536){limited=true;proc.kill()}});
      proc.stdin.on('error',error=>{if(error.code!=='EPIPE')reject(error)});
      proc.on('close',code=>resolve(code));
      timeout=setTimeout(()=>{timedOut=true;proc.kill()},15000);
      proc.stdin.end(Buffer.from(`${Buffer.from(sourceCode).toString('base64')}\n${input||''}`));
    });
    if(timedOut||limited) return {status:'runtime_error',output:''};
    if(runtime.compile&&result===42&&errorOutput===compileMarker)return {status:'compile_error',output:''};
    if(result===125||result===null)throw new Error('Docker could not start the isolated runner.');
    if(result!==0)return {status:'runtime_error',output:''};
    return {status:'ok',output};
  }finally{
    clearTimeout(timeout);
    if(timedOut||limited)await execFileAsync('docker',['rm','-f',name],{timeout:10000}).catch(error=>console.error('Runner cleanup failed:',error.message));
  }
}
const normalized=value=>String(value||'').replace(/\r\n/g,'\n').trimEnd();
async function scheduleFinalization(attempt){
  for(let index=0;index<attempt.answers.length;index++){
    const answer=attempt.answers[index];
    if(!answer.sourceCode.trim())continue;
    const cases=assessmentCases(answer);
    await Submission.updateOne({attempt:attempt._id,challenge:answer.challenge},{$setOnInsert:{candidate:attempt.candidate,assessment:attempt.assessment,language:answer.language,sourceCode:answer.sourceCode,status:cases.length?'queued':'ungraded'}},{upsert:true});
    if(cases.length)await JudgeJob.updateOne({attempt:attempt._id,answerIndex:index,kind:'final'},{$setOnInsert:{candidate:attempt.candidate,language:answer.language,sourceCode:answer.sourceCode,cases}},{upsert:true});
  }
  await AssessmentAttempt.updateOne({_id:attempt._id},{$set:{finalizationScheduled:true}});
}
async function processJob(job){
  let passed=0,runtimeError=false,compileError=false;
  const caseResults=[];
  try{
    for(let index=0;index<job.cases.length;index++){
      const test=job.cases[index];
      await JudgeJob.updateOne({_id:job._id,status:'running'},{$set:{startedAt:new Date()}});
      const result=await runCase(job.language,job.sourceCode,test.input);
      if(result.status==='compile_error'){
        compileError=true;
        caseResults.push('compile_error',...Array(job.cases.length-index-1).fill('compile_error'));
        break;
      }
      if(result.status!=='ok'){runtimeError=true;caseResults.push('runtime_error')}
      else if(normalized(result.output)===normalized(test.expectedOutput)){passed++;caseResults.push('passed')}
      else caseResults.push('wrong_answer');
    }
    const status=compileError?'compile_error':runtimeError?'runtime_error':passed===job.cases.length?'accepted':'wrong_answer';
    if(job.kind==='final'){
      const attempt=await AssessmentAttempt.findById(job.attempt);
      await Submission.updateOne({attempt:job.attempt,challenge:attempt.answers[job.answerIndex].challenge},{$set:{status,passedTests:passed,totalTests:job.cases.length}});
    }
    await JudgeJob.updateOne({_id:job._id},{$set:{status:'completed',passedTests:passed,totalTests:job.cases.length,caseResults,message:compileError?'Code did not compile.':runtimeError?'A test encountered a runtime error or exceeded the time limit.':`${passed} of ${job.cases.length} tests passed.`}});
  }catch(error){
    console.error('Judge job failed:',error);
    if(job.kind==='final'){
      const attempt=await AssessmentAttempt.findById(job.attempt);
      if(attempt)await Submission.updateOne({attempt:job.attempt,challenge:attempt.answers[job.answerIndex].challenge},{$set:{status:'ungraded',output:'Execution failed; contact an administrator.'}});
    }
    await JudgeJob.updateOne({_id:job._id},{$set:{status:'error',message:'Code execution is unavailable. Contact an administrator.'}});
  }
}
async function work(){
  await AssessmentAttempt.updateMany({status:'in_progress',endsAt:{$lte:new Date()}},{$set:{status:'completed'}});
  const attempt=await AssessmentAttempt.findOne({status:'completed',finalizationScheduled:{$ne:true}});
  if(attempt)await scheduleFinalization(attempt);
  const job=await JudgeJob.findOneAndUpdate({$or:[{status:'queued'},{status:'running',startedAt:{$lt:new Date(Date.now()-45000)}}]},{$set:{status:'running',startedAt:new Date()}},{sort:{createdAt:1},new:true});
  if(job)await processJob(job);
}
async function main(){
  await connectDB();
  await Promise.all([AssessmentAttempt.init(),JudgeJob.init(),Submission.init()]);
  console.log('CodeJudge worker started.');
  while(true){try{await work()}catch(error){console.error('Worker error:',error)}await new Promise(resolve=>setTimeout(resolve,1000))}
}
if(require.main===module)main().catch(error=>{console.error(error);process.exit(1)});
module.exports={runCase,processJob,scheduleFinalization};
