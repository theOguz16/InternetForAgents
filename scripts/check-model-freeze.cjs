const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
function checkFreeze(root = resolve(__dirname, '..')) {
  const manifest = JSON.parse(readFileSync(resolve(root, 'docs/evaluation/EVAL-M1.json')));
  const digest = path => createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex');
  assert.equal(manifest.protocol, 'EVAL-M1'); assert.equal(manifest.status, 'frozen-before-holdout'); assert.equal(manifest.holdoutAccessed, false);
  // EVAL-M1 predates the directory move. Keep the original hashes, including
  // the qualification script's three frozen require paths.
  for (const [path, sha] of Object.entries(manifest.implementation.sourceHashes)) {
    if (path === 'scripts/qualify-model.cjs') {
      const source = readFileSync(resolve(root,path),'utf8');
      const original = source.replace(/require\('\.\.\/dist\/apps\/model-gateway\/(ollama|queue|port)\.js'\)/g,
        "require('../dist/services/model/$1.js')");
      assert.equal(createHash('sha256').update(original).digest('hex'),sha);
    } else {
      assert.equal(digest(path.replace(/^services\/model\//,'apps/model-gateway/')),sha);
    }
  }
  assert.equal(digest(manifest.qualification.dataset), manifest.qualification.datasetSha256);
  for (const report of manifest.qualification.reports) assert.equal(digest(report.path), report.sha256);
  const selected = manifest.qualification.reports.find(r => r.model === manifest.model.model); assert.ok(selected);
  const report = JSON.parse(readFileSync(resolve(root, selected.path)));
  for (const [key, value] of Object.entries(report.config)) assert.deepEqual(manifest.model[key], value);
  assert.equal(report.holdoutUsed, false); assert.equal(report.fixture, false);
  assert.equal(manifest.model.backendVersion, report.results.find(r => r.model).model.backendVersion);
  assert.equal(report.results.length, selected.total); assert.equal(report.results.filter(r => r.correct).length, selected.correct);
  for (const [key, value] of Object.entries(manifest.qualityAcceptance)) if (key !== 'policy') assert.ok(typeof value === 'number' && value >= 0 && value <= 1);
  return manifest;
}
module.exports = { checkFreeze };
if (require.main === module) { try { console.log(JSON.stringify({ valid: true, model: checkFreeze().model })); } catch { console.error('eval_manifest_mismatch'); process.exitCode = 1; } }
