const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { profiles } = require('../dist/packages/shared/contracts.js');
const { builtinManifest } = require('../dist/packages/shared/invocation.js');
const directory = join(__dirname, '..', 'contracts', 'manifests');
mkdirSync(directory, { recursive: true });
for (const role of Object.keys(profiles)) {
  const modes = { weather:['external'], wikipedia:['external'], translate:['model'], languageModel:['model'], summary:['deterministic','model'] };
  for (const mode of modes[role] ?? ['deterministic']) {
    writeFileSync(join(directory, `${role}.${mode}.json`), JSON.stringify(builtinManifest(role,mode),null,2)+'\n');
  }
}

const demo = require('../packages/code-demo-contracts/schema-definitions.cjs');
const demoDirectory = join(__dirname, '..', 'packages', 'code-demo-contracts', 'schemas');
mkdirSync(demoDirectory, { recursive: true });
const saveDemo = (name, schema) => writeFileSync(join(demoDirectory, `${name}.schema.json`), JSON.stringify({
  $schema: 'http://json-schema.org/draft-07/schema#', ...schema,
}, null, 2) + '\n');
saveDemo('function-spec', demo.functionSpec);
for (const [id, definitions] of Object.entries(demo.profiles)) {
  for (const [kind, schema] of Object.entries(definitions)) saveDemo(`${id.split('/')[1]}.${kind}`, schema);
}

// Deklaratif workflow şeması (D02) da çalışma anındaki tanımdan üretilir.
const { workflowSchema } = require('../dist/packages/shared/workflow-contract.js');
writeFileSync(join(__dirname, '..', 'schemas', 'ifa-workflow.v1.schema.json'), JSON.stringify({
  $schema: 'http://json-schema.org/draft-07/schema#', $id: 'https://internet-for-agents.local/schemas/ifa-workflow.v1.schema.json', ...workflowSchema,
}, null, 2) + '\n');
