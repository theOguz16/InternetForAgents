const money = { type: 'integer', minimum: 0, maximum: 1_000_000_000 };
const percent = { type: 'integer', minimum: 0, maximum: 100 };

export const capability = {
  id: 'shop/discount',
  version: '1.0.0',
  skillId: 'discount',
  title: 'İndirim hesapla',
  description: 'Fiyatı kuruş, indirim oranını tam yüzde olarak gir. Sonuçlar kuruş cinsindendir.',
  executionMode: 'deterministic',
  sideEffects: 'none',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['fiyatKurus', 'indirimYuzde'],
    properties: { fiyatKurus: money, indirimYuzde: percent }
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['indirimKurus', 'odenecekKurus'],
    properties: { indirimKurus: money, odenecekKurus: money }
  },
  examples: [{
    input: { fiyatKurus: 25000, indirimYuzde: 20 },
    output: { indirimKurus: 5000, odenecekKurus: 20000 }
  }]
};
