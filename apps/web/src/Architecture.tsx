import {Icon} from './Icon';
import './architecture.css';

const layers = [
  {
    name:'Tüketici', original:'Consumer',
    parts:['React arayüzü','Servis SDK’sı','API istemcileri'],
    detail:'Kullanıcı tarayıcıdan bir akış başlatır. Bir uygulama da aynı yayımlanmış servisi SDK veya HTTP üzerinden çağırabilir.',
    files:['apps/web/src/Builder.tsx','packages/sdk/index.js']
  },
  {
    name:'İş süreci', original:'Business Process',
    parts:['Personal Agent','Sağlayıcı seçimi','Akış yürütücüsü'],
    detail:'Personal Agent her adım için uygun sağlayıcıyı seçer. Akış yürütücüsü girdi bağımlılıklarını izler ve hazır olan bağımsız adımları paralel başlatır.',
    files:['apps/personal-agent/orchestrator.ts','apps/personal-agent/application/workflow-executor.ts']
  },
  {
    name:'Servis', original:'Service',
    parts:['Registry · WSDL','Agent profilleri','Gateway · Proto'],
    detail:'Servis sözleşmeleri hangi işlemlerin sunulduğunu ve hangi verilerin alınıp döndürüldüğünü tanımlar. Registry için DiscoverAgents, Model Gateway için Generate buna örnektir.',
    files:['apps/registry/contracts/wsdl.ts','packages/shared/contracts.ts','apps/model-gateway/gateway.proto']
  },
  {
    name:'Entegrasyon', original:'Integration',
    parts:['REST · SSE','SOAP','A2A','gRPC'],
    detail:'Node.js API isteği REST ile alır ve ilerlemeyi SSE ile iletir. Personal Agent, Registry’ye SOAP ile erişir ve uzmanlara A2A ile görev gönderir. Model kullanan uzmanlar Gateway’e gRPC ile bağlanır. Bu bağlantılar birden fazla katmana hizmet eder.',
    files:['apps/personal-agent/router.ts','apps/personal-agent/integration/discovery.ts','apps/personal-agent/integration/a2a-client.ts','apps/model-gateway/grpc.ts']
  },
  {
    name:'Servis bileşenleri', original:'Service Component',
    parts:['Erişim kuralları','Uzman algoritmaları','Model seçimi'],
    detail:'Registry görünürlük kurallarını uygular. Anahtar kelime uzmanı sözcük sıklıklarını hesaplar. Özet uzmanı model talimatını hazırlar, Model Gateway uygun modeli seçer.',
    files:['apps/registry/application/registry.ts','agents/keywords/handler.ts','agents/summary/local.ts','apps/model-gateway/application/gateway.ts']
  },
  {
    name:'Operasyonel sistemler', original:'Operational Systems',
    parts:['SQLite','Ollama','MediaWiki API','Open-Meteo'],
    detail:'SQLite görevleri ve kayıtları saklar. Ollama yerel modeli çalıştırır. Wikipedia uzmanı MediaWiki API’den madde girişini, hava durumu uzmanı Open-Meteo’dan tahminleri alır.',
    files:['apps/personal-agent/store.ts','apps/model-gateway/ollama.ts','agents/wikipedia/handler.ts','agents/weather/server.mjs']
  }
];

export function Architecture(){
  return <section className="soa">
    <header className="row">
      <h1>Altı katmanlı SOA mimarisi</h1>
      <button onClick={()=>window.print()}>Yazdır / PDF</button>
    </header>
    <p>Katmanlar sistemin sorumluluklarını gösterir. Açıklama ve kaynak dosyaları için bir katman seç.</p>
    <div className="soa-grid">
      <div className="layer-stack">
        {layers.map(({name,original,parts,detail,files},i)=>
          <details key={original}>
            <summary>
              <span className="layer-index">{6-i}</span>
              <span className="layer-name">{name}<small>{original} Layer</small></span>
              <span className="layer-parts">{parts.map(part=><span key={part}>{part}</span>)}</span>
              <Icon name="down"/>
            </summary>
            <div className="layer-notes"><p>{detail}</p>
              {files.map(file=><code key={file}>{file}</code>)}
            </div>
          </details>)}
      </div>
      <figure>
        <figcaption>Wikipedia araştırması</figcaption>
        <small>Örnek çağrı akışı</small>
        <div className="soa-flow">
          <strong>React arayüzü</strong>
          <span>↓ REST · POST</span>
          <strong>Personal Agent</strong>
          <div className="discovery">↔ SOAP · Registry<small>Her adımda uzman keşfi</small></div>
          <span>↓ A2A</span>
          <strong>Wikipedia uzmanı<small>HTTPS → MediaWiki API</small></strong>
          <span>↓ Madde girişi</span>
          <div className="parallel">
            <strong>Özet<small>A2A</small></strong>
            <strong>Anahtar kelimeler<small>A2A</small></strong>
            <span>↓ gRPC</span><span>↓ Yerel işlem</span>
            <strong>Model Gateway<small>Ollama</small></strong>
            <strong>Sözcük sıklığı<small>Algoritma</small></strong>
          </div>
          <span>↓ Sonuçlar</span>
          <strong>Personal Agent → SSE → Arayüz</strong>
        </div>
        <p>Personal Agent aynı metni iki uzmana paralel gönderir. Yalnızca özet adımı modeli çağırır.</p>
      </figure>
    </div>
  </section>
}
