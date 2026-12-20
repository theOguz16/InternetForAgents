import {useRef,useState,type ReactNode} from 'react';
import type {CallTrace} from '../../../packages/shared/step-trace';
import type {Child,Job} from './main';
import {Icon} from './Icon';
import './results.css';

type Names=Record<string,string>;
type Message={
  key:string; protocol:string; name:string; from:number; to:number;
  time?:number; call:CallTrace; child?:Child; agent?:string; reply?:boolean;
};
const lanes=['Tarayıcı','Personal','Registry','Uzman','Gateway'];
const tabs=['Sonuçlar','İletişim diyagramı','JSON'];

function messages(job:Job,labels:Names) {
  const events:Message[]=[];
  const start=job.createdAt?Date.parse(job.createdAt):undefined;
  if (start) events.push({key:'rest',protocol:'REST',name:'Görev kabul edildi',from:0,to:1,time:start,call:{status:'completed'}});
  for (const [i,child] of job.children.entries()) {
    const t=child.trace;
    if(!t) continue;
    const name=labels[child.skill]??child.stepId??child.skill;
    function exchange(id:string, protocol:string,from:number,to:number,call:CallTrace,agent?:string) {
      const key=i+'-'+id;
      const event={key,protocol,name,from,to,time:call.startedAt,call,child,agent};
      events.push(event);
      if(call.endedAt!==undefined && call.status==='completed')
        events.push({...event,key:key+'-end',time:call.endedAt,from:to,to:from,reply:true});
    }
    exchange('soap','SOAP',1,2,t.soap);
    t.attempts.forEach((a,j)=>{
      exchange('a'+j,'A2A',1,3,a,a.agent);
      if(j===t.attempts.length-1 && t.grpcReported)
        exchange('grpc','gRPC',3,4,t.grpc??{status:'completed'},a.agent);
    });
  }
  // Legacy calls without clocks keep their place within their parent step.
  if(events.every(e=>e.time!==undefined)) events.sort((a,b)=>a.time!-b.time!);
  if(job.revision>0) events.push({key:'sse',protocol:'SSE',name:job.status==='running'?'Canlı durum':'Son durum',from:1,to:0,call:{status:'completed'},reply:true});
  return events;
}

function jsonView(job:Job){
  if(job.apiResponse) return job.apiResponse;
  const {id,revision,status}=job;
  return {id,revision,status,steps:job.children.map(c=>({
    id:c.stepId??c.skill,state:c.state,error:c.error,output:c.output?.output
  }))};
}

function JsonPanel({job}:{job:Job}){
  const text=JSON.stringify(jsonView(job),null,2);
  const [copied,setCopied]=useState('');
  const pre=useRef<HTMLPreElement>(null);
  async function copy(){
    try{await navigator.clipboard.writeText(text);setCopied(text)}
    catch{if(pre.current)window.getSelection()?.selectAllChildren(pre.current);setCopied('manual')}
  }
  return <div className="json-view">
    <div className="row"><small>{job.apiResponse?'Servis API yanıtı':'Görev çıktısı'}</small>
      <button onClick={copy}>{copied===text?'Kopyalandı':'Kopyala'}</button></div>
    {copied==='manual'&&<small>Panoya erişilemedi. Seçili metni elle kopyalayabilirsin.</small>}
    <pre ref={pre}>{text}</pre>
  </div>;
}

