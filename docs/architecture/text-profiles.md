# Agent sözleşmesi

Agent Card bağlantı adresini ve becerileri bildirir. Registry aynı sunucudan `/ifa/capabilities.json` dosyasını okur ve her yeteneğin karttaki bir beceriye bağlı olduğunu doğrular. Personal, SOAP üzerinden keşfettiği agentı A2A ile çağırır.

Örnek hava durumu çağrısında A2A mesajının JSON veri parçası şu şekildedir.

```json
{
  "contract": "ifa-call.v1",
  "capability": { "id": "ifa-demo/weather", "version": "1.0.0" },
  "invocationId": "6f834aa1-dc7d-47b6-87de-8def04c76666",
  "input": { "city": "Ankara", "days": 2, "includeWind": false }
}
```

Yanıt `ifa-result.v1` taşır. Agent aynı yetenek, sürüm ve çağrı kimliğini döndürür. Personal bunları, çalışma modunu ve `output` şemasını doğrular. Metin agentları `input.text` kullanır.

`npm run export:contracts` komutu [örnek manifestleri](../../contracts/manifests) üretir. Her çalışan agent yalnız kendi moduna ait manifesti yayımlar. Aynı Registry içinde aynı kimlik ve sürümün modunu veya şemasını değiştirmek 409 hatası verir.

Eski kayıtlar diskte kalır. Keşfe yeniden katılmaları için aynı hesapla aynı kart adresini yeniden kaydet. Yerel demo başlangıçta kendi agentlarını kaydeder.
