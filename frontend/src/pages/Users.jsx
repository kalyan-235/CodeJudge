import {useEffect,useState} from 'react';
import api from '../services/api';

const emptyForm=()=>({name:'',email:'',password:'',role:'candidate'});

export default function Users(){
  const [users,setUsers]=useState([]),[form,setForm]=useState(emptyForm),[editing,setEditing]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const load=async()=>{const r=await api.get('/admin/users');setUsers(r.data)};
  useEffect(()=>{load().catch(e=>setMsg(e.response?.data?.message||'Failed to load users'))},[]);
  const reset=()=>{setEditing(null);setForm(emptyForm())};
  const edit=u=>{setEditing(u._id);setForm({name:u.name,email:u.email,password:'',role:u.role});setMsg('')};
  const save=async e=>{
    e.preventDefault();setBusy(true);setMsg('');let saved=false;
    try{
      const payload={...form};if(editing&&!payload.password)delete payload.password;
      if(editing)await api.patch(`/admin/users/${editing}`,payload);else await api.post('/admin/users',payload);
      const message=editing?'User updated':'User created';saved=true;reset();await load();setMsg(message);
    }catch(error){setMsg(saved?'User saved, but the list could not be refreshed.':error.response?.data?.message||'Failed to save user')}
    finally{setBusy(false)}
  };
  const changeAccess=async u=>{
    setBusy(true);setMsg('');let saved=false;
    try{await api.patch(`/admin/users/${u._id}`,{isActive:!u.isActive});saved=true;await load();setMsg('User access updated')}
    catch(error){setMsg(saved?'Access updated, but the list could not be refreshed.':error.response?.data?.message||'Failed to update access')}
    finally{setBusy(false)}
  };
  const remove=async u=>{
    if(!window.confirm(`Delete user "${u.name}"?`))return;
    setBusy(true);setMsg('');let deleted=false;
    try{await api.delete(`/admin/users/${u._id}`);deleted=true;if(editing===u._id)reset();await load();setMsg('User deleted')}
    catch(error){setMsg(deleted?'User deleted, but the list could not be refreshed.':error.response?.data?.message||'Failed to delete user')}
    finally{setBusy(false)}
  };
  return <>
    <div className="pagehead"><div><p className="eyebrow">ADMINISTRATION</p><h1>User management</h1><p className="muted">Manage accounts, roles and access.</p></div></div>
    <form className="panel createform" onSubmit={save}><h3>{editing?'Edit user':'Create user'}</h3>
      <input aria-label="Name" placeholder="Name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/>
      <input aria-label="Email" type="email" placeholder="Email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} required/>
      <input aria-label="Password" type="password" placeholder={editing?'New password (optional)':'Password'} minLength="8" value={form.password} onChange={e=>setForm({...form,password:e.target.value})} required={!editing}/>
      <select aria-label="Role" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}><option value="candidate">Candidate</option><option value="recruiter">Recruiter</option><option value="admin">Admin</option></select>
      <div className="actions"><button type="submit" disabled={busy}>{editing?'Save user':'Create user'}</button>{editing&&<button type="button" className="secondary" disabled={busy} onClick={reset}>Cancel</button>}</div>
    </form>
    {msg&&<p role="status">{msg}</p>}
    <div className="panel tablewrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Access</th><th>Actions</th></tr></thead><tbody>{users.map(u=><tr key={u._id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{u.isActive?'Active':'Disabled'}</td><td><div className="actions"><button type="button" className="smallbtn secondary" disabled={busy} onClick={()=>edit(u)} aria-label={`Edit ${u.name}`}>Edit</button><button type="button" className="smallbtn" disabled={busy} onClick={()=>changeAccess(u)} aria-label={`${u.isActive?'Disable':'Enable'} ${u.name}`}>{u.isActive?'Disable':'Enable'}</button><button type="button" className="smallbtn danger" disabled={busy} onClick={()=>remove(u)} aria-label={`Delete ${u.name}`}>Delete</button></div></td></tr>)}</tbody></table></div>
  </>;
}
