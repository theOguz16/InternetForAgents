const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const token = require('node:crypto').randomBytes(32).toString('hex');
const grantKey = require('node:crypto').randomBytes(32).toString('hex');
const extraToken = require('node:crypto').randomBytes(32).toString('hex');
const registryToken = require('node:crypto').randomBytes(32).toString('hex');
const ports = { gateway: 4300, registry: 4001, personal: 4002, language: 4101, keywords: 4102, summary: 4103, statistics: 4104, translate: 4105, languageModel: 4106, extra: 4107, wikipedia: 4108, weather: 4109, math: 4110, hybrid: 4111, readability: 4113, privacy: 4114 };
if (process.argv.includes('--discount')) ports.discount = 4112;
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
    const settings = name === 'languageModel' ? 'language' : name;
    const args = ['summary','translate','language'].includes(settings) && name !== 'language'
      ? [`--env-file-if-exists=agents/${settings}/.env`] : [];
    const entry = {
      personal: 'dist/apps/personal-agent/server.js',
      registry: 'dist/apps/registry/server.js',
      gateway: 'dist/apps/model-gateway/server.js',
      discount: 'agents/discount/server.mjs',
      readability: 'agents/readability/server.mjs',
      privacy: 'agents/privacy/server.mjs',
      weather: 'agents/weather/server.mjs',
      math: 'agents/math/server.mjs',
      hybrid: 'agents/hybrid/server.mjs',
    }[name] ?? 'dist/agents/server.js';
    const child = spawn(process.execPath, [...args, entry], {
      stdio: 'inherit',
      env: { ...process.env,
        IFA_GRANT_KEY:['personal','gateway'].includes(name)?grantKey:undefined,
        ...(['personal','registry'].includes(name) && {ALLOWED_AGENT_ORIGINS:process.env.ALLOWED_AGENT_ORIGINS??Object.values(ports).filter(p=>p>=4101&&p<=4114).map(p=>'http://127.0.0.1:'+p).join(',')}),
        ...(['personal','extra'].includes(name) && {EXTRA_AGENT_TOKEN:extraToken}),
        ...(['personal','registry'].includes(name) && {REGISTRY_TOKEN:registryToken}),
        ...(['summary','translate','languageModel','gateway'].includes(name) && { MODEL_GATEWAY_TOKEN: token }),
        ...(name === 'gateway' && { MODEL_BACKEND: 'auto', MODEL_PORT: String(port) }),
        SERVICE_NAME: name === "extra" ? "keywords" : name, PORT: String(port), HOST: '127.0.0.1',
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
      if (name === 'gateway' ? typeof health?.active === 'boolean' : health?.service === (name === "extra" ? "keywords" : name)) break;
      if (i === 49) throw Error(name + ' başlatılamadı');
      await delay(100);
    }
    if (name === 'gateway' || name === 'extra' || port < 4100) continue;
    const {registryCall}=require('../dist/packages/shared/registry-soap.js');
    const response=await registryCall('http://127.0.0.1:4001','RegisterAgent',
      {cardUrl:base+'/.well-known/agent-card.json'},{'x-ifa-registry':registryToken,'x-ifa-owner':'system'},AbortSignal.timeout(6000));
    if (!response.ok) throw Error(name + ' kaydedilemedi');
  }
  console.log('Yerel demo hazır: http://127.0.0.1:4002');
}
start().catch(error => { console.error(error); stop(1); });
