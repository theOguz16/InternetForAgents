# İndirim agentı

Depo kökünde bağımlılıklar kurulu olmalı. SDK yerel bir npm bağımlılığıdır.

```sh
npm run build
npm --prefix examples/discount-agent ci
npm --prefix examples/discount-agent test
npm --prefix examples/discount-agent start
```

Yerel demo zaten çalışıyorsa ikinci kez başlatma. Yeniden başlatırken 4112 adresini de izin listesine al. Aşağıdaki komutu ikinci terminalde depo kökünde çalıştır. Yerel model ölçümleri demo için önceden hazırlanmış olmalı.

```sh
ALLOWED_AGENT_ORIGINS="$(node -p "Array.from({length:12},(_,i)=>'http://127.0.0.1:'+(4101+i)).join(',')")" node scripts/local-demo.cjs
```

İlk kurulumda Uzmanlar bölümünde http://127.0.0.1:4112/.well-known/agent-card.json adresini kaydet. Mevcut yerel demoda sistem kaydı zaten var. Yeni akış oluştur ve İndirim hesapla adımını ekle. Kaydet, yayımla ve fiyatKurus için 25000, indirimYuzde için 20 gir. Beklenen indirim 5000, ödenecek 20000 kuruş.

Önce discount.mjs içindeki saf fonksiyonu oku. capability.mjs hangi tam sayıların kabul edildiğini tanımlar. server.mjs fonksiyonu SDK'ya verir. Doğrudan fonksiyon çağrılarında şema kontrolü yapılmaz. Ağdan gelen girdiyi SDK denetler.
