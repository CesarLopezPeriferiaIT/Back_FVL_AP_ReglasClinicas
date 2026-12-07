import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'yaml';

const contractPath = resolve(
  import.meta.dirname,
  '../../aidlc-docs/construction/contracts/rules-clinicas-v1.openapi.yaml',
);
const contract = parse(await readFile(contractPath, 'utf8'));
const authorizationPath = resolve(
  import.meta.dirname,
  '../../aidlc-docs/construction/contracts/identity-authorization-v1.openapi.yaml',
);
const authorizationContract = parse(await readFile(authorizationPath, 'utf8'));
const requiredPaths = [
  '/ap/rule-sets/current',
  '/ap/rule-sets/{ruleSetId}',
];

if (contract.openapi !== '3.1.0') throw new Error('Se esperaba OpenAPI 3.1.0');
for (const path of requiredPaths) {
  if (!contract.paths?.[path]?.get) throw new Error(`Falta GET ${path}`);
}
if (!contract.components?.schemas?.RuleSetPackage) {
  throw new Error('Falta el esquema RuleSetPackage');
}
if (authorizationContract.openapi !== '3.1.0' || !authorizationContract.paths?.['/authorization/session-context']?.post) {
  throw new Error('Falta el contrato OpenAPI interno candidato de contexto de sesión D-01.');
}
const sessionOperation = authorizationContract.paths['/authorization/session-context'].post;
if (!sessionOperation.security?.some((scheme) => scheme.serviceMtls)) {
  throw new Error('La validación interna de sesión debe requerir mTLS de servicio.');
}
const sessionSchema = sessionOperation.responses?.['200']?.content?.['application/json']?.schema;
if (!['subject', 'installationId', 'activeSiteId'].every((field) => sessionSchema?.required?.includes(field))) {
  throw new Error('D-01 debe validar sesión, instalación y contexto operativo.');
}
if (sessionSchema?.properties?.permissions || sessionSchema?.properties?.capabilities) {
  throw new Error('D-01 no debe emitir grants de funcionalidades por rol o sede.');
}
console.log(`OpenAPI ${contract.info.version}: ${requiredPaths.length} rutas GET U-03 y contexto candidato D-01 validados.`);
