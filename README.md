# Back_FVL_AP_ReglasClinicas

Servicio candidato para HU-34: consulta de paquetes de reglas clínicas versionados, con integridad, vigencia, compatibilidad y revocación. La evaluación clínica ocurre en U-02; este servicio no recibe datos de pacientes.

## Estado

Mientras FVL define el perfil, configura explícitamente `AP_RESOURCE_TRUST_POLICY=pending` en `local`, `dev`, `qas` y `prd`. Si falta la variable, el servicio conserva el modo estricto `signed`. En `pending` mantiene autenticación, autorización, vigencia, compatibilidad, estructura y SHA-256, pero no requiere firma ni referencia de aprobación. Al confirmar FVL, configura `signed` y el trust store en todos los ambientes.

La implementación local incluye adaptadores configurables para identidad mTLS y publicaciones montadas en solo lectura. El E2E local usa un paquete sintético sin lógica clínica. Su disponibilidad técnica no representa aprobación clínica ni autoriza su uso asistencial.

FVL confirmó que `local`, `dev`, `qas` y `prd` deben usar las mismas reglas y contenidos oficiales. Se publica una misma revisión y se verifica que conserve sus identificadores y huellas en cada entorno; cada ambiente mantiene configuración y credenciales propias. La publicación clínica, sus referencias de aprobación, las llaves de confianza, el host/gateway y la conexión mTLS institucional aún deben habilitarse. La promoción prevista es `dev` → `qas` → `prd` con el mismo digest OCI.

## Requisitos y comandos

- Node.js `>=24 <25`.
- `npm ci`
- `npm run typecheck`
- `npm run build`
- `npm run validate:openapi`
- `npm run validate:motor-schema` (validación estructural contra el JSON del motor disponible en el monorepo)
- `npm test`
- `npm run test:coverage` (gate local: líneas y ramas >=90 %)
- `npm start`

No se incluyen secretos en el repositorio. Copia `.env.example` a una configuración local y define solo valores no secretos aprobados.

`AUTHORIZATION_FACADE_URL` configura la base de la fachada interna de identidad. El cliente mTLS está implementado; la URL y certificados deben apuntar al proveedor habilitado para el ambiente. La confianza de paquetes es opcional en `pending` y obligatoria en `signed`.

## API candidata

El gateway institucional define el prefijo `/backend/{ambiente}/v1`; el contrato candidato usa `dev` por defecto y limita los ambientes a `dev`, `qas` y `prd`. El host y las rutas por ambiente se homologan según D-08. El servicio expone el segmento `/ap`:

- `GET /ap/rule-sets/current?siteId={siteId}`
- `GET /ap/rule-sets/{ruleSetId}?siteId={siteId}`
- `GET /healthz` para liveness.
- `GET /readyz` retorna `503` mientras falten dependencias institucionales.

Las rutas de reglas requieren `Authorization: Bearer ...` y `X-API-Key`. La validación real de ambos queda detrás de `IdentityPort`; no hay identidad por defecto. Las respuestas de API usan el envelope `message/error/code/data`, `X-Request-Id` y `Cache-Control: no-store`.

## Publicación y paquetes

No hay endpoints públicos para autoría, aprobación, publicación o revocación. En `pending`, el servicio valida estructura y SHA-256 sin exigir firma ni referencia de aprobación. En `signed`, valida el perfil de firma y conserva la referencia de aprobación declarada. El esquema acepta versiones `AP-base-MAJOR.MINOR.PATCH` del motor (incluida la actual `AP-base-1.3.0`); la app exige coincidencia exacta del payload firmado con el motor de la build en ese modo. La validación estructural no representa aprobación clínica ni sustituye D-04.

## Pendientes para `dev` y promoción a `qas`

- D-01/D-08: homologar proveedor, host/rutas, certificados y conectividad de `dev`; después validar promoción a `qas`.
- D-02/D-04: aprobar el perfil de firma/confianza, llaves/custodia y publicación clínica común a los cuatro ambientes.
- Confirmar que el release oficial servido es idéntico entre ambientes mediante identificador de versión y SHA-256.
- Homologar el contrato OpenAPI y demostrar promoción del mismo digest de `dev` a `qas`.
- Ejecutar Build & Test con cobertura acordada antes de desplegar en `dev`.
