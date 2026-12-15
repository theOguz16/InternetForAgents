// node examples/execute-workflow.mjs <id> <version> "English text"
const [, , id, version, text] = process.argv;
if (!id || !version || !text) throw Error('Workflow kimliği, sürümü ve metni gerekli.');
if (!process.env.IFA_API_KEY) throw Error('IFA_API_KEY gerekli');
const Authorization = 'Bearer ' + process.env.IFA_API_KEY;
const base = 'http://127.0.0.1:4002';
const path = '/v1/workflows/' + encodeURIComponent(id) + '/versions/' + encodeURIComponent(version);
const response = await fetch(base + path + '/execute', {
  method: 'POST',
  headers: { Authorization, 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
  body: JSON.stringify({ text }),
});
if (!response.ok) throw Error(await response.text());
const {jobId, eventsUrl} = await response.json();
console.log('Görev', jobId);
const stream = await fetch(base + eventsUrl, {headers:{Authorization,Accept:'text/event-stream'}});
if (!stream.ok || !stream.body) throw Error('SSE bağlantısı açılamadı');
let buffer = '', finished = false;
for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
  buffer += chunk;
  const frames = buffer.split('\n\n');
  buffer = frames.pop();
  for (const frame of frames) {
    const data = frame.split('\n').find(line => line.startsWith('data: '));
    if (!data) continue;
    const job = JSON.parse(data.slice(6));
    if (job.status === 'running') console.log(job.children.map(c => c.stepId + ' ' + c.state).join(' · '));
    else {
      finished = true;
      console.log(JSON.stringify(job, null, 2));
      if (job.status !== 'completed') process.exitCode = 1;
    }
  }
}
if (!finished) throw Error('Akış kesildi. Aynı adrese yeniden bağlanın: ' + eventsUrl);
