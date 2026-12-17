import { createAgent } from '@ifa/agent-sdk';
import { capability } from './capability.mjs';
import { calculateDiscount } from './discount.mjs';

const port = 4112;
const origin = 'http://127.0.0.1:' + port;

const app = createAgent({
  origin,
  service: 'discount',
  capability,
  execute: calculateDiscount
});

app.listen(port, '127.0.0.1', () => {
  console.log(origin + '/.well-known/agent-card.json');
});
