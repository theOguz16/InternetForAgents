const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const token = require('node:crypto').randomBytes(32).toString('hex');
const ports = { gateway: 4300, registry: 4001, personal: 4002, language: 4101, keywords: 4102, summary: 4103, statistics: 4104 };
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

async function start() {
  if (!require('node:fs').existsSync('.data/summary-models.json')) throw Error('Önce npm run benchmark:summary çalıştır');
  for (const [name, port] of Object.entries(ports)) {
    const child = spawn(process.execPath, [...(name === 'summary' ? ['--env-file-if-exists=services/summary/.env'] : []), name === 'gateway' ? 'dist/services/model/server.js' : 'dist/services/main.js'], {
      stdio: 'inherit',
      env: { ...process.env,
        ...(['summary','gateway'].includes(name) && { MODEL_GATEWAY_TOKEN: token }),
        ...(name === 'gateway' && { MODEL_BACKEND: 'auto', MODEL_PORT: String(port) }),
        SERVICE_NAME: name, PORT: String(port), HOST: '127.0.0.1',
        SUMMARY_MODE: 'ollama', DATA_DIR: '.data/llm/' + name, PUBLIC_BASE_URL: 'http://127.0.0.1:' + port,
        REGISTRY_URL: 'http://127.0.0.1:4001' },
    });
    children.push(child);
    child.on('exit', () => stop(1));
  }
  for (const [name, port] of Object.entries(ports)) {
    const base = 'http://127.0.0.1:' + port;
    for (let i = 0; i < 50; i++) {
      if (stopping) return;
      const health = await fetch(base + '/health', {headers: name === 'gateway' ? {Authorization: 'Bearer ' + token} : {}, signal: AbortSignal.timeout(1000)}).then(r => r.json()).catch(() => null);
      if (name === 'gateway' ? typeof health?.active === 'boolean' : health?.service === name) break;
      if (i === 49) throw Error(name + ' başlatılamadı');
      await delay(100);
    }
    if (name === 'gateway' || port < 4100) continue;
    const response = await fetch('http://127.0.0.1:4001/v1/agents', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({cardUrl: base + '/.well-known/agent-card.json'}),
    });
    if (!response.ok) throw Error(name + ' kaydedilemedi');
  }
  console.log('Yerel demo hazır: http://127.0.0.1:4002');
}
start().catch(error => { console.error(error); stop(1); });
