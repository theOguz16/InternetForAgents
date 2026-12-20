import { join } from "node:path";
import express from "express";
import { allowedOrigins, startHttp } from "../../packages/shared/http.js";
import { mountAuth } from "./auth.js";
import { registryGateway } from "./registry-gateway.js";
import { PersonalStore } from "./store.js";
import { personalRouter } from "./router.js";

startHttp("personal", false, (app,dataDir) => {
  const registry = new URL(process.env.REGISTRY_URL ?? "http://127.0.0.1:4001");
  if (!["http:", "https:"].includes(registry.protocol) || registry.username || registry.password || registry.pathname !== "/" || registry.search || registry.hash) throw new Error("Geçersiz REGISTRY_URL");
  const origins = allowedOrigins();
  const store = new PersonalStore(join(dataDir, "personal.sqlite"));
  mountAuth(app,store.auth);
  app.use("/v1", personalRouter(registry.origin, origins, store));
  app.use("/registry", registryGateway(registry.origin,store));
  app.use(express.static(join(process.cwd(), "dist", "web")));
  return store;
});
