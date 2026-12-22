# Kişisel Veri Maskeleme Agent

Metindeki e-posta, telefon, TR IBAN ve TC kimlik numaralarını `[MAIL]`, `[TEL]`, `[IBAN]`, `[TCKN]` etiketleriyle değiştiren bağımsız A2A uzmanı (`text/privacy-mask`). Akışta metin başka bir agenta gitmeden önce kullanılabilir. Ağ çağrısı yapmaz, model kullanmaz, metni diske yazmaz.

## Sınırlar

- İsim, adres ve yurt dışı telefon/IBAN biçimlerini tanımaz; tam anonimleştirme değildir.
- TC kimlik numarası sağlamayla ayrılır. Sağlaması geçen başka bir 11 haneli sayı da maskelenir.
- 05xx ile başlayan veya alan kodu yazılmış numaralar telefon sayılır; benzer biçimdeki başka numaralar da maskelenebilir.

## Tek başına çalıştırma

Önce kök dizinde `npm run build:services` çalıştırın, ardından:

```sh
node agents/privacy/server.mjs
```

Varsayılan port `4114` (`PORT` ortam değişkeni ile değiştirilebilir). `npm run demo:school` agentı başlatır ve Registry’ye kaydeder.

Akışlar → Yeni akış üzerinden **Kişisel Veri Maskeleme** ekle. Ardından **Okunabilirlik ve Okuma Süresi** ekleyip girdi kaynağı olarak maskeleme adımını seç. Editör ikinci adıma yalnızca `/maskedText` gönderir. Girişe doğrudan bağlanan paralel adımlar özgün metni alır. Görev ayrıntılarında özgün girdi görülebilir. Demo için kurmaca veri kullan.

## Test

```sh
node --test agents/privacy/privacy.test.mjs
```
