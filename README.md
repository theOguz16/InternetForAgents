# Internet for Agents

Her geliştirici kendi agent’ını çalıştırır ve hangi işleri yapabildiğini bildirir. Personal Agent, görev için uygun uzmanları bulur ve onlarla doğrudan konuşur.

## Ders demosu

Node.js 24 ile kökte `npm ci` çalıştır. Ollama açıkken ilk kurulumda `npm run benchmark:summary`, ardından `npm run demo:school` çalıştır. [Yerel arayüz](http://127.0.0.1:4002) hazır olduğunda Wikipedia araştırması şablonunu veya İndirim hesapla adımını seç. Bu komut indirim, [okunabilirlik](agents/readability/README.md) ve [kişisel veri maskeleme](agents/privacy/README.md) agentlarını da başlatır ve kaydeder.

Demo açıkken ikinci terminalde `npm run check:school` ile canlı [sunum provasını](docs/development/soa-layers.md) çalıştır. İnternet ve yerel model gerekir.

- `apps/` içindeki [Personal](apps/personal-agent/server.ts), [Registry](apps/registry/server.ts) ve [Model Gateway](apps/model-gateway/server.ts) kendi giriş noktalarına sahip. [Web](apps/web) arayüzünü Personal sunar.
- `agents/` uzmanların kodunu içerir. Yerleşik uzmanlar [ortak sunucu](agents/server.ts) üzerinden, SDK örnekleri kendi server.mjs dosyalarıyla başlar.
- `packages/` altında ortak kod, manifest denetimi ve SDK’lar bulunur. `schemas/` iletişim şemalarını, `contracts/manifests/` üretilen örnekleri içerir.


VS Code’da [SOA.code-workspace](SOA.code-workspace) dosyasını aç. Terminalden `code SOA.code-workspace` de kullanabilirsin. Bu görünümde arşiv, eski görevler ve üretilen dosyalar gizlenir. Tüm dosyaları görmek için proje klasörünü doğrudan aç.

| Nereden başlayayım? | Dosya |
| --- | --- |
| Kullanıcının akış oluşturduğu ekran | [Builder.tsx](apps/web/src/Builder.tsx) |
| İsteğin karşılandığı Node.js API | [Personal router](apps/personal-agent/router.ts) |
| Sıralı ve paralel adımlar | [Workflow executor](apps/personal-agent/application/workflow-executor.ts) |
| Sağlayıcı seçimi ve çağrı | [Orchestrator](apps/personal-agent/orchestrator.ts) · [SOAP keşfi](apps/personal-agent/integration/discovery.ts) · [A2A](apps/personal-agent/integration/a2a-client.ts) |
| Kayıt ve model servisleri | [Registry](apps/registry/application/registry.ts) · [gRPC Gateway](apps/model-gateway/grpc.ts) |
| Sunumda kullanılacak hazır akış | [Wikipedia → özet ve anahtar kelimeler](examples/workflows/wikipedia.json) |
| Kendi agentını yazma ve yayımlanmış servis çağırma | [Agent SDK](packages/agent-sdk/README.md) · [İndirim örneği](agents/discount/README.md) · [Tüketici SDK](packages/sdk/README.md) |

[Altı katmanlı SOA ve sunum rehberi](docs/development/soa-layers.md) · [Kurulum](docs/team/local-setup.md) · [Mimari ve demo](docs/development/demo-ui.md) · [Geliştirme sırası](docs/team/tasks/README.md)

Node.js 24 ile proje kökünde `npm ci` çalıştır. Ardından aşağıdaki iki moddan birini seç.

## Servis iletişimi

| Bağlantı | Protokol | Görev |
| --- | --- | --- |
| Tarayıcı → Personal | REST ve SSE | Akış başlatma ve ilerleme |
| Personal → Registry | SOAP 1.1 | Kayıt, keşif, ayrıntılar ve görünürlük |
| Personal → Uzman | A2A JSON-RPC | Görev ve çıktı akışı |
| Uzman → Model Gateway | gRPC | Model seçimi ve metin üretimi |
| Model Gateway → Ollama | HTTP | Yerel model çağrısı |

Yerel demoda [Registry WSDL](http://127.0.0.1:4001/v1/soap?wsdl) dört işlemi tanımlar. [Protobuf sözleşmesi](apps/model-gateway/gateway.proto) tek bir Generate çağrısı tanımlar. gRPC yerel makineyle sınırlıdır ve token kullanır. Önceki Registry REST yolları ve Gateway HTTP arayüzü uyumluluk için korunur. Gateway iki protokol için aynı kuyruğu kullanır.

## Yerel LLM demosu

Ollama açıkken ilk kurulumda ve modelleri değiştirdiğinde `npm run benchmark:summary` çalıştır. Bu komut kurulu dört aday arasından kullanılabilenleri üç kısa Türkçe metinle ölçer ve sonuçları `.data/summary-models.json` içine kaydeder. Model indirmez.

`npm run demo:llm` ile [arayüzü aç](http://127.0.0.1:4002). Uzmanlar otomatik kaydolur. Docker demosuyla aynı portları kullandığından ikisini ayrı çalıştır. Ctrl+C ile durdur.

Summary Agent, özet talimatını 4301 portundaki gRPC Model Gateway servisine gönderir. Gateway tek kuyruk kullanır ve Ollama model sürümünü doğrular. Arayüzde görünen süre kuyrukta beklemeyi de içerir. Çeviri ve ikinci dil kontrolü de Gateway kullanır.

Summary Agent için `agents/summary/.env` dosyasında `SUMMARY_MODEL=llama3.2:3b` ayarlayıp demoyu yeniden başlatabilirsin. Bu tercih Gateway varsayılanından önce gelir. Ölçümde başarılı olmayan modeller reddedilir. Boş bırakırsan Gateway varsayılanı kullanılır. Özet sonucunda seçim gerekçesi, test karşılaştırması ve isteğin kuyruk ve işlem süreleri görünür.

Gateway otomatik seçimde önce teknik başarı oranı en yüksek modelleri alır. Eşitlikte varsayılan `balanced` ayarı anahtar kelime kapsaması ile göreli hızın (en kısa ortalama süre / modelin ortalama süresi) ortalamasını kullanır. İlk yükleme süresi ölçüme dahildir. Kelime kapsaması anlam doğruluğunu garanti etmez.

- `MODEL_PRIORITY=fast npm run demo:llm` hız önceliği verir.
- `MODEL_PRIORITY=quality npm run demo:llm` kelime kapsamasına öncelik verir.
- `MODEL_NAME=qwen3-vl:4b-instruct npm run demo:llm` ölçümde başarılı olan bu modeli sabitler.

### Ders — Çeviri ve makale analizi

Yerel LLM demosunda **İngilizceden Türkçeye çeviri** seçeneği tek başına kullanılabilir. Normal modda seçilen her uzman kaynak metni alır. **Makale analizi** modunda kısa bir Türkçe veya İngilizce paragraf gir. Örneğin “Students built a robot. The robot measures water consumption.” Modelin 192 çıktı token sınırı yüzünden uzun çeviriler yarıda kesilip başarısız olabilir.

1. [Çeviri agent’ı](agents/translate/handler.ts) 4105 portunda çalışır. [Ortak istemci](packages/shared/model-client.ts) üzerinden Gateway’e gider. İsteğe bağlı `agents/translate/.env` dosyasında `TRANSLATE_MODEL` ile modeli seçebilirsin. Varsayılan seçim özet testine dayanır, çeviri kalitesini ölçmez.
2. [Makale akışı](apps/personal-agent/application/article.ts) önce kural tabanlı dil tespitini çağırır. Yalnızca `und` gelirse 4106 portundaki ikinci uzman Gateway’e bir kez sorar. Modeli `agents/language/.env` içindeki `LANGUAGE_MODEL` ile seçebilirsin. Sonuç yine belirsizse akış durur. İngilizce metin çevrilir, Türkçe metin doğrudan kullanılır. Ardından özet ve anahtar kelime isteklerini birlikte başlatır. Çeviri başarısızsa ikisini de atlar.
3. [Testte](tests/article.test.cjs) iki tüketicinin aynı çeviriyle başladığını incele. Tamamen bağımsız çalışmaları için her birine ayrı bir görev gönderilir.

`POST /v1/jobs` çağrısında benzersiz bir `Idempotency-Key` ve JSON gövdesi kullan. Tek çeviri için `{"skills":["translate"],"text":"Hello"}`, örnek akış için `{"workflow":"article-analysis","text":"Hello"}` gönder. Bu uç noktadaki hazır akış makale analizidir. Kaydedilen sürümler için aşağıdaki çalıştırma API’sini kullan. Docker demosu dört kural tabanlı uzmanla çalışmaya devam eder.

### Bağımlılığa göre yürütme

[Motor](apps/personal-agent/application/workflow-executor.ts) JSON tanımını doğrular ve her adım için bir Promise oluşturur. Her adım yalnızca kendi `input` alanında referans verdiği sonuçları bekler. Bir dal hata verirse ona bağlı adımlar atlanır. Diğer dal çalışmaya devam eder. Dil seçimi ve Türkçe metinde çeviriyi atlama kararı makale akışına aittir.

`npm run build:services && node --test tests/workflow.test.cjs` ile altı adımlı [örneği](tests/workflow.test.cjs) dene. Test B’yi bekletir. E’nin başlayabildiğini, D ve F’nin beklediğini doğrular.

## Docker demosu

Docker Compose açıkken proje kökünde `npm run demo` çalıştır. [Arayüzü aç](http://localhost:4002). Durdurmak için terminalde Ctrl+C kullan.

Kayıt ol. **Uzmanlar → Uzman ekle → Docker uzmanlarını kaydet** yolunu izle. **Hızlı görev** ekranında **Görevi başlat** düğmesine tıkla. Tek tek kayıt için örnek dil kartı aşağıda.

```text
http://language:4000/.well-known/agent-card.json
```

“Bugün hava çok güzel ve dışarıda yürüyüş yapmak istiyorum.” yaz. Sadece dil tespitini seç ve görevi başlat. [Diğer uzmanları kaydetme ve demo adımları](docs/development/demo-ui.md).

## Ders 1 — Bir metnin yolculuğu

1. [Web arayüzü](apps/web/src/main.tsx) metni ve seçtiğin beceriyi Personal Agent’a gönderir.
2. [Personal router](apps/personal-agent/router.ts) yeni bir iş açar. Her beceri için bir alt görev oluşturur.
3. [Orchestrator](apps/personal-agent/orchestrator.ts) uygun uzmanı [Registry](apps/registry/router.ts) üzerinden bulur. Registry uzmanların adreslerini tutar.
4. Personal Agent metni doğrudan [dil uzmanına](agents/language/handler.ts) A2A protokolüyle gönderir. [Dil algoritması](agents/language/detect.ts) metni değerlendirir.
5. Personal Agent ilerlemeyi ve sonucu arayüze iletir. SSE sayesinde tarayıcı, sayfayı yenilemeden güncellemeleri alır.

İkinci denemede [anahtar kelime uzmanını](agents/keywords/handler.ts) da kaydet ve iki beceriyi birlikte seç. Aynı işin içinde iki alt görev göreceksin. Özet uzmanı, cümleler arasında ortak sözcükleri sayarak metinden tek bir cümle seçer. Eşitlikte ilkini kullanır.

[Metin istatistikleri uzmanı](agents/statistics/handler.ts) kelimeleri, harf veya rakam içeren cümleleri ve boşluklar dahil görünen karakterleri sayar. Docker kartı `http://statistics:4000/.well-known/agent-card.json`, yerel portu 4104. Eski kurulumda uzmanları tekrar kaydet.

## İsteğe bağlı gelecek çalışmalar

Ders demosu metin servislerinin kompozisyonuna odaklanır. Daha geniş plandaki hedef, bağımsız agent’larla Python fonksiyonu üretmek, kodu incelemek, test üretmek ve testleri izole ortamda çalıştırmak. [Görev sırası](docs/team/tasks/README.md) ve [tasarım belgeleri](docs/README.md) geliştirme sırasında başvuru içindir.

Yerel geliştirme için [Node.js 24 kurulum rehberi](docs/team/local-setup.md). Eski seyahat prototipi [legacy/travel](legacy/travel) altında. `npm start` ve `npm run train` bu prototipe aittir.

## Workflow taslağı ve sürümleri

[Yerel arayüzde](http://127.0.0.1:4002) kayıt ol. Personal servisi hesap başına workflow ve görev erişimini denetler. Eski `local-demo` kayıtları yeni hesaplara devredilmez. Agent dizini ortaktır. Doğrudan Registry ve A2A portları yerel geliştirme içindir.

Tarayıcı oturumu 8 saatlik HttpOnly, SameSite=Strict cookie kullanır. Yazma isteklerinde `X-IFA-Client: web` gerekir. HTTPS kullanıldığında `COOKIE_SECURE=true` ayarla. Giriş ve kayıt `POST /v1/auth/login` ve `POST /v1/auth/register` üzerinden `name` ve `password` alır. Oturumu kapatmak için `POST /v1/auth/logout` kullan.

Profil menüsünde makale örneğini yayımla ve ID’yi al. Bir anahtar oluştur ve yalnız bir kez gösterilen değeri yerel istemcinin `IFA_API_KEY` ortam değişkenine koy. İstemci, çalıştırma ve SSE isteklerinde `Authorization: Bearer <anahtar>` kullanır. Anahtar hesabın tüm yayımlanmış sürümlerini çalıştırabilir ve yalnızca kendi görevlerini izleyebilir. Anahtarı aynı panelden iptal edebilirsin.

| İstek | İşlev |
|---|---|
| GET /v1/workflows | Taslakları listeler |
| GET /v1/workflows/:id | Güncel tanımı, revision değerini ve sürüm listesini getirir |
| PUT /v1/workflows/:id | Gövdede güncel revision ve yeni definition bekler |
| POST /v1/workflows/:id/versions | Gövdedeki revision güncelse definition.version ile kalıcı kopya oluşturur |
| GET /v1/workflows/:id/versions/1.0.0 | Kaydedilen 1.0.0 tanımını getirir |

Eski bir revision ile yazma veya aynı version ile tekrar yayımlama 409 döndürür. Geçersiz tanım 422 döndürür. Arayüzdeki hazır makale demosu paket içindeki JSON dosyasını kullanır.

### Yayımlanmış sürümü çalıştırma

`POST /v1/workflows/:id/versions/:version/execute` için `Idempotency-Key` ve `{"text":"Students planted trees."}` gönder. Sunucu yeni görev için 202 ve `jobId`, `status`, `eventsUrl` döndürür. Aynı anahtar ve aynı istek mevcut görevi döndürür. Farklı sürüm veya metinle aynı anahtarı kullanırsan 409 alırsın.

[Örnek istemci](examples/execute-workflow.mjs) tek bir SSE bağlantısıyla ilerlemeyi ve son sonucu alır. Polling kullanılmaz. Bağlantı kesilirse aynı eventsUrl son durumu gönderir. Yeni akışlarda “API sonucuna ekle” ile en az bir alan seçin. Adımlar kendi aralarında tüm tanımlı çıktıları kullanabilir. API anahtarıyla bağlanan istemci son durumda yalnızca seçilen alanları `result[adımId][alan]` altında alır. Akış sahibi editörde tüm adımları inceleyebilir.

Hiçbir adımında `exports` tanımlanmamış eski sürümler tüm adım çıktılarını `children[].output.output` içinde göndermeye devam eder. Alanları sınırlamak için seçimleri yapıp yeni bir sürüm yayımlayın ve istemciyi o sürüme geçirin.

```sh
node examples/execute-workflow.mjs "<id>" 1.0.0 "Students planted trees."
```

Komuttaki `<id>` yerine taslak oluştururken dönen kimliği yaz. Bu yerel API, `ifa-demo/` altındaki kayıtlı metin uzmanlarının 1.0.0 sözleşmelerini ve tek metin girdisini destekler. Yayımlanan makale JSON’u doğrudan çeviriyle başlar. Hazır demodaki dil kontrolü bu JSON’a dahil değildir.

## Agent sahipliği ve sağlayıcı seçimi

Personal, dinamik seçimde her agent ve profil için art arda üç kesin başarısızlık sayınca o sağlayıcıyı 60 saniye atlar. Başarı sayacı sıfırlar. Belirsiz sonuçlar sayacı artırmaz. Süre dolunca yalnız bir gerçek görevle yeniden dener. Bu deneme başarıyla bitmezse 60 saniye daha bekler. Arka planda sorgu yapılmaz. Sabit seçimler bu kuralın dışındadır. Sayaçlar aynı Personal sürecindeki kullanıcılar arasında ortaktır ve yeniden başlatmada sıfırlanır.

Dinamik seçimde bağlantı kurulamazsa veya agent A2A üzerinden başarısızlık ya da ret bildirirse Personal aynı profildeki farklı bir sunucuyu bir kez dener. İki deneme aynı süre bütçesini paylaşır. Sabit sağlayıcıda, iptalde veya ilk görevin sonucu belirsizse başka agenta geçilmez. Geçiş gerekçesi görev ekranındaki uzman bilgilerinde görünür.

Yerel demoda uzman dizininden `http://127.0.0.1:4107/.well-known/agent-card.json` adresini kaydet. Ek anahtar kelime uzmanını ilk kaydeden hesap yönetir. Bu, yerel demo için bir sahiplik varsayımıdır. Önceden kayıtlı ve otomatik eklenen sistem uzmanları ortak kalır.

- Yeni kayıt özel başlatılabilir. Açık bir kaydı özel yapınca 30 günlük geçiş başlar. Sahibi bu kararı geri alabilir.
- Akışlar → Şablonlar → Makale analizi içinde her adımın sağlayıcısını “Dinamik seçim” olarak bırakabilirsin. Uygun aktif adaylar önce gelir. Seçim anındaki profil uyumu, sonuç kalitesi veya çevrimiçi olma garantisi vermez.
- Adımda `agentId` varsa yalnız o agent seçilir. Geçişteki agent’a diğer hesaplar yeni sürüm sabitleyemez. Önceden yayımlanmış sürümlerin erişimi süre sonunda kesilir. Sahip kendi özel sürümlerinde erişimi korur.
- Dizin açıldığında veya yenilendiğinde etkilenen sabit sürümler gösterilir. Harici bildirim ve herkese açık workflow paylaşımı yoktur.
- `npm run demo:llm` ve `npm run demo` Registry ile Personal arasında ortak bir gizli değer üretir. Bunları elle başlatırken aynı rastgele `REGISTRY_TOKEN` değerini ver. Doğrudan harici agent erişimi için sağlayıcının kendi erişim kontrolü gerekir.

## Görsel akış editörü

Girişte makale örneği açılır. Uzmanı sol menüden sürükle veya tıkla. Metin üreten bir kartın sağ noktasına, ardından hedef karta tıkla. Alternatif olarak hedefi seçip **Metin kaynağı** listesini kullan. Yeni adımlar varsayılan olarak giriş metnini alır. Kaynak kartını kaldırırsan bağlı adımlar tekrar giriş metnine bağlanır.

**Kaydet → Yayımla → Çalıştır** ile sonuçları SSE üzerinden izle. Yayımlanmış akışı değiştirirken sürümü artır. **Akışlarım** son taslağı açar. Bağlantılar SQLite'ta, kart konumları yalnız bu tarayıcıda saklanır. Metin editörü tek metin girdili adımlar ve en fazla 16 kart destekler.

### Akışı başka bir akışta kullanma

Makale analizi örneğini kaydedip yayımlayın. **Yeni** ile boş bir akış açın. Sol panelde **Akışlarım** altından yayımladığınız sürümü ekleyin. Özet çıkışını İstatistik adımına bağlayıp yalnızca kelime sayısını API sonucuna ekleyebilirsiniz.

Personal, `workflow/<id>` referansını aynı hesaptaki sabit sürüme çözer. Genel Registry kaydı oluşturmaz. Alt akışın açık alanları adım adı olmadan aktarılır. Bu yüzden editör yalnızca 1–16 benzersiz alan açan uyumlu sürümleri listeler. Metin bağlantısı ilk `/summary` veya `/text` alanını kullanır. Adım türü varsayılan olarak zorunludur. Zorunlu adım başarısız olursa akış başarısız olur. İsteğe bağlı adım başarısız olursa çıktısı atlanır. Tüm adımlar isteğe bağlıysa başarı için en az biri tamamlanmalıdır. Zorunlu bir adım isteğe bağlı bir çıktıya bağlanamaz.

Yayımda ve çalıştırma öncesinde aynı çağrı zincirinde bir akış kimliği ikinci kez görülürse işlem reddedilir. Kardeş dallar aynı sürümü kullanabilir. İç içe en fazla 8 akış seviyesi ve toplam 64 adım desteklenir.

## Wikipedia araştırması

Yerel demoda **Akışlarım → Şablonlar → Wikipedia araştırması** seçeneğini aç. Örneğin “Nikola Tesla” yaz, kaydet, yayımla ve çalıştır. [Örnek akış](examples/workflows/wikipedia.json) Türkçe Vikipedi girişini paralel olarak özetleme ve anahtar kelime uzmanlarına gönderir. API sonucunda madde başlığı, kaynak bağlantısı, özet ve anahtar kelimeler bulunur.

[Wikipedia agentı](agents/wikipedia/handler.ts) 4108 portunda çalışır. MediaWiki Action API üzerinden tek bir Türkçe madde başlığı sorgular. Girdi Wikipedia’ya gönderildiği için özel metin kullanma. İnternet erişimi gerekir. Başlık en fazla 200 karakter, alıntı en fazla 3000 karakterdir. Anlam ayrımı sayfaları için daha açık bir başlık gir. İçeriği paylaşırken Vikipedi katkıda bulunanlarına atıf yap, kaynak ve [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) bağlantılarını koru ve yapılan değişiklikleri belirt.

## Kompozisyonu API olarak kullanma

Yayımlanan sürümün **Servis API’si** bölümünde bir ad belirle. Örneğin `POST /v1/services/research` doğrudan sonuç döndürebilir. Uzun işlemlerde [Node.js ve TypeScript SDK’sı](packages/sdk/README.md) aynı görevi SSE ile takip eder. Editörde Python ve cURL örnekleri de bulunur.

## Bağımsız hava durumu agentı

1. [Tahmin kodu](agents/weather/forecast.mjs) şehir adını koordinata çevirir, ardından Open-Meteo günlük tahminini alır. Varsayılanlar TR, bir gün ve rüzgâr kapalıdır. Aynı ülke içinde aynı ada sahip birden fazla yer varsa ilk tam eşleşme seçilir.
2. [A2A sunucusu](agents/weather/server.mjs) ayrı süreçte çalışır. Yerel `npm run demo:llm` başlatıcısı bunu 4109 portunda açıp SOAP ile kaydeder. Agent tek başına da proje kökünden `node agents/weather/server.mjs` ile çalışır. Aynı anda ikinci kez başlatmayın.
3. Editörde **Akışlarım → Hava durumu** seçin. Şablonu kaydedip yayımlayın ve **Servis API’si** bölümünden `weather` adını tanımlayın.
4. Sunucuda `IFA_API_KEY` tanımlıyken [örnek istemciyi](agents/weather/client.mjs) çalıştırın.

```sh
node agents/weather/client.mjs Ankara TR 3
```

Kaynak [Open-Meteo](https://open-meteo.com/). Tarihler seçilen şehrin yerel günleridir. Tahminler her yeni çağrıda çekilir. Bu örnek yerel LLM demosunda çalışır. Docker profili hava durumu sunucusunu başlatmaz.
