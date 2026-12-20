import { createContext, useEffect, useState, useRef, type ReactNode } from 'react';
import {Brand,Icon} from './Icon';
import article from '../../../examples/workflows/article-analysis.json';

async function request(url:string, method='GET', data?:unknown) {
  const r = await fetch('/v1/'+url,{method,headers:{'X-IFA-Client':'web','Content-Type':'application/json'},body:JSON.stringify(data)});
  if (!r.ok) throw Error(r.status===409?'Kayıt zaten var.':r.status===401?'Oturum geçersiz veya giriş bilgileri hatalı.':'İşlem tamamlanamadı.');
  if (r.status!==204) return r.json();
}

export const KeyAccess = createContext<{ready:boolean;hasKey:boolean;open:()=>void}>({
  ready:false,hasKey:false,open:()=>{}
});

export function Account({children}:{children:ReactNode}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [name,setName]=useState<string|null>();
  const [register,setRegister]=useState(false);
  const [keys,setKeys]=useState<{id:string;created:string}[]>([]);
  const [ready,setReady]=useState(false);
  const [token,setToken]=useState('');
  const [pins,setPins]=useState<Record<string,string>>({});
  const [workflow,setWorkflow]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{request('auth/me').then(u=>setName(u.name)).catch(()=>setName(null))},[]);
  useEffect(()=>{if(name) request('auth/keys').then(setKeys).catch(e=>setError(e.message)).finally(()=>setReady(true))},[name]);
  async function action(fn:()=>Promise<void>) {
    setBusy(true); setError('');
    try {await fn()} catch(e) {setError(e instanceof Error?e.message:'Bağlantı hatası')} finally {setBusy(false)}
  }
  const warning=error && <p className="error" role="alert">{error}</p>;
  if(name===undefined) return <main>Oturum kontrol ediliyor…</main>;
  if(!name) return <main className="login"><Brand/>
    <form className="panel" onSubmit={event=>{
      event.preventDefault();
      const data=Object.fromEntries(new FormData(event.currentTarget));
      void action(async()=>{
        const user=await request(register?'auth/register':'auth/login','POST',data);
        sessionStorage.removeItem('ifa-job'); setName(user.name);
      });
    }}>
      <h2>{register?'Yeni hesap':'Giriş yap'}</h2>
      <label>Kullanıcı adı<input required name="name" autoComplete="username" pattern="[a-zA-Z0-9_.\-]{3,40}"/></label>
      {register&&<small>3–40 karakter · a-z, 0-9, nokta, tire, alt çizgi</small>}
      <label>Parola<input required type="password" name="password" autoComplete={register?'new-password':'current-password'} minLength={10} maxLength={128}/></label>
      {register&&<small>En az 10 karakter</small>}{warning}
      <button disabled={busy}>{register?'Hesap oluştur':'Giriş yap'}</button>
      <button type="button" className="plain" onClick={()=>{setRegister(!register);setError('')}}>{register?'Girişe dön':'Kayıt ol'}</button>
    </form></main>;
  return <><div className="account">
    <button className="profile plain" aria-label="Hesap ve API anahtarları" onClick={()=>dialog.current?.showModal()}><b>{name.slice(0,1).toLocaleUpperCase('tr')}</b><span>{name}</span><Icon name="down"/></button>
    <dialog ref={dialog} onClose={()=>setToken('')} aria-label="Hesap">
    <div className="row"><h2>Hesap</h2><button className="plain" aria-label="Kapat" onClick={()=>dialog.current?.close()}><Icon name="close"/></button></div>
    <div className="job-title"><strong>{name}</strong><button disabled={busy} className="secondary" onClick={()=>action(async()=>{
      await request('auth/logout','POST');sessionStorage.removeItem('ifa-job');location.reload();
    })}>Çıkış yap</button></div>
    <hr/><h3>API anahtarları</h3>
      <p>Anahtar, yayımladığın tüm iş akışlarını çalıştırabilir ve kendi görevlerini izleyebilir.</p>
      <button disabled={busy} onClick={()=>action(async()=>{
        const issued=await request('auth/keys','POST');setToken(issued.token);setKeys(await request('auth/keys'));
      })}>Anahtar oluştur</button>
      {token && <div role="status"><p>Sunucunda IFA_API_KEY olarak sakla. Yalnızca bir kez gösterilir.</p><code>{token}</code> <button className="secondary" onClick={()=>setToken('')}>Gizle</button></div>}
      {keys.map(k=><p key={k.id}>{k.id.slice(0,8)} · {k.created} UTC <button className="secondary" disabled={busy} onClick={()=>action(async()=>{
        await request('auth/keys/'+k.id,'DELETE'); setKeys(keys.filter(x=>x.id!==k.id));setToken('');
      })}>İptal et</button></p>)}
      <details><summary>Makale örneğini yayımla</summary><fieldset disabled={busy||!!workflow}><legend>Makale akışında sağlayıcı seçimi</legend>
        <p>Dinamik seçim için alanı boş bırak. Sabit seçim için uzman dizininden Agent ID kopyala.</p>
        {article.steps.map(step=><label key={step.id}>{step.id}<input type="text" placeholder="Dinamik" value={pins[step.id]??''} onChange={e=>setPins({...pins,[step.id]:e.target.value.trim()})}/></label>)}
      </fieldset>
      <button disabled={busy||!!workflow} className="secondary" onClick={()=>action(async()=>{
        const draft=await request('workflows','POST',{...article,steps:article.steps.map(s=>({...s,agentId:pins[s.id]||undefined}))});
        await request('workflows/'+draft.id+'/versions','POST',{revision:draft.revision});setWorkflow(draft.id);
      })}>Makale örneğini hesabımda yayımla</button>
      {workflow && <p>Workflow ID <code>{workflow}</code> · v1.0.0</p>}
    </details>{warning}
  </dialog></div>
  <KeyAccess.Provider value={{ready,hasKey:keys.length>0,open:()=>dialog.current?.showModal()}}>
    {children}
  </KeyAccess.Provider></>;
}