function Sequence({job,labels,errors}:{job:Job;labels:Names;errors:Names}){
  const [selected,select]=useState('');
  const drawer=useRef<HTMLDialogElement>(null);
  const rows=messages(job,labels);
  const event=rows.find(r=>r.key===selected);
  const child=event?.child;
  const origin=job.createdAt?Date.parse(job.createdAt):undefined;
  const clock=(t?:number)=>t!==undefined&&origin!==undefined?'+'+(t-origin).toLocaleString('tr-TR')+' ms':'—';
  return <>
    <div className="sequence-scroll" tabIndex={0} aria-label="Servis çağrıları">
      <div className="sequence">
        <div className="lifelines">{lanes.map(l=><span key={l}>{l}</span>)}</div>
        {rows.map(r=>{
          const left=Math.min(r.from,r.to), right=Math.max(r.from,r.to);
          const state=r.call.status;
          return <button key={r.key} className="exchange" data-status={state} title={lanes[r.from]+" → "+lanes[r.to]+" · "+r.name}
            onClick={()=>{select(r.key);drawer.current?.showModal()}}>
            <span className="offset">{clock(r.time)}</span>
            <span className="wire" style={{left:(left+.5)*20+'%',width:(right-left)*20+'%'}}>
              <span className="wire-title">{r.protocol} · {r.name}</span>
              <span className={'line '+(r.reply?'return ':'')+(r.from>r.to?'back':'')}/>
            </span>
            <span className="elapsed">{state!=='completed'?labels[state]:r.call.ms!==undefined && (r.reply||!r.call.endedAt)?r.call.ms+' ms':''}</span>
          </button>
        })}
      </div>
    </div>
    <small className="diagram-key">Kesikli oklar dönüşü gösterir. Ayrıntılar için bir oka tıkla. gRPC bilgisi uzmandan gelir.</small>
    {rows.some(r=>r.child&&!r.time)&&<small>Bazı zamanlar eksik. Bu görünüm adım sırasına göre gruplandı.</small>}
    {job.children.filter(c=>!c.trace).map(c=><p key={c.stepId??c.skill}>{labels[c.skill]??c.stepId} · {labels[c.state]}{c.error&&' · '+(errors[c.error]??c.error)}</p>)}
    <dialog ref={drawer} className="trace-drawer" aria-label="İletişim ayrıntıları">
      {event&&<>
        <div className="row"><h2>{event.protocol} · {event.name}</h2><button className="plain" aria-label="Kapat" onClick={()=>drawer.current?.close()}><Icon name="close"/></button></div>
        <p>{lanes[event.from]} → {lanes[event.to]} · {labels[event.call.status]}</p>
        {event.call.startedAt!==undefined&&<p>Başlangıç {clock(event.call.startedAt)} · Bitiş {clock(event.call.endedAt)}</p>}
        {event.call.ms!==undefined&&<p>Süre · {event.call.ms} ms</p>}
        {event.protocol==='SOAP'&&<p>DiscoverAgents · {child?.trace?.soap.candidates??'—'} aday</p>}
        {event.protocol==='gRPC'&&<p>ModelGateway.Generate · {child?.output?.output.model??'Model adı bildirilmedi'}</p>}
        {event.protocol==='SSE'&&<p>Son alınan güncelleme · {job.revision} · {labels[job.status]}</p>}
        {event.protocol==='REST'&&<code>POST {job.workflowRef?'/v1/workflows/'+job.workflowRef.id+'/versions/'+job.workflowRef.version+'/execute':'/v1/jobs'}</code>}
        {child&&<>
          <p>{event.agent??child.selectedAgent?.name} · {child.stepId??child.skill}</p>
          {child.selectionReason&&<p>{child.selectionReason}</p>}
          {child.error&&<p className="error">{errors[child.error]??child.error}</p>}
          <h3>Adım girdisi</h3><pre>{JSON.stringify(child.stepInput,null,2)??'Girdi bu oturumda mevcut değil.'}</pre>
          <h3>Adım çıktısı</h3><pre>{event.call.status==='failed'?'Bu deneme başarısız oldu.':JSON.stringify(child.output?.output,null,2)??labels[child.state]}</pre>
        </>}
      </>}
    </dialog>
  </>;
}

export function Results({job,labels,errors,children}:{job:Job;labels:Names;errors:Names;children:ReactNode}){
  const [tab,setTab]=useState(0);
  return <>
    <div className="result-tabs" role="group" aria-label="Sonuç görünümü">
      {tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>setTab(i)}>{t}</button>)}
    </div>
    {tab===0?children:tab===1?<Sequence job={job} labels={labels} errors={errors}/>:<JsonPanel job={job}/>}
  </>;
}
