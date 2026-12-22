# Readability Agent

Metnin kelime sayısını, cümle sayısını, cümle başına ortalama kelime sayısını, tahmini okuma süresini ve uzunluk seviyesini (`kisa`, `orta`, `uzun`) hesaplayan bağımsız A2A uzmanı (`text/readability`).

## Okul demosu

`npm run demo:school` agentı 4113 portunda başlatır ve Registry’ye kaydeder.
Akışlar ekranında **Okunabilirlik ve Okuma Süresi** adımını ekle.
Wikipedia araştırmasında girdi kaynağı olarak Wikipedia adımını seç.
`npm run check:school` bu bağlantıyı geçici bir akışta SOAP ve A2A üzerinden sınar.

## Tek başına çalıştırma

Önce kök dizinde `npm run build:services` çalıştırın, ardından:

```sh
node agents/readability/server.mjs
```

Varsayılan port `4113` (`PORT` ortam değişkeni ile değiştirilebilir).

## Test

```sh
node --test agents/readability/readability.test.mjs
```
