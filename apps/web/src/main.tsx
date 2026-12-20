import { Architecture } from "./Architecture";
import {Results} from "./Results";
import { Directory, type Agent } from "./Directory";
import { StepDetails, type StepInfo } from "./StepDetails";
import {Brand,Icon} from './Icon';
import { Builder } from "./Builder";
import { Account } from "./Account";
import { ModelDecision, type Metrics } from "./ModelDecision";
import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const dockerSkills = ['language', 'keywords', 'summary', 'statistics', 'wikipedia'] as const;
const allSkills = [...dockerSkills, 'translate'] as const;
type Skill = typeof allSkills[number];
const labels: Record<string, string> = { weather:'Hava durumu', wikipedia:'Wikipedia', translate: 'İngilizceden Türkçeye çeviri', languageModel: 'İkinci dil kontrolü · LLM', waiting: 'Önceki adım bekleniyor', skipped: 'Atlandı', language: 'Dil tespiti', keywords: 'Anahtar kelimeler', summary: 'Kısa özet', statistics: 'Metin istatistikleri', running: 'Çalışıyor', discovering: 'Uzman aranıyor', working: 'İşleniyor', completed: 'Tamamlandı', partial: 'Kısmi sonuç', failed: 'Başarısız', unknown: 'Durum belirsiz' };
export interface Child extends StepInfo { stepInput?:unknown; skill: Skill | "dynamic" | "weather" | "languageModel" | "composite"; state: string; error?: string; output?: { mode: string; output: Metrics & { title?: string; source?: string; text?: string; language?: string; keywords?: string[]; summary?: string; words?: number; sentences?: number; characters?: number } } }
export interface Job { createdAt?:string; apiResponse?:unknown; workflowRef?: {id:string;version:string}; id: string; status: string; revision: number; children: Child[] }
const errorLabels: Record<string, string> = { terminal_result_unavailable:"Uzak görevin sonucu doğrulanamadı.", invalid_registry_response:"Registry geçersiz bir yanıt verdi.", invalid_step_input:"Adımın girdisi geçersiz.", llm_unavailable:"Model erişimi yapılandırılmamış.", language_unresolved: 'Türkçe veya İngilizce olduğu doğrulanamadı. Daha açık bir metin deneyin.', missing_optional_input:'İsteğe bağlı girdi verilmedi.', dependency_failed: 'Önceki adım başarısız oldu.', step_failed: 'Adım tamamlanamadı.', translation_unavailable: 'Çeviri alınamadı.', providers_unavailable: 'Uygun uzmanlar geçici olarak devre dışı. Biraz sonra tekrar dene.', no_provider: 'Bu beceri için izinli sağlayıcı bulunamadı.', provider_failed: 'Uzman görevi tamamlayamadı.', discovery_failed: 'Registry’ye ulaşılamadı veya yanıt alınamadı.', deadline_exceeded: 'Bekleme süresi doldu; uzak görev devam ediyor olabilir.', personal_restarted: 'Personal yeniden başladı; uzak görev otomatik tekrar gönderilmedi.', execution_unknown: 'Bağlantı nedeniyle son durum belirlenemedi.' };
async function jsonResponse(response: Response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}
function App() {
  const [activeFlow,setActiveFlow] = useState("");
  const [page,go]=useState('Akışlar');
  const studio=page==='Akışlar';
  const architecture=page==='Mimari';
  const directory=page==='Uzmanlar';
  const [text, setText] = useState('');
  const [skills, setSkills] = useState<Skill[]>(['summary']);
  const [article, setArticle] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [registryError, setRegistryError] = useState('');
  const [warnings,setWarnings] = useState<{workflow_id:string;version:string;stepId:string}[]>([]);
  const [registryBusy, setRegistryBusy] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('Henüz görev yok');
  const stream = useRef<AbortController | null>(null);
  const pending = useRef<{ body: string; key: string } | null>(null);

  async function loadAgents() {
    setRegistryBusy(true); setRegistryError('');
    try {
      const data = await jsonResponse(await fetch('/registry/agents', { signal: AbortSignal.timeout(5000) }));
      setAgents(data.agents); setWarnings(data.warnings ?? []);
    }
    catch (e) { setRegistryError(e instanceof Error ? e.message : 'Registry okunamadı'); }
    finally { setRegistryBusy(false); }
  }
  async function follow(id: string) {
    stream.current?.abort();
    const controller = new AbortController(); stream.current = controller;
    setError(''); setConnection('Bağlanıyor');
    let terminal = false;
    try {
      const response = await fetch(`/v1/jobs/${encodeURIComponent(id)}/events`, { signal: controller.signal });
      if (!response.ok) { await jsonResponse(response); return; }
      if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw new Error('Geçersiz olay akışı');
      setConnection('Canlı · SSE');
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          // Ağ parçaları bir JSON olayının ortasında bitebilir; tam olay gelene kadar biriktiririz.
          buffer += decoder.decode(value, { stream: true });
          let boundary: number;
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
            const data = frame.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n');
            if (!data) continue; // Heartbeat yorumları görev güncellemesi değildir.
            const snapshot = JSON.parse(data) as Job;
            if (snapshot.id !== id || !Array.isArray(snapshot.children)) throw new Error('Geçersiz görev snapshot’ı');
            setJob(previous => previous?.id === id && previous.revision > snapshot.revision ? previous : snapshot);
            terminal = snapshot.status !== 'running';
          }
        }
      } finally { await reader.cancel(); }
      setConnection(terminal ? 'Akış tamamlandı' : 'Bağlantı kesildi · yeniden bağlanabilirsiniz');
    } catch (e) {
      if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : 'Akış okunamadı'); setConnection('Bağlantı kurulamadı'); }
    }
  }
  useEffect(() => {
    void loadAgents();
    const id = sessionStorage.getItem('ifa-job');
    if (id) void follow(id);
    return () => stream.current?.abort();
  }, []);

  const canTranslate = agents.some(agent => agent.profiles.includes('ifa-demo/translate'));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true); setError('');
    const body = JSON.stringify(article ? { text, workflow: 'article-analysis' } : { text, skills: [...skills].sort() });
    // Yanıt kaybolursa aynı içerik aynı anahtarla tekrar gönderilir; yeni iş çoğaltılmaz.
    if (pending.current?.body !== body) pending.current = { body, key: crypto.randomUUID() };
    try {
      const created = await jsonResponse(await fetch('/v1/jobs', { method: 'POST', headers: { "X-IFA-Client":"web", "Content-Type": 'application/json', 'Idempotency-Key': pending.current.key }, body, signal: AbortSignal.timeout(10000) })) as Job;
      setJob(created); sessionStorage.setItem('ifa-job', created.id); void follow(created.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Görev gönderilemedi'); }
    finally { setBusy(false); }
  }
  async function changeVisibility(agent: Agent) {
    setRegistryBusy(true);
    try {
      await jsonResponse(await fetch('/registry/agents/'+agent.id, {
        method:'PATCH', headers:{'X-IFA-Client':'web','Content-Type':'application/json'},
        body:JSON.stringify({visibility:agent.visibility === 'public' ? 'private' : 'public'})
      }));
      await loadAgents();
    } catch { setRegistryError('Görünürlük güncellenemedi.'); }
    finally { setRegistryBusy(false); }
  }
  async function register(urls: string[], privateAgent: boolean) {
    setRegistryBusy(true); setRegistryError('');
    try {
      for (const cardUrl of urls) await jsonResponse(await fetch('/registry/agents', { method: 'POST', headers: { "X-IFA-Client":"web", "Content-Type": 'application/json' }, body: JSON.stringify({ cardUrl, visibility: urls.length === 1 && privateAgent ? "private" : "public" }), signal: AbortSignal.timeout(7000) }));
      await loadAgents(); return true;
    } catch (e) { setRegistryError(e instanceof Error ? e.message : 'Kayıt yapılamadı'); return false; }
    finally { setRegistryBusy(false); }
  }
  const jobFlow = job?.workflowRef ? job.workflowRef.id+'@'+job.workflowRef.version : '';
  const showResults = studio ? !!jobFlow && jobFlow===activeFlow : !jobFlow;
  const locked = busy || job?.status === 'running';
  const available = canTranslate ? allSkills : dockerSkills;
  const preview = article ? ['language','translate','summary','keywords'] as const : skills;
  const wiki = !article && skills.includes('wikipedia');
  const ready = !locked && !!text.trim() && (article ? canTranslate : skills.length > 0);
  return <><header className="top"><Brand/>
      <nav>{['Akışlar','Hızlı görev','Uzmanlar','Mimari'].map(t=><button key={t} aria-current={page===t?'page':undefined} className="plain" onClick={()=>go(t)}>{t}</button>)}</nav>
    </header>
    <main className={studio?'workspace':'content'}>
    {architecture && <Architecture/>}
    <div hidden={!studio}><Builder agents={agents} locked={locked}
      onActive={setActiveFlow} jobFlow={jobFlow} status={job && labels[job.status]}
      steps={Object.fromEntries((job?.children??[]).map(c=>[c.stepId??'', {...c,label:labels[c.state]??c.state}]))}
      follow={(id,workflowRef)=>{setError('');setJob({id,workflowRef,status:'running',revision:0,children:[]});sessionStorage.setItem('ifa-job',id);void follow(id)}}/></div>
    {!architecture && !directory && job && !showResults && locked && <div className="row other-run">
      <small>{jobFlow?'Başka bir akış çalışıyor.':'Hızlı görev çalışıyor.'} {connection}</small>
      <button onClick={()=>void follow(job.id)}>Yeniden bağlan</button>
    </div>}
    {!studio && !architecture && !directory && <div className="row quick-heading">
      <h1>Hızlı görev</h1>
      {job && showResults && <button className="plain" disabled={locked} onClick={()=>{
        stream.current?.abort();
        pending.current = null;
        setJob(null);
        setError('');
        setText('');
        sessionStorage.removeItem('ifa-job');
        setConnection('Henüz görev yok');
      }}><Icon name="plus"/>Yeni görev</button>}
    </div>}
    <div hidden={directory||architecture} className={studio?'studioResults':'layout quick'}>
      <section hidden={studio} className="composer">
        <form onSubmit={submit}>
          {canTranslate && <div className="modes" role="group" aria-label="Çalışma biçimi">
            <button type="button" disabled={locked} aria-pressed={!article} onClick={()=>setArticle(false)}><Icon name="dynamic"/>Uzman seç</button>
            <button type="button" disabled={locked} aria-pressed={article} onClick={()=>setArticle(true)}><Icon name="align"/>Makale analizi</button>
          </div>}
          <div className="row"><label htmlFor="text">{wiki && skills.length===1 ? 'Madde başlığı' : 'Metin'}</label>
            <small>{text.length.toLocaleString('tr-TR')} / 8.000</small>
          </div>
          <textarea id="text" required maxLength={8000} rows={7} value={text} disabled={locked}
            placeholder={wiki ? 'Örneğin Nikola Tesla' : 'İşlemek istediğin metni buraya yapıştır…'}
            onChange={e => setText(e.target.value)}/>
          {article ? <p>Metnin dili belirlenir. İngilizce metinler Türkçeye çevrilir, ardından özet ve anahtar kelimeler birlikte hazırlanır.</p> :
          <fieldset disabled={locked}>
            <legend>Uzmanlıklar</legend>
            <div className="skill-list">{available.map(skill => <label key={skill}>
              <input type="checkbox" checked={skills.includes(skill)} onChange={e => setSkills(current => e.target.checked ? [...current, skill] : current.filter(item => item !== skill))}/>
              <Icon name={skill}/>{skill==='translate'?'Çeviri (EN → TR)':labels[skill]}
            </label>)}</div>
            {wiki && <small>Girdi Türkçe Wikipedia’ya madde başlığı olarak gönderilir.{skills.length>1 && ' Diğer uzmanlar da aynı girdiyi işler.'}</small>}
          </fieldset>}
          <button className="primary quick-submit" disabled={!ready}>{busy ? 'Gönderiliyor…' : job?.status==='running' ? 'Görev sürüyor' : 'Görevi başlat'}<Icon name="arrow"/></button>
        </form>
    </section><section hidden={studio&&!showResults} id="job-results" className="panel results" aria-live="polite">
      <div className="row"><h2>{!studio && (!job || !showResults) ? 'Görev planı' : 'Sonuçlar'}</h2>{job&&showResults&&<small>{job.status==='running'?connection:labels[job.status]}</small>}</div>
      {error && <p role="alert" className="error">{error}</p>}
      {!job || !showResults ? !studio && <div className="preview">
          {preview.map((skill)=><div className="preview-line" key={skill}>
            <Icon name={skill}/><span>{labels[skill]}</span>
            <small>{article && skill==='translate' ? 'Gerekirse' : 'Bekliyor'}</small>
          </div>)}
          {!preview.length && <p>Planı oluşturmak için bir uzmanlık seç.</p>}
          {preview.length>1 && !article && <p>Seçtiğin uzmanlar aynı girdiyi paralel işler.</p>}
        </div> : <>
        {job.status==='running' && <button type="button" className="secondary" onClick={()=>void follow(job.id)}>Yeniden bağlan</button>}
        <Results key={job.id} job={job} labels={labels} errors={errorLabels}>
        <details key={job.id}><summary>Görev bilgileri</summary><code>{job.id}</code><small>{connection}</small></details>
        {job.children.map(child => <article key={job.id + (child.stepId ?? child.skill)} className="result"><div className="job-title"><h3>{child.skill==='dynamic'?child.selectedAgent?.name??child.stepId:child.skill==='composite'?child.selectedAgent?.name:labels[child.skill]} </h3>{(!studio || child.state!=='completed')&&<span className="badge">{labels[child.state] ?? child.state}</span>}</div>
          {child.state==='skipped'&&!child.error&&<small>Metin zaten Türkçe.</small>}
          {child.error && <p className="error">{errorLabels[child.error] ?? child.error}</p>}
          {(child.skill==='composite'||child.skill==='dynamic')&&child.output&&<>
            {child.output.mode==='fixture'&&<small>Örnek çıktı</small>}
            {child.skill==='dynamic'&&<small>{child.output.mode==='model'?'Model kullanıldı':child.output.mode==='deterministic'?'Algoritma':'Harici servis'}</small>}
            {Object.entries(child.output.output).map(([key,value])=><p className="answer" key={key}>{key} · {typeof value==='object'?JSON.stringify(value):String(value)}</p>)}
          </>}
          {child.skill!=='composite'&&child.skill!=='dynamic'&&child.output && <>{child.output.mode==='fixture'&&<small>Örnek çıktı</small>}
            {child.output.output.language && <p className="answer">{{ tr: 'Türkçe', en: 'İngilizce', und: 'Dil belirlenemedi' }[child.output.output.language] ?? child.output.output.language}</p>}
            {child.output.output.keywords && <p className="answer">{child.output.output.keywords.join(' · ') || 'Anahtar kelime bulunamadı.'}</p>}
            {child.output.output.words !== undefined && <p className="answer">
              {child.output.output.words} kelime · {child.output.output.sentences} cümle · {child.output.output.characters} karakter (boşluklar dahil)
            </p>}
            {child.skill==='weather' && <small><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo · Günlük en düşük / en yüksek</a></small>}
            {child.skill==='wikipedia' && <small><a href={child.output.output.source} target="_blank" rel="noreferrer">{child.output.output.title} · Vikipedi katkıda bulunanları</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a> · Girişten alıntı</small>}
            {child.output.output.text && <p className="answer">{child.output.output.text}</p>}
            {child.output.output.summary && <p className="answer">{child.output.output.summary}</p>}
            {child.skill === "languageModel" ? <small>{child.output.output.model}</small> : child.output.output.model && <ModelDecision {...child.output.output} />}</>}
          <StepDetails step={child} labels={labels} />
        </article>)}
        </Results>
      </>}
    </section></div>
    <Directory hidden={!directory} agents={agents} busy={registryBusy} error={registryError}
      warnings={warnings} refresh={loadAgents} register={register} changeVisibility={changeVisibility}
      dockerSkills={dockerSkills} labels={labels}/>
  </main></>;
}
createRoot(document.getElementById('root')!).render(<Account><App/></Account>);
