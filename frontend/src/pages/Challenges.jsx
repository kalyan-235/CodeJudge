import {useEffect,useState} from 'react';
import api from '../services/api';
import {useAuth} from '../context/AuthContext';
import {readSheet} from 'read-excel-file/browser';
import Papa from 'papaparse';

const emptyForm = languages => ({title:'',description:'',difficulty:'Easy',category:'',language:languages,examples:[{input:'',expectedOutput:''}]});
const normalizedHeader=value=>String(value??'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const importAliases={
  title:['title','challengetitle','problemtitle','questiontitle'],
  description:['description','problemdescription','questiondescription'],
  difficulty:['difficulty','level'],
  category:['category'],
  language:['language','languages','programminglanguage','programminglanguages'],
  input:['sampleinput','exampleinput','input'],
  expectedOutput:['expectedoutput','sampleoutput','exampleoutput','output']
};
function previewImportRows(matrix,categories,languages){
  if(!Array.isArray(matrix)||matrix.length<2)return {error:'The sheet needs a header row and at least one challenge row.',rows:[]};
  const headers=(matrix[0]||[]).map(normalizedHeader);
  const columns=Object.fromEntries(Object.entries(importAliases).map(([field,aliases])=>[field,headers.findIndex(header=>aliases.includes(header))]));
  if(columns.title<0||columns.description<0)return {error:'Required headers not found. Include title and description in the first row.',rows:[]};
  const sourceRows=matrix.slice(1).map((cells,index)=>({cells,rowNumber:index+2})).filter(({cells})=>cells.some(value=>String(value??'').trim()));
  if(sourceRows.length>100)return {error:'Import is limited to 100 challenges at a time.',rows:[]};
  if(!sourceRows.length)return {error:'No challenge rows found below the header.',rows:[]};
  const defaultLanguages=languages.filter(language=>language.active&&['javascript','python'].includes(language.key)).map(language=>language.key);
  return {rows:sourceRows.map(({cells,rowNumber})=>{
    const value=column=>columns[column]<0?'':String(cells[columns[column]]??'').trim();
    const errors=[];
    const title=value('title'),description=value('description');
    if(!title)errors.push('Title is required.');
    if(!description)errors.push('Description is required.');
    const rawDifficulty=value('difficulty')||'Easy';
    const difficulty=['Easy','Medium','Hard'].find(option=>option.toLowerCase()===rawDifficulty.toLowerCase());
    if(!difficulty)errors.push('Difficulty must be Easy, Medium, or Hard.');
    const rawCategory=value('category');
    const category=rawCategory?categories.find(option=>option.key.toLowerCase()===rawCategory.toLowerCase()||option.label.toLowerCase()===rawCategory.toLowerCase()):null;
    if(rawCategory&&(!category||!category.active))errors.push(`Category "${rawCategory}" is unavailable.`);
    const rawLanguages=value('language');
    const languageValues=rawLanguages?rawLanguages.split(/[;,|]/).map(item=>item.trim()).filter(Boolean):[];
    const selectedLanguages=languageValues.map(item=>languages.find(option=>option.active&&(option.key.toLowerCase()===item.toLowerCase()||option.label.toLowerCase()===item.toLowerCase())));
    if(languageValues.some((_,index)=>!selectedLanguages[index]))errors.push('One or more languages are unavailable; separate language names with semicolons.');
    const languageKeys=rawLanguages?selectedLanguages.filter(Boolean).map(option=>option.key):defaultLanguages;
    if(!languageKeys.length)errors.push('Add active languages in the languages column.');
    const input=value('input'),expectedOutput=value('expectedOutput');
    if(Boolean(input)!==Boolean(expectedOutput))errors.push('Sample input and expected output must both be provided.');
    if(input.length>10000||expectedOutput.length>10000)errors.push('Sample input and output must be 10,000 characters or fewer.');
    return {rowNumber,title,description,errors,payload:{title,description,difficulty: difficulty||'Easy',category:category?.key||'',language:[...new Set(languageKeys)],examples:input&&expectedOutput?[{input,expectedOutput}]:[]},imported:false};
  })};
}

