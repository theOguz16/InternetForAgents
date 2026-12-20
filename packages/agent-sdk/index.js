import express from 'express';
import { AgentCard, Message, Artifact, Task, TaskStatusUpdateEvent, TaskArtifactUpdateEvent } from '@a2a-js/sdk';
import { AgentEvent, DefaultRequestHandler, InMemoryTaskStore } from '@a2a-js/sdk/server';
import { agentCardHandler, jsonRpcHandler, UserBuilder } from '@a2a-js/sdk/server/express';
import { binding } from './runtime/packages/shared/invocation.js';
import { validateManifest } from './runtime/packages/capabilities/manifest.js';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import loader from '@grpc/proto-loader';

const proto=fileURLToPath(new URL('./runtime/apps/model-gateway/gateway.proto',import.meta.url));
const {ModelGateway}=grpc.loadPackageDefinition(loader.loadSync(proto)).ifa;

async function generate(prompt, grant, port) {
  if(typeof prompt!=='string'||!prompt.trim()||Buffer.byteLength(prompt)>16384) throw Error('invalid_prompt');
  const client=new ModelGateway('127.0.0.1:'+port,grpc.credentials.createInsecure(),{'grpc.enable_retries':0});
  const metadata=new grpc.Metadata();
  metadata.set('authorization','Bearer '+grant);
  try {
    const reply=await new Promise((resolve,reject)=>client.generate({prompt},metadata,
      {deadline:Date.now()+55000},(error,value)=>error?reject(error):resolve(value)));
    if(reply.mode!=='model'||!reply.text?.trim()) throw Error('invalid_gateway_reply');
    return reply.text.trim();
  } finally { client.close(); }
}

export function createAgent({origin,service,capability,execute,gatewayPort=Number(process.env.MODEL_GRPC_PORT??4301)}) {
  const {id:profile,skillId,title,description,version,executionMode}=capability;
  if(typeof execute!=='function'||!service||new URL(origin).origin!==origin) throw Error('invalid_agent');
  const manifest=validateManifest({manifestVersion:'ifa-manifest.v1',capabilities:[structuredClone(capability)]},[skillId]);
  const contract=binding(manifest.capabilities[0]);
  const app = express();
  app.get('/ifa/capabilities.json',(_,res)=>res.json(manifest));
  const card = AgentCard.fromJSON({
    name:title,description,version,
    supportedInterfaces: [{ url: origin + '/a2a', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
    capabilities: { streaming: true }, defaultInputModes: ['application/json'], defaultOutputModes: ['application/json'],
    skills: [{id:skillId,name:title,description,tags:[service]}]
  });
  const executor = {
    async execute(ctx, bus) {
      const ids = {taskId:ctx.taskId,contextId:ctx.contextId};
      const status = state => bus.publish(AgentEvent.statusUpdate(TaskStatusUpdateEvent.fromJSON({...ids,status:{state}})));
      bus.publish(AgentEvent.task(Task.fromJSON({id:ctx.taskId,contextId:ctx.contextId,status:{state:'TASK_STATE_SUBMITTED'}})));
      try {
        const parts = Message.toJSON(ctx.userMessage).parts;
        if (parts?.length !== 1 || parts[0].mediaType !== 'application/json' || !contract.accepts(parts[0].data)) throw Error('invalid_request');
        const {input,capability,invocationId,llm}=parts[0].data;
        status('TASK_STATE_WORKING');
        const hybrid=executionMode==='hybrid';
        const policy=hybrid ? llm?.policy??'never' : 'never';
        const available=policy!=='never' && !!llm?.grant;
        if(policy==='always'&&!available) throw Error('llm_unavailable');
        let gateway;
        let attempted=false, used=false, active=true;
        const context={invocationId,llm:Object.freeze({
          policy,available,
          async generate({prompt}) {
            if(!active || !available || attempted) throw Error('llm_not_allowed');
            attempted=true;
            const start=Date.now();
            const text=await generate(prompt,llm.grant,gatewayPort);
            gateway={ifaGrpc:true,start,end:Date.now()};
            used=true;
            return text;
          }
        })};
        let output;
        try { output=await execute(input,context); } finally { active=false; }
        if(policy==='always'&&!used) throw Error('llm_required');
        const mode=hybrid?(used?'model':'deterministic'):executionMode;
        const data={contract:'ifa-result.v1',capability,invocationId,mode,output};
        if(!contract.verifies(data,invocationId)) throw Error('invalid_response');
        const artifact = Artifact.fromJSON({metadata:gateway,artifactId:ctx.taskId+'-result', name:profile,
          parts:[{mediaType:'application/json',data}]});
        bus.publish(AgentEvent.artifactUpdate(TaskArtifactUpdateEvent.fromJSON({
          ...ids,artifact:Artifact.toJSON(artifact),lastChunk:true
        })));
        status('TASK_STATE_COMPLETED');
      } catch { status('TASK_STATE_FAILED'); }
      finally { bus.finished(); }
    },
    async cancelTask(){throw Error('unsupported')}
  };
  const requestHandler = new DefaultRequestHandler(card,new InMemoryTaskStore(),executor);
  app.use(express.json({limit:'64kb'}));
  app.get('/health',(_,res)=>res.json({service}));
  app.use('/.well-known/agent-card.json',agentCardHandler({agentCardProvider:requestHandler}));
  app.use('/a2a',jsonRpcHandler({requestHandler,userBuilder:UserBuilder.noAuthentication}));
  return app;
}
