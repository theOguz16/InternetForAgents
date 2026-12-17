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

## Sunumda bir isteği takip et

`npm run demo:llm` ile [yerel demoyu](http://127.0.0.1:4002) aç. İlk kurulum için [README](../../README.md) içindeki model ölçümü adımını tamamla.

1. Makale analizi akışını kaydet, yayımla ve İngilizce bir metinle çalıştır. Tarayıcının ağ sekmesinde çalıştırma isteğini ve SSE bağlantısını göster.
2. [WSDL](http://127.0.0.1:4001/v1/soap?wsdl) içinde `DiscoverAgents` işlemini bul. Personal bu işlemle özetleme sağlayıcısını arar. Registry kendi SQLite kaydını okur. Metin seçilen uzmana A2A ile gider.
3. Özetleme uzmanı `Generate` çağrısıyla Model Gateway'e ulaşır. Gateway kuyruğu ve modeli yönetir, Ollama HTTP API’sini çağırır. Model adını ve süreleri sonuçta göster.
4. İstatistik adımını tek başına çalıştır. Bu uzman yerel algoritma kullandığı için Model Gateway'e gitmez.

Sunucular arasındaki trafiği göstermek için `npm run test:services` çıktısındaki SOAP ve gRPC testlerini aç. Tarayıcı yalnızca kendi isteklerini gösterir.

## Kod üzerinde sorumluluk ayrımı

[REST](../../apps/registry/integration/rest.ts) ve [SOAP](../../apps/registry/integration/soap.ts) aynı `registry.discover` fonksiyonuna gider. Bir agentın kimlere görüneceği uygulama kodunda belirlenir. [Depolama arayüzü](../../apps/registry/application/storage.ts) kayıtları hangi işlemlerle okuyabileceğimizi tanımlar. SQLite sorgularını somut depolama sınıfı yürütür.
