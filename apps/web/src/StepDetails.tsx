import React from "react";
import type { CallTrace, StepTrace } from "../../../packages/shared/step-trace";

export interface StepInfo {
  stepId?: string;
  dependsOn?: string[];
  selectedAgent?: { name: string };
  selectionReason?: string;
  trace?: StepTrace;
}

const states = { running: "Sürüyor", completed: "Tamamlandı", failed: "Başarısız", unknown: "Belirsiz" };

function Timing({call}: {call: CallTrace}) {
  return <span className={call.status === "failed" ? "error" : undefined}>
    {states[call.status]}{call.ms !== undefined && " · " + call.ms.toLocaleString("tr-TR") + " ms"}
  </span>;
}

export function StepDetails({step, labels}: {step: StepInfo; labels: Record<string,string>}) {
  const {trace, dependsOn, stepId, selectedAgent, selectionReason} = step;
  if (!trace && !dependsOn?.length && !selectedAgent && !stepId) return null;
  return <details className="step-details">
    <summary>{trace ? ["SOAP", trace.attempts.length ? "A2A" : "", trace.grpcReported ? "gRPC" : ""].filter(Boolean).join(" → ") : "Adım bilgileri"}</summary>
    {stepId && <div>Adım · {stepId}</div>}
    {dependsOn?.length && <div>Bağlı olduğu adım · {dependsOn.map(id => stepId ? id : labels[id] ?? id).join(", ")}</div>}
    {trace && <>
      <div className="call-row"><span>SOAP · DiscoverAgents{trace.soap.candidates !== undefined && " · " + trace.soap.candidates + " aday"}</span><Timing call={trace.soap}/></div>
      {trace.attempts.map((call,i) => <div key={i} className="call-row"><span>A2A · {call.agent}</span><Timing call={call}/></div>)}
      {trace.grpcReported && <div className="call-row"><span>gRPC · ModelGateway.Generate</span><span>Agent bildirdi</span></div>}
    </>}
    {!trace?.attempts.length && selectedAgent && <div>{selectedAgent.name}</div>}
    {selectionReason && <p>{selectionReason}</p>}
  </details>;
}
