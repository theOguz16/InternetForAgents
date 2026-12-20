import {useState, type ComponentProps} from 'react';
import {Icon} from './Icon';
import './directory.css';

export interface Agent {
  mine?: boolean;
  visibility?: string;
  privateAt?: number;
  id: string;
  name: string;
  profiles: string[];
}

interface Props {
  hidden: boolean;
  agents: Agent[];
  busy: boolean;
  error: string;
  warnings: {workflow_id:string;version:string;stepId:string}[];
  refresh: () => Promise<void>;
  register: (urls:string[], restricted:boolean) => Promise<boolean>;
  changeVisibility: (agent:Agent) => Promise<void>;
  dockerSkills: readonly string[];
  labels: Record<string,string>;
}

const icons: Record<string,ComponentProps<typeof Icon>['name']> = {
  language:'language', languageModel:'language', keywords:'keywords', summary:'summary',
  translate:'translate', statistics:'statistics', wikipedia:'wikipedia', weather:'weather'
};
function skill(profile:string) {
  if (!profile.startsWith('ifa-demo/')) return '';
  const key = profile.slice(9).replace('language-model','languageModel');
  return Object.hasOwn(icons,key) ? key : '';
}
const access = {public:'Herkese açık', private:'Özel', deprecated:'Geçişte'};
const normalize = (s:string) => s.toLowerCase().replaceAll('ı','i').replaceAll('\u0307','');

export function Directory({hidden, agents, busy, error, warnings, refresh, register, changeVisibility, dockerSkills, labels}:Props) {
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('all');
  const [adding,setAdding] = useState(false);
  const [restricted,setRestricted] = useState(false);
  const [url,setUrl] = useState('');
  const [notice,setNotice] = useState('');
  const title = (profile:string) => labels[skill(profile)] ?? profile;
  const matches = agents.filter(a => {
    if (filter==='mine' ? !a.mine : filter!=='all' && (a.visibility??'public')!==filter) return false;
    return [a.name,a.id,...a.profiles,...a.profiles.map(title)].some(v=>normalize(v).includes(normalize(query.trim())));
  });
  function reset() { setQuery(''); setFilter('all'); }
  async function save(urls:string[]) {
    setNotice('');
    if (await register(urls,urls.length===1 && restricted)) {
      setUrl(''); setAdding(false); reset();
      setNotice('Kayıt tamamlandı.');
    }
  }
  return <section hidden={hidden} className="directory">
    <div className="row quick-heading">
      <h1>Uzmanlar</h1>
      <button className="primary" aria-expanded={adding} aria-controls="new-agent" disabled={busy}
        onClick={()=>{setNotice('');setAdding(!adding)}}>
        <Icon name={adding?'close':'plus'}/>{adding?'Kapat':'Uzman ekle'}
      </button>
    </div>
    <form id="new-agent" hidden={!adding} onSubmit={e=>{e.preventDefault();void save([url.trim()])}}>
      <label htmlFor="card">Agent Card adresi</label>
      <div className="card-entry">
        <input id="card" type="url" required disabled={busy} placeholder="https://…/.well-known/agent-card.json" value={url} onChange={e=>setUrl(e.target.value)}/>
        <button className="primary" disabled={busy || !url.trim()}>Kaydet / güncelle</button>
      </div>
      <label className="check"><input type="checkbox" disabled={busy} checked={restricted} onChange={e=>setRestricted(e.target.checked)}/>Yalnızca bana görünsün</label>
      <details><summary>Yerel kurulum ve Docker</summary>
        <p>Yerel kart örneği <code>http://127.0.0.1:4107/.well-known/agent-card.json</code></p>
        <p>Docker’da adres için servis adını kullan. Toplu kayıt {dockerSkills.join(', ')} servislerini herkese açık olarak ekler.</p>
        <button type="button" disabled={busy} onClick={()=>void save(dockerSkills.map(name=>'http://'+name+':4000/.well-known/agent-card.json'))}>Docker uzmanlarını kaydet</button>
      </details>
    </form>
    {error ? <p role="alert" className="error">{error}</p> : notice && <p role="status">{notice}</p>}
    {warnings.map(w=><p role="alert" key={w.workflow_id+w.version+w.stepId}>Akış {w.workflow_id} · {w.version} · {w.stepId} için sabit sağlayıcı geçişte veya erişilemiyor. Yeni sürümde başka bir sağlayıcı seçin.</p>)}
    <div className="roster">
      <div className="directory-tools">
        <label><Icon name="search"/><input type="search" aria-label="Uzman ara" placeholder="Ad, uzmanlık veya ID ara" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <select aria-label="Uzmanları filtrele" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">Tüm uzmanlar</option><option value="mine">Benimkiler</option>
          {Object.entries(access).map(([v,t])=><option key={v} value={v}>{t}</option>)}
        </select>
        <button aria-label="Yenile" title="Yenile" disabled={busy} onClick={()=>{setNotice('');void refresh()}}><Icon name="refresh"/></button>
      </div>
      <div className="agent-grid columns"><span aria-live="polite">{busy?'Yükleniyor…':matches.length+' uzman'}</span><span>Uzmanlık</span><span>Erişim</span></div>
      {matches.map(a=>{
        const status = a.visibility==='private'||a.visibility==='deprecated'?a.visibility:'public';
        const alternatives = status==='deprecated' ? agents.filter(other=>other.visibility==='public' && other.profiles.some(p=>a.profiles.includes(p))) : [];
        return <article className="agent-entry" key={a.id}>
          <details>
            <summary className="agent-grid">
              <span className="agent-name"><span><Icon name={icons[skill(a.profiles[0]??'')]??'dynamic'}/></span>
                <span>{a.name}{a.mine && <small>Benim</small>}</span>
              </span>
              <span className="expertise">{a.profiles.map(title).join(' · ')}</span>
              <span className={'scope '+status}>{access[status]}</span><Icon name="down"/>
            </summary>
            <div className="agent-info">
              <div>Agent ID <code>{a.id}</code></div>
              <div>Profil <code>{a.profiles.join(' · ')}</code></div>
              {a.mine && <button disabled={busy} onClick={()=>{setNotice('');void changeVisibility(a)}}>{status==='public'?'30 gün sonra özel yap':status==='deprecated'?'Geçişi iptal et':'Herkese aç'}</button>}
            </div>
          </details>
          {status==='deprecated' && <p>Bu uzman {a.privateAt && new Date(a.privateAt).toLocaleString('tr-TR')} tarihinde özel olacak. Sabit adımlar için yeni bir sürüm yayımlayın. {alternatives.length?'Alternatifler · '+alternatives.map(o=>o.name).join(', '):'Alternatif bulunamadı.'}</p>}
        </article>
      })}
      {!busy && !matches.length && <div className="no-agents">{agents.length ? <>Eşleşen uzman yok. <button className="plain" onClick={reset}>Filtreleri temizle</button></> : error?'Liste yüklenemedi.':'Henüz kayıtlı uzman yok.'}</div>}
    </div>
  </section>
}
