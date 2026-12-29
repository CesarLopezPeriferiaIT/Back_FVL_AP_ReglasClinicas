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

El certificado de cliente, la llave y la CA se configuran como archivos montados (`AP_IDENTITY_MTLS_CERT_PATH`, `AP_IDENTITY_MTLS_KEY_PATH`, `AP_IDENTITY_MTLS_CA_PATH`) o, donde el runtime solo entrega variables (archivos de entorno de ECS), como PEM en base64 de una sola línea (`AP_IDENTITY_MTLS_CERT_PEM_BASE64`, `AP_IDENTITY_MTLS_KEY_PEM_BASE64`, `AP_IDENTITY_MTLS_CA_PEM_BASE64`). Por cada pieza, ruta o PEM, no ambos.

Despliegue en dev: `buildspec.yml` (CodeBuild) construye la imagen, la publica en ECR `ap-reglas-clinicas-back-dev` con la etiqueta del commit y `dev-latest`, y genera `imagedefinitions.json` para el contenedor `reglas-clinicas` de ECS.

## API candidata

El gateway institucional define el prefijo `/backend/{ambiente}/v1`; el contrato candidato usa `dev` por defecto y limita los ambientes a `dev`, `qas` y `prd`. El host y las rutas por ambiente se homologan según D-08. El servicio expone el segmento `/ap`:

- `GET /ap/rule-sets/current?siteId={siteId}`
- `GET /ap/rule-sets/{ruleSetId}?siteId={siteId}`
- `GET /healthz` para liveness.
- `GET /readyz` retorna `503` mientras falten dependencias institucionales.

Las rutas de reglas requieren `Authorization: Bearer ...` y `X-API-Key`. La validación real de ambos queda detrás de `IdentityPort`; no hay identidad por defecto. Las respuestas de API usan el envelope `message/error/code/data`, `X-Request-Id` y `Cache-Control: no-store`.

## Publicación y paquetes

No hay endpoints públicos para autoría, aprobación, publicación o revocación. En `pending`, el servicio valida estructura y SHA-256 sin exigir firma ni referencia de aprobación. En `signed`, valida el perfil de firma y conserva la referencia de aprobación declarada. El esquema acepta versiones `AP-base-MAJOR.MINOR.PATCH` del motor (incluida la actual `AP-base-1.3.0`); la app valida compatibilidad con el evaluador (`evaluatorCompatibility`) y usa el paquete descargado. La validación estructural no representa aprobación clínica ni sustituye D-04.

## Motor de reglas desde la base de datos (`BD_CONTROL_PRENATAL`)

Con las variables `AP_RULES_SQL_*`, el servicio lee el JSON del motor con una consulta simple, igual en local, dev, qas y prd: una sola fila de `mat_parametro_valor` (código `AP.REGLAS.PAQUETE`) de la versión fija `9f4c993c-92e0-4a6a-9d9a-ca22c6cfbba7` en `mat_parametro_version`. No hay autor, aprobación, publicación ni firma. No se combina con `RULE_SETS_RELEASE_PATH` y requiere `AP_RESOURCE_TRUST_POLICY=pending`.

El servicio arma el paquete al vuelo: sede global (`siteId = "*"`), huella SHA-256 del JSON y `ruleSetId = ap-reglas-<huella>`. Si cambia el JSON, cambia el id: la app descarga la versión nueva para las visitas nuevas y las visitas abiertas conservan en el celular la versión con que empezaron.

**Cargar o cambiar el motor (mismo procedimiento en todos los ambientes):**

1. Editar `motor_reglas_ap/reglas/reglas_ap.json` (subir `version` cuando cambien reglas o valores).
2. Generar el script: `node db/reglas-clinicas/generar-sql-motor.mjs` (desde la carpeta del proyecto). Corre los casos del motor y escribe `db/reglas-clinicas/data/cargar-motor-ap.sql` (ASCII, idempotente).
3. El DBA ejecuta `db/reglas-clinicas/data/cargar-motor-ap.sql` sobre `BD_CONTROL_PRENATAL`. Crea la fila la primera vez y la actualiza después.

Los `.sql` y el generador no viven en este repositorio: están en la carpeta `db/reglas-clinicas/` del proyecto. Requiere una vez por ambiente la migración `db/reglas-clinicas/migrations/001_mat_parametro_valor_texto_max.sql` (amplía `texto` a `NVARCHAR(MAX)`, aprobada por FVL). El usuario SQL del servicio solo necesita `SELECT` sobre `mat_parametro_valor`. En local, `db/reglas-clinicas/local/000_mat_parametro_local.sql` crea las tablas si faltan.

## Pendientes para `dev` y promoción a `qas`

- D-01/D-08: homologar proveedor, host/rutas, certificados y conectividad de `dev`; después validar promoción a `qas`.
- D-02/D-04: aprobar el perfil de firma/confianza, llaves/custodia y publicación clínica común a los cuatro ambientes.
- Confirmar que el release oficial servido es idéntico entre ambientes mediante identificador de versión y SHA-256.
- Homologar el contrato OpenAPI y demostrar promoción del mismo digest de `dev` a `qas`.
- Ejecutar Build & Test con cobertura acordada antes de desplegar en `dev`.
