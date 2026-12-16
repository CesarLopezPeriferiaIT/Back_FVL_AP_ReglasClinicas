import type { SqlClient, SqlExecutor, SqlParam } from '../../src/infrastructure/sql/sql-client.js';

/** Doble en memoria de las tablas mat_parametro_* y mat_auditoria con sus restricciones de unicidad. */
interface VersionRow {
  id: string; app: string; version: string; fuente: string;
  aprobador_id: string | null; aprobado_en: Date | null; vigente_desde: Date | null; huella: Buffer | null;
}
interface ValueRow { texto: string | null; unidad: string | null; referencia: string }

export interface FakeSql extends SqlClient {
  versions: Map<string, VersionRow>;
  values: Map<string, ValueRow>;
  audits: { accion: string; objeto: string; usuario: string }[];
  users: Map<string, { uuid: string; estado: string }>;
  auditTable: boolean;
  statements: string[];
  closed: number;
}

const key = (id: string, code: string) => `${id.toLowerCase()}|${code}`;
const sqlError = (number: number) => Object.assign(new Error('violación de unicidad'), { number });

export function createFakeSql(now: () => Date = () => new Date()): FakeSql {
  const fake = {
    versions: new Map<string, VersionRow>(),
    values: new Map<string, ValueRow>(),
    audits: [] as FakeSql['audits'],
    users: new Map<string, { uuid: string; estado: string }>(),
    auditTable: true,
    statements: [] as string[],
    closed: 0,
  };
  const value = (id: string, code: string) => fake.values.get(key(id, code))?.texto ?? null;
  const stateRow = (row: VersionRow) => ({
    id: row.id.toUpperCase(), version: row.version, vigente_desde: row.vigente_desde,
    paquete: value(row.id, 'AP.REGLAS.PAQUETE'), autor: value(row.id, 'AP.REGLAS.AUTOR'),
    aprobacion: value(row.id, 'AP.REGLAS.APROBACION'), revocacion: value(row.id, 'AP.REGLAS.REVOCACION'),
  });

  const executor: SqlExecutor = {
    async query<T>(statement: string, params: readonly SqlParam[] = []): Promise<T[]> {
      fake.statements.push(statement);
      const p = Object.fromEntries(params.map((param) => [param.name, param.value])) as Record<string, any>;
      const s = statement.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT v.id, v.version')) {
        if (s.includes('WHERE v.id = @id')) {
          const row = fake.versions.get(String(p.id).toLowerCase());
          return (row && row.app === 'AP' ? [stateRow(row)] : []) as T[];
        }
        const ap = [...fake.versions.values()].filter((row) => row.app === 'AP' && value(row.id, 'AP.REGLAS.PAQUETE') !== null);
        if (s.includes('ORDER BY CASE')) {
          return ap.sort((a, b) => (a.vigente_desde ? 1 : 0) - (b.vigente_desde ? 1 : 0) ||
            (b.vigente_desde?.getTime() ?? 0) - (a.vigente_desde?.getTime() ?? 0)).map(stateRow) as T[];
        }
        return ap.filter((row) => row.vigente_desde && row.vigente_desde.getTime() <= now().getTime() &&
          value(row.id, 'AP.REGLAS.REVOCACION') === null)
          .sort((a, b) => b.vigente_desde!.getTime() - a.vigente_desde!.getTime()).slice(0, 1).map(stateRow) as T[];
      }
      if (s.startsWith('INSERT INTO dbo.mat_parametro_version')) {
        if ([...fake.versions.values()].some((row) => row.app === 'AP' && row.version === p.version)) throw sqlError(2627);
        fake.versions.set(String(p.id).toLowerCase(), { id: String(p.id).toLowerCase(), app: 'AP', version: p.version, fuente: p.fuente,
          aprobador_id: null, aprobado_en: null, vigente_desde: null, huella: null });
        return [];
      }
      if (s.startsWith('INSERT INTO dbo.mat_parametro_valor')) {
        if (!fake.versions.has(String(p.id).toLowerCase())) throw new Error('FK_mat_parametro_valor_1');
        if (fake.values.has(key(p.id, p.codigo))) throw sqlError(2627);
        fake.values.set(key(p.id, p.codigo), { texto: p.texto, unidad: p.unidad, referencia: p.referencia });
        return [];
      }
      if (s.startsWith('SELECT OBJECT_ID')) return [{ existe: fake.auditTable ? 1 : null }] as T[];
      if (s.startsWith('INSERT INTO dbo.mat_auditoria')) {
        fake.audits.push({ accion: p.accion, objeto: String(p.objeto).toLowerCase(), usuario: String(p.usuario).toLowerCase() });
        return [];
      }
      if (s.startsWith('UPDATE dbo.mat_parametro_version')) {
        const row = fake.versions.get(String(p.id).toLowerCase());
        if (!row || row.vigente_desde) return [];
        if ([...fake.versions.values()].some((other) => other.app === row.app && other.vigente_desde?.getTime() === (p.desde as Date).getTime())) {
          throw sqlError(2601);
        }
        Object.assign(row, { aprobador_id: p.aprobador, aprobado_en: p.aprobado, vigente_desde: p.desde, huella: p.huella });
        return [];
      }
      if (s.startsWith('UPDATE dbo.mat_parametro_valor')) {
        const row = fake.values.get(key(p.id, 'AP.REGLAS.PAQUETE'));
        if (row) row.texto = p.texto;
        return [];
      }
      if (s.startsWith('SELECT uuid FROM dbo.usuario')) {
        const user = fake.users.get(String(p.email));
        return (user && user.estado === 'A' ? [{ uuid: user.uuid.toUpperCase() }] : []) as T[];
      }
      if (s.startsWith('SELECT TOP (0)')) return [];
      throw new Error('Consulta no soportada por el doble: ' + s.slice(0, 80));
    },
  };

  return Object.assign(fake, {
    query: executor.query,
    async transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const versions = new Map([...fake.versions].map(([id, row]) => [id, { ...row }]));
      const values = new Map([...fake.values].map(([id, row]) => [id, { ...row }]));
      const audits = [...fake.audits];
      try {
        return await work(executor);
      } catch (error) {
        fake.versions = versions;
        fake.values = values;
        fake.audits = audits;
        throw error;
      }
    },
    async close() { fake.closed += 1; },
  });
}
