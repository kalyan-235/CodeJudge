import {useEffect,useState} from 'react';
import api from '../services/api';

export default function Reports(){
  const [report,setReport]=useState(null),[error,setError]=useState('');
  useEffect(()=>{api.get('/admin/reports').then(r=>setReport(r.data)).catch(e=>setError(e.response?.data?.message||'Failed to load reports'))},[]);
  const sections=[['Users by role','users'],['Challenges by difficulty','challenges'],['Assessments by status','assessments'],['Submissions by status','submissions']];
  return <><div className="pagehead"><div><p className="eyebrow">ADMINISTRATION</p><h1>Platform reports</h1><p className="muted">Current counts across the platform.</p></div></div>{error&&<p className="error">{error}</p>}{!report&&!error&&<p>Loading reports...</p>}{report&&<div className="cols">{sections.map(([title,key])=><section className="panel" key={key}><h3>{title}</h3>{report[key].map(row=><div className="item" key={row._id||'unknown'}><span>{row._id||'Unknown'}</span><b>{row.count}</b></div>)}{!report[key].length&&<p className="muted">No records yet.</p>}</section>)}</div>}</>;
}
