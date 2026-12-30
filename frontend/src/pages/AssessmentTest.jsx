import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import api from '../services/api';
import {useAuth} from '../context/AuthContext';

const errorMessage=error=>error.response?.data?.message||'Connection failed. Your latest changes may not be saved.';
const clock=seconds=>`${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor(seconds%3600/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;

export default function AssessmentTest(){
  const {id}=useParams();
  const {user}=useAuth();
  const [attempt,setAttempt]=useState(null),[answer,setAnswer]=useState(null),[seconds,setSeconds]=useState(0),[message,setMessage]=useState(''),[saveState,setSaveState]=useState('Saved'),[busy,setBusy]=useState(false),[job,setJob]=useState(null),[resultsStale,setResultsStale]=useState(false);
  const answerRef=useRef(null),revisionRef=useRef(0),generationRef=useRef(0),queueRef=useRef(Promise.resolve()),timerRef=useRef(null),offsetRef=useRef(0),busyRef=useRef(false),lastCodeRef=useRef('');
  const applyAttempt=value=>{
    offsetRef.current=new Date(value.serverTime).getTime()-Date.now();
    setSeconds(Math.max(0,Math.ceil((new Date(value.endsAt).getTime()-(Date.now()+offsetRef.current))/1000)));
    setAttempt(value);
    if(value.question){
      const current={index:value.currentIndex,language:value.question.language,sourceCode:value.question.sourceCode};
      answerRef.current=current;revisionRef.current=value.question.revision;generationRef.current=0;
      lastCodeRef.current=current.sourceCode;setAnswer(current);setSaveState('Saved');
    }
  };
  useEffect(()=>{
    let active=true;
    api.post(`/assessments/${id}/start`).then(response=>{if(active)applyAttempt(response.data)}).catch(error=>{if(active)setMessage(errorMessage(error))});
    return ()=>{active=false;clearTimeout(timerRef.current)};
  },[id]);
  useEffect(()=>{
    if(!attempt||attempt.status!=='in_progress')return;
    let checking=false;
    const timer=setInterval(async()=>{
      const remaining=Math.max(0,Math.ceil((new Date(attempt.endsAt).getTime()-(Date.now()+offsetRef.current))/1000));
      setSeconds(remaining);
      if(!remaining&&!checking){
        checking=true;
        try{const response=await api.get(`/attempts/${attempt._id}`);if(response.data.status==='completed'){clearTimeout(timerRef.current);setAttempt(response.data);setMessage('Time is up. Your last saved answers were submitted.')}else offsetRef.current=new Date(response.data.serverTime).getTime()-Date.now()}
        catch(error){setMessage(errorMessage(error))}
        finally{checking=false}
      }
    },1000);
    return ()=>clearInterval(timer);
  },[attempt?._id,attempt?.status]);
  useEffect(()=>{
    if(!job||!['queued','running'].includes(job.status))return;
    let cancelled=false,timeout;
    const poll=async()=>{
      try{
        const response=await api.get(`/attempts/${attempt._id}/jobs/${job._id}`);
        if(cancelled)return;
        setJob(response.data);
        if(['queued','running'].includes(response.data.status))timeout=setTimeout(poll,2000);
      }catch(error){if(!cancelled){setMessage(errorMessage(error));timeout=setTimeout(poll,5000)}}
    };
    timeout=setTimeout(poll,2000);
    return ()=>{cancelled=true;clearTimeout(timeout)};
  },[job?._id,job?.status,attempt?._id]);
  const saveNow=()=>{
    clearTimeout(timerRef.current);
    const snapshot={...answerRef.current},generation=generationRef.current;
    const operation=queueRef.current.catch(()=>{}).then(async()=>{
      const response=await api.put(`/attempts/${attempt._id}/answer`,{...snapshot,revision:revisionRef.current});
      revisionRef.current=response.data.question.revision;
      if(generation===generationRef.current)setSaveState('Saved');
    }).catch(error=>{setSaveState('Not saved');setMessage(errorMessage(error));throw error});
    queueRef.current=operation;
    return operation;
  };
  const change=updates=>{
    const next={...answerRef.current,...updates};
    answerRef.current=next;lastCodeRef.current=next.sourceCode;generationRef.current++;
    setAnswer(next);setSaveState('Unsaved');setMessage('');if(job)setResultsStale(true);
    clearTimeout(timerRef.current);
    timerRef.current=setTimeout(()=>{saveNow().catch(()=>{})},400);
  };
  const runTest=async()=>{
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setMessage('');setJob(null);setResultsStale(false);
    try{
      await saveNow();
      const response=await api.post(`/attempts/${attempt._id}/test`,{index:answerRef.current.index});
      setJob(response.data);
    }catch(error){setMessage(errorMessage(error))}
    finally{busyRef.current=false;setBusy(false)}
  };
  const submit=async()=>{
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setMessage('');
    try{
      await saveNow();
      const response=await api.post(`/attempts/${attempt._id}/submit`,{...answerRef.current,revision:revisionRef.current});
      setJob(null);applyAttempt(response.data);
      if(response.data.status==='completed')setMessage('Assessment submitted. Results will appear in My submissions.');
    }catch(error){setMessage(errorMessage(error))}
    finally{busyRef.current=false;setBusy(false)}
  };
  if(!attempt)return <div className="panel"><h2>{message?'Unable to start assessment':'Starting assessment...'}</h2>{message&&<p className="error" role="alert">{message}</p>}<Link to="/assessments">Back to assessments</Link></div>;
  if(attempt.status==='completed')return <div className="panel"><h2>Assessment submitted</h2><p>{message||'Your assessment has ended. Your last saved answers were submitted.'}</p><p className="muted">Results will appear in My submissions when grading finishes. Unsaved changes could not be included.</p><div className="actions"><Link to="/submissions">View my submissions</Link><Link to="/assessments">Back to assessments</Link></div>{lastCodeRef.current&&<details><summary>Last code shown in this browser</summary><textarea className="editor exam-editor" aria-label="Last code shown" readOnly value={lastCodeRef.current}/></details>}</div>;
  const question=attempt.question;
  return <section className="exam">
    <div className="exam-header"><div className="exam-title"><p className="eyebrow">ASSESSMENT</p><h1>{attempt.title}</h1><span className="muted">Question {attempt.currentIndex+1} of {attempt.questionsCount}</span><Link className="exam-return" to="/assessments">Back to assessments</Link></div><div className="exam-identity"><span className="muted">Candidate</span><strong>{user.name}</strong></div><div><span className="muted">Time remaining</span><strong className="exam-timer" role="timer">{clock(seconds)}</strong></div></div>
    <p className="muted exam-hint">One attempt only. The last saved code is submitted when time expires.</p>
    {message&&<p className="error" role="alert">{message}</p>}
    <div className="exam-grid">
      <article className="panel exam-question"><div className="actions"><span className="tag">{question.difficulty}</span><span className="muted">Question {attempt.currentIndex+1}</span></div><h2>{question.title}</h2><div className="exam-description">{question.description}</div><h3>Examples</h3>{question.examples.length?question.examples.map((example,index)=><div className="sample" key={index}><small>Input {question.examples.length>1?index+1:''}</small><pre>{example.input||'—'}</pre><small>Expected output</small><pre>{example.expectedOutput||'—'}</pre></div>):<p className="muted">No sample examples provided.</p>}<p className="muted">Additional test cases are hidden. Test results show how many passed.</p></article>
      <div className="panel exam-code"><div className="exam-code-head"><h2>Code</h2><label>Language <select aria-label="Programming language" value={answer.language} disabled={busy||question.languages.length===1} onChange={event=>change({language:event.target.value})}>{question.languages.map(language=><option key={language} value={language}>{({javascript:'JavaScript',python:'Python',java:'Java',c:'C',cpp:'C++'})[language]||language}</option>)}</select></label></div><p className="muted exam-code-hint">Read from standard input and print the result to standard output.</p><textarea className="editor exam-editor" aria-label="Source code" spellCheck="false" disabled={busy} value={answer.sourceCode} onChange={event=>change({sourceCode:event.target.value})}/><div className="exam-code-actions"><span className="muted" role="status">{saveState}</span><div className="actions"><button type="button" className="secondary" disabled={busy||!answer.sourceCode.trim()||!!job&&['queued','running'].includes(job.status)} onClick={runTest}>Test code</button><button type="button" disabled={busy||!answer.sourceCode.trim()} onClick={submit}>{attempt.currentIndex===attempt.questionsCount-1?'Submit assessment':'Submit and next'}</button></div></div>{job&&<div className="exam-result" role="status">
        {job.status==='queued'?'Test queued; waiting for the execution worker.':job.status==='running'?'Running tests...':job.status==='completed'?<><strong>{job.passedTests} / {job.totalTests} test cases passed</strong>{job.caseResults?.length>0&&<ol className="exam-case-list" aria-label="Test case results">{job.caseResults.map((result,index)=><li className={result==='passed'?'exam-case-passed':'exam-case-failed'} key={index}>Test case {index+1}: {result==='passed'?'Passed':result==='wrong_answer'?'Wrong answer':result==='compile_error'?'Compile error':'Runtime error'}</li>)}</ol>}{!job.caseResults?.length&&<p>Individual results are unavailable for this test.</p>}</>:job.message}
        {resultsStale&&<p className="muted">Results are for the previously tested code.</p>}
      </div>}</div>
    </div>
  </section>;
}