export default function Challenges(){
  const {user}=useAuth();
  const [items,setItems]=useState([]),[form,setForm]=useState(()=>emptyForm([])),[editing,setEditing]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const [caseChallenge,setCaseChallenge]=useState(null),[testCases,setTestCases]=useState([]),[query,setQuery]=useState(''),[difficulty,setDifficulty]=useState('All'),[categoryFilter,setCategoryFilter]=useState(''),[languageFilter,setLanguageFilter]=useState('');
  const [languages,setLanguages]=useState([]),[categories,setCategories]=useState([]),[catalogReady,setCatalogReady]=useState(false);
  const [sheetRows,setSheetRows]=useState([]),[sheetError,setSheetError]=useState(''),[sheetBusy,setSheetBusy]=useState(false);
  const canManage=['admin','recruiter'].includes(user.role);
  const load=async()=>{const r=await api.get('/challenges');setItems(r.data)};
  useEffect(()=>{
    load().catch(e=>setMsg(e.response?.data?.message||'Failed to load challenges'));
    Promise.all([api.get('/catalog/languages'),api.get('/catalog/categories')]).then(([l,c])=>{
      setLanguages(l.data);setCategories(c.data);setCatalogReady(true);
      setForm(current=>({...current,language:l.data.filter(item=>item.active&&['javascript','python'].includes(item.key)).map(item=>item.key)}));
    }).catch(e=>setMsg(e.response?.data?.message||'Failed to load languages and categories'));
  },[]);
  const reset=()=>{setEditing(null);setForm(emptyForm(languages.filter(item=>item.active&&['javascript','python'].includes(item.key)).map(item=>item.key)))};
  const edit=c=>{
    setEditing(c._id);
    setForm({title:c.title,description:c.description,difficulty:c.difficulty,category:c.category||'',language:c.language||[],examples:c.examples?.length?c.examples.map(({input,expectedOutput})=>({input,expectedOutput})):[{input:c.sampleInput||'',expectedOutput:c.sampleOutput||''}]});
    setMsg('');
  };
  const save=async e=>{
    e.preventDefault();setBusy(true);setMsg('');
    let saved=false;
    const examples=form.examples.filter(example=>example.input.trim()||example.expectedOutput.trim());
    const payload={...form,examples,sampleInput:examples[0]?.input||'',sampleOutput:examples[0]?.expectedOutput||''};
    try{
      if(editing)await api.patch(`/challenges/${editing}`,payload);
      else await api.post('/challenges',payload);
      const message=editing?'Challenge updated':'Challenge created';
      saved=true;reset();await load();setMsg(message);
    }catch(error){setMsg(saved?'Challenge saved, but the list could not be refreshed.':error.response?.data?.message||'Failed to save challenge')}
    finally{setBusy(false)}
  };
  const setSheetPreview=matrix=>{
    const result=previewImportRows(matrix,categories,languages);
    setSheetRows(result.rows||[]);
    setSheetError(result.error||'');
  };
  const parseCsv=text=>{
    const result=Papa.parse(text,{delimiter:'',skipEmptyLines:'greedy'});
    if(result.errors.length)throw new Error(`Could not read the spreadsheet text: ${result.errors[0].message}`);
    return result.data;
  };
  const readSheetFile=async event=>{
    const file=event.target.files?.[0];
    if(!file)return;
    setSheetBusy(true);setSheetError('');setSheetRows([]);
    try{
      if(file.size>5*1024*1024)throw new Error('Choose a spreadsheet smaller than 5 MB.');
      const extension=file.name.toLowerCase().split('.').pop();
      const matrix=extension==='xlsx'?await readSheet(file):extension==='csv'?parseCsv(await file.text()):null;
      if(!matrix)throw new Error('Use an .xlsx or .csv file. Save legacy .xls files as .xlsx first.');
      setSheetPreview(matrix);
    }catch(error){setSheetError(error.message||'Could not read this spreadsheet.')}
    finally{setSheetBusy(false);event.target.value=''}
  };
  const importSheetChallenges=async()=>{
    const rowsToCreate=sheetRows.filter(row=>!row.imported&&!row.errors.length);
    if(!rowsToCreate.length)return;
    setSheetBusy(true);setMsg('');
    let updatedRows=[...sheetRows],created=0,failed=0;
    for(const row of rowsToCreate){
      try{
        await api.post('/challenges',row.payload);
        created++;
        updatedRows=updatedRows.map(item=>item.rowNumber===row.rowNumber?{...item,imported:true}:item);
      }catch(error){
        failed++;
        const message=error.response?.data?.message||'Failed to create this challenge.';
        updatedRows=updatedRows.map(item=>item.rowNumber===row.rowNumber?{...item,errors:[...item.errors,message]}:item);
      }
      setSheetRows(updatedRows);
    }
    let refreshFailed=false;
    if(created)try{await load()}catch{refreshFailed=true}
    setMsg(`Imported ${created} challenge${created===1?'':'s'}${failed?`; ${failed} row${failed===1?'':'s'} failed — check the preview.`:''}${refreshFailed?'; refresh the page to see the imported challenges.':''}`);
    setSheetBusy(false);
  };
  const downloadSheetTemplate=()=>{
    const link=document.createElement('a');
    link.href=`${import.meta.env.BASE_URL}challenge-template.xlsx`;
    link.download='codejudge-challenge-template.xlsx';
    link.click();
  };
  const remove=async c=>{
    if(!window.confirm(`Delete challenge "${c.title}"?`))return;
    setBusy(true);setMsg('');
    let deleted=false;
    try{
      await api.delete(`/challenges/${c._id}`);
      deleted=true;
      if(editing===c._id)reset();
      if(caseChallenge?._id===c._id){setCaseChallenge(null);setTestCases([])}
      await load();setMsg('Challenge deleted');
    }catch(error){setMsg(deleted?'Challenge deleted, but the list could not be refreshed.':error.response?.data?.message||'Failed to delete challenge')}
    finally{setBusy(false)}
  };
  const loadCases=async c=>{
    setBusy(true);setMsg('');
    try{const r=await api.get(`/challenges/${c._id}/test-cases`);setCaseChallenge(c);setTestCases(r.data.testCases)}
    catch(error){setMsg(error.response?.data?.message||'Failed to load test cases')}
    finally{setBusy(false)}
  };
  const saveCases=async e=>{
    e.preventDefault();setBusy(true);setMsg('');
    try{await api.put(`/challenges/${caseChallenge._id}/test-cases`,{testCases});setCaseChallenge(null);setTestCases([]);setMsg('Hidden test cases saved for future assessment attempts.')}
    catch(error){setMsg(error.response?.data?.message||'Failed to save test cases')}
    finally{setBusy(false)}
  };
  const changeExample=(index,field,value)=>setForm(current=>({...current,examples:current.examples.map((example,i)=>i===index?{...example,[field]:value}:example)}));
  const challengeExamples=challenge=>challenge.examples?.length?challenge.examples:[{input:challenge.sampleInput||'',expectedOutput:challenge.sampleOutput||''}];
  const languageOptions=[...languages,...form.language.filter(key=>!languages.some(item=>item.key===key)).map(key=>({key,label:key,active:false}))];
  const visibleItems=items.filter(c=>(difficulty==='All'||c.difficulty===difficulty)&&(!categoryFilter||c.category===categoryFilter)&&(!languageFilter||c.language?.includes(languageFilter))&&`${c.title} ${c.description}`.toLowerCase().includes(query.toLowerCase()));
  return <>
    <div className="pagehead"><div><p className="eyebrow">LIBRARY</p><h1>Coding challenges</h1><p className="muted">Browse the problem library and practice coding.</p></div></div>
    {canManage&&<div className={`challenge-create-layout${editing?' is-editing':''}`}><form className={`panel createform challenge-manual-form${editing?' challenge-form-editing':''}`} onSubmit={save}>
      <h3>{editing?'Edit challenge':'Create a challenge'}</h3>
      <input aria-label="Challenge title" placeholder="Challenge title" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} required/>
      <textarea aria-label="Problem description" placeholder="Problem description" value={form.description} onChange={e=>setForm({...form,description:e.target.value})} required/>
      <select aria-label="Difficulty" value={form.difficulty} onChange={e=>setForm({...form,difficulty:e.target.value})}><option>Easy</option><option>Medium</option><option>Hard</option></select>
      <fieldset className="challenge-options"><legend>Sample examples</legend><p className="muted">Candidates can see these example inputs and expected outputs.</p>{form.examples.map((example,index)=><div className="formrow example-row" key={index}><label>Example {index+1}<textarea aria-label={`Sample input ${index+1}`} placeholder="Sample input" value={example.input} onChange={e=>changeExample(index,'input',e.target.value)}/></label><label>Expected output<textarea aria-label={`Expected output ${index+1}`} placeholder="Expected output" value={example.expectedOutput} onChange={e=>changeExample(index,'expectedOutput',e.target.value)}/></label>{form.examples.length>1&&<button type="button" className="danger smallbtn" aria-label={`Remove example ${index+1}`} onClick={()=>setForm(current=>({...current,examples:current.examples.filter((_,i)=>i!==index)}))}>Remove</button>}</div>)}<button type="button" className="secondary smallbtn" disabled={form.examples.length>=20} onClick={()=>setForm(current=>({...current,examples:[...current.examples,{input:'',expectedOutput:''}]}))}>Add sample example</button></fieldset>
      <select aria-label="Category" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="">Uncategorized</option>{categories.map(c=><option key={c.key} value={c.key} disabled={!c.active}>{c.label}{!c.active?' (disabled)':''}</option>)}{form.category&&!categories.some(c=>c.key===form.category)&&<option value={form.category} disabled>{form.category} (unavailable)</option>}</select>
      <fieldset className="challenge-options"><legend>Programming languages</legend>{languageOptions.map(l=><label key={l.key}><input type="checkbox" checked={form.language.includes(l.key)} disabled={!l.active&&!form.language.includes(l.key)} onChange={()=>setForm(current=>({...current,language:current.language.includes(l.key)?current.language.filter(value=>value!==l.key):[...current.language,l.key]}))}/>{l.label}{!l.active?' (unavailable; remove before saving)':''}</label>)}{catalogReady&&!languages.length&&<p className="muted">An admin must add a language first.</p>}</fieldset>
      <div className="actions"><button type="submit" disabled={busy||!catalogReady||!form.language.length}>{editing?'Save challenge':'Create challenge'}</button>{editing&&<button type="button" className="secondary" disabled={busy} onClick={reset}>Cancel</button>}</div>
    </form>
    {!editing&&<section className="panel sheet-import-panel" aria-label="Import challenges from spreadsheet">
      <div className="sheet-import-heading"><p className="eyebrow">BULK CREATE</p><h3>Import from Excel</h3><p className="muted">Upload an .xlsx or .csv file. The first worksheet is used; each row creates one challenge.</p></div>
      <label className="sheet-file-label"><span>{sheetBusy?'Reading spreadsheet...':'Browse spreadsheet file (.xlsx, .csv)'}</span><input type="file" accept=".xlsx,.csv" disabled={sheetBusy||!catalogReady} onChange={readSheetFile}/></label>
      <div className="actions sheet-actions"><button type="button" className="secondary smallbtn" onClick={downloadSheetTemplate}>Download Excel template (.xlsx)</button></div>
      <p className="sheet-format-help">First row must contain headers. <b>title</b> and <b>description</b> are required. Optional columns: difficulty, category, languages, sampleInput, expectedOutput. Separate multiple languages with semicolons. Up to 100 rows; .xlsx and .csv files up to 5 MB.</p>
      {sheetError&&<p className="error" role="alert">{sheetError}</p>}
      {!!sheetRows.length&&<div className="sheet-preview">
        <div className="sheet-preview-header"><div><h4>Import preview</h4><span className="muted">{sheetRows.filter(row=>!row.errors.length&&!row.imported).length} ready · {sheetRows.filter(row=>row.errors.length).length} need fixes</span></div><button type="button" disabled={sheetBusy||!sheetRows.some(row=>!row.errors.length&&!row.imported)} onClick={importSheetChallenges}>{sheetBusy?'Creating...':'Create valid challenges'}</button></div>
        <div className="sheet-preview-list">{sheetRows.map(row=><article className={`sheet-preview-row${row.errors.length?' has-errors':row.imported?' imported':''}`} key={row.rowNumber}>
          <div className="sheet-preview-row-head"><strong>Row {row.rowNumber}: {row.title||'Untitled challenge'}</strong><span className={`tag ${row.errors.length?'case-fail':row.imported?'case-pass':''}`}>{row.errors.length?'Needs fixes':row.imported?'Created':'Ready'}</span></div>
          <p>{row.description||'Missing problem description.'}</p>{row.errors.map((error,index)=><small className="error" key={index}>{error}</small>)}
        </article>)}</div>
      </div>}
    </section>}</div>}
    {canManage&&caseChallenge&&<form className="panel createform" onSubmit={saveCases}><h3>Hidden test cases: {caseChallenge.title}</h3><p className="muted">Hidden from candidates. New attempts use a snapshot of these cases and require the isolated grading worker.</p>{testCases.map((test,index)=><div className="formrow" key={index}><textarea aria-label={`Test case ${index+1} input`} placeholder="Input" value={test.input} onChange={e=>setTestCases(current=>current.map((item,i)=>i===index?{...item,input:e.target.value}:item))}/><textarea aria-label={`Test case ${index+1} expected output`} placeholder="Expected output" value={test.expectedOutput} onChange={e=>setTestCases(current=>current.map((item,i)=>i===index?{...item,expectedOutput:e.target.value}:item))}/><button type="button" className="danger smallbtn" onClick={()=>setTestCases(current=>current.filter((_,i)=>i!==index))}>Remove</button></div>)}<div className="actions"><button type="button" className="secondary" disabled={busy||testCases.length>=100} onClick={()=>setTestCases(current=>[...current,{input:'',expectedOutput:''}])}>Add test case</button><button type="submit" disabled={busy}>Save test cases</button><button type="button" className="secondary" disabled={busy} onClick={()=>setCaseChallenge(null)}>Cancel</button></div></form>}
    {msg&&<p role="status">{msg}</p>}
    <div className="formrow search-controls"><input aria-label="Search challenges" placeholder="Search challenges" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Filter by difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option>All</option><option>Easy</option><option>Medium</option><option>Hard</option></select><select aria-label="Filter by category" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select><select aria-label="Filter by language" value={languageFilter} onChange={e=>setLanguageFilter(e.target.value)}><option value="">All languages</option>{languages.map(l=><option key={l.key} value={l.key}>{l.label}</option>)}</select></div>
    <div className="challengegrid">{visibleItems.map(c=><article className="panel challenge" key={c._id}><div className="panelhead"><span className="tag">{c.difficulty}</span><span className="muted">{c.language?.join(' / ')}</span></div><h3>{c.title}</h3>{c.category&&<small className="muted">Category: {categories.find(category=>category.key===c.category)?.label||c.category}</small>}<p>{c.description}</p>{challengeExamples(c).map((example,index)=><div className="sample" key={index}><small>Sample input {challengeExamples(c).length>1?index+1:''}</small><code>{example.input||'—'}</code><small>Expected output</small><code>{example.expectedOutput||'—'}</code></div>)}{canManage&&<div className="actions item-actions"><button className="smallbtn secondary" type="button" disabled={busy||!catalogReady} onClick={()=>edit(c)} aria-label={`Edit ${c.title}`}>Edit</button><button className="smallbtn secondary" type="button" disabled={busy} onClick={()=>loadCases(c)} aria-label={`Test cases for ${c.title}`}>Test cases</button><button className="smallbtn danger" type="button" disabled={busy} onClick={()=>remove(c)} aria-label={`Delete ${c.title}`}>Delete</button></div>}</article>)}</div>
    {!visibleItems.length&&<div className="panel muted">{items.length?'No challenges match your search.':'No challenges yet. A recruiter or admin can create the first one.'}</div>}
  </>;
}
