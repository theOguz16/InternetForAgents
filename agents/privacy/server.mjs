import { createAgent } from '../../packages/agent-sdk/index.js';
import { maskPersonalData } from './privacy.mjs';

const count = { type: 'integer', minimum: 0, maximum: 8000 };

export const capability = {
  id: 'text/privacy-mask',
  version: '1.0.0',
  skillId: 'privacy-mask',
  title: 'Kişisel Veri Maskeleme',
  description: 'Metindeki e-posta, telefon, TR IBAN ve TC kimlik numaralarını gizler. İsim ve adresleri tanımaz.',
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
    required: ['maskedText', 'emailCount', 'ibanCount', 'tcknCount', 'phoneCount'],
    properties: {
      maskedText: { type: 'string', minLength: 1, maxLength: 8000 },
      emailCount: count,
      ibanCount: count,
      tcknCount: count,
      phoneCount: count,
    },
  },
  examples: [
    {
      input: { text: 'Bana ornek@example.com adresinden veya 0500 000 00 00 numarasından ulaş.' },
      output: {
        maskedText: 'Bana [MAIL] adresinden veya [TEL] numarasından ulaş.',
        emailCount: 1,
        ibanCount: 0,
        tcknCount: 0,
        phoneCount: 1,
      },
    },
  ],
};

export function privacyApp(origin) {
  return createAgent({
    origin,
    service: 'privacy',
    capability,
    execute: maskPersonalData,
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4114);
  privacyApp('http://127.0.0.1:' + port).listen(port, '127.0.0.1', () => {
    console.log(JSON.stringify({ service: 'privacy', port, event: 'listening' }));
  });
}
