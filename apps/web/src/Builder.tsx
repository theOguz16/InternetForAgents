import type { Parameter } from '../../personal-agent/domain/workflow';
import { type Payload, checkPayload } from '../../personal-agent/domain/parameters';
import {ServicePanel} from "./ServicePanel";
import {StepDetails,type StepInfo} from "./StepDetails";
import {Icon} from './Icon';
import {useEffect,useRef,useState} from 'react';
import {parametersFor,type Capability,arrange,canLink,decode,encode,skills,tools,type Block,type Skill,type Composite,textPort,optionalSource} from './flow';
import type {WorkflowDefinition} from '../../personal-agent/domain/workflow';
import weather from '../../../examples/workflows/weather.json';
import research from '../../../examples/workflows/wikipedia.json';
import article from '../../../examples/workflows/article-analysis.json';
import './builder.css';

type Agent={manifest?:{capabilities:Capability[]};id:string;name:string;profiles:string[];mine?:boolean;visibility?:string};
type Props={
  agents:Agent[];
  locked:boolean;
  follow:(id:string,ref:{id:string;version:string})=>void;
  jobFlow:string;
  status:string|null;
  onActive:(key:string)=>void;
  steps:Record<string, StepInfo & {state:string;label:string}>;
};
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
  if(!r.ok) throw Error(({stale_revision:'Taslak başka bir yerde değişti. Yeniden açın.',version_or_revision_conflict:'Sürüm kullanılmış. Yeni bir sürüm girin.',provider_unavailable:'Sabit sağlayıcı uygun değil. Adım ayarlarını kontrol edin.',invalid_composite:'Alt akış sürümünü, çıktılarını ve döngüleri kontrol edin.',invalid_workflow:'Sürümü ve bağlantıları kontrol edin.'} as Record<string,string>)[result.error]??'İşlem başarısız. Oturumunuzu kontrol edin.');
  return result;
}
export function Builder({agents,locked,follow,steps,jobFlow,status,onActive}:Props){
  const available=agents.filter(a=>a.mine||a.visibility!=='deprecated').flatMap(a=>a.manifest?.capabilities??[]);
  const dynamic=[...new Map(available.filter(c=>!c.id.startsWith('workflow/') &&
    !(c.version==='1.0.0'&&skills.some(s=>tools[s][1]===c.id))).map(c=>[c.id+'@'+c.version,c])).values()];
  const [legacy,setLegacy]=useState(false);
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
  const [params,setParams]=useState<Parameter[]>([]);
  const [values,setValues]=useState<string[]>([]);
  const args:Payload=Object.fromEntries(params.flatMap((p,i)=>{
    const raw=values[i]??'';
    if(raw==='') return [];
    return [[p.name,p.type==='number'?Number(raw):p.type==='boolean'?raw==='true':raw]];
  }));
  const [text,write]=useState('Students planted trees in the school garden.');

  const drag=useRef<{x:number;y:number;left:number;top:number;scale:number}|null>(null);
  const retry=useRef({body:'',key:''});
  const current=nodes.find(n=>n.id===selected);
  const released=!!draft && !dirty && versions.includes(version);
  const active = released ? draft.id+'@'+version : '';
  useEffect(()=>onActive(active),[active,onActive]);
  const tracking = !!active && active===jobFlow;
  const step = tracking ? steps[selected] : undefined;
  const path=released?'/'+draft.id+'/versions/'+version+'/execute':'';
  const [catalog,setCatalog]=useState<Composite[]>([]);
  const refresh=async()=>{
    const [all,available]=await Promise.all([api(''),api('/agents')]);
    items(all.workflows);setCatalog(available.agents);
  };
  const label=(n:Block)=>n.capability?n.capability.title+" v"+n.capability.version:n.composite?n.composite.title+' v'+n.composite.version:tools[n.skill][0];
  useEffect(()=>{refresh().catch(e=>fail(e.message))},[]);
  async function act(fn:()=>Promise<void>){
    wait(true);fail('');say('');
    try{await fn()}catch(e){fail(e instanceof Error?e.message:'İşlem başarısız.')}finally{wait(false)}
  }
  function change(next=nodes){
    set(next);edit(true); mark(true);say('');fail('');link(null);
  }
  function update(id:string,patch:Partial<Block>){
    change(nodes.map(n=>n.id===id?{...n,...patch}:n));
  }
  function connect(from:string,to:string){
    if(!canLink(nodes,from,to)){fail('Bu bağlantı döngü oluşturuyor veya kaynak metin üretmiyor.');link(null);return}
    const parent=nodes.find(n=>n.id===from);
    if(parent && optionalSource(parent) && nodes.find(n=>n.id===to)?.required!==false){
      fail('Önce hedef adımı isteğe bağlı yap.');link(null);return;
    }
    update(to,{from});select(to);
  }
  function add(skill:Skill,x?:number,y?:number,composite?:Composite){
    if(nodes.length>=16){fail('En fazla 16 adım ekleyebilirsin.');return}
    const id=skill+'-'+crypto.randomUUID().slice(0,6);
    const parent=nodes.find(n=>n.id===source);
    const next=[...nodes,{id,skill,composite,bindings:params.length===1?[0]:[],required:!parent||!optionalSource(parent),exports:[] as string[],from:source??'',x:x??180,y:y??64}];
    change(x===undefined?arrange(next):next);select(id);
  }
  function addCapability(capability:Capability,x?:number,y?:number){
    try{
      if(nodes.length>=16) throw Error('En fazla 16 adım ekleyebilirsin.');
      const fields=parametersFor(capability);
      const textOnly=fields.length===1&&fields[0].name==='text'&&fields[0].type==='string';
      const next=[...params];
      const parent=source&&textOnly?source:'';
      const bindings:number[]=[];
      if(!parent && (!textOnly||params.length)){
        if(!next.length && nodes.some(n=>!n.from)) next.push({name:'text',type:'string',required:true});
        for(const field of fields){
          const i=next.findIndex(p=>p.name===field.name);
          if(i<0) bindings.push(next.push(field)-1);
          else {
            if(next[i].type!==field.type) throw Error(field.name+' farklı bir tipte kullanılıyor.');
            next[i]={...next[i],required:next[i].required||field.required};
            bindings.push(i);
          }
        }
        if(next.length>16) throw Error('En fazla 16 girdi alanı kullanılabilir.');
      }
      const id='agent-'+crypto.randomUUID().slice(0,6);
      const previous=nodes.map(n=>!n.from&&!params.length&&next.length?{...n,bindings:[0]}:n);
      setParams(next);
      const nextNodes:Block[]=[...previous,{id,skill:'dynamic',capability,bindings,from:parent,x:x??0,y:y??0,
        required:parent?!optionalSource(nodes.find(n=>n.id===parent)!):fields.some(f=>f.required),
        exports:Object.keys(capability.outputSchema.properties).map(k=>'/'+k)}];
      change(x===undefined?arrange(nextNodes):nextNodes);
      select(id);link(null);
    }catch(e){fail((e as Error).message)}
  }
  function configure(next:Parameter[],removed?:number){
    setParams(next);
    if(removed!==undefined)setValues(values.filter((_,i)=>i!==removed));
    change(nodes.map(n=>{
      if(n.from)return n;
      if(removed!==undefined)return {...n,bindings:n.bindings?.filter(i=>i!==removed).map(i=>i>removed?i-1:i)};
      return !params.length?{...n,bindings:[0]}:n;
    }));
  }
  async function open(id:string){
    if(edited && dirty && !confirm('Kaydedilmemiş düzenlemeler silinsin mi?'))return;
    if(id==='article-template'){
      setParams([]);setValues([]);set(example());setLegacy(false);edit(false);select('translate');link(null);
      name('Makale analizi');identify(article.id);number(article.version);save(null);mark(true);releases([]);
      write('Students planted trees in the school garden.');return;
    }
    if(id==='weather-template'){
      const def=weather as WorkflowDefinition;
      setParams(def.parameters!);setValues(['Ankara','TR','3','true']);set(decode(def));setLegacy(false);
      edit(false);select('weather');link(null);name(def.title);identify(def.id);number(def.version);
      save(null);mark(true);releases([]);return;
    }
    if(id==='wiki-template'){
      const def=research as WorkflowDefinition;
      setParams([]);setValues([]);set(decode(def));setLegacy(false);edit(false);select('wikipedia');link(null);name(def.title);
      identify(def.id);number(def.version);save(null);mark(true);releases([]);write('Nikola Tesla');
      return;
    }
    const data=id?await api('/'+id):null;
    write('');
    const def:WorkflowDefinition=data?.definition??article;
    const next=id?restore(id,decode(def,catalog,dynamic)):[];
    setParams(def.parameters??[]);setValues([]);
    setLegacy(!!id && !def.steps.some(step=>step.exports!==undefined));
    edit(false);set(next); select(next[0]?.id??'');link(null);name(id?def.title:'Yeni akış');identify(id?def.id:'ifa-demo/flow-'+crypto.randomUUID().slice(0,8));
    number(def.version);save(id?{id,revision:data.revision}:null);mark(!id);
    releases(data?.versions.map((v:{version:string})=>v.version)??[]);
  }
  async function persist(){
    if(versions.includes(version)) throw Error('Bu sürüm zaten yayında. Kaydetmeden önce sürüm numarasını artır.');
    if(params.length && nodes.some(n=>!n.from&&n.required!==false&&n.bindings?.length&&!n.bindings.some(i=>params[i]?.required)))
      throw Error('Zorunlu başlangıç adımlarına en az bir zorunlu alan bağla.');
    if(!nodes.some(n=>n.exports?.length)) throw Error('API sonucu için en az bir alan seç.');
    const definition=encode(nodes,title,version,code,params);
    const result=draft?await api('/'+draft.id,'PUT',{definition,revision:draft.revision}):await api('','POST',definition);
    remember(result.id,nodes);setLegacy(false);save(result);mark(false);say('Taslak kaydedildi.');await refresh();
  }
  async function run(){
    const payload=params.length?args:{text};
    const body=JSON.stringify([path,payload]);
    if(retry.current.body!==body)retry.current={body,key:crypto.randomUUID()};
    const result=await api(path,'POST',payload,retry.current.key);
    retry.current.body='';follow(result.jobId,{id:draft!.id,version});
  }
  const width=Math.max(630,...nodes.map(n=>n.x+200));
  const height=Math.max(392,...nodes.map(n=>n.y+140));
  return <section className="builder">
    <div className="flow-heading row">
      <h1>Akışlar</h1>
      <div className="flow-library">
      <select aria-label="Kayıtlı akışlar" disabled={busy} value={draft?.id??''} onChange={e=>act(()=>open(e.target.value))}>
        <option value="">Akışlarım</option>{list.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <select aria-label="Şablonlar" disabled={busy} value="" onChange={e=>act(()=>open(e.target.value))}>
        <option value="" disabled>Şablonlar</option><option value="article-template">Makale analizi</option><option value="wiki-template">Wikipedia araştırması</option><option value="weather-template">Hava durumu</option>
      </select>
      <button disabled={busy} onClick={()=>act(()=>open(''))} className="primary"><Icon name="plus"/>Yeni akış</button>
      </div>
    </div>
    <div className="toolbar">
      <input className="flowname" aria-label="Akış adı" disabled={busy} maxLength={200} value={title} onChange={e=>{name(e.target.value);change()}}/>
      <span className="v">v</span><input className="version" aria-label="Sürüm" disabled={busy} value={version} onChange={e=>{number(e.target.value);change()}}/>
      <button className={!dirty?"":"primary"} disabled={busy||!dirty||!nodes.length||versions.includes(version)} onClick={()=>act(persist)}>Kaydet</button>
      <button className="primary" disabled={busy||dirty||released||!draft} onClick={()=>act(async()=>{
        await api('/'+draft!.id+'/versions','POST',{revision:draft!.revision});releases([version,...versions]);say('Sürüm yayımlandı.');await refresh();
      })}>{released?'✓ Yayımlandı':'Yayımla'}</button>
    </div>
    <div className="studio" inert={busy}>
      <aside><h3>Uzmanlar</h3>
        {skills.filter(s=>available.some(c=>c.id===tools[s][1]&&c.version==="1.0.0")).map(s=><button key={s} draggable onDragStart={e=>e.dataTransfer.setData('text/skill',s)} onClick={()=>add(s)}><Icon name={s}/>{tools[s][0]}</button>)}
        {dynamic.map(c=><button key={c.id+'@'+c.version} draggable onDragStart={e=>e.dataTransfer.setData("text/capability",c.id+"@"+c.version)} title={c.description} onClick={()=>addCapability(c)}>
          <Icon name="dynamic"/><span>{c.title} · v{c.version}</span></button>)}
        {catalog.some(a=>a.id!==draft?.id)&&<h3>Akışlarım</h3>}
        {catalog.filter(a=>a.id!==draft?.id).map(a=><button className="composite" key={a.id+a.version}
          onClick={()=>add('composite',undefined,undefined,a)}><Icon name="composite"/><span>{a.title} v{a.version}</span></button>)}

      </aside>
      <div className="board">
        <div className="surface" style={{width,height}} onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault();const s=e.dataTransfer.getData('text/skill') as Skill;
          const r=e.currentTarget.getBoundingClientRect();const scale=r.width/width;
          const x=Math.max(10,(e.clientX-r.left)/scale-80),y=Math.max(10,(e.clientY-r.top)/scale-36);
          const cap=dynamic.find(c=>c.id+'@'+c.version===e.dataTransfer.getData('text/capability'));
          if(cap)addCapability(cap,x,y);
          else if(skills.includes(s))add(s,x,y);
        }}>
          {!nodes.length && <p className="empty-board">Başlamak için bir uzman seç veya buraya sürükle.</p>}
          <svg width={width} height={height} aria-hidden="true">
            {nodes.map(n=>{
              const parent=nodes.find(p=>p.id===n.from);
              const x=parent?parent.x+176:128,y=parent?parent.y+40:196;
              return <path key={n.id} data-state={tracking?steps[n.id]?.state:undefined} className={selected===n.id?'lit':''} d={`M${x} ${y} C${x+42} ${y} ${n.x-42} ${n.y+40} ${n.x} ${n.y+40}`}/>
            })}
          </svg>
          <button className="rootnode" onClick={()=>link('')}><Icon name="text"/>{params.length?'Girdiler':'Metin'}</button>
          {nodes.map((n,i)=><div key={n.id} data-state={tracking?steps[n.id]?.state:undefined} className={'block '+(selected===n.id?'active ':'')+(source===n.id?'linking':'')} style={{left:n.x,top:n.y}}>
            <button className="port in" aria-label={n.id+' giriş'} onClick={()=>source!==null?connect(source,n.id):select(n.id)}/>
            <button className="grip" onPointerDown={e=>{
              select(n.id);if(window.matchMedia("(max-width:540px)").matches)return;drag.current={x:e.clientX,y:e.clientY,left:n.x,top:n.y,scale:e.currentTarget.getBoundingClientRect().width/176};e.currentTarget.setPointerCapture(e.pointerId);
            }} onPointerMove={e=>{
              const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
              set(prev=>prev.map(p=>p.id===n.id?{...p,x:Math.max(8,d.left+(e.clientX-d.x)/d.scale),y:Math.max(8,d.top+(e.clientY-d.y)/d.scale)}:p));
            }} onLostPointerCapture={()=>{drag.current=null;if(draft)remember(draft.id,nodes)}} onClick={()=>{select(n.id);if(source!==null)connect(source,n.id)}}>
              <Icon name={n.skill}/><small>{String(i+1).padStart(2,'0')} · {tracking&&steps[n.id]?.label || (n.required===false?'İsteğe bağlı':n.agentId||n.composite?'Sabit':'Dinamik')}</small>
              <span title={label(n)}>{label(n)}</span>
              {tracking && steps[n.id]?.trace && <b className="protocol">{['SOAP',steps[n.id].trace?.attempts.length?'A2A':'',steps[n.id].trace?.grpcReported?'gRPC':''].filter(Boolean).join(' → ')}</b>}
              <em>{n.from?'Adım '+(nodes.findIndex(p=>p.id===n.from)+1):'Metin'} → {i+1}</em>
            </button>
            {textPort(n)&&<button className="port out" aria-label={n.id+' çıkış'} onClick={()=>link(source===n.id?null:n.id)}/>}
          </div>)}
        </div>
      </div>
      <aside><h3>Seçili adım</h3>
        {!current?<p>Bir adım ekle.</p>:<>
        <h4><Icon name={current.skill}/>{label(current)}</h4>
        {step && <div className="node-report"><strong>{step.label}</strong><StepDetails step={step} labels={{}}/></div>}
        {current.capability&&<small>{current.capability.description}</small>}
        {current.capability?.executionMode==='hybrid'&&<label>Model kullanımı
          <select value={current.llmPolicy??'auto'} onChange={e=>update(selected,{llmPolicy:e.target.value as Block['llmPolicy']})}>
            <option value="auto">Agent karar versin</option>
            <option value="never">Model kullanma</option>
            <option value="always">Model zorunlu</option>
          </select><small>Adım başına en fazla bir çağrı</small>
        </label>}
        <label>Girdi kaynağı<select value={current.from} onChange={e=>connect(e.target.value,selected)}>
          <option value="">{params.length?'Girdi alanları':'Giriş metni'}</option>
          {nodes.map((n,i)=>canLink(nodes,n.id,selected)&&<option key={n.id} value={n.id}>{i+1} · {label(n)}</option>)}
        </select></label>
        {!current.from&&params.length>0&&<fieldset className="exports"><legend>Gönderilecek alanlar</legend>
          {params.map((p,i)=><label key={i}><input type="checkbox" checked={current.bindings?.includes(i)??false}
            onChange={e=>update(selected,{bindings:e.target.checked?[...current.bindings??[],i]:(current.bindings??[]).filter(j=>j!==i)})}/>{p.name}</label>)}
          {!current.capability&&current.skill!=="weather"&&(current.bindings?.length??0)>1&&<small>JSON metni olarak gönderilir.</small>}
        </fieldset>}
        {!current.composite&&<label>Sağlayıcı<select value={current.agentId??''} onChange={e=>update(selected,{agentId:e.target.value||undefined})}>
          <option value="">Dinamik seçim</option>
          {agents.filter(a=>(current.capability?a.manifest?.capabilities.some(c=>c.id===current.capability?.id&&c.version===current.capability.version):a.profiles.includes(tools[current.skill][1]))&&(a.mine||a.visibility!=='deprecated')).map(a=><option key={a.id} value={a.id}>{a.name} · {a.id.slice(0,6)}</option>)}
          {current.agentId&&!agents.some(a=>a.id===current.agentId&&(a.mine||a.visibility!=='deprecated'))&&<option disabled value={current.agentId}>Erişilemiyor</option>}
        </select></label>}

        <label className="requirement">Adım türü<select value={current.required===false?'optional':'required'} onChange={e=>{
          const required=e.target.value==='required';
          const parent=nodes.find(n=>n.id===current.from);
          if(required && parent && optionalSource(parent)){fail('Kaynak isteğe bağlı olduğu için bu adım zorunlu olamaz.');return}
          if(!required && nodes.some(n=>n.from===selected && n.required!==false)){fail('Önce bu çıktıyı kullanan adımları isteğe bağlı yap.');return}
          update(selected,{required});
        }}>
          <option value="required">Zorunlu</option>
          <option value="optional">İsteğe bağlı</option>
        </select></label>
        <fieldset className="exports"><legend>API sonucuna ekle</legend>
          {(current.capability?Object.keys(current.capability.outputSchema.properties):current.composite?current.composite.outputs.map(p=>p.slice(1)):current.skill==='weather'?['text','city','country','daily','source']:current.skill==='wikipedia'?['text','title','source']:current.skill==='statistics'?['words','sentences','characters']:[tools[current.skill][2]]).map(field=>{
            const pointer='/'+field;
            const fields=current.exports??[];
            return <div key={field}><label><input type="checkbox" checked={fields.includes(pointer)}
              onChange={e=>update(selected,{exports:e.target.checked?[...fields,pointer]:fields.filter(f=>f!==pointer)})}/>
              {field}</label>
              {fields.includes(pointer)&&<input aria-label={field+' çıktı adı'} className="alias" maxLength={64} placeholder={field}
                value={current.aliases?.[pointer]??''} onChange={e=>update(selected,{aliases:{...current.aliases,[pointer]:e.target.value}})}/>}</div>
          })}
        </fieldset>
        <button className="remove" onClick={()=>{
          change(nodes.filter(n=>n!==current).map(n=>n.from===selected?{...n,from:''}:n));select('');
        }}><Icon name="trash"/>Kaldır</button></>}
      </aside>
    </div>
    <div className="bar">
      {tracking && <a href="#job-results">{status} · Sonuçlara git ↓</a>}
      <small role="status">{source!==null?'Hedef adımı seç.':dirty?'Kaydedilmemiş taslak':released?'Yayında · '+version:'Kaydedildi · Çalıştırmak için yayımla'}{message && ' · '+message}</small>
      {source!==null&&<button onClick={()=>link(null)}>Vazgeç</button>}
      <button onClick={()=>{const next=arrange(nodes);set(next);if(draft)remember(draft.id,next)}} className="plain"><Icon name="align"/>Hizala</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {dirty&&versions.includes(version)&&<p>Yeni sürüm için sürüm numarasını artır.</p>}
    {nodes.some(n=>n.skill==='wikipedia')&&<p>Wikipedia adımının girdisi Türkçe Vikipedi’ye madde başlığı olarak gönderilir (en fazla 200 karakter).</p>}
    {nodes.some(n=>n.skill==='weather')&&<p>Şehir ve ülke Open-Meteo’ya gönderilir. Ülke kodu iki harf, tahmin süresi 1–7 gün olmalı.</p>}
    <div className="row run-heading"><h3>Akışı çalıştır</h3>
      {!released && <small>{dirty?'Önce taslağı kaydet ve yayımla.':'Taslağı yayımladıktan sonra çalıştırabilirsin.'}</small>}
    </div>
    <details className="params"><summary>Girdi alanları · {params.length||'text'}</summary>
      {params.map((p,i)=>{
        const patch=(data:Partial<Parameter>)=>configure(params.map((f,j)=>j===i?{...f,...data}:f));
        return <div key={i}><input aria-label={'Alan adı '+(i+1)} maxLength={64} value={p.name} onChange={e=>patch({name:e.target.value})}/>
          <select aria-label={'Alan türü '+(i+1)} value={p.type} onChange={e=>{setValues(values.map((v,j)=>j===i?'':v));patch({type:e.target.value as Parameter['type']})}}>
            <option value="string">Metin</option><option value="number">Sayı</option><option value="boolean">Evet / Hayır</option></select>
          <label><input type="checkbox" checked={p.required} onChange={e=>patch({required:e.target.checked})}/> Zorunlu</label>
          <button className="plain" onClick={()=>configure(params.filter((_,j)=>j!==i),i)}>Sil</button></div>
      })}
      <button className="plain" disabled={params.length>=16} onClick={()=>configure([...params,{name:'field'+(params.length+1),type:'string',required:true}])}>+ Alan ekle</button>
      {params.length>0&&<small>Başlangıç adımlarında gönderilecek alanları seç.</small>}
    </details>
    <div className="launch" inert={busy}>{params.length?<div className="param-values">{params.map((p,i)=>{
      const fill=(v:string)=>setValues(params.map((_,j)=>j===i?v:values[j]??''));
      return <label key={i}>{p.name}{!p.required?' (isteğe bağlı)':''}
        {p.type==='boolean'?<select value={values[i]??''} onChange={e=>fill(e.target.value)}><option value="">Seç</option><option value="true">Evet</option><option value="false">Hayır</option></select>:
        <input type={p.type==='number'?'number':'text'} value={values[i]??''} onChange={e=>fill(e.target.value)}/>}</label>
    })}</div>:<><label htmlFor="flow-text">Girdi</label><textarea id="flow-text" aria-label="Akış girdisi" value={text} maxLength={8000} rows={2} onChange={e=>write(e.target.value)}/></>}
      <button className="primary" disabled={busy||locked||!released||(params.length?!!checkPayload(params,args):!text.trim())} onClick={()=>act(run)}><Icon name="play"/>Çalıştır</button></div>
    {legacy && <p>Eski sürüm tüm adım ayrıntılarını döndürür. Aşağıdaki seçim yeni sürümde geçerli olur.</p>}
    <details><summary>API sonucu · {nodes.reduce((count,n)=>count+(n.exports?.length??0),0)} alan</summary>
      {nodes.map(n=>n.exports?.map(f=><code key={n.id+f}>result["{n.id}"]["{n.aliases?.[f]||f.slice(1)}"]</code>))}
      {!nodes.some(n=>n.exports?.length)&&<small>Adım ayarlarından bir çıktı seç.</small>}
    </details>
    {released&&draft&&<ServicePanel key={path} id={draft.id} version={version} input={params.length?args:{text}} parameters={params}/>}
  </section>
}
