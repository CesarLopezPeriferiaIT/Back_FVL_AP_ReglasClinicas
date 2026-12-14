/**
 * Canonical JSON, SHA-256 digest and trusted key loading for signed releases.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return '{' + entries.map(([key, item]) => JSON.stringify(key) + ':' + canonicalJson(item)).join(',') + '}';
}

export const sha256 = (bytes: string | Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export function loadTrust(path: string) {
  const pemById: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!pemById || typeof pemById !== 'object' || Array.isArray(pemById)) {
    throw new Error('El almacén de confianza AP debe ser un mapa de identificadores a llaves públicas.');
  }
  const keys = new Map(Object.entries(pemById).map(([id, pem]) => {
    if (typeof pem !== 'string' || !pem.startsWith('-----BEGIN PUBLIC KEY-----')) {
      throw new Error('Se requiere una llave pública PEM.');
    }
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('El perfil configurado requiere Ed25519.');
    return [id, key] as const;
  }));
  if (!keys.size) throw new Error('El almacén de confianza AP está vacío.');
  return (keyId: string, bytes: string, signature: Buffer): boolean => {
    const key = keys.get(keyId);
    return key !== undefined && verify(null, Buffer.from(bytes, 'utf8'), key, signature);
  };
}
