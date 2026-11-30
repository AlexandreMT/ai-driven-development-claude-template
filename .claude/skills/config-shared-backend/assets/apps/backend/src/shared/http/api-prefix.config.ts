import { INestApplication, VersioningType } from '@nestjs/common';

export const API_PREFIX = 'api';
export const API_DEFAULT_VERSION = '1';

/**
 * Every route answers under /api/v1 (`GET /tasks` becomes `GET /api/v1/tasks`). A controller or a
 * route moves to another version with `@Version('2')` or `@Controller({ path, version: '2' })`.
 * main.ts and the e2e specs call it before the app starts, so the tests hit the real paths;
 * main.ts calls it before building the Swagger document, so /docs lists the prefixed paths.
 */
export function applyApiPrefix(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_DEFAULT_VERSION });
}
