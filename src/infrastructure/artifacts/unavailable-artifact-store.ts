import { ServiceError } from '../../domain/errors.js';
import type { ArtifactStore } from '../../application/ports.js';

export function createUnavailableArtifactStore(): ArtifactStore {
  return {
    readPackage: async () => {
      throw new ServiceError('unavailable', 'El almacén institucional de artefactos no está configurado.');
    },
  };
}
