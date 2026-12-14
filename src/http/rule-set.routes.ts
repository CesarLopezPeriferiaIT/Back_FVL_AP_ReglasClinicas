/**
 * Routes that return the current rule set and a rule set package.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { Router } from 'express';
import type { RuleSetDependencies } from '../application/ports.js';
import { getCurrentRuleSet } from '../application/get-current-rule-set.js';
import { getRuleSetById } from '../application/get-rule-set-by-id.js';
import { ServiceError } from '../domain/errors.js';
import { sendFailure } from './error-handler.js';

function readCredentials(authorization: string | undefined): string | undefined {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1];
}

function requiredSiteId(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) {
    throw new ServiceError('invalid', 'El parámetro siteId es obligatorio y debe tener máximo 64 caracteres.');
  }
  return value;
}

export function createRuleSetRouter(dependencies: RuleSetDependencies): Router {
  const router = Router();

  router.get('/rule-sets/current', async (request, response) => {
    try {
      const siteId = requiredSiteId(request.query.siteId);
      const reference = await getCurrentRuleSet(
        dependencies,
        siteId,
        readCredentials(request.header('authorization')),
        request.header('X-API-Key'),
      );
      response.setHeader('Cache-Control', 'no-store');
      response.json({ message: 'Paquete vigente consultado.', error: false, code: 'OK', data: reference });
    } catch (error) {
      sendFailure(response, request, error);
    }
  });

  router.get('/rule-sets/:ruleSetId', async (request, response) => {
    try {
      const siteId = requiredSiteId(request.query.siteId);
      const ruleSet = await getRuleSetById(
        dependencies,
        request.params.ruleSetId ?? '',
        siteId,
        readCredentials(request.header('authorization')),
        request.header('X-API-Key'),
      );
      response.setHeader('Cache-Control', 'no-store');
      response.json({ message: 'Paquete consultado.', error: false, code: 'OK', data: ruleSet });
    } catch (error) {
      sendFailure(response, request, error);
    }
  });

  return router;
}
