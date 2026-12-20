# Internet for Agents • Altı katmanlı SOA

Bu sunumda katmanları sorumluluklarına göre ayırıyoruz. Her servis kendi kodunu barındırır. Entegrasyon farklı katmanlar arasındaki iletişimi sağlar.

| Katman | Özetleme görevindeki sorumluluk | Kod |
| --- | --- | --- |
| 6 · Consumer | Kullanıcı metni girer, sonuçları görür. | [React istemcisi](../../apps/web/src/main.tsx) |
| 5 · Business Process | Personal adımları sıralar, sağlayıcıyı seçer ve bağımsız dalları birlikte başlatır. | [Akış yürütücüsü](../../apps/personal-agent/application/workflow-executor.ts), [Orchestrator](../../apps/personal-agent/orchestrator.ts) |
| 4 · Service | Servislerin sunduğu işlemler ve girdi/çıktı sözleşmeleri burada tanımlanır. | [Registry WSDL](../../apps/registry/contracts/wsdl.ts), [Uzman profilleri](../../packages/shared/contracts.ts), [ModelGateway.Generate](../../apps/model-gateway/gateway.proto) |
| 3 · Integration | SOAP ile keşif, A2A ile görev, gRPC ile model çağrısı yapılır. Personal sonuçları SSE ile iletir. | [SOAP](../../apps/registry/integration/soap.ts), [A2A](../../apps/personal-agent/integration/a2a-client.ts), [gRPC](../../apps/model-gateway/grpc.ts), [REST ve SSE](../../apps/personal-agent/router.ts) |
| 2 · Service Component | Registry erişimi denetler, uzman özetleme talimatını oluşturur, Gateway modeli seçer. | [Registry kuralları](../../apps/registry/application/registry.ts), [Özetleme](../../agents/summary/local.ts), [Gateway](../../apps/model-gateway/application/gateway.ts) |
| 1 · Operational Systems | SQLite kayıtları saklar. Ollama modeli çalıştırır. | [SQLite bağlantısı](../../apps/registry/infrastructure/store.ts), [Ollama bağlantısı](../../apps/model-gateway/ollama.ts) |

## 28 Aralık ders demosu

Önce [kurulumu](../../README.md) tamamla. Ollama açıkken `npm run demo:school` çalıştır. İkinci terminalde `npm run check:school` çalıştır. Prova, çalışan Registry ve agentları kullanır. Personal API için geçici bir bellek içi hesap oluşturur. Hesabına akış eklemez.

1. **Node.js API ve altı katman** — [Arayüzde](http://127.0.0.1:4002) Akışlarım → Şablonlar → Wikipedia araştırması seç. Başlığı kaydet, yayımla ve girdi olarak `Nikola Tesla` ile çalıştır. Tarayıcının ağ sekmesinde Node.js API’ye giden POST isteğini ve SSE bağlantısını göster. Yukarıdaki tabloda isteğin geçtiği sorumlulukları anlat.
2. **SOAP** — [WSDL](http://127.0.0.1:4001/v1/soap?wsdl) içinde DiscoverAgents işlemini göster. [Personal](../../apps/personal-agent/integration/discovery.ts) bu işlemle her adım için uygun sağlayıcıları bulur. A2A seçilen agenta görevi taşır.
3. **Hazır API** — [Wikipedia agentı](../../agents/wikipedia/handler.ts) Türkçe MediaWiki API’sinden madde girişini alır. Sonuçtaki kaynak bağlantısını aç. Aynı metnin özet ve anahtar kelime adımlarına paralel dağıtıldığını göster.
4. **gRPC** — [Özetleme agentı](../../agents/summary/local.ts) ortak [model istemcisi](../../packages/shared/model-client.ts) üzerinden [Generate](../../apps/model-gateway/gateway.proto) çağrısını yapar. Prova tablosunda model adını göster. Anahtar kelime adımında yerel algoritma çalışır.

Tarayıcı servisler arasındaki trafiği göstermez. WSDL ve proto sözleşmeyi tanımlar. Gerçek protokol çağrılarının ayrı testlerini `node --test tests/protocols.test.cjs` ile göster.

## Bağlantı kesilirse

İnternet kesilirse Makale analizi şablonuna hazır bir İngilizce paragraf ver. Bu yolda yerel Ollama çalışmalı. Model de erişilemiyorsa İndirim hesapla adımında 25000 kuruş ve yüzde 20 ile 20000 kuruş sonucunu göster. Bu son senaryo gRPC veya harici API çağırmaz. Canlı gösterilemeyen isterler için önceden kaydedilmiş prova çıktısını ve ilgili kodu kullan.

## Kod üzerinde sorumluluk ayrımı

[REST](../../apps/registry/integration/rest.ts) ve [SOAP](../../apps/registry/integration/soap.ts) aynı `registry.discover` fonksiyonuna gider. Bir agentın kimlere görüneceği uygulama kodunda belirlenir. [Depolama arayüzü](../../apps/registry/application/storage.ts) kayıtları hangi işlemlerle okuyabileceğimizi tanımlar. SQLite sorgularını somut depolama sınıfı yürütür.
