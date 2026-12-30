import {useEffect,useState} from 'react';
import api from '../services/api';

export default function Catalog(){
  const [kind,setKind]=useState('languages'),[items,setItems]=useState([]),[form,setForm]=useState({key:'',label:''}),[editing,setEditing]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const load=async selected=>{const r=await api.get(`/catalog/${selected}`);setItems(r.data)};
  useEffect(()=>{load(kind).catch(e=>setMsg(e.response?.data?.message||'Failed to load catalog'))},[kind]);
  const reset=()=>{setEditing(null);setForm({key:'',label:''})};
  const save=async e=>{
    e.preventDefault();setBusy(true);setMsg('');let saved=false;
    try{
      if(editing)await api.patch(`/catalog/${kind}/${editing}`,{label:form.label});else await api.post(`/catalog/${kind}`,form);
      saved=true;reset();await load(kind);setMsg('Catalog updated');
    }catch(error){setMsg(saved?'Saved, but the catalog could not be refreshed.':error.response?.data?.message||'Failed to save entry')}
    finally{setBusy(false)}
  };
  const toggle=async item=>{
    setBusy(true);setMsg('');let saved=false;
    try{await api.patch(`/catalog/${kind}/${item._id}`,{active:!item.active});saved=true;await load(kind);setMsg('Catalog updated')}
    catch(error){setMsg(saved?'Saved, but the catalog could not be refreshed.':error.response?.data?.message||'Failed to update entry')}
    finally{setBusy(false)}
  };
  const remove=async item=>{
    if(!window.confirm(`Delete "${item.label}"?`))return;
    setBusy(true);setMsg('');let deleted=false;
    try{await api.delete(`/catalog/${kind}/${item._id}`);deleted=true;if(editing===item._id)reset();await load(kind);setMsg('Entry deleted')}
    catch(error){setMsg(deleted?'Deleted, but the catalog could not be refreshed.':error.response?.data?.message||'Failed to delete entry')}
    finally{setBusy(false)}
  };
  return <>
    <div className="pagehead"><div><p className="eyebrow">ADMINISTRATION</p><h1>Categories and languages</h1><p className="muted">Manage options available to recruiters. Executable language runtimes: JavaScript, Python, Java, C and C++.</p></div></div>
    <form className="panel createform" onSubmit={save}><h3>{editing?'Edit entry':'Add entry'}</h3>
      <select aria-label="Catalog type" value={kind} disabled={busy} onChange={e=>{setKind(e.target.value);reset();setMsg('')}}><option value="languages">Languages</option><option value="categories">Categories</option></select>
      <input aria-label="Key" placeholder="Key (lowercase letters, numbers, hyphens)" pattern="[a-z0-9][a-z0-9-]{0,39}" value={form.key} disabled={!!editing} onChange={e=>setForm({...form,key:e.target.value})} required/>
      <input aria-label="Label" placeholder="Display label" maxLength="80" value={form.label} onChange={e=>setForm({...form,label:e.target.value})} required/>
      <div className="actions"><button type="submit" disabled={busy}>{editing?'Save entry':'Add entry'}</button>{editing&&<button type="button" className="secondary" disabled={busy} onClick={reset}>Cancel</button>}</div>
    </form>
    {msg&&<p role="status">{msg}</p>}
    <div className="panel">{items.map(item=><div className="item" key={item._id}><div><b>{item.label}</b><small>{item.key} · {item.active?'Active':'Disabled'}</small></div><div className="actions"><button type="button" className="smallbtn secondary" disabled={busy} onClick={()=>{setEditing(item._id);setForm({key:item.key,label:item.label});setMsg('')}}>Edit</button><button type="button" className="smallbtn" disabled={busy} onClick={()=>toggle(item)}>{item.active?'Disable':'Enable'}</button><button type="button" className="smallbtn danger" disabled={busy} onClick={()=>remove(item)}>Delete</button></div></div>)}{!items.length&&<p className="muted">No entries available.</p>}</div>
  </>;
}
