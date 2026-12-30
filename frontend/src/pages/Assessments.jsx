import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import api from '../services/api';
import {useAuth} from '../context/AuthContext';

const languageLabels={javascript:'JavaScript',python:'Python',java:'Java',c:'C',cpp:'C++'};
const emptyForm = () => ({title:'',description:'',durationMinutes:60,status:'draft',challenges:[],languages:[],candidates:[]});

export default function Assessments(){
  const {user}=useAuth();
  const [items,setItems]=useState([]),[challenges,setChallenges]=useState([]),[challengeState,setChallengeState]=useState('loading'),[candidates,setCandidates]=useState([]),[candidateState,setCandidateState]=useState('loading'),[form,setForm]=useState(emptyForm),[editing,setEditing]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const canManage=['admin','recruiter'].includes(user.role);
  const load=async()=>{const r=await api.get('/assessments');setItems(r.data)};
  const loadChallenges=async()=>{
    setChallengeState('loading');
    try{const r=await api.get('/challenges');setChallenges(r.data);setChallengeState('ready')}
    catch(e){setChallengeState('error');setMsg(e.response?.data?.message||'Failed to load challenges')}
  };
  const loadCandidates=async()=>{
    setCandidateState('loading');
    try{const r=await api.get('/candidates');setCandidates(r.data);setCandidateState('ready')}
    catch(e){setCandidateState('error');setMsg(e.response?.data?.message||'Failed to load candidates')}
  };
  useEffect(()=>{
    load().catch(e=>setMsg(e.response?.data?.message||'Failed to load assessments'));
    if(canManage){
      loadChallenges();
      loadCandidates();
    }
  },[canManage]);
  const reset=()=>{setEditing(null);setForm(emptyForm())};
  const edit=a=>{
    setEditing(a._id);
    const challengeIds=(a.challenges||[]).map(c=>typeof c==='string'?c:c._id);
    const legacyLanguages=[...new Set(challenges.filter(c=>challengeIds.includes(c._id)).flatMap(c=>c.language||[]))];
    const selectedLanguages=a.languages?.length?a.languages:legacyLanguages;
    setForm({title:a.title,description:a.description||'',durationMinutes:a.durationMinutes,status:a.status,challenges:challengeIds,languages:selectedLanguages.filter(language=>legacyLanguages.includes(language)),candidates:(a.candidates||[]).map(c=>c._id)});
    setMsg('');
  };
  const save=async e=>{
    e.preventDefault();setBusy(true);setMsg('');
    let saved=false;
    try{
      if(editing)await api.patch(`/assessments/${editing}`,form);
      else await api.post('/assessments',form);
      const message=editing?'Assessment updated':'Assessment created';
      saved=true;reset();await load();setMsg(message);
    }catch(error){setMsg(saved?'Assessment saved, but the list could not be refreshed.':error.response?.data?.message||'Failed to save assessment')}
    finally{setBusy(false)}
  };
  const remove=async a=>{
    if(!window.confirm(`Delete assessment "${a.title}"?`))return;
    setBusy(true);setMsg('');
    let deleted=false;
    try{
      await api.delete(`/assessments/${a._id}`);
      deleted=true;
      if(editing===a._id)reset();
      await load();setMsg('Assessment deleted');
    }catch(error){setMsg(deleted?'Assessment deleted, but the list could not be refreshed.':error.response?.data?.message||'Failed to delete assessment')}
    finally{setBusy(false)}
  };
  const toggleChallenge=id=>setForm(current=>{
    const selected=current.challenges.includes(id)?current.challenges.filter(value=>value!==id):[...current.challenges,id];
    const available=new Set(challenges.filter(c=>selected.includes(c._id)).flatMap(c=>c.language||[]));
    return {...current,challenges:selected,languages:current.languages.filter(language=>available.has(language))};
  });
  const toggleLanguage=language=>setForm(current=>({...current,languages:current.languages.includes(language)?current.languages.filter(value=>value!==language):[...current.languages,language]}));
  const toggleCandidate=id=>setForm(current=>({...current,candidates:current.candidates.includes(id)?current.candidates.filter(value=>value!==id):[...current.candidates,id]}));
  const previouslyAssigned=items.find(a=>a._id===editing)?.candidates||[];
  const candidateOptions=[...candidates,...previouslyAssigned.filter(c=>!candidates.some(candidate=>candidate._id===c._id))];
  const selectedChallenges=challenges.filter(c=>form.challenges.includes(c._id));
  const availableLanguages=[...new Set(selectedChallenges.flatMap(c=>c.language||[]))];
  const challengesWithoutAllowedLanguage=selectedChallenges.filter(c=>!(c.language||[]).some(language=>form.languages.includes(language)));
  const invalidLanguageSelection=form.challenges.length>0&&(!form.languages.length||challengesWithoutAllowedLanguage.length>0);
  return <>
    <div className="pagehead"><div><p className="eyebrow">TEST MANAGEMENT</p><h1>Assessments</h1><p className="muted">Manage coding tests and candidate access.</p></div></div>
    {canManage&&<form className="panel createform" onSubmit={save}>
      <h3>{editing?'Edit assessment':'Create assessment'}</h3>
      <input aria-label="Assessment title" placeholder="Assessment title" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} required/>
      <textarea aria-label="Assessment description" placeholder="Description" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/>
      <div className="formrow"><input aria-label="Duration in minutes" type="number" min="5" step="1" value={form.durationMinutes} onChange={e=>setForm({...form,durationMinutes:Number(e.target.value)})} required/><select aria-label="Assessment status" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></select></div>
      <details className="selection-disclosure">
        <summary><span>Assign challenge questions</span><small>{form.challenges.length} selected</small></summary>
        <fieldset className="selection-list" disabled={challengeState!=='ready'}><legend className="visually-hidden">Challenge questions</legend>
          {challengeState==='loading'&&<p className="muted">Loading challenges...</p>}
          {challengeState==='ready'&&challenges.map(c=><label className="selection-option" key={c._id}><input type="checkbox" checked={form.challenges.includes(c._id)} onChange={()=>toggleChallenge(c._id)}/><span><strong>{c.title}</strong><small>{c.difficulty}</small></span></label>)}
          {challengeState==='ready'&&!challenges.length&&<p className="muted">No challenges available.</p>}
        </fieldset>
      </details>
      <fieldset className="challenge-options" disabled={challengeState!=='ready'||!availableLanguages.length}><legend>Languages allowed in this exam</legend>
        {!form.challenges.length&&<p className="muted">Select challenges to choose the languages candidates can use.</p>}
        {!!availableLanguages.length&&<label><input type="checkbox" checked={availableLanguages.every(language=>form.languages.includes(language))} onChange={e=>setForm(current=>({...current,languages:e.target.checked?availableLanguages:[]}))}/>Select all available languages</label>}
        {availableLanguages.map(language=><label key={language}><input type="checkbox" checked={form.languages.includes(language)} onChange={()=>toggleLanguage(language)}/>{languageLabels[language]||language}</label>)}
        {!!form.challenges.length&&!form.languages.length&&<p className="error">Select at least one language.</p>}
        {!!challengesWithoutAllowedLanguage.length&&!!form.languages.length&&<p className="error">Every selected challenge must support at least one chosen language.</p>}
      </fieldset>
      {challengeState==='error'&&<><p className="error">Challenges could not be loaded. Retry before saving.</p><button type="button" className="secondary" onClick={()=>{setMsg('');loadChallenges()}}>Retry loading challenges</button></>}
      <details className="selection-disclosure">
        <summary><span>Assign candidates</span><small>{form.candidates.length} selected</small></summary>
        <fieldset className="selection-list" disabled={candidateState!=='ready'}><legend className="visually-hidden">Candidates</legend>
          {candidateState==='loading'&&<p className="muted">Loading candidates...</p>}
          {candidateState==='ready'&&candidateOptions.map(c=><label className="selection-option" key={c._id}><input type="checkbox" checked={form.candidates.includes(c._id)} onChange={()=>toggleCandidate(c._id)}/><span><strong>{c.name}</strong><small>{c.email}{c.role&&c.role!=='candidate'?' · no longer a candidate':c.isActive===false?' · inactive':''}</small></span></label>)}
          {candidateState==='ready'&&!candidateOptions.length&&<p className="muted">No registered candidates available.</p>}
        </fieldset>
      </details>
      {candidateState==='error'&&<><p className="error">Candidates could not be loaded. Retry before saving.</p><button type="button" className="secondary" onClick={()=>{setMsg('');loadCandidates()}}>Retry loading candidates</button></>}
      <p className="muted">Only assigned candidates can see this assessment when it is published. Inactive candidates cannot sign in.</p>
      <div className="actions"><button type="submit" disabled={busy||candidateState!=='ready'||challengeState!=='ready'||invalidLanguageSelection}>{editing?'Save assessment':'Create assessment'}</button>{editing&&<button type="button" className="secondary" disabled={busy} onClick={reset}>Cancel</button>}</div>
    </form>}
    {msg&&<p role="status">{msg}</p>}
    <div className="assessment-list">{items.map(a=>{
      const completed=!canManage&&a.attemptStatus==='completed';
      const inProgress=!canManage&&a.attemptStatus==='in_progress';
      const cardStatus=completed?'Completed':inProgress?'In progress':a.status;
      const statusClass=completed?'completed':inProgress?'in-progress':a.status;
      return <article className="assessment-card" key={a._id}>
        <div className="assessment-card-header">
          <div className="assessment-card-title"><p className="eyebrow">ASSESSMENT</p><h2>{a.title}</h2></div>
          <div className="assessment-card-actions"><span className={`tag assessment-status assessment-status-${statusClass}`}>{cardStatus}</span>{canManage?<><button className="smallbtn secondary" type="button" disabled={busy} onClick={()=>edit(a)} aria-label={`Edit ${a.title}`}>Edit</button><button className="smallbtn danger" type="button" disabled={busy} onClick={()=>remove(a)} aria-label={`Delete ${a.title}`}>Delete</button></>:<Link className="assessment-start" to={`/assessments/${encodeURIComponent(a._id)}/take`}>{completed?'View submission':inProgress?'Resume test':'Start test'}</Link>}</div>
        </div>
        <p className="assessment-description">{a.description||'No description provided.'}</p>
        <div className="assessment-metadata">
          <div><small>Duration</small><strong>{a.durationMinutes} minutes</strong></div>
          <div><small>Challenges</small><strong>{a.challenges?.length||0}</strong></div>
          {canManage&&<div><small>Assigned candidates</small><strong>{a.candidates?.length||0}</strong></div>}
        </div>
        <div className="assessment-card-section"><h3>Challenges</h3>{a.challenges?.length?<div className="assessment-chip-list">{a.challenges.map(challenge=><span className="assessment-chip" key={challenge._id}>{challenge.title}</span>)}</div>:<p className="muted">No challenges assigned.</p>}</div>
        {canManage&&<div className="assessment-card-section"><h3>Assigned candidates</h3>{a.candidates?.length?<div className="assessment-candidate-list">{a.candidates.map(candidate=><div className="assessment-candidate" key={candidate._id}><strong>{candidate.name}</strong><span>{candidate.email}</span></div>)}</div>:<p className="muted">No candidates assigned.</p>}</div>}
      </article>
    })}{!items.length&&<div className="panel"><p className="muted">No assessments available.</p></div>}</div>
  </>;
}
