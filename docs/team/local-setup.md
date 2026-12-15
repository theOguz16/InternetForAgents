# Junior geliştirici başlangıç rehberi

## Gereksinimler

Git, Node.js 24, npm ve Docker Desktop/Engine + Compose. Python yalnız runner geliştiricisi için ilgili sabit image içinde kullanılacak. Yerel model ilk kurulum için zorunlu değil.

```sh
git clone https://github.com/theOguz16/InternetForAgents.git
cd InternetForAgents
git switch codex/soa-demo
npm ci
npm run build
npm run test:services
```

## Demo seçimi

- Docker için `npm run demo` çalıştır.
- Yerel Ollama için `npm run benchmark:summary` ardından `npm run demo:llm` çalıştır.

İki mod da [Personal arayüzünü](http://127.0.0.1:4002) açar. Tek seferde birini çalıştır. Ctrl+C ile durdur. [Demo adımlarını izle](../development/demo-ui.md).

Arayüz geliştirirken `npm run dev:web` ile 3000 portundaki Vite sunucusunu aç. API isteklerini 4002’ye iletir. Personal ve Registry’yi elle başlatıyorsan ikisine de aynı rastgele `REGISTRY_TOKEN` değerini ver. Demo komutları bunu otomatik yapar.

## İlk okuma

S1.0 `docs/stage-1/README.md`; sonra issue’nun özel kaynakları. Mevcut kod sınırları `docs/development/` altında. Genel manifest kontrolü:

```sh
npm run validate:manifest -- examples/manifests/text-length.json text-length
```

Bu komut agent üretmez. Bağımsız geliştirme için [agent şablonuna](../../examples/agent-template/) bak.

## Sorun kaydı

Issue’ya Node/Docker sürümü, çalıştırılan komut, beklenen/gerçek sonuç ve maskelenmiş hata ekle. Secret/token veya gerçek kullanıcı kodu paylaşma. Model RAM sorunu varsa önce fixture moduyla transport’u doğrula; her agent’a ayrı model yükleme.
