import type { Parameter } from '../../services/personal/domain/workflow';
import type { Payload } from '../../services/personal/domain/parameters';
import { KeyAccess } from './Account';
import { useContext, useEffect, useState } from 'react';

export function ServicePanel({id,version,input,parameters}:{id:string;version:string;input:Payload;parameters:Parameter[]}) {
  const keys=useContext(KeyAccess);
  const [adding,add]=useState(false);
  const endpoint='/v1/workflows/'+id+'/versions/'+version+'/services';
  const [names,setNames]=useState<string[]>([]);
  const [name,select]=useState('');
  const [error,fail]=useState('');
  const [busy,wait]=useState(true);
  const [format,choose]=useState('Node.js');
  const [streaming,stream]=useState(false);
  const [copied,copy]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch(endpoint,{signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error();
      const {services}=await r.json();
      setNames(services.map((s:{slug:string})=>s.slug));
      select(services[0]?.slug??'');
    }).catch(()=>{if(!controller.signal.aborted)fail('Servisler alınamadı.')}).finally(()=>wait(false));
    return ()=>controller.abort();
  },[endpoint]);
  async function expose(){
    wait(true);fail('');
    try{
      const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-IFA-Client':'web'},body:JSON.stringify({slug:name})});
      if(!res.ok)throw Error(res.status===409?'Bu ad başka bir sürüme bağlı.':res.status===422?'Önce çıktı alanları seçilmiş bir sürüm yayımla.':'Servis oluşturulamadı.');
      setNames([...new Set([...names,name])]);add(false);
    }catch(e){fail(e instanceof Error?e.message:'Bağlantı kurulamadı.')}finally{wait(false)}
  }
  const url=location.origin+'/v1/services/'+name;
  const code=format==='Node.js'?
    `import { IfaClient } from '@ifa/sdk';

const ifa = new IfaClient();
export const run = (input) => ifa.${streaming?'stream':'run'}('${name}', input);`:
    format==='Python'?`import os, uuid, requests

def run(payload):
    base = os.environ["IFA_BASE_URL"].rstrip("/")
    auth = {"Authorization": "Bearer " + os.environ["IFA_API_KEY"]}
    r = requests.post(base + "/v1/services/${name}",
        json=payload, timeout=35,
        headers={**auth, "Idempotency-Key": str(uuid.uuid4())})
    r.raise_for_status()
    data = r.json()
    if "jobId" in data:
        import json
        with requests.get(base + data["eventsUrl"], headers=auth,
                          stream=True, timeout=35) as events:
            events.raise_for_status()
            for line in events.iter_lines():
                if line.startswith(b"data:"):
                    job = json.loads(line[5:])
                    if job["status"] == "completed":
                        return job["result"]
                    if job["status"] != "running":
                        raise RuntimeError(job["status"])
        raise RuntimeError("stream_interrupted")
    return data["result"]`:
    `curl "$IFA_BASE_URL/v1/services/${name}" \\
  -H "Authorization: Bearer $IFA_API_KEY" \\
  -H "Idempotency-Key: $(uuidgen)" \\
  -H 'Content-Type: application/json' \\
  -d "$INPUT_JSON"`;
  async function copyValue(value:string){
    try {await navigator.clipboard.writeText(value);copy(value);fail('')}
    catch {fail('Metni seçip kopyalayabilirsin.')}
  }
  const active=names.includes(name)&&!adding;
  return <details className="service-panel">
    <summary>Servis API’si · v{version}</summary>
    {!keys.ready?<p>Anahtar kontrol ediliyor…</p>:!keys.hasKey?
      <div><span>İlk bağlantı için API anahtarı gerekli.</span>
        <button className="secondary" onClick={keys.open}>API anahtarı al</button></div>:
      <>
        <div><button className="plain" onClick={keys.open}>API anahtarı mevcut</button>
          {active&&<button className="plain" onClick={()=>{add(true);select('');fail('')}}>Yeni adres</button>}
        </div>
        {active?<>
          {names.length>1&&<select aria-label="Servis seç" value={name} onChange={e=>select(e.target.value)}>
            {names.map(n=><option key={n}>{n}</option>)}</select>}
          <div className="service-url"><strong>POST</strong><code>{url}</code>
            <button className="plain" onClick={()=>copyValue(url)}>{copied===url?'Kopyalandı':'Kopyala'}</button></div>
          <p>{parameters.length?parameters.map(p=>p.name+' · '+p.type+(p.required?'':' (isteğe bağlı)')).join(' / '):'text · string'}</p>
          <details><summary>İstek örneği</summary>
            <pre>{JSON.stringify(parameters.length?Object.fromEntries(parameters.map(p=>[p.name,input[p.name]??(p.type==='number'?1:p.type==='boolean'?false:'…')])):input,null,2)}</pre>
            <small>Önizleme akış girdisini kullanır. Buradan istek gönderilmez.</small>
          </details>
          <details><summary>Sunucuya bağla</summary>
            <p>Sunucunda <b>IFA_BASE_URL</b> değerini {location.origin} olarak ayarla. Anahtarını <b>IFA_API_KEY</b> içinde sakla.</p>
            <div><select aria-label="Kod örneği" value={format} onChange={e=>choose(e.target.value)}>
              <option>Node.js</option><option>Python</option><option>cURL</option>
            </select>
            {format==='Node.js'&&<label><input type="checkbox" checked={streaming} onChange={e=>stream(e.target.checked)}/> Canlı durum</label>}
            <button className="plain" onClick={()=>copyValue(code)}>{copied===code?'Kopyalandı':'Kodu kopyala'}</button></div>
            <pre>{code}</pre>
            <small>{format==='Node.js'?'Yerel @ifa/sdk paketini kur.':format==='Python'?'requests paketi gerekir.':'INPUT_JSON değerini istek örneğine göre ayarla. uuidgen gerekir.'}</small>
          </details>
          <details><summary>Asenkron akış adresi</summary><code>{location.origin+endpoint.replace(/services$/,'execute')}</code></details>
        </>:<div>
          <input aria-label="Servis adı" placeholder="Servis adı" value={name} maxLength={48}
            disabled={busy} onChange={e=>{select(e.target.value);fail('');copy('')}}/>
          <button disabled={busy||!/^[a-z][a-z0-9-]{0,47}$/.test(name)} onClick={expose}>API oluştur</button>
          {adding&&<button className="plain" onClick={()=>{select(names[0]);add(false);fail('')}}>Vazgeç</button>}
        </div>}
        {!active&&<small>Adres v{version} sürümüne bağlı kalır. Küçük harfle başla, rakam ve tire kullanabilirsin.</small>}
      </>}
    {error&&<p role="alert">{error}</p>}
  </details>
}
