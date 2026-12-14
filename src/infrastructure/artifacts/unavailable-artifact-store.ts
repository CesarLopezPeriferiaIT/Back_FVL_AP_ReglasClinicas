/**
 * Artifact store that fails closed when no institutional storage is configured.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { ServiceError } from '../../domain/errors.js';
import type { ArtifactStore } from '../../application/ports.js';

export function createUnavailableArtifactStore(): ArtifactStore {
  return {
    readPackage: async () => {
      throw new ServiceError('unavailable', 'El almacén institucional de artefactos no está configurado.');
    },
  };
}
