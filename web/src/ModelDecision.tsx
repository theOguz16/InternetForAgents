const reasons = {
  agent: 'Summary Agent bu modeli kendi ayarlarında seçti. Ölçümler karşılaştırma için gösteriliyor.',
  gateway: 'Gateway ayarlarında bu model varsayılan olarak seçildi. Ölçümler karşılaştırma için gösteriliyor.',
  fast: 'Teknik başarı oranı en yüksek modeller arasında ortalama süresi en kısa olan seçildi.',
  quality: 'Teknik başarı oranı en yüksek modeller arasında kelime kapsamı en yüksek olan seçildi. Eşitlikte hızlı model kazanır.',
  balanced: 'Önce teknik başarı oranı, ardından eşit ağırlıkla göreli hız ve kelime kapsamı değerlendirildi.',
};
export interface Metrics {
  model?: string; durationMs?: number; executionMs?: number; queueMs?: number;
  selection?: { policy: keyof typeof reasons; candidates: { model: string; ms: number; success: number; coverage: number }[] };
}
const percent = (n: number) => n.toLocaleString('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
export function ModelDecision({ model, durationMs, executionMs, queueMs, selection }: Metrics) {
  if (!selection) return <small>{model} · Gateway süresi {durationMs} ms</small>;
  const { candidates, policy } = selection;
  const tie = candidates.length > 1 && candidates.every(c => c.success === candidates[0].success && c.coverage === candidates[0].coverage);
  return <div className="decision">
    <strong>{model}</strong>
    <p>Bu istek · {durationMs} ms toplam · {queueMs} ms kuyruk · {executionMs} ms işlem</p>
    <details open>
      <summary>Bu model neden seçildi?</summary>
      <p>{tie && (policy === 'balanced' || policy === 'quality')
        ? 'Teknik başarı ve kelime kapsamı eşitti. Ortalama yanıt süresi en kısa olan model seçildi.'
        : reasons[policy]}</p>
      <div className="comparison"><table>
        <caption>Özet testi · 3 kısa Türkçe metin</caption>
        <thead><tr><th>Model</th><th>Ort. süre</th><th>Teknik başarı</th><th>Kelime kapsamı</th></tr></thead>
        <tbody>{candidates.map(c => <tr key={c.model} className={c.model === model ? 'chosen' : ''}>
          <th scope="row">{c.model === model && '✓ '}{c.model}</th><td>{c.ms} ms</td><td>{percent(c.success)}</td><td>{percent(c.coverage)}</td>
        </tr>)}</tbody>
      </table></div>
      <small>Teknik başarı, tamamlanan isteklerin oranıdır. Kapsam, özette bulunan anahtar kelimelerin oranıdır. Anlam doğruluğunu ölçmez. Hiç yanıt üretemeyen modeller listelenmez.</small>
    </details>
  </div>;
}
