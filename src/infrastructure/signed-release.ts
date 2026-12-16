import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { RuleSetPackage } from '../domain/rule-set.js';
import { ServiceError } from '../domain/errors.js';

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

/** Verifica huella y, en modo firmado, la firma JWS EdDSA del paquete (perfil `jcs-jws`). */
export function createPackageVerifier(trustPolicy: 'pending' | 'signed', trustPath?: string) {
  if (trustPolicy === 'signed' && !trustPath) {
    throw new Error('Falta AP_RESOURCE_TRUST_PATH para publicar con firma.');
  }
  const trusted = trustPath ? loadTrust(trustPath) : undefined;
  return (pack: RuleSetPackage): void => {
    if (pack.digest.value.toLowerCase() !== sha256(canonicalJson(pack.payload))) {
      throw new ServiceError('unavailable', 'La huella de las reglas no coincide.');
    }
    if (trustPolicy === 'pending') return;
    if (!trusted) throw new ServiceError('unavailable', 'No está configurada la confianza de firma.');
    if (!pack.signature) throw new ServiceError('unavailable', 'La publicación firmada no incluye firma.');
    const { signature, ...manifest } = pack;
    const [header, payload, proof] = signature.compactJws.split('.');
    if (!header || !payload || !proof) throw new ServiceError('unavailable', 'JWS de reglas incompleto.');
    const protectedHeader: Record<string, unknown> | null = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    const expectedPayload = Buffer.from(canonicalJson(manifest)).toString('base64url');
    if (!protectedHeader || protectedHeader.alg !== 'EdDSA' || protectedHeader.kid !== signature.keyId ||
        Object.keys(protectedHeader).some((key) => !['alg', 'kid', 'typ'].includes(key)) || payload !== expectedPayload ||
        !trusted(signature.keyId, `${header}.${payload}`, Buffer.from(proof, 'base64url'))) {
      throw new ServiceError('unavailable', 'La firma o la huella de las reglas no coincide.');
    }
  };
}

/** Firma el manifiesto canónico (sin `signature`) con Ed25519 y devuelve el paquete con su JWS. */
export function signPackage(pack: RuleSetPackage, privateKeyPem: string, keyId: string): RuleSetPackage {
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('La llave de firma de reglas debe ser Ed25519.');
  const { signature: _previous, ...manifest } = pack;
  const input = [JSON.stringify({ alg: 'EdDSA', kid: keyId }), canonicalJson(manifest)]
    .map((part) => Buffer.from(part).toString('base64url')).join('.');
  const proof = sign(null, Buffer.from(input), key).toString('base64url');
  return { ...manifest, signature: { profile: 'jcs-jws', keyId, compactJws: `${input}.${proof}` } };
}
