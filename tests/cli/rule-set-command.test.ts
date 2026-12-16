import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildDraftPackage, runRuleSetCommand, USAGE, type MotorPort } from '../../src/cli/rule-set-command.js';
import type { RuleSetPackage } from '../../src/domain/rule-set.js';
import { createSqlRuleAdmin, createSqlRuleRelease } from '../../src/infrastructure/sql/sql-rule-release.js';
import { createFakeSql } from '../support/fake-sql.js';

const require = createRequire(import.meta.url);
const motorPath = resolve(process.cwd(), '..', 'motor_reglas_ap', 'src', 'motor.js');
const realMotor = require(motorPath) as MotorPort & { configuracion: Record<string, unknown> };

const people = { autora: randomUUID(), clinico: randomUUID(), publicador: randomUUID() };

function setup(options: { motor?: MotorPort; sign?: (pack: RuleSetPackage) => RuleSetPackage; files?: Record<string, unknown> } = {}) {
  const sql = createFakeSql();
  for (const [name, uuid] of Object.entries(people)) sql.users.set(`${name}@fvl.org`, { uuid, estado: 'A' });
  const out: string[] = [];
  let clock = Date.parse('2026-12-16T12:00:00Z');
  const verify = (_pack: RuleSetPackage) => undefined;
  const deps = {
    admin: createSqlRuleAdmin(sql),
    release: createSqlRuleRelease(sql, verify).release,
    motor: options.motor ?? realMotor,
    readJson: async (path: string) => {
      if (!(path in (options.files ?? {}))) throw new Error('ENOENT ' + path);
      return options.files![path];
    },
    verify,
    sign: options.sign,
    now: () => new Date(clock += 60_000),
    newId: () => randomUUID(),
    out: (line: string) => { out.push(line); },
  };
  return { sql, out, run: (...argv: string[]) => runRuleSetCommand(argv, deps) };
}

const idFrom = (out: string[]) => /Borrador ([0-9a-f-]{36})/.exec(out.join('\n'))![1]!;

test('flujo completo con el motor real: borrador, aprobación, publicación, lista y revocación', async () => {
  let signed = 0;
  const { sql, out, run } = setup({ files: { 'reglas.json': realMotor.configuracion }, sign: (pack) => { signed += 1; return pack; } });
  assert.equal(await run('draft', '--file', 'reglas.json', '--author', 'autora@fvl.org', '--source', 'Acta 12'), 0);
  const id = idFrom(out);
  assert.match(out.at(-1)!, /casos OK/);
  assert.equal(await run('approve', '--id', id, '--approver', 'clinico@fvl.org', '--reference', 'ACTA-2026-12'), 0);
  assert.equal(await run('publish', '--id', id, '--publisher', 'publicador@fvl.org'), 0);
  assert.equal(signed, 1);
  const stored = JSON.parse(sql.values.get(`${id}|AP.REGLAS.PAQUETE`)!.texto!) as RuleSetPackage;
  assert.equal(stored.siteId, '*');
  assert.equal(stored.evaluatorCompatibility.minimumVersion, '1.0.0');
  assert.equal(stored.evaluatorCompatibility.maximumVersion, '1.999.999');
  assert.equal(await run('list'), 0);
  assert.match(out.at(-1)!, new RegExp(`${id}.*published`));
  assert.equal(await run('revoke', '--id', id, '--by', 'publicador@fvl.org', '--reason', 'ERROR_UMBRAL'), 0);
  assert.match(out.at(-1)!, /revocada/);
});

test('publicación programada y fechas inválidas', async () => {
  const { out, run } = setup({ files: { 'reglas.json': realMotor.configuracion } });
  await run('draft', '--file', 'reglas.json', '--author', 'autora@fvl.org');
  const id = idFrom(out);
  await run('approve', '--id', id, '--approver', 'clinico@fvl.org', '--reference', 'ACTA');
  assert.equal(await run('publish', '--id', id, '--publisher', 'publicador@fvl.org', '--from', 'mañana'), 2);
  assert.match(out.at(-1)!, /--from debe ser una fecha/);
  assert.equal(await run('publish', '--id', id, '--publisher', 'publicador@fvl.org', '--from', '2027-01-01T05:00:00Z', '--until', '2030-01-01T00:00:00Z'), 0);
  assert.match(out.at(-1)!, /vigente desde 2027-01-01T05:00:00.000Z/);
});

test('el borrador no se guarda si fallan los casos del motor o el archivo no es válido', async () => {
  const failing: MotorPort = { VERSION_EVALUADOR: '1.0.0', ejecutarCasos: () => ({ total: 2, fallos: [{ regla: 'AP-006', motivo: 'Se disparó AP-007.' }, { regla: null, motivo: 'x' }] }) };
  const { sql, out, run } = setup({ motor: failing, files: { 'reglas.json': realMotor.configuracion, 'lista.json': [] } });
  assert.equal(await run('draft', '--file', 'reglas.json', '--author', 'autora@fvl.org'), 2);
  assert.match(out.join('\n'), /AP-006: Se disparó AP-007/);
  assert.match(out.join('\n'), /paquete: x/);
  assert.equal(sql.versions.size, 0);
  assert.equal(await run('draft', '--file', 'lista.json', '--author', 'autora@fvl.org'), 2);
  assert.equal(await run('draft', '--author', 'autora@fvl.org'), 2);
  assert.match(out.at(-1)!, /Falta --file/);
  assert.equal(await run('draft', '--file', 'no-existe.json', '--author', 'autora@fvl.org'), 1);
});

test('reglas de identidad: autor desconocido, aprobador igual al autor y publicación sin aprobación', async () => {
  const { out, run } = setup({ files: { 'reglas.json': realMotor.configuracion } });
  assert.equal(await run('draft', '--file', 'reglas.json', '--author', 'nadie@fvl.org'), 2);
  await run('draft', '--file', 'reglas.json', '--author', 'autora@fvl.org');
  const id = idFrom(out);
  assert.equal(await run('publish', '--id', id, '--publisher', 'publicador@fvl.org'), 2);
  assert.match(out.at(-1)!, /aprobación clínica previa/);
  assert.equal(await run('approve', '--id', id, '--approver', 'autora@fvl.org', '--reference', 'ACTA'), 2);
  await run('approve', '--id', id, '--approver', 'clinico@fvl.org', '--reference', 'ACTA');
  assert.equal(await run('publish', '--id', id, '--publisher', 'clinico@fvl.org'), 2);
});

test('lista vacía, comando desconocido y versión de reglas inválida', async () => {
  const { out, run } = setup();
  assert.equal(await run('list'), 0);
  assert.equal(out.at(-1), 'No hay versiones de reglas AP.');
  assert.equal(await run('ayuda'), 1);
  assert.equal(out.at(-1), USAGE);
  assert.throws(() => buildDraftPackage({ version: '1.0' }, realMotor, randomUUID(), new Date()), /AP-base-x.y.z/);
  assert.throws(() => buildDraftPackage({ version: 'AP-base-1.0.0' }, realMotor, randomUUID(), new Date(), 'uno'), /--min-app/);
});
