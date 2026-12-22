import { createAgent } from '../../packages/agent-sdk/index.js';
import { analyzeReadability } from './readability.mjs';

export const capability = {
  id: 'text/readability',
  version: '1.0.0',
  skillId: 'readability',
  title: 'Okunabilirlik ve Okuma Süresi',
  description: 'Metnin kelime, cümle sayısını ve tahmini okuma süresini hesaplar.',
  executionMode: 'deterministic',
  sideEffects: 'none',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['text'],
    properties: {
      text: { type: 'string', minLength: 1, maxLength: 8000 },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['wordCount', 'sentenceCount', 'avgWordsPerSentence', 'readingTimeSeconds', 'level'],
    properties: {
      wordCount: { type: 'integer', minimum: 0, maximum: 8000 },
      sentenceCount: { type: 'integer', minimum: 1, maximum: 8000 },
      avgWordsPerSentence: { type: 'number', minimum: 0, maximum: 8000 },
      readingTimeSeconds: { type: 'integer', minimum: 0, maximum: 3600 },
      level: { type: 'string', enum: ['kisa', 'orta', 'uzun'], maxLength: 16 },
    },
  },
  examples: [
    {
      input: { text: 'Internet for Agents bağımsız uzmanları bir araya getirir. Her servis kendi işini yapar.' },
      output: {
        wordCount: 13,
        sentenceCount: 2,
        avgWordsPerSentence: 6.5,
        readingTimeSeconds: 4,
        level: 'kisa',
      },
    },
  ],
};

export function readabilityApp(origin) {
  return createAgent({
    origin,
    service: 'readability',
    capability,
    execute: analyzeReadability,
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4113);
  readabilityApp('http://127.0.0.1:' + port).listen(port, '127.0.0.1', () => {
    console.log(JSON.stringify({ service: 'readability', port, event: 'listening' }));
  });
}
