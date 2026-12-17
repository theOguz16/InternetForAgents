# İndirim agentı

Depo kökünde bağımlılıklar kurulu olmalı. SDK yerel bir npm bağımlılığıdır.

```sh
npm run build
npm --prefix agents/discount ci
npm --prefix agents/discount test
npm --prefix agents/discount start
```

Tüm demoyu birlikte çalıştırmak için tekil agentı durdur ve kökte `npm run demo:school` çalıştır. Bu komut 4112 portunu izin listesine ekler ve agentı kaydeder. Yeni akış oluştur ve İndirim hesapla adımını ekle. Kaydet, yayımla ve fiyatKurus için 25000, indirimYuzde için 20 gir. Beklenen indirim 5000, ödenecek 20000 kuruş.

Önce discount.mjs içindeki saf fonksiyonu oku. capability.mjs hangi tam sayıların kabul edildiğini tanımlar. server.mjs fonksiyonu SDK'ya verir. Doğrudan fonksiyon çağrılarında şema kontrolü yapılmaz. Ağdan gelen girdiyi SDK denetler.
