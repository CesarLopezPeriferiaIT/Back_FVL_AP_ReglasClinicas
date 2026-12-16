/**
 * Publicación de paquetes de reglas AP en BD_CONTROL_PRENATAL (mat_parametro_version / mat_parametro_valor).
 * Ejecutar después de `npm run build`. Variables: AP_RULES_SQL_* (usuario con permiso de escritura),
 * AP_RESOURCE_TRUST_POLICY / AP_RESOURCE_TRUST_PATH, y para firmar AP_RULES_SIGNING_KEY_PATH + AP_RULES_SIGNING_KEY_ID.
 * AP_MOTOR_PATH apunta a motor_reglas_ap/src/motor.js (por defecto, la carpeta hermana del repositorio).
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseResourceTrustPolicy, readSqlConfig } from '../dist/src/config/environment.js';
import { runRuleSetCommand, USAGE } from '../dist/src/cli/rule-set-command.js';
import { createPackageVerifier, signPackage } from '../dist/src/infrastructure/signed-release.js';
import { createMssqlClient } from '../dist/src/infrastructure/sql/sql-client.js';
import { createSqlRuleAdmin, createSqlRuleRelease } from '../dist/src/infrastructure/sql/sql-rule-release.js';

const root = resolve(import.meta.dirname, '..');
const sqlConfig = readSqlConfig(process.env);
if (!sqlConfig) {
  console.error('Configure AP_RULES_SQL_SERVER, AP_RULES_SQL_DATABASE, AP_RULES_SQL_USER y AP_RULES_SQL_PASSWORD.\n' + USAGE);
  process.exit(1);
}
const trustPolicy = parseResourceTrustPolicy(process.env.AP_RESOURCE_TRUST_POLICY);
const verify = createPackageVerifier(trustPolicy, process.env.AP_RESOURCE_TRUST_PATH);
const keyPath = process.env.AP_RULES_SIGNING_KEY_PATH;
const keyId = process.env.AP_RULES_SIGNING_KEY_ID;
if (trustPolicy === 'signed' && (!keyPath || !keyId)) {
  console.error('Con AP_RESOURCE_TRUST_POLICY=signed se requieren AP_RULES_SIGNING_KEY_PATH y AP_RULES_SIGNING_KEY_ID.');
  process.exit(1);
}
const sign = keyPath && keyId ? (pack) => signPackage(pack, readFileSync(keyPath, 'utf8'), keyId) : undefined;
const motor = createRequire(import.meta.url)(process.env.AP_MOTOR_PATH ?? resolve(root, '..', 'motor_reglas_ap', 'src', 'motor.js'));
const client = createMssqlClient(sqlConfig);
try {
  process.exitCode = await runRuleSetCommand(process.argv.slice(2), {
    admin: createSqlRuleAdmin(client),
    release: createSqlRuleRelease(client, verify).release,
    motor,
    readJson: async (path) => JSON.parse(await readFile(path, 'utf8')),
    verify,
    sign,
    now: () => new Date(),
    newId: () => randomUUID(),
    out: (line) => console.log(line),
  });
} finally {
  await client.close();
}
