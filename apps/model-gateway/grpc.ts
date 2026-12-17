import { grantVerifier } from './grant.js';
import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { ModelError } from './port.js';
import type { TimedReply } from './queue.js';

// .proto dosyası okunuyor ve runtime'de kullanılmak üzere yükleniyor
const pkg = grpc.loadPackageDefinition(loadSync('apps/model-gateway/gateway.proto',{defaults:true}));

// ModelGateway servisini temsil eden gRPC client sınıfı oluşturuluyor
const Gateway = (pkg.ifa as grpc.GrpcObject).ModelGateway as grpc.ServiceClientConstructor;
type GatewayReply = Pick<TimedReply,'text'|'mode'|'model'|'timing'> & {
  selection?: { policy:string; candidates:{model:string;ms:number;success:number;coverage:number}[] };
};
type Generate = (body:unknown, signal:AbortSignal)=>Promise<TimedReply>;

export async function listenGateway(port:number, token:string, generate:Generate, grantKey?:string) {
  const consume=grantKey?grantVerifier(grantKey):undefined;
  if (token.length < 24) throw Error('model_gateway_token_required');
  const server = new grpc.Server({'grpc.max_receive_message_length':32768});

  // ModelGateway servisini gRPC server'a ekliyoruz ve generate metodunu implement ediyoruz
  server.addService(Gateway.service,{
    async generate(call:grpc.ServerUnaryCall<unknown,TimedReply>,done:grpc.sendUnaryData<TimedReply>) {
      const auth=call.metadata.get('authorization')[0];
      if (auth !== 'Bearer '+token && !(typeof auth==='string' && auth.startsWith('Bearer ') && consume?.(auth.slice(7))))
        return done({code:grpc.status.UNAUTHENTICATED,message:'unauthorized'});
      const controller = new AbortController();

      // Eğer istemci bağlantısı kesilirse, generate fonksiyonunu iptal etmek için controller'ı tetikliyoruz
      call.once('cancelled',()=>controller.abort());
      try {
        // generate fonksiyonunu çağırıyoruz ve sonucu döndürüyoruz
        const result = await generate(call.request,controller.signal);
        done(null,result);
      } catch (e) {
        const message = e instanceof ModelError ? e.code : 'backend_failed';
        const code = message === 'invalid_request' ? grpc.status.INVALID_ARGUMENT :
          message === 'queue_full' ? grpc.status.RESOURCE_EXHAUSTED :
          message === 'deadline_exceeded' ? grpc.status.DEADLINE_EXCEEDED : grpc.status.UNAVAILABLE;
        done({code,message});
      }
    }
  });
  const bound = await new Promise<number>((resolve,reject)=>server.bindAsync(
    '127.0.0.1:'+port,grpc.ServerCredentials.createInsecure(),(err,n)=>err?reject(err):resolve(n)));
  return {server,port:bound};
}

export function modelClient(port:number) {
  const client = new Gateway('127.0.0.1:'+port,grpc.credentials.createInsecure(),{'grpc.enable_retries':0});
  return {
    close:()=>client.close(),
    generate(prompt:string,token:string,model?:string) {
      const metadata = new grpc.Metadata();
      metadata.set('authorization','Bearer '+token);
      return new Promise<GatewayReply>((resolve,reject)=>{
        client.generate({prompt,model},metadata,{deadline:Date.now()+55000},
          (error:grpc.ServiceError|null,reply:GatewayReply)=>error?reject(error):resolve(reply));
      });
    }
  };
}
