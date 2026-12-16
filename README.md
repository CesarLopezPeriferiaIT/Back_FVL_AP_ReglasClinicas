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

No hay endpoints públicos para autoría, aprobación, publicación o revocación. En `pending`, el servicio valida estructura y SHA-256 sin exigir firma ni referencia de aprobación. En `signed`, valida el perfil de firma y conserva la referencia de aprobación declarada. El esquema acepta versiones `AP-base-MAJOR.MINOR.PATCH` del motor (incluida la actual `AP-base-1.3.0`); la app valida compatibilidad con el evaluador (`evaluatorCompatibility`) y usa el paquete descargado. La validación estructural no representa aprobación clínica ni sustituye D-04.

## Paquetes desde la base de datos (`BD_CONTROL_PRENATAL`)

Con las variables `AP_RULES_SQL_*`, el servicio lee el paquete vigente desde las tablas de FVL `mat_parametro_version` (una fila por versión; `id` = `ruleSetId`) y `mat_parametro_valor` (`AP.REGLAS.PAQUETE` con el JSON completo del paquete). No se puede combinar con `RULE_SETS_RELEASE_PATH`. El paquete es global (`siteId = "*"`) y sirve a todas las sedes. La versión vigente es la publicada más reciente cuya `vigente_desde` ya llegó y que no está revocada.

Ningún cambio se hace editando la tabla: cada versión pasa por el comando de publicación (`npm run build` antes):

```bash
node scripts/rule-set.mjs draft   --file ../motor_reglas_ap/reglas/reglas_ap.json --author autor@fvl.org --source "Acta o fuente"
node scripts/rule-set.mjs approve --id <ruleSetId> --approver clinico@fvl.org --reference "ACTA-2026-12"
node scripts/rule-set.mjs publish --id <ruleSetId> --publisher publicador@fvl.org [--from 2027-01-01T05:00:00Z]
node scripts/rule-set.mjs revoke  --id <ruleSetId> --by publicador@fvl.org --reason ERROR_UMBRAL
node scripts/rule-set.mjs list
```

- **Borrador:** valida el JSON del motor, corre todos sus casos de prueba con `motor_reglas_ap` (`AP_MOTOR_PATH` o la carpeta hermana) y no guarda nada si alguno falla. La versión `AP-base-x.y.z` no se puede repetir: cada cambio sube la versión.
- **Aprobación clínica:** una persona distinta del autor (usuario activo de `dbo.usuario`).
- **Publicación:** una tercera persona. Guarda en una sola transacción aprobador, fecha de aprobación, vigencia y huella SHA-256 (lo exige `CK_mat_parametro_version_2`). Con `AP_RESOURCE_TRUST_POLICY=signed` firma con `AP_RULES_SIGNING_KEY_PATH` (Ed25519) y `AP_RULES_SIGNING_KEY_ID`; la llave solo la usa el comando, nunca el API.
- **Revocación:** el servicio vuelve a entregar la versión vigente anterior.
- Cada paso queda en `mat_auditoria` y el comando usa un usuario SQL con escritura sobre `mat_parametro_*`; el API usa un usuario de solo lectura.
- Requiere la migración `db/migrations/001_mat_parametro_valor_texto_max.sql` (amplía `texto` a `NVARCHAR(MAX)`; la aprueba FVL). En local, `db/local/000_mat_parametro_local.sql` crea las tablas si faltan.

## Pendientes para `dev` y promoción a `qas`

- D-01/D-08: homologar proveedor, host/rutas, certificados y conectividad de `dev`; después validar promoción a `qas`.
- D-02/D-04: aprobar el perfil de firma/confianza, llaves/custodia y publicación clínica común a los cuatro ambientes.
- Confirmar que el release oficial servido es idéntico entre ambientes mediante identificador de versión y SHA-256.
- Homologar el contrato OpenAPI y demostrar promoción del mismo digest de `dev` a `qas`.
- Ejecutar Build & Test con cobertura acordada antes de desplegar en `dev`.
