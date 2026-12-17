import { join } from "node:path";
import { allowedOrigins, startHttp } from "../../packages/shared/http.js";
import { RegistryStore } from "./infrastructure/store.js";
import { registryRouter } from "./router.js";

startHttp("registry", false, (app,dataDir) => {
  const origins = allowedOrigins();
  const store = new RegistryStore(join(dataDir, "registry.sqlite"));
  app.use("/v1", registryRouter(origins, store));
  return store;
});
