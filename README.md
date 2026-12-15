# Internet for Agents

Her geliştirici kendi agent’ını çalıştırır ve hangi işleri yapabildiğini bildirir. Personal Agent, görev için uygun uzmanları bulur ve onlarla doğrudan konuşur.

## Yerel LLM demosu

Ollama açıkken ilk kurulumda ve modelleri değiştirdiğinde `npm run benchmark:summary` çalıştır. Bu komut kurulu dört aday arasından kullanılabilenleri üç kısa Türkçe metinle ölçer ve sonuçları `.data/summary-models.json` içine kaydeder. Model indirmez.

`npm run demo:llm` ile [arayüzü aç](http://127.0.0.1:4002). Uzmanlar otomatik kaydolur. Docker demosuyla aynı portları kullandığından ikisini ayrı çalıştır. Ctrl+C ile durdur.

Summary Agent, özet talimatını 4300 portundaki Model Gateway servisine gönderir. Gateway tek kuyruk kullanır ve Ollama model sürümünü doğrular. Arayüzde görünen süre kuyrukta beklemeyi de içerir. Diğer üç uzman kural tabanlıdır.

Summary Agent için `services/summary/.env` dosyasında `SUMMARY_MODEL=llama3.2:3b` ayarlayıp demoyu yeniden başlatabilirsin. Bu tercih Gateway varsayılanından önce gelir. Ölçümde başarılı olmayan modeller reddedilir. Boş bırakırsan Gateway varsayılanı kullanılır. Özet sonucunda seçim gerekçesi, test karşılaştırması ve isteğin kuyruk ve işlem süreleri görünür.

Gateway otomatik seçimde önce teknik başarı oranı en yüksek modelleri alır. Eşitlikte varsayılan `balanced` ayarı anahtar kelime kapsaması ile göreli hızın (en kısa ortalama süre / modelin ortalama süresi) ortalamasını kullanır. İlk yükleme süresi ölçüme dahildir. Kelime kapsaması anlam doğruluğunu garanti etmez.

- `MODEL_PRIORITY=fast npm run demo:llm` hız önceliği verir.
- `MODEL_PRIORITY=quality npm run demo:llm` kelime kapsamasına öncelik verir.
- `MODEL_NAME=qwen3-vl:4b-instruct npm run demo:llm` ölçümde başarılı olan bu modeli sabitler.

## İlk çalıştırma

Docker Compose açıkken proje kökünde `npm run demo` çalıştır. [Arayüzü aç](http://localhost:4002). Durdurmak için terminalde Ctrl+C kullan.

İlk açılışta **Docker uzmanlarını kaydet** düğmesine bas. Hazır metinle **Görevi başlat** düğmesine tıkla. Tek tek kayıt için örnek dil kartı aşağıda.

```text
http://language:4000/.well-known/agent-card.json
```

“Bugün hava çok güzel ve dışarıda yürüyüş yapmak istiyorum.” yaz. Sadece dil tespitini seç ve görevi başlat. [Diğer uzmanları kaydetme ve demo adımları](docs/development/demo-ui.md).

## Ders 1 — Bir metnin yolculuğu

1. [Web arayüzü](web/src/main.tsx) metni ve seçtiğin beceriyi Personal Agent’a gönderir.
2. [Personal router](services/personal/router.ts) yeni bir iş açar. Her beceri için bir alt görev oluşturur.
3. [Orchestrator](services/personal/orchestrator.ts) uygun uzmanı [Registry](services/registry/router.ts) üzerinden bulur. Registry uzmanların adreslerini tutar.
4. Personal Agent metni doğrudan [dil uzmanına](services/language/handler.ts) A2A protokolüyle gönderir. [Dil algoritması](services/language/detect.ts) metni değerlendirir.
5. Personal Agent ilerlemeyi ve sonucu arayüze iletir. SSE sayesinde tarayıcı, sayfayı yenilemeden güncellemeleri alır.

İkinci denemede [anahtar kelime uzmanını](services/keywords/handler.ts) da kaydet ve iki beceriyi birlikte seç. Aynı işin içinde iki alt görev göreceksin. Özet uzmanı, cümleler arasında ortak sözcükleri sayarak metinden tek bir cümle seçer. Eşitlikte ilkini kullanır.

[Metin istatistikleri uzmanı](services/statistics/handler.ts) kelimeleri, harf veya rakam içeren cümleleri ve boşluklar dahil görünen karakterleri sayar. Docker kartı `http://statistics:4000/.well-known/agent-card.json`, yerel portu 4104. Eski kurulumda uzmanları tekrar kaydet.

## İsteğe bağlı gelecek çalışmalar

Ders projesi bu altı servis ve metin analiziyle sınırlı. Daha geniş plandaki hedef, bağımsız agent’larla Python fonksiyonu üretmek, kodu incelemek, test üretmek ve testleri izole ortamda çalıştırmak. [Görev sırası](docs/team/tasks/README.md) ve [tasarım belgeleri](docs/README.md) geliştirme sırasında başvuru içindir.

Yerel geliştirme için [Node.js 24 kurulum rehberi](docs/team/local-setup.md). Eski seyahat prototipi [legacy/travel](legacy/travel) altında. `npm start` ve `npm run train` bu prototipe aittir.
