# Registry ve manifest

Kayıt için `cardUrl` yeterli. Registry kartın origin adresinde `/ifa/capabilities.json` dosyasını doğrular. İsteğe bağlı `manifestUrl` alanı aynı adrese işaret etmelidir. Manifestsiz kayıt kabul edilmez.

Örnek: `examples/manifests/text-length.json`.

```sh
npm run validate:manifest -- examples/manifests/text-length.json text-length
```

CLI kartın gerçek skill ID’lerini argüman olarak bekler; agent sunucusu başlatmaz. Yalnız proje dizini içindeki, en fazla 128 KiB büyüklüğündeki JSON dosyalarını okur; proje dışına yönlenen sembolik bağlantıları reddeder. Registry ağdan aldığı kartla eşlemeyi kendisi yapar.

## Uygulananlar

- Draft-07 alt kümesi, root object, kapalı nesne, 8 derinlik, şema başına 100 property, enum 100, 16 capability, 1–10 örnek.
- Sonlu üst sınırlar; string ≤32768, array ≤1000. Pattern/ref/unknown keyword reddi.
- Manifest 128 KiB / kart 64 KiB, redirect kapalı, 3 saniye fetch bütçesi.
- Her örneğin input/output schema doğrulaması; JSON path’li hata.
- `major.minor.patch` sürümü; pre-release/build etiketleri v1’de desteklenmez.
- Capability ID+version başına digest; farklı sözleşmeyle aynı sürümü yeniden kaydetme 409.
- Agent-specific skillId digest dışında; açıklama, mod, örnek ve şemalar digest içinde. Bu, farklı sağlayıcıların aynı profile ait tanımı aynı yayımlamasını gerektirir. RFC 8785 canonicalization iddiası yoktur.
- Sürüm hash’i ve agent snapshot tek SQLite transaction’ında; hata rollback.

## Kalan sınırlar

Editör erişilebilir yetenekleri kimlik ve sürüme göre gruplar. Yeni bir akışta Toplama seçildiğinde [örnek agentın](../../examples/math-agent/server.mjs) manifestinden iki sayı alanı ve `sum` çıktısı oluşturulur. Personal yayın sırasında alan eşlemelerini, çalıştırırken çağrı ve sonucu doğrular.

Editör 1–16 adet metin, sayı veya boolean girdisi ve en fazla 16 üst düzey çıktı alanı destekler. Adımlar arası bağlantılar metin taşır. `workflow/` ad alanı alt akışlara ayrılmıştır. Yeni bir sunucu adresi Registry ve Personal izin listesinde bulunmalıdır. [Çağrı sözleşmesi](../architecture/text-profiles.md)

Namespace sahipliği/auth (C01), pending/suspend/revision (C01/C02), arama/sayfalama (C03), expiry (C04) ve DNS sabitleme (E03) bu teslimin kapsamında değildir. Bu yüzden yalnız operatörün izin verdiği yerel geliştirme origin’lerinde kullanılmalıdır. Kimlik doğrulama olmadan manifest adı sahiplik kanıtı değildir; generic endpoint herkese açık dağıtım için hazır değildir.

## S1.0 kabul ve tehdit kanıtları

- **K01 / K02 ([08-evaluation.md](../stage-1/08-evaluation.md)):** Sabit profil listesine dokunmadan bilinmeyen namespace’li (`acme-lab/word-counter`, `org-zero/json-pretty`) capability kaydı ve `GET /v1/agents?profile=<id>` keşfi (`tests/registry-registration.test.cjs`).
- **K05 / TH03 ([08-evaluation.md](../stage-1/08-evaluation.md), [04-security.md](../stage-1/04-security.md)):** Kartta bulunmayan beceri reddi (`422 invalid_skill_binding`), bozuk manifest/şema reddi (`422 { error, path }`) ve mevcut snapshot koruması (`tests/registry-registration.test.cjs`, `tests/agent-card.test.cjs`, `tests/manifest.test.cjs`).
- **TH02 ([04-security.md](../stage-1/04-security.md)):** İzinli origin dışı `cardUrl` ve farklı origin `manifestUrl` isteklerinin ağ çağrısı yapılmadan `422` ile reddedilmesi (`tests/registry-registration.test.cjs`, `tests/platform.test.cjs`).
- **Entegrasyon** Metin kayıt → keşif → paralel A2A → SSE akışı `tests/platform.test.cjs` ile doğrulanır.

## Kart eşlemesi

Registry’nin kullandığı alanlar için typed Card doğrulaması ve hata/uyumluluk kuralları: [B03 uygulaması](agent-card-validation.md).
