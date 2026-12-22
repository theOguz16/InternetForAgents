import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { isTckn, maskPersonalData } from './privacy.mjs';
import { capability, privacyApp } from './server.mjs';
import { capability as readability, readabilityApp } from '../readability/server.mjs';
import registryModule from '../../dist/apps/registry/router.js';
import orchestrator from '../../dist/apps/personal-agent/orchestrator.js';
import published from '../../dist/apps/personal-agent/application/published.js';

// Sağlaması geçen ama kimseye ait olmayan, belgelerde kullanılan test numarası.
const TCKN = '10000000146';
const IBAN = 'TR00 0000 0000 0000 0000 0000 00';
const masked = (text) => maskPersonalData({ text }).maskedText;

test('Manifestteki örneği hesaplar', () => {
  const { input, output } = capability.examples[0];
  assert.deepEqual(maskPersonalData(input), output);
});

test('Telefon yazım biçimlerini maskeler', () => {
  for (const phone of ['05000000000', '0500 000 00 00', '0 (500) 000 00 00', '(0500) 000 00 00',
    '+90 500 000 00 00', '0090 500 000 00 00', '500 000 00 00', '0500-000-00-00', '0212 000 00 00']) {
    assert.equal(masked(`Ara: ${phone}.`), 'Ara: [TEL].', phone);
  }
});

test('E-posta, IBAN ve TC kimlik numarasını ayrı ayrı sayar', () => {
  const result = maskPersonalData({ text: `ali.çelik+is@posta.example.com, ${IBAN}, ${IBAN.replaceAll(' ', '')}, ${TCKN}` });
  assert.deepEqual(result, {
    maskedText: '[MAIL], [IBAN], [IBAN], [TCKN]',
    emailCount: 1, ibanCount: 2, tcknCount: 1, phoneCount: 0,
  });
});

test('Kişisel veri olmayan sayıları ve metni değiştirmez', () => {
  assert.equal(isTckn(TCKN), true);
  assert.equal(isTckn('12345678901'), false);
  for (const text of ['Sipariş no 12345678901', 'Toplam 2500000000 kuruş', '22.12.2026 14:30',
    'Kargo 123456789012345678', 'Fiyat 1.250,00 TL', 'kullanıcı@ yazdı', 'Türkiye 2026']) {
    assert.equal(masked(text), text);
  }
});

test('Sınırdaki metinde çıktı girdiden uzun olmaz ve kısa sürede biter', () => {
  const started = performance.now();
  for (const unit of ['a@b.co ', 'a', 'a.', '0', 'a@', 'TR0', '5 ']) {
    const text = unit.repeat(8000).slice(0, 8000);
    assert.ok(masked(text).length <= text.length, unit);
  }
  assert.ok(performance.now() - started < 2000);
});

test('Registry kaydından sonra akışta çalışır, maskeli metni sonraki agenta verir', async (t) => {
  async function serve(setup) {
    const app = express();
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const origin = 'http://127.0.0.1:' + server.address().port;
    app.use(setup(origin));
    return origin;
  }
  const agents = [await serve(privacyApp), await serve(readabilityApp)];
  const allowed = new Set(agents);
  const registry = await serve(() => express().use(express.json()).use('/v1', registryModule.registryRouter(allowed)));
  for (const agent of agents) {
    const response = await fetch(registry + '/v1/agents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cardUrl: agent + '/.well-known/agent-card.json' }),
    });
    assert.equal(response.status, 201);
  }
  const step = (id, cap, input, outputs) => ({
    id, capability: { id: cap.id, version: cap.version }, requires: { sideEffects: 'none' }, required: true,
    input: { text: input }, outputs, exports: outputs, budget: { timeoutMs: 10000, maxOutputBytes: 16384 },
  });
  const plan = published.preparePublished({
    workflowVersion: 'ifa-workflow.v1', id: 'demo/privacy', version: '1.0.0', title: 'Maskele ve ölç',
    steps: [
      step('mask', capability, { source: 'input', pointer: '/text' }, ['/maskedText', '/phoneCount']),
      step('measure', readability, { source: 'step', step: 'mask', pointer: '/maskedText' }, ['/wordCount']),
    ],
  });
  await plan.start({ text: 'Beni 0500 000 00 00 numarasından ara.' }, (child, input, signal) =>
    orchestrator.runChild(child, input, registry, allowed, signal, () => {}));
  const [mask, measure] = plan.children;
  assert.equal(mask.state, 'completed', JSON.stringify(plan.children));
  assert.equal(mask.output.output.maskedText, 'Beni [TEL] numarasından ara.');
  assert.equal(measure.state, 'completed', JSON.stringify(plan.children));
  assert.equal(measure.output.output.wordCount, 4);
});
