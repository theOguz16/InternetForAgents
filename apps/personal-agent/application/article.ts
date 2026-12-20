import type { Child } from "../orchestrator.js";
import { compileWorkflow } from "./workflow-executor.js";

// İlk sürüm yalnızca paketle gelen üç adımlı makale akışını destekler.
const definition = require(process.cwd() + "/examples/workflows/article-analysis.json");
const execute = compileWorkflow(definition);
const steps = ["translate", "summary", "keywords"] as const;
if (definition.steps.length !== steps.length || !steps.every(id =>
    definition.steps.some((step: {id: string}) => step.id === id))) throw Error("invalid_article_workflow");

export const articleSkills = ["language", ...steps] as const;

function detected(child: Child) {
  if (child.state !== "completed") return;
  return (child.output?.output as { language?: string } | undefined)?.language;
}

export async function runArticle(children: Child[], text: string, run: (child: Child, text: string, signal?: AbortSignal) => Promise<void>) {
  const [rules, translation, ...consumers] = children;
  translation.dependsOn = ["language"];
  for (const consumer of consumers) consumer.dependsOn = ["translate"];
  await run(rules, text);
  let language = detected(rules);
  if (language === "und") {
    // Tek bir ikinci görüş al. Servis hatalarını dil belirsizliğiyle karıştırma.
    const second: Child = { skill: "languageModel", state: "discovering" };
    second.dependsOn = ["language"];
    translation.dependsOn = ["languageModel"];
    children.splice(1, 0, second);
    await run(second, text);
    language = detected(second);
  }

  if (language !== "tr" && language !== "en") {
    skip([translation, ...consumers], "language_unresolved");
    return;
  }

  if (language === "tr") {
    for (const consumer of consumers) consumer.dependsOn = translation.dependsOn;
  }
  const results = await execute({ text }, async (step, input, signal) => {
    const child = children.find(c => c.skill === step.id);
    if (!child || step.capability.id !== "ifa-demo/" + child.skill || step.capability.version !== "1.0.0"
        || typeof input.text !== "string" || !input.text.trim()) throw Error("unsupported_article_step");
    // Türkçe kaynak, çeviri servisini çağırmadan aynı çıktı sözleşmesini sağlar.
    if (child === translation && language === "tr") {
      child.state = "skipped";
      return { text: input.text };
    }
    await run(child, input.text, signal);
    if (child.state !== "completed") throw Error("provider_failed");
    if (child === translation) {
      const value = child.output?.output as { text?: string } | undefined;
      if (!value?.text?.trim()) throw Error("invalid_translation");
    }
    return child.output?.output ?? {};
  });
  for (const [id, result] of results) {
    const child = children.find(c => c.skill === id)!;
    if (result.state === "skipped") skip([child], "translation_unavailable");
    if (result.state === "failed" && child.state !== "unknown" && child.state !== "failed") {
      child.state = "failed";
      child.error = "provider_failed";
      delete child.output;
    }
  }
}

function skip(children: Child[], reason: string) {
  for (const child of children) {
    child.state = "skipped";
    child.error = reason;
  }
}
