# Ders demosu

[Kurulum](../team/local-setup.md) · [Görevler](../team/tasks/README.md) · [HTTP sözleşmesi ve örnek istemci](../../README.md#workflow-taslağı-ve-sürümleri)

## Servisler nasıl konuşuyor?

```mermaid
flowchart LR
  UI[Tarayıcı] -->|Oturum| P[Personal 4002]
  Client[Harici istemci] -->|API anahtarı| P
  P -->|SSE| UI
  P -->|SSE| Client
  P -->|Kayıt ve keşif| R[Registry 4001]
  P -->|A2A| A[Metin uzmanları]
  A -->|Model gerektiren görevler| G[Gateway 4300]
  G --> O[Ollama]
  P --- S[(SQLite · hesaplar, akışlar, görevler)]
  R --- D[(SQLite · agent kayıtları ve sahiplik)]
```

## Üç kısa deneme

1. **Hızlı görev** ekranında dil ve anahtar kelimeleri seç. Aynı girdi iki uzmana gider. Sonuçları ve sağlayıcı seçimini incele.
2. **Akışlar** ekranında yerel LLM demosuyla makale örneğini aç. İngilizce metni çevirip özete ve anahtar kelimelere bağlayan grafı kaydet, yayımla ve çalıştır. Yayın bu hesapla sınırlıdır. Docker demosunda çeviri yoktur. Bunun yerine yeni akışta Özet → İstatistik bağla.
3. Yayımlanan sürümün API adresini aç. Profil menüsünden bir anahtar üret. [Örnek istemci](../../examples/execute-workflow.mjs) tek POST ardından SSE bağlantısıyla sonucu alır. Gösterim bitince deneme anahtarını iptal et.

## Sınırlar

Hızlı görevdeki makale seçeneği dil kontrolü yapar. Editördeki makale tanımı doğrudan çeviriyle başlar. Yayımlanmış sürümün çalıştırma adresi vardır. Henüz Registry’de yeni bir uzman olarak keşfedilemez. Yerel servislerin portlarını internete açma.
