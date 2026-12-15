import {Icon} from './Icon';
import {useEffect,useRef,useState} from 'react';
import {arrange,canLink,decode,encode,skills,tools,type Block,type Skill} from './flow';
import type {WorkflowDefinition} from '../../services/personal/domain/workflow';
import article from '../../examples/workflows/article-analysis.json';
import './builder.css';

type Agent={id:string;name:string;profiles:string[];mine?:boolean;visibility?:string};
type Props={agents:Agent[];locked:boolean;follow:(id:string)=>void;states:Record<string,string>};
const example=()=>decode(article as WorkflowDefinition);
function remember(id:string,nodes:Block[]){
  try { localStorage.setItem('ifa-layout/'+id,JSON.stringify(nodes.map(({id,x,y})=>({id,x,y})))); } catch {}
}
function restore(id:string,nodes:Block[]){
  try {
    const layout=JSON.parse(localStorage.getItem('ifa-layout/'+id)??'[]');
    return nodes.map(n=>{
      const p=layout.find((p:Block)=>p.id===n.id);
      return p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x>=0 && p.y>=0 && p.x<10000 && p.y<10000 ? {...n,x:p.x,y:p.y}:n;
    });
  } catch {return nodes}
}
const endpoint='/v1/workflows';
async function api(path:string,method='GET',data?:unknown,key?:string){
  const r=await fetch(endpoint+path,{method,headers:{'Content-Type':'application/json','X-IFA-Client':'web',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(data)});
  const result=await r.json().catch(()=>({}));
  if(!r.ok) throw Error(({stale_revision:'Taslak başka bir yerde değişti. Yeniden açın.',version_or_revision_conflict:'Sürüm kullanılmış. Yeni bir sürüm girin.',provider_unavailable:'Sabit sağlayıcı uygun değil. Adım ayarlarını kontrol edin.',invalid_workflow:'Sürümü ve bağlantıları kontrol edin.'} as Record<string,string>)[result.error]??'İşlem başarısız. Oturumunuzu kontrol edin.');
  return result;
}
export function Builder({agents,locked,follow,states}:Props){
  const [nodes,set]=useState<Block[]>(example);
  const [title,name]=useState('Makale analizi');
  const [code,identify]=useState(article.id);
  const [version,number]=useState('1.0.0');
  const [draft,save]=useState<{id:string;revision:number}|null>(null);
  const [list,items]=useState<{id:string;name:string}[]>([]);
  const [versions,releases]=useState<string[]>([]);
  const [selected,select]=useState('translate');
  const [source,link]=useState<string|null>(null);
  const [dirty,mark]=useState(true);
  const [edited,edit]=useState(false);
  const [busy,wait]=useState(false);
  const [message,say]=useState('');
  const [error,fail]=useState('');
  const [text,write]=useState('Students planted trees in the school garden.');
  const [tracking,track]=useState(false);
  const drag=useRef<{x:number;y:number;left:number;top:number;scale:number}|null>(null);
  const retry=useRef({body:'',key:''});
  const current=nodes.find(n=>n.id===selected);
  const released=!!draft && !dirty && versions.includes(version);
  const path=released?'/'+draft.id+'/versions/'+version+'/execute':'';
  const refresh=async()=>items((await api('')).workflows);
  useEffect(()=>{refresh().catch(e=>fail(e.message))},[]);
  async function act(fn:()=>Promise<void>){
    wait(true);fail('');say('');
    try{await fn()}catch(e){fail(e instanceof Error?e.message:'İşlem başarısız.')}finally{wait(false)}
  }
  function change(next=nodes){
    set(next);edit(true); mark(true);track(false);say('');fail('');link(null);
  }
  function update(id:string,patch:Partial<Block>){
    change(nodes.map(n=>n.id===id?{...n,...patch}:n));
  }
  function connect(from:string,to:string){
    if(!canLink(nodes,from,to)){fail('Bu bağlantı döngü oluşturuyor veya kaynak metin üretmiyor.');link(null);return}
    update(to,{from});select(to);
  }
  function add(skill:Skill,x?:number,y?:number){
    if(nodes.length>=16){fail('En fazla 16 adım ekleyebilirsin.');return}
    const id=skill+'-'+crypto.randomUUID().slice(0,6);
    const next=[...nodes,{id,skill,from:source??'',x:x??180,y:y??64}];
    change(x===undefined?arrange(next):next);select(id);
  }
  async function open(id:string){
    if(edited && dirty && !confirm('Kaydedilmemiş düzenlemeler silinsin mi?'))return;
    const data=id?await api('/'+id):null;
    const def:WorkflowDefinition=data?.definition??article;
    const next=id?restore(id,decode(def)):[];
    edit(false);set(next); select(next[0]?.id??'');link(null);name(id?def.title:'Yeni akış');identify(id?def.id:'ifa-demo/flow-'+crypto.randomUUID().slice(0,8));
    number(def.version);save(id?{id,revision:data.revision}:null);mark(!id);track(false);
    releases(data?.versions.map((v:{version:string})=>v.version)??[]);
  }
  async function persist(){
    if(versions.includes(version)) throw Error('Bu sürüm zaten yayında. Kaydetmeden önce sürüm numarasını artır.');
    const definition=encode(nodes,title,version,code);
    const result=draft?await api('/'+draft.id,'PUT',{definition,revision:draft.revision}):await api('','POST',definition);
    remember(result.id,nodes);save(result);mark(false);say('Taslak kaydedildi.');await refresh();
  }
  async function run(){
    const body=JSON.stringify([path,text]);
    if(retry.current.body!==body)retry.current={body,key:crypto.randomUUID()};
    const result=await api(path,'POST',{text},retry.current.key);
    retry.current.body='';track(true);follow(result.jobId);
  }
  const width=Math.max(630,...nodes.map(n=>n.x+200));
  const height=Math.max(392,...nodes.map(n=>n.y+140));
  return <section className="builder">
    <div className="toolbar">
      <select aria-label="Kayıtlı akışlar" disabled={busy} value={draft?.id??''} onChange={e=>act(()=>open(e.target.value))}>
        <option value="">Akışlarım</option>{list.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <button disabled={busy} onClick={()=>act(()=>open(''))} className="plain"><Icon name="plus"/>Yeni</button>
      <input className="flowname" aria-label="Akış adı" disabled={busy} maxLength={200} value={title} onChange={e=>{name(e.target.value);change()}}/>
      <span className="v">v</span><input className="version" aria-label="Sürüm" disabled={busy} value={version} onChange={e=>{number(e.target.value);change()}}/>
      <button className={!dirty?"":"primary"} disabled={busy||!dirty||!nodes.length} onClick={()=>act(persist)}>Kaydet</button>
      <button className="primary" disabled={busy||dirty||released} onClick={()=>act(async()=>{
        await api('/'+draft!.id+'/versions','POST',{revision:draft!.revision});releases([version,...versions]);say('Sürüm yayımlandı.');
      })}>{released?'✓ Yayımlandı':'Yayımla'}</button>
    </div>
    <div className="studio" inert={busy}>
      <aside><h3>Uzmanlar</h3>
        {skills.map(s=><button key={s} draggable onDragStart={e=>e.dataTransfer.setData('text/skill',s)} onClick={()=>add(s)}><Icon name={s}/>{tools[s][0]}</button>)}

      </aside>
      <div className="board">
        <div className="surface" style={{width,height}} onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault();const s=e.dataTransfer.getData('text/skill') as Skill;
          const r=e.currentTarget.getBoundingClientRect();const scale=r.width/width;if(skills.includes(s))add(s,Math.max(10,(e.clientX-r.left)/scale-80),Math.max(10,(e.clientY-r.top)/scale-36));
        }}>
          <svg width={width} height={height} aria-hidden="true">
            {nodes.map(n=>{
              const parent=nodes.find(p=>p.id===n.from);
              const x=parent?parent.x+176:128,y=parent?parent.y+40:196;
              return <path key={n.id} className={selected===n.id?'lit':''} d={`M${x} ${y} C${x+42} ${y} ${n.x-42} ${n.y+40} ${n.x} ${n.y+40}`}/>
            })}
          </svg>
          <button className="rootnode" onClick={()=>link('')}><Icon name="text"/>Metin</button>
          {nodes.map((n,i)=><div key={n.id} className={'block '+(selected===n.id?'active ':'')+(source===n.id?'linking':'')} style={{left:n.x,top:n.y}}>
            <button className="port in" aria-label={n.id+' giriş'} onClick={()=>source!==null?connect(source,n.id):select(n.id)}/>
            <button className="grip" onPointerDown={e=>{
              select(n.id);if(window.matchMedia("(max-width:540px)").matches)return;drag.current={x:e.clientX,y:e.clientY,left:n.x,top:n.y,scale:e.currentTarget.getBoundingClientRect().width/176};e.currentTarget.setPointerCapture(e.pointerId);
            }} onPointerMove={e=>{
              const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
              set(prev=>prev.map(p=>p.id===n.id?{...p,x:Math.max(8,d.left+(e.clientX-d.x)/d.scale),y:Math.max(8,d.top+(e.clientY-d.y)/d.scale)}:p));
            }} onLostPointerCapture={()=>{drag.current=null;if(draft)remember(draft.id,nodes)}} onClick={()=>{select(n.id);if(source!==null)connect(source,n.id)}}>
              <Icon name={n.skill}/><small>{String(i+1).padStart(2,'0')} · {tracking&&states[n.id] || (n.agentId?'Sabit':'Dinamik')}</small>
              <span>{tools[n.skill][0]}</span>
              <em>{n.from?'Adım '+(nodes.findIndex(p=>p.id===n.from)+1):'Metin'} → {i+1}</em>
            </button>
            {['translate','summary'].includes(n.skill)&&<button className="port out" aria-label={n.id+' çıkış'} onClick={()=>link(source===n.id?null:n.id)}/>}
          </div>)}
        </div>
      </div>
      <aside><h3>Seçili adım</h3>
        {!current?<p>Bir adım ekle.</p>:<>
        <h4><Icon name={current.skill}/>{tools[current.skill][0]}</h4>
        <label>Metin kaynağı<select value={current.from} onChange={e=>connect(e.target.value,selected)}>
          <option value="">Giriş metni</option>
          {nodes.map((n,i)=>canLink(nodes,n.id,selected)&&<option key={n.id} value={n.id}>{i+1} · {tools[n.skill][0]}</option>)}
        </select></label>
        <label>Sağlayıcı<select value={current.agentId??''} onChange={e=>update(selected,{agentId:e.target.value||undefined})}>
          <option value="">Dinamik seçim</option>
          {agents.filter(a=>a.profiles.includes(tools[current.skill][1])&&(a.mine||a.visibility!=='deprecated')).map(a=><option key={a.id} value={a.id}>{a.name} · {a.id.slice(0,6)}</option>)}
          {current.agentId&&!agents.some(a=>a.id===current.agentId&&(a.mine||a.visibility!=='deprecated'))&&<option disabled value={current.agentId}>Erişilemiyor</option>}
        </select></label>

        <button className="remove" onClick={()=>{
          change(nodes.filter(n=>n!==current).map(n=>n.from===selected?{...n,from:''}:n));select('');
        }}><Icon name="trash"/>Kaldır</button></>}
      </aside>
    </div>
    <div className="bar"><small>{source!==null?'Hedef adımı seç.':dirty?'Taslak':released?'Yayında · '+version:'Taslak · revizyon '+draft?.revision}{message && ' · '+message}</small>
      {source!==null&&<button onClick={()=>link(null)}>Vazgeç</button>}
      <button onClick={()=>{const next=arrange(nodes);set(next);if(draft)remember(draft.id,next)}} className="plain"><Icon name="align"/>Hizala</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {dirty&&versions.includes(version)&&<p>Yeni sürüm için sürüm numarasını artır.</p>}
    <div className="launch"><label htmlFor="flow-text">Girdi</label><textarea id="flow-text" aria-label="Akış girdisi" value={text} maxLength={8000} rows={2} onChange={e=>write(e.target.value)}/>
      <button className="primary" disabled={busy||locked||!released||!text.trim()} onClick={()=>act(run)}><Icon name="play"/>Çalıştır</button></div>
    {released?<details><summary>API adresi · POST</summary><code>{location.origin+endpoint+path}</code></details>:null}
  </section>
}
