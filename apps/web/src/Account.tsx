import { createContext, useEffect, useState, useRef, type ReactNode } from 'react';
import {Brand,Icon} from './Icon';
import './account.css';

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
  const [issued,setIssued]=useState<{id:string;token:string}|null>(null);
  const [revoking,revoke]=useState('');
  const [copyState,setCopy]=useState('');
  const secret=useRef<HTMLElement>(null);
  function clearSecret(){setIssued(null);setCopy('')}
  async function copyKey(){
    if(!issued) return;
    try {await navigator.clipboard.writeText(issued.token);setCopy('copied')}
    catch {if(secret.current) window.getSelection()?.selectAllChildren(secret.current);setCopy('manual')}
  }
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{request('auth/me').then(u=>setName(u.name)).catch(()=>setName(null))},[]);
  async function loadKeys(){
    const rows:{id:string;created:string}[]=await request('auth/keys');
    setKeys(rows.sort((a,b)=>b.created.localeCompare(a.created)));
    setReady(true);
  }
  useEffect(()=>{if(name) void action(loadKeys)},[name]);
  function openAccount(){
    revoke('');clearSecret();
    dialog.current?.showModal();
    if(!busy) void action(loadKeys);
  }
  async function action(fn:()=>Promise<void>) {
    setBusy(true); setError('');
    try {await fn()} catch(e) {setError(e instanceof Error?e.message:'Bağlantı hatası')} finally {setBusy(false)}
  }
  const warning=error && <p className="error" role="alert">{error}</p>;
  if(name===undefined) return <main>Oturum kontrol ediliyor…</main>;
  if(!name) return <main className="login"><Brand/>
    <form className="panel access-form" onSubmit={event=>{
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
      <button type="button" disabled={busy} className="plain" onClick={()=>{setRegister(!register);setError('')}}>{register?'Girişe dön':'Kayıt ol'}</button>
    </form></main>;
  return <><div className="account">
    <button className="profile plain" aria-label="Hesap ve API anahtarları" onClick={openAccount}><b>{name.slice(0,1).toLocaleUpperCase('tr')}</b><span>{name}</span><Icon name="down"/></button>
    <dialog className="account-sheet" ref={dialog} aria-labelledby="account-title"
      onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{clearSecret();revoke('')}}>
      <header className="row">
        <h2 id="account-title">Hesap</h2>
        <button className="plain" disabled={busy} aria-label="Kapat" onClick={()=>dialog.current?.close()}><Icon name="close"/></button>
      </header>
      <div className="identity-row">
        <span aria-hidden="true">{name[0].toLocaleUpperCase('tr')}</span>
        <div><small>Kullanıcı adı</small><strong>{name}</strong></div>
        <button disabled={busy} onClick={()=>action(async()=>{
          await request('auth/logout','POST');sessionStorage.removeItem('ifa-job');location.reload();
        })}>Çıkış yap</button>
      </div>
      <section className="key-manager">
        <div className="row">
          <h3>API anahtarları</h3>
          {!issued && <button className="primary" disabled={!ready||busy||!!revoking} onClick={()=>action(async()=>{
            const key=await request('auth/keys','POST');
            setIssued(key);
            setKeys(old=>[{id:key.id,created:''},...old]);
            await loadKeys();
          })}><Icon name="plus"/>Anahtar oluştur</button>}
        </div>
        <p>Her anahtar yayımladığın tüm akışları çalıştırabilir ve kendi başlattığı görevleri izleyebilir.</p>
        {warning}
        {error && <button disabled={busy} onClick={()=>action(loadKeys)}>Listeyi yenile</button>}
        {issued && <div className="issued-key">
          <strong>Yeni anahtar · {issued.id.slice(0,8)}</strong>
          <p>Bu değer yalnızca bir kez gösterilir. Sunucunda <b>IFA_API_KEY</b> olarak sakla.</p>
          <code ref={secret}>{issued.token}</code>
          <div className="row">
            <button className="primary" onClick={copyKey}>{copyState==='copied'?'Kopyalandı':'Anahtarı kopyala'}</button>
            <button className="plain" onClick={clearSecret}>Gizle</button>
          </div>
          {copyState==='manual' && <small>Panoya erişilemedi. Seçili değeri elle kopyalayabilirsin.</small>}
        </div>}
        {!ready && busy && <small>Anahtarlar yükleniyor…</small>}
        {ready && !keys.length && <div className="no-keys">Henüz API anahtarın yok.</div>}
        {keys.map(k=><div key={k.id} className="key-item">
          <div className="identity-row">
            <Icon name="key"/>
            <div><strong title={k.id}>{k.id.slice(0,8)}</strong>
              <small>{k.created?new Date(k.created.replace(' ','T')+'Z').toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short'}):'Yeni oluşturuldu'}</small>
            </div>
            {revoking!==k.id && <button className="plain revoke" disabled={busy||!!issued||!!revoking} onClick={()=>revoke(k.id)}>İptal et</button>}
          </div>
          {revoking===k.id && <div className="confirm-key">
            <p>Bu anahtarı kullanan uygulamalar erişimini kaybedecek. İşlem geri alınamaz.</p>
            <div className="row"><button disabled={busy} onClick={()=>revoke('')}>Vazgeç</button>
              <button className="confirm-revoke" disabled={busy} onClick={()=>action(async()=>{
                await request('auth/keys/'+k.id,'DELETE');
                setKeys(old=>old.filter(x=>x.id!==k.id));revoke('');
              })}>Anahtarı iptal et</button>
            </div>
          </div>}
        </div>)}
      </section>
  </dialog></div>
  <KeyAccess.Provider value={{ready,hasKey:keys.length>0,open:openAccount}}>
    {children}
  </KeyAccess.Provider></>;
}
