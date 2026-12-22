import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReadability } from './readability.mjs';
import { capability, readabilityApp } from './server.mjs';
import { validateManifest } from '../../dist/packages/capabilities/manifest.js';

test('Manifestteki örneği hesaplar', () => {
  const { input, output } = capability.examples[0];
  assert.deepEqual(analyzeReadability(input), output);
});

test('Tek kelimelik ve çok cümleli Türkçe metinleri doğru sınıflandırır', () => {
  const single = analyzeReadability({ text: 'Merhaba' });
  assert.equal(single.wordCount, 1);
  assert.equal(single.sentenceCount, 1);
  assert.equal(single.readingTimeSeconds, 1);
  assert.equal(single.level, 'kisa');

  const mediumText = Array(40).fill('kelime').join(' ') + '.';
  const medium = analyzeReadability({ text: mediumText });
  assert.equal(medium.wordCount, 40);
  assert.equal(medium.level, 'orta');

  const longText = Array(130).fill('örnek').join(' ') + '.';
  const longResult = analyzeReadability({ text: longText });
  assert.equal(longResult.wordCount, 130);
  assert.equal(longResult.level, 'uzun');
});

test('Capability manifest B04 doğrulamasından geçer', () => {
  const manifest = {
    manifestVersion: 'ifa-manifest.v1',
    capabilities: [capability],
  };
  const validated = validateManifest(manifest, [capability.skillId]);
  assert.equal(validated.capabilities[0].id, 'text/readability');
});

test('Agent HTTP /health ve agent-card uç noktaları yanıt verir', async () => {
  const app = readabilityApp('http://127.0.0.1:0');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const { port } = server.address();
    const health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.equal(health.service, 'readability');

    const card = await fetch(`http://127.0.0.1:${port}/.well-known/agent-card.json`).then((r) => r.json());
    assert.equal(card.skills[0].id, 'readability');

    const manifest = await fetch(`http://127.0.0.1:${port}/ifa/capabilities.json`).then((r) => r.json());
    assert.equal(manifest.capabilities[0].id, 'text/readability');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
