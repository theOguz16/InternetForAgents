import { createHmac, timingSafeEqual } from 'node:crypto';

// Personal ve Gateway bu anahtarı paylaşır. Agent yalnız tek kullanımlık izni alır.
export function issueGrant(secret:string, invocationId:string, now=Date.now()) {
  if (secret.length<32) throw Error('invalid_grant_secret');
  const payload='ifa1.'+invocationId+'.'+(now+60000);
  return payload+'.'+createHmac('sha256',secret).update(payload).digest('hex');
}
export function grantVerifier(secret:string) {
  if (secret.length<32) throw Error('invalid_grant_secret');
  const spent=new Map<string,number>();
  return (token:string, now=Date.now())=>{
    if(!/^ifa1\.[a-f0-9-]{36}\.\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
    const [,id,expiry]=token.split('.');
    const until=Number(expiry);
    if(until<=now || until>now+60000 || spent.has(id)) return false;
    if(!timingSafeEqual(Buffer.from(token),Buffer.from(issueGrant(secret,id,until-60000)))) return false;
    for(const [key,end] of spent) if(end<=now) spent.delete(key);
    if(spent.size>=10000) return false;
    spent.set(id,until);
    return true;
  };
}
