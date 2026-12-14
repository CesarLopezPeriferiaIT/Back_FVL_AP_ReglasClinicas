/**
 * Entry point that reads the configuration and starts the AP clinical rules service.
 *
 * @author Jhon E. Perez Y. <jhonperez@cbit-online.com>
 * @version 1.0.0
 */
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { readEnvironment } from './config/environment.js';
import { createDependencies } from './infrastructure/dependencies.js';

const environment = readEnvironment();
const app = createApp(environment, createDependencies(environment));
const server = createServer(app);
server.requestTimeout = environment.requestTimeoutMs;
server.headersTimeout = Math.max(environment.requestTimeoutMs + 1000, 2000);
server.listen(environment.port, environment.host, () => {
  console.log(`Back_FVL_AP_ReglasClinicas escuchando en ${environment.host}:${environment.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close((error) => {
    if (error) {
      console.error('Error durante el cierre ordenado del servidor.');
      process.exitCode = 1;
    }
  }));
}
