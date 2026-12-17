import { forecast } from './forecast.mjs';
import { builtinManifest } from '../../dist/services/shared/invocation.js';
import { createAgent } from '../../packages/agent-sdk/index.js';

export function weatherApp(origin, lookup = forecast) {
  return createAgent({origin,service:'weather',capability:builtinManifest('weather','external').capabilities[0],execute:input=>lookup(input)});
}
if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4109);
  weatherApp('http://127.0.0.1:'+port).listen(port,'127.0.0.1');
}
