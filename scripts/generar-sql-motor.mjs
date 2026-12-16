/**
 * Genera db/data/cargar-motor-ap.sql a partir del JSON del motor (motor_reglas_ap/reglas/reglas_ap.json).
 * El mismo .sql se ejecuta en local, dev, qas y prd: crea o actualiza la única fila del motor de reglas AP
 * en mat_parametro_valor (código AP.REGLAS.PAQUETE). Antes de generar, corre los casos del motor.
 *   node scripts/generar-sql-motor.mjs [--file <reglas.json>] [--out <archivo.sql>]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const VERSION_ID = '9f4c993c-92e0-4a6a-9d9a-ca22c6cfbba7';
const CODE = 'AP.REGLAS.PAQUETE';
const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: { file: { type: 'string' }, out: { type: 'string' } } });
const file = resolve(values.file ?? resolve(root, '..', 'motor_reglas_ap', 'reglas', 'reglas_ap.json'));
const out = resolve(values.out ?? resolve(root, 'db', 'data', 'cargar-motor-ap.sql'));

const payload = JSON.parse(readFileSync(file, 'utf8'));
const version = /^AP-base-\d+\.\d+\.\d+$/.exec(String(payload.version))?.[0];
if (!version) throw new Error('La versión del motor debe tener el formato AP-base-x.y.z.');

const motorPath = resolve(root, '..', 'motor_reglas_ap', 'src', 'motor.js');
if (existsSync(motorPath)) {
  const { ejecutarCasos } = createRequire(import.meta.url)(motorPath);
  if (typeof ejecutarCasos === 'function') {
    const { total, fallos } = ejecutarCasos(payload);
    if (fallos.length) {
      console.error(`Los casos del motor fallaron (${fallos.length} de ${total}); no se generó el script:`);
      for (const fallo of fallos) console.error(`  - ${fallo.regla ?? 'paquete'}: ${fallo.motivo}`);
      process.exit(2);
    }
    console.log(`${total} casos del motor OK.`);
  }
}

const canonical = (value) => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
const digest = createHash('sha256').update(canonical(payload)).digest('hex');
// ASCII puro: las tildes van como \uXXXX, así ninguna herramienta cambia la codificación del contenido.
const json = JSON.stringify(payload).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const literal = json.replaceAll("'", "''");

const script = `-- GENERADO por Back_FVL_AP_ReglasClinicas/scripts/generar-sql-motor.mjs. No editar a mano.
-- Motor de reglas AP ${version} - huella SHA-256 ${digest}
-- Crea o actualiza la unica fila del motor en BD_CONTROL_PRENATAL. Igual en local, dev, qas y prd. Idempotente.
-- Requiere la migracion 001_mat_parametro_valor_texto_max.sql (texto NVARCHAR(MAX)). Archivo solo ASCII.
SET XACT_ABORT ON;
SET NOCOUNT ON;
IF DB_NAME() <> N'BD_CONTROL_PRENATAL'
    THROW 51000, 'Ejecute el script sobre BD_CONTROL_PRENATAL.', 1;
IF COL_LENGTH(N'dbo.mat_parametro_valor', N'texto') <> -1
    THROW 51001, 'Aplique primero la migracion 001 (mat_parametro_valor.texto NVARCHAR(MAX)).', 1;

DECLARE @id uniqueidentifier = '${VERSION_ID}';
DECLARE @motor nvarchar(max) = N'${literal}';

BEGIN TRANSACTION;
IF NOT EXISTS (SELECT 1 FROM dbo.mat_parametro_version WHERE id = @id)
    INSERT INTO dbo.mat_parametro_version (id, app, version, fuente)
    VALUES (@id, 'AP', N'AP-motor-reglas', N'motor_reglas_ap/reglas/reglas_ap.json');
IF EXISTS (SELECT 1 FROM dbo.mat_parametro_valor WHERE version_id = @id AND codigo = '${CODE}')
    UPDATE dbo.mat_parametro_valor SET texto = @motor, referencia = N'motor_reglas_ap ${version}'
    WHERE version_id = @id AND codigo = '${CODE}';
ELSE
    INSERT INTO dbo.mat_parametro_valor (version_id, codigo, numero, texto, unidad, referencia)
    VALUES (@id, '${CODE}', NULL, @motor, N'application/json', N'motor_reglas_ap ${version}');
COMMIT;

SELECT JSON_VALUE(texto, '$.version') AS motor, LEN(texto) AS caracteres
FROM dbo.mat_parametro_valor WHERE version_id = @id AND codigo = '${CODE}';
`;
if (/[^\x00-\x7f]/.test(script)) throw new Error('El script generado debe ser ASCII.');
writeFileSync(out, script);
console.log(`Generado ${out}: ${version}, ${json.length} caracteres, huella ${digest}.`);
