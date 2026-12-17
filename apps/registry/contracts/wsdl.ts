export const ns = 'urn:ifa:registry:v1';
export const operations = {
  DiscoverAgents:['profile'], GetAgentDetails:['id'],
  RegisterAgent:['cardUrl','manifestUrl','visibility'], SetVisibility:['id','visibility']
} as const;
export type Operation = keyof typeof operations;

export function registryWsdl(address:string) {
  const each=(f:(op:Operation)=>string)=>Object.keys(operations).map(op=>f(op as Operation)).join('\n');
  return `<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:x="http://www.w3.org/2001/XMLSchema" xmlns:t="${ns}" targetNamespace="${ns}">
  <types><x:schema targetNamespace="${ns}" elementFormDefault="qualified">
  <x:complexType name="Agent"><x:sequence>
  ${['id','cardUrl','name','endpoint','registeredAt','profiles','manifestUrl','visibility','mine','privateAt','manifestJson'].map(k=>`<x:element name="${k}" type="x:string" minOccurs="0" maxOccurs="${k==='profiles'?'unbounded':'1'}"/>`).join('')}
  </x:sequence></x:complexType>
  ${each(op=>`<x:element name="${op}"><x:complexType><x:sequence>${operations[op].map(k=>`<x:element name="${k}" type="x:string" minOccurs="0"/>`).join('')}</x:sequence></x:complexType></x:element>
  <x:element name="${op}Response"><x:complexType><x:sequence><x:element name="status" type="x:int"/><x:element name="storage" type="x:string" minOccurs="0"/><x:element name="agent" type="t:Agent" minOccurs="0" maxOccurs="unbounded"/></x:sequence></x:complexType></x:element>`)}
  </x:schema></types>
  ${each(op=>[op,op+'Response'].map(m=>`<message name="${m}"><part name="parameters" element="t:${m}"/></message>`).join(''))}
  <portType name="RegistryPort">${each(op=>`<operation name="${op}"><input message="t:${op}"/><output message="t:${op}Response"/></operation>`)}</portType>
  <binding name="RegistryBinding" type="t:RegistryPort"><soap:binding transport="http://schemas.xmlsoap.org/soap/http" style="document"/>
  ${each(op=>`<operation name="${op}"><soap:operation soapAction="${ns}/${op}"/><input><soap:body use="literal"/></input><output><soap:body use="literal"/></output></operation>`)}</binding>
  <service name="Registry"><port name="RegistryPort" binding="t:RegistryBinding"><soap:address location="${address}"/></port></service></definitions>`;
}
