import { join } from "node:path";
import { startHttp } from "../packages/shared/http.js";
import { SqliteTaskStore } from "../packages/shared/task-store.js";
import { mountSpecialist } from "../packages/shared/a2a.js";
import { handler as language } from "./language/handler.js"; // Language Agent
import { handler as keywords } from "./keywords/handler.js"; // Keywords Agent
import { handler as languageModel } from "./language/model.js";
import { handler as translate } from "./translate/handler.js";
import { handler as wikipedia } from "./wikipedia/handler.js";
import { handler as statistics } from "./statistics/handler.js";
import { localSummary } from "./summary/local.js";
import { handler as summary } from "./summary/handler.js";  // Summary Agent


const service = process.env.SERVICE_NAME ?? "";
const specialists = { language, keywords, summary, statistics, translate, languageModel, wikipedia };
if (service === "summary" && process.env.SUMMARY_MODE === "ollama") {
  specialists.summary = localSummary();
}
if ((service === "translate" || service === "languageModel") && !process.env.MODEL_GATEWAY_TOKEN) throw Error("model_gateway_token_required");
if (!Object.hasOwn(specialists,service)) throw Error("Geçersiz SERVICE_NAME");
const role = service as keyof typeof specialists;
startHttp(role,true,(app,dataDir,port)=>{
  const publicUrl = new URL(process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${port}`);
  if (!["http:", "https:"].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash) throw new Error("Geçersiz PUBLIC_BASE_URL");
  const store = new SqliteTaskStore(join(dataDir, "tasks.sqlite"));
  if (process.env.EXTRA_AGENT_TOKEN) app.use("/a2a",(req,res,next)=>{
    if (req.get("x-ifa-agent") !== process.env.EXTRA_AGENT_TOKEN) return res.sendStatus(403);
    next();
  });
  mountSpecialist(app, role, publicUrl.origin, specialists[role], store); // A2A üzerinden iletişim kurmak için uzman agent'ı başlatır.
  return store;
});
