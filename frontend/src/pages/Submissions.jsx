import {useEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import api from '../services/api';
import {useAuth} from '../context/AuthContext';

export default function Submissions(){
  const {user}=useAuth();
  const [params]=useSearchParams(),requestedAssessment=params.get('assessment')||'';
  const [items,setItems]=useState([]),[challenges,setChallenges]=useState([]),[form,setForm]=useState({challenge:'',language:'',sourceCode:'// Write your solution here\n'}),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState(''),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState('');
  const load=async()=>{const r=await api.get('/submissions');setItems(r.data)};
  useEffect(()=>{
    load().catch(e=>setMsg(e.response?.data?.message||'Failed to load submissions'));
    if(user.role==='candidate')api.get('/challenges').then(r=>{
      setChallenges(r.data);
      setForm(f=>({...f,challenge:r.data[0]?._id||'',language:r.data[0]?.language?.[0]||''}));
    }).catch(e=>setMsg(e.response?.data?.message||'Failed to load challenges'));
  },[user.role]);
  const currentChallenge=challenges.find(c=>c._id===form.challenge);
  const changeChallenge=id=>{
    const challenge=challenges.find(c=>c._id===id);
    setForm(f=>({...f,challenge:id,language:challenge?.language?.[0]||''}));
  };
  const closeDetails=()=>{setSelected('');setDetail(null);setDetailError('')};
  useEffect(()=>{
    if(!selected)return;
    const previousOverflow=document.body.style.overflow;
    const closeOnEscape=event=>{if(event.key==='Escape')closeDetails()};
    document.body.style.overflow='hidden';
    window.addEventListener('keydown',closeOnEscape);
    return ()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',closeOnEscape)};
  },[selected]);
  const toggleDetails=async submission=>{
    if(selected===submission._id){closeDetails();return}
    setSelected(submission._id);setDetail(null);setDetailError('');
    try{
      const path=submission.groupType==='assessment'?`/submission-attempts/${submission._id}`:`/submissions/${submission._id}`;
      const response=await api.get(path);setDetail(response.data);
    }
    catch(error){setDetailError(error.response?.data?.message||'Failed to load submission details')}
  };
  const submit=async e=>{
    e.preventDefault();setBusy(true);setMsg('');
    let saved=false;
    try{
      await api.post('/submissions',form);
      saved=true;await load();setMsg('Practice submission saved. Practice grading is not enabled.');
    }catch(error){setMsg(saved?'Submission saved, but the list could not be refreshed.':error.response?.data?.message||'Submission failed')}
    finally{setBusy(false)}
  };
  const selectedItem=items.find(item=>item._id===selected);
  const renderQuestionDetails=(question,index,total,isAssessmentGroup)=><article className="submission-question-review" key={`${index}-${question.title||'submission'}`}>
    <div className="submission-detail-head"><div><p className="eyebrow">{isAssessmentGroup?`QUESTION ${index+1} OF ${total}`:'SUBMITTED SOLUTION'}</p><h3>{question.title||'Source code'}</h3></div><div className="submission-metrics"><span className="tag">{question.language}</span><span className={`tag submission-status submission-status-${question.status}`}>{question.status.replace(/_/g,' ')}</span>{question.totalTests>0&&<span className="tag">{question.passedTests} / {question.totalTests} tests passed</span>}</div></div>
    <pre className="submission-code" aria-label={`${question.title||'Submitted'} source code`}><code>{question.sourceCode||'No source code was saved.'}</code></pre>
    {question.output&&<div className="submission-output"><strong>Execution note</strong><p>{question.output}</p></div>}
    {question.testCases.length>0?<div className="submission-cases"><div className="submission-cases-head"><div><p className="eyebrow">GRADING DETAILS</p><h3>Test cases</h3></div><span className="muted">{question.testCases.length} cases</span></div>{question.testCases.map((test,caseIndex)=><article className="submission-case" key={caseIndex}>
      <div className="submission-case-head"><strong>Test case {String(caseIndex+1).padStart(2,'0')}</strong><span className={`tag submission-case-status ${test.result==='passed'?'case-pass':test.result?'case-fail':''}`}>{test.result?test.result.replace(/_/g,' '):'Not graded yet'}</span></div>
      <div className="submission-io"><div><b>Input</b><pre>{test.input||'—'}</pre></div><div><b>Expected output</b><pre>{test.expectedOutput||'—'}</pre></div></div>
    </article>)}</div>:<p className="muted">No final test-case results are available for this question.</p>}
  </article>;
  return <>
    <div className="pagehead"><div><p className="eyebrow">CODE ACTIVITY</p><h1>{user.role==='candidate'?'My submissions':'Candidate submissions'}</h1><p className="muted">{user.role==='candidate'?'Review your assessment work or submit a practice solution.':'Review submitted candidate work.'}</p></div></div>
    {user.role==='candidate'&&requestedAssessment&&<div className="panel"><p>Assessment solutions must be submitted in the timed test.</p><Link to={`/assessments/${encodeURIComponent(requestedAssessment)}/take`}>Start / resume test</Link></div>}
    {user.role==='candidate'&&<form className="panel submitform" onSubmit={submit}>
      <h3>Submit practice solution</h3>
      <label>Challenge<select aria-label="Challenge" value={form.challenge} onChange={e=>changeChallenge(e.target.value)} required><option value="" disabled>Select a challenge</option>{challenges.map(c=><option value={c._id} key={c._id}>{c.title}</option>)}</select></label>
      <label>Language<select aria-label="Language" value={form.language} onChange={e=>setForm({...form,language:e.target.value})} required>{(currentChallenge?.language||[]).map(language=><option value={language} key={language}>{language}</option>)}</select></label>
      <textarea aria-label="Source code" className="editor" value={form.sourceCode} onChange={e=>setForm({...form,sourceCode:e.target.value})} required/>
      <button disabled={busy||!currentChallenge||!form.language}>Submit practice code</button>
      <p className="muted">Practice submissions are saved without execution or grading.</p>
    </form>}
    {msg&&<p role="status">{msg}</p>}
    <div className="panel submission-list">{items.map(s=><div className="submission-entry" key={s._id}>
      <div className="item submission-row"><div className="submission-summary"><b>{s.groupType==='assessment'?s.assessment?.title||'Assessment':s.challenge?.title||'Challenge'}</b><small>{s.groupType==='assessment'?`${s.candidate?.name||'Candidate'} · ${s.questionCount} questions · ${s.language}`:`${s.assessment?.title||'Practice'} · ${s.candidate?.name||'You'} · ${s.language}`} · {new Date(s.createdAt).toLocaleString()}</small>{s.totalTests>0&&<small>{s.passedTests} / {s.totalTests} tests passed</small>}{s.output&&<small>{s.output}</small>}</div><div className="actions submission-actions"><span className="tag">{s.status==='queued'?(s.groupType==='assessment'||s.attempt?'Grading queued':'Not graded'):s.status.replace('_',' ')}</span>{user.role!=='candidate'&&<button type="button" className="secondary smallbtn" aria-expanded={selected===s._id} onClick={()=>toggleDetails(s)}>{selected===s._id?'Hide details':s.groupType==='assessment'?'View all questions':'View code & tests'}</button>}</div></div>
    </div>)}{!items.length&&<p className="muted">No submissions yet.</p>}</div>
    {selected&&<div className="submission-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)closeDetails()}}>
      <section className="submission-modal" role="dialog" aria-modal="true" aria-labelledby="submission-modal-title">
        <div className="submission-modal-header"><div><p className="eyebrow">SUBMISSION REVIEW</p><h2 id="submission-modal-title">{selectedItem?.groupType==='assessment'?selectedItem.assessment?.title||'Assessment':selectedItem?.challenge?.title||'Candidate submission'}</h2><p className="muted">{selectedItem?.candidate?.name||'Candidate'} · {selectedItem?.groupType==='assessment'?`${selectedItem.questionCount} questions`:`${selectedItem?.assessment?.title||'Practice'} · ${selectedItem?.language}`}</p></div><button type="button" className="secondary smallbtn submission-modal-close" onClick={closeDetails} autoFocus>Close</button></div>
        <div className="submission-modal-body">
          {detailError?<p className="error" role="alert">{detailError}</p>:!detail?<p className="muted" role="status">Loading submission details...</p>:Array.isArray(detail.questions)?<div className="submission-question-list">{detail.questions.map((question,index)=>renderQuestionDetails(question,index,detail.questions.length,true))}</div>:renderQuestionDetails(detail,0,1,false)}
        </div>
      </section>
    </div>}
  </>;
}
