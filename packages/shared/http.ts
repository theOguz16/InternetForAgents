import express from "express";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function allowedOrigins() {
  const defaults = Array.from({length:9}, (_,i) => "http://127.0.0.1:" + (4101+i));
  const origins = process.env.ALLOWED_AGENT_ORIGINS?.split(",") ?? defaults;
  return new Set(origins.map(value => new URL(value.trim()).origin));
}

export function startHttp(service:string, specialist:boolean,
  configure:(app:express.Express, dataDir:string, port:number)=>{close():void}) {
  if (!specialist && (process.env.REGISTRY_TOKEN?.length ?? 0) < 32)
    throw Error("REGISTRY_TOKEN required for Personal and Registry");
  const port = Number(process.env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Geçersiz PORT");
  const dataDir = process.env.DATA_DIR ?? join(process.cwd(), ".data", service);
  mkdirSync(dataDir, { recursive: true });
  const app = express();
  app.use(express.json({ limit: "64kb" }));
  const storage = configure(app,dataDir,port);
  app.disable("x-powered-by");
  // Sağlık uç noktası yalnızca süreç durumunu bildirir; agent hazır olduğu anlamına gelmez.
  app.get("/health", (_request, response) => {
    response.json({ service, status: "ok", implementation: "local-prototype", a2aReady: specialist });
  });
  app.use((_request, response) => {
    response.status(404).json({ error: "not_implemented", service });
  });
  const server = app.listen(port, process.env.HOST ?? "127.0.0.1", () => {
    console.log(JSON.stringify({ service, port, event: "listening" }));
  });
  // Container kapanırken yeni bağlantıları kesip mevcut isteklerin bitmesini bekleriz.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close(() => { storage.close(); process.exit(0); });
      setTimeout(() => process.exit(1), 5000).unref();
    });
  }
}
