/**
 * Express application for the AP clinical rules service: health checks and rule set routes.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import express from 'express';
import { randomUUID } from 'node:crypto';
import type { Environment } from './config/environment.js';
import type { RuleSetDependencies } from './application/ports.js';
import { errorHandler } from './http/error-handler.js';
import { createRuleSetRouter } from './http/rule-set.routes.js';

export function createApp(environment: Environment, dependencies: RuleSetDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_request, response, next) => {
    response.setHeader('X-Request-Id', randomUUID());
    next();
  });
  app.use(express.json({ limit: '64kb', strict: true }));
  app.get('/healthz', (_request, response) => response.status(200).json({ status: 'ok' }));
  app.get('/readyz', async (_request, response) => {
    const ready = await dependencies.isReady().catch(() => false);
    response.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not-ready' });
  });
  app.use(`${environment.servicePrefix}/ap`, createRuleSetRouter(dependencies));
  app.use(errorHandler);
  return app;
}
