import { Router, type RequestHandler } from "express";
import { randomBytes, randomUUID, scrypt, createHash, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const ttl = 8 * 3600000;
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve,reject) => scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},
    (error,value)=> error ? reject(error) : resolve(value)));
}

export function identity(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), hash TEXT UNIQUE NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  const router = Router();
  const cookie = { httpOnly:true, sameSite:"strict" as const, path:"/", secure:process.env.COOKIE_SECURE==="true" };
  const session = db.prepare("SELECT users.name,owner FROM sessions JOIN users ON users.id=owner WHERE hash=? AND expires>?");
  const key = db.prepare("SELECT owner,id FROM api_keys WHERE hash=?");
  const guard: RequestHandler = (req,res,next) => {
    res.set("Cache-Control","no-store");
    const auth = req.get("Authorization");
    if (auth !== undefined) {
      const row = /^Bearer ifa_[\w-]{43}$/.test(auth) && key.get(digest(auth.slice(7)));
      if (!row) return res.sendStatus(401);
      res.locals.owner = row.owner;
      res.locals.keyId = row.id;
      res.locals.active = () => !!key.get(digest(auth.slice(7)));
    } else {
      const token = req.headers.cookie?.match(/(?:^|;\s*)ifa_session=([\w-]{43})(?:;|$)/)?.[1];
      const hash = token && digest(token);
      const row = hash && session.get(hash,Date.now());
      if (!row || !hash) return res.sendStatus(401);
      res.locals.owner = row.owner;
      res.locals.name = row.name;
      res.locals.session = hash;
      res.locals.active = () => !!session.get(hash,Date.now());
    }
    next();
  };
  const webOnly: RequestHandler = (_req,res,next) => res.locals.keyId ? res.sendStatus(403) : next();
  const writeGuard: RequestHandler = (req,res,next) => {
    if (!['GET','HEAD'].includes(req.method) && !req.get('Authorization')?.startsWith('Bearer ifa_') && req.get('X-IFA-Client') !== 'web') return res.sendStatus(403);
    next();
  };
  let pending = 0;
  router.use((req,res,next)=>req.get('Authorization') ? res.sendStatus(403) : next());
  router.post(['/register','/login'], async (req,res) => {
    const {name,password} = req.body ?? {};
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_.-]{3,40}$/.test(name) ||
        typeof password !== 'string' || password.length < 10 || password.length > 128) return res.sendStatus(400);
    if (pending >= 3) return res.sendStatus(429);
    pending++;
    try {
      const username = name.toLowerCase();
      const register = req.path === '/register';
      const user = db.prepare('SELECT * FROM users WHERE name=?').get(username);
      const salt = String(user?.salt ?? secret());
      const hash = await derive(password,salt);
      const owner = register ? randomUUID() : user?.id;
      if (register) {
        if (!db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?)').run(owner!,username,salt,hash).changes) return res.sendStatus(409);
      } else if (!user || !timingSafeEqual(user.password as Uint8Array,hash)) return res.sendStatus(401);
      const token = secret();
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),owner!,Date.now()+ttl);
      res.cookie('ifa_session',token,{...cookie,maxAge:ttl}).status(register?201:200).json({name:username});
    } finally { pending--; }
  });
  router.use(guard,webOnly);
  router.get('/me',(_req,res)=>res.json({name:res.locals.name}));
  router.post('/logout',(_req,res)=>{
    db.prepare('DELETE FROM sessions WHERE hash=?').run(res.locals.session);
    res.clearCookie('ifa_session',cookie).sendStatus(204);
  });
  router.get('/keys',(_req,res)=>res.json(db.prepare('SELECT id,created FROM api_keys WHERE owner=?').all(res.locals.owner)));
  router.post('/keys',(_req,res)=>{
    const token = 'ifa_'+secret(), id=randomUUID();
    db.prepare('INSERT INTO api_keys(id,owner,hash) VALUES(?,?,?)').run(id,res.locals.owner,digest(token));
    res.status(201).json({id,token});
  });
  router.delete('/keys/:id',(req,res)=>{
    const deleted=db.prepare('DELETE FROM api_keys WHERE id=? AND owner=?').run(req.params.id,res.locals.owner);
    res.sendStatus(deleted.changes ? 204 : 404);
  });
  return {router,guard,webOnly,writeGuard};
}

export function mountAuth(app: ReturnType<typeof Router>, auth: ReturnType<typeof identity>) {
  const {router,guard,webOnly,writeGuard} = auth;
  app.use(["/v1","/registry"],writeGuard);
  app.use("/v1/auth",router);
  app.use("/registry",guard,webOnly);
  app.use("/v1",guard,(req,res,next)=>{
    if (!res.locals.keyId ||
        (req.method === "POST" && /^\/services\/[a-z][a-z0-9-]{0,47}$/.test(req.path)) ||
        (req.method === "POST" && /^\/workflows\/[^/]+\/versions\/[^/]+\/execute$/.test(req.path)) ||
        (req.method === "GET" && /^\/jobs\/[^/]+\/events$/.test(req.path))) return next();
    res.sendStatus(403);
  });
}
