# Readability Agent

Metnin kelime sayısını, cümle sayısını, cümle başına ortalama kelime sayısını, tahmini okuma süresini ve uzunluk seviyesini (`kisa`, `orta`, `uzun`) hesaplayan bağımsız A2A uzmanı (`text/readability`).

## Çalıştırma

Önce kök dizinde `npm run build:services` çalıştırın, ardından:

```sh
node agents/readability/server.mjs
```

Varsayılan port `4113` (`PORT` ortam değişkeni ile değiştirilebilir).

## Test

```sh
node --test agents/readability/readability.test.mjs
```
