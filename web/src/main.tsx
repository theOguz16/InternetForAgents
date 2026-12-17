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
interface Agent { mine?: boolean; visibility?: string; privateAt?: number; id: string; name: string; profiles: string[] }
interface Child { stepId?: string; skill: Skill | "dynamic" | "weather" | "languageModel" | "composite"; state: string; selectedAgent?: { name: string }; selectionReason?: string; error?: string; output?: { mode: string; output: Metrics & { title?: string; source?: string; text?: string; language?: string; keywords?: string[]; summary?: string; words?: number; sentences?: number; characters?: number } } }
interface Job { id: string; status: string; revision: number; children: Child[] }
const errorLabels: Record<string, string> = { llm_unavailable:"Model erişimi yapılandırılmamış.", language_unresolved: 'Türkçe veya İngilizce olduğu doğrulanamadı. Daha açık bir metin deneyin.', missing_optional_input:'İsteğe bağlı girdi verilmedi.', dependency_failed: 'Önceki adım başarısız oldu.', step_failed: 'Adım tamamlanamadı.', translation_unavailable: 'Çeviri alınamadı.', providers_unavailable: 'Uygun uzmanlar geçici olarak devre dışı. Biraz sonra tekrar dene.', no_provider: 'Bu beceri için izinli sağlayıcı bulunamadı.', provider_failed: 'Uzman görevi tamamlayamadı.', discovery_failed: 'Registry’ye ulaşılamadı veya yanıt alınamadı.', deadline_exceeded: 'Bekleme süresi doldu; uzak görev devam ediyor olabilir.', personal_restarted: 'Personal yeniden başladı; uzak görev otomatik tekrar gönderilmedi.', execution_unknown: 'Bağlantı nedeniyle son durum belirlenemedi.' };
async function jsonResponse(response: Response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}
function App() {
  const [page,go]=useState('Akışlar');
  const studio=page==='Akışlar';
  const directory=page==='Uzmanlar';
  const [text, setText] = useState('Bugün hava güzel. Robot ve sensör birlikte çalışıyor. Sensör sıcaklığı ölçüyor. Robot verileri kaydediyor.');
  const [skills, setSkills] = useState<Skill[]>([...dockerSkills].filter(s=>s!=='wikipedia'));
  const [article, setArticle] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [registryError, setRegistryError] = useState('');
  const [warnings,setWarnings] = useState<{workflow_id:string;version:string;stepId:string}[]>([]);
  const [privateAgent,setPrivateAgent] = useState(false);
  const [cardUrl, setCardUrl] = useState('');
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
    event.preventDefault(); setBusy(true); setError('');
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
  async function register(urls: string[]) {
    setRegistryBusy(true); setRegistryError('');
    try {
      for (const cardUrl of urls) await jsonResponse(await fetch('/registry/agents', { method: 'POST', headers: { "X-IFA-Client":"web", "Content-Type": 'application/json' }, body: JSON.stringify({ cardUrl, visibility: urls.length === 1 && privateAgent ? "private" : "public" }), signal: AbortSignal.timeout(7000) }));
      setCardUrl(''); await loadAgents();
    } catch (e) { setRegistryError(e instanceof Error ? e.message : 'Kayıt yapılamadı'); }
    finally { setRegistryBusy(false); }
  }
  const locked = busy || job?.status === 'running';
  return <><header className="top"><Brand/>
      <nav>{['Akışlar','Hızlı görev','Uzmanlar'].map(t=><button key={t} aria-current={page===t?'page':undefined} className="plain" onClick={()=>go(t)}>{t}</button>)}</nav>
    </header>
    <main className={studio?'workspace':'content'}>
    <div hidden={!studio}><Builder agents={agents} locked={locked} states={Object.fromEntries((job?.children??[]).map(c=>[c.stepId??'',labels[c.state]??c.state]))}
      follow={id=>{setJob({id,status:'running',revision:0,children:[]});sessionStorage.setItem('ifa-job',id);void follow(id)}}/></div>
    <div hidden={directory} className={studio?'studioResults':'layout'}><section hidden={studio} className="panel">
      <h2><span className="number"></span>Hızlı görev</h2>
      <form onSubmit={submit}>
        <label htmlFor="text">Metin</label><textarea id="text" required maxLength={8000} rows={7} value={text} disabled={locked} onChange={e => setText(e.target.value)}/>
        <small>{text.length} / 8000</small>
        {canTranslate && <label className="check"><input type="checkbox" disabled={locked} checked={article} onChange={e => setArticle(e.target.checked)}/>Makale analizi</label>}
        {article ? <p>Dil tespiti → gerekirse ikinci kontrol → yalnızca İngilizce için çeviri → özet ve anahtar kelimeler</p> :
        <fieldset disabled={locked}><legend>Uzmanlıklar</legend>{(canTranslate ? allSkills : dockerSkills).map(skill => <label className="check" key={skill}><input type="checkbox" checked={skills.includes(skill)} onChange={e => setSkills(current => e.target.checked ? [...current, skill] : current.filter(item => item !== skill))}/>{labels[skill]}</label>)}</fieldset>}
        {!article && skills.includes('wikipedia') && <small>Madde başlığı Türkçe Wikipedia’ya gönderilir. Örnek: Nikola Tesla</small>}
        <button disabled={locked || (article ? !canTranslate : !skills.length) || !text.trim()}>{busy ? 'Gönderiliyor…' : 'Görevi başlat'}</button>
        {job && job.status !== 'running' && <button className="secondary" type="button" onClick={() => { stream.current?.abort(); pending.current = null; setJob(null); sessionStorage.removeItem('ifa-job'); setConnection('Henüz görev yok'); }}>Yeni görev hazırla</button>}
      </form>

    </section><section hidden={studio&&!job&&!error} className="panel results" aria-live="polite">
      <div className="row"><h2>Sonuçlar</h2>{job&&<small>{job.status==='running'?connection:labels[job.status]}</small>}</div>
      {error && <p role="alert" className="error">{error}</p>}
      {!job ? <div className="empty">Henüz sonuç yok.</div> : <>
        {job.status==='running' && <button type="button" className="secondary" onClick={()=>void follow(job.id)}>Yeniden bağlan</button>}
        <details><summary>Görev bilgileri</summary><code>{job.id}</code><small>{connection}</small></details>
        {job.children.map(child => <article key={child.stepId ?? child.skill} className="result"><div className="job-title"><h3>{child.skill==='dynamic'?child.selectedAgent?.name??child.stepId:child.skill==='composite'?child.selectedAgent?.name:labels[child.skill]} </h3>{child.state!=='completed'&&<span className="badge">{labels[child.state] ?? child.state}</span>}</div>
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
          {child.selectionReason && <details><summary>Uzman bilgileri</summary><small>{child.selectedAgent?.name} · {child.stepId??child.skill}</small><p>{child.selectionReason}</p></details>}
        </article>)}
      </>}
    </section></div>
    <section hidden={!directory} className="panel directory"><div className="job-title"><h2>Uzmanlar</h2><button className="secondary" disabled={registryBusy} onClick={() => void loadAgents()}>Yenile</button></div>

      {registryError && <p role="alert" className="error">{registryError}</p>}
      {warnings.map(w=><p role="alert" key={w.workflow_id+w.version+w.stepId}>Akış {w.workflow_id} · {w.version} · {w.stepId} için sabit sağlayıcı geçişte veya erişilemiyor. Yeni sürümde başka bir sağlayıcı seçin.</p>)}
      <div className="agents">{agents.map(agent => <article className="result" key={agent.id}><div><h3>{agent.name}</h3><small>{agent.profiles.join(' · ')}</small></div>
        <small>{agent.mine ? 'Benim · ' : ''}{agent.visibility === 'private' ? 'Özel' : agent.visibility === 'deprecated' ? 'Geçişte' : 'Herkese açık'}</small>
        {agent.visibility === 'deprecated' && <p>Bu agent {new Date(agent.privateAt!).toLocaleString('tr-TR')} tarihinde özel olacak. Sabit adımlar için yeni bir sürüm yayımlayın. Alternatifler: {agents.filter(other=>other.visibility==='public' && other.profiles.some(p=>agent.profiles.includes(p))).map(other=>other.name).join(', ') || 'Bulunamadı'}</p>}
        <details><summary>Agent ID</summary><code>{agent.id}</code></details>
        {agent.mine && <button disabled={registryBusy} className="secondary" onClick={()=>void changeVisibility(agent)}>{agent.visibility==='public'?'30 gün sonra özel yap':agent.visibility==='deprecated'?'Geçişi iptal et':'Herkese aç'}</button>}</article>)}{!agents.length && <p>{registryBusy ? 'Dizin yükleniyor…' : 'Henüz listelenen uzman yok. Kart adresiyle kayıt ekleyebilirsiniz.'}</p>}</div>
      <details className="register"><summary><Icon name="plus"/>Uzman ekle</summary><button type="button" disabled={registryBusy} onClick={() => void register(
        dockerSkills.map(name => `http://${name}:4000/.well-known/agent-card.json`)
      )}>Docker uzmanlarını kaydet</button>
      <form className="registration" onSubmit={event => { event.preventDefault(); void register([cardUrl]); }}><label className="check"><input type="checkbox" checked={privateAgent} onChange={e=>setPrivateAgent(e.target.checked)}/>Yeni agent yalnızca bana görünsün</label><label htmlFor="card">Agent Card adresi</label><div><input id="card" type="url" required placeholder="http://language:4000/.well-known/agent-card.json" value={cardUrl} onChange={e => setCardUrl(e.target.value)}/><button disabled={registryBusy}>Kaydet / güncelle</button></div></form>
      <small>Yerel demo için ek kart <code>http://127.0.0.1:4107/.well-known/agent-card.json</code></small>
      <small>Docker’da servis adını (language, keywords, summary, statistics, wikipedia); yerel çalışmada 127.0.0.1 ve uzmanın portunu kullanın.</small>
    </details></section>
  </main></>;
}
createRoot(document.getElementById('root')!).render(<Account><App/></Account>);
