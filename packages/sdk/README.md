# @ifa/sdk

Node.js 22+ sunucu uygulamaları için bağımlılıksız ESM istemcisi. TypeScript tipleri pakete dahildir. Paket yereldir. Başka bir projede bu klasörün gerçek yoluyla kurun.

```sh
npm install "/projenin/tam/yolu/packages/sdk"
```

## İlk servis

1. Yerel demoda **Akışlarım → Wikipedia araştırması** şablonunu açın. Kaydedin ve yayımlayın.
2. **Servis API’si → API anahtarı al** ile hesap bölümünü açıp anahtar oluşturun. Anahtarı uygulama sunucusunun `IFA_API_KEY` ortam değişkeninde saklayın. Anahtar hesabın yayımlanmış akışlarına erişir. Tarayıcı koduna veya Git'e eklemeyin.
3. Servis adını `research` yapıp **API oluştur** düğmesine basın. Ad hesabınız içinde benzersizdir ve o sürüme sabitlenir. Yeni sürümü ayrı bir adla açın.
4. Aşağıdaki örneği `app.mjs` olarak kaydedip `node app.mjs` çalıştırın. Örnek başlık Türkçe Wikipedia'ya iletilir.

```js
import { IfaClient } from '@ifa/sdk';

const ifa = new IfaClient();
const text = process.argv[2] ?? 'Nikola Tesla';
const result = await ifa.run('research', text);
console.log(result.summary.summary, result.keywords.keywords, result.wikipedia.source);
```

Başka bir girdi için `node app.mjs "Marie Curie"` çalıştırın. Web uygulamanızda formdan alınan metni kendi sunucunuza gönderin. Sunucuda kullanıcının erişimini doğrulayıp sabit servis adını ve metni `ifa.run` ile çağırın. Her yeni çağrı akışı yeniden çalıştırır. Aynı idempotency anahtarıyla yapılan tekrarlar önceki göreve bağlanır.

Platformun adresini uygulama sunucusundaki `IFA_BASE_URL` ile ayarlayın. İstemci varsayılan olarak `http://127.0.0.1:4002` adresine bağlanır. Uzak sunucuda `new IfaClient({ baseUrl: 'https://api.example.org', apiKey })` kullanın.

## Durum akışı

```js
for await (const job of ifa.stream('research', 'Nikola Tesla')) {
  console.log(job.id, job.status, job.result);
}
```

Bu örnek yeni bir görev açar. Aynı görevi izlemek için `ifa.events(jobId)` kullanın. SSE son durumu gönderir. Durum olayları modelin kelime akışından bağımsızdır.

`run` ve `stream` üçüncü parametre olarak `{ idempotencyKey, signal }` kabul eder. Her yeni işlem için farklı bir anahtar üretin. Bağlantı kesilirse aynı metin, servis ve anahtarla tekrar çağırın. Varsayılan anahtar her çağrıda yenidir. Sunucu tamamlanan işleri oluşturulmalarından itibaren 24 saatlik pencereyle saklar. İstemcinin beklemeyi bırakması sunucudaki işi iptal etmez.

## HTTP sözleşmesi

`POST /v1/services/research` isteğinde `Authorization: Bearer …`, `Content-Type: application/json`, `Idempotency-Key` ve `{"text":"Nikola Tesla"}` gönderin. Yalnızca açıkça seçilmiş alanları olan sürümler servis olabilir.

- **200** Başarılı sonuç `result[adım][alan]` altında döner. SDK doğrudan `result` nesnesini verir.
- **202** Varsayılan 25 saniye aşılırsa veya `Prefer: respond-async` gönderilirse `jobId` ve `eventsUrl` döner. Bekleme kapasitesi doluysa da asenkron yanıt alınabilir. Aynı anahtarla yinelenen çağrı görev bilgilerini 200 ile döndürebilir. SDK görev kimliğini gördüğünde SSE üzerinden devam eder.
- **401 / 404 / 409** Geçersiz anahtar, hesapta bulunmayan servis veya aynı işlem anahtarıyla farklı istek.
- **502** Görev başarıyla tamamlanamadı. `run` bir `IfaError` fırlatır. `stream` son durumu olay olarak bildirir.

## Alanlı istekler

Editörde **Girdi alanları** bölümünden en fazla 16 alan tanımlayın. Metin, sayı ve mantıksal değer desteklenir. Alan adları harfle başlar ve ASCII harf, rakam veya alt çizgi içerir. Başlangıç adımını seçip gönderilecek alanları işaretleyin. Zorunlu adım en az bir zorunlu girdi alır. Seçilen çıktıların API adlarını da değiştirebilirsiniz. Akışı yeni sürümle yayımlayıp ayrı bir servis adı verin.

Örneğin İstatistik adımına zorunlu bir `article` metin alanı bağlayın. `words` çıktısını seçip adını `wordCount` yapın. Servis adını `article-count` olarak kaydedin.

```js
const result = await ifa.run('article-count', { article: 'Merhaba dünya' });
console.log(Object.values(result)[0].wordCount); // 2
```

`stream` de aynı nesneyi kabul eder. HTTP istemcileri nesneyi doğrudan JSON gövdesi olarak gönderir. Eksik zorunlu alan, yanlış tür veya tanımsız alan HTTP 422 döndürür. Mevcut metin servisleri eski çağrıları kabul eder.

A2A metin uzmanı tek alanı metin olarak, birden fazla alanı JSON metni olarak alır. Birden çok alanın anlamını ilgili uzman işlemelidir. Örneğin Wikipedia adımına yalnızca başlık bağlayın. Parametreli sürümler doğrudan servis olarak çağrılır ve tek metin bekleyen alt akış listesinde yer almaz. Çıktı adları dış API’ye uygulanır, içerideki adım bağlantıları korunur.
