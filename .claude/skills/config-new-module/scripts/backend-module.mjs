// The backend side of a new module, as files relative to <backendAppPath>/src/modules/<module>:
// controller/ (controller, Swagger response classes and their tests), provider/ (the Prisma
// adapter), the Nest module and the barrel. Routes answer under /api/v1 (shared/http/api-prefix.config.ts),
// so the e2e spec applies the same prefix. The controller documents every status it can answer
// (.claude/rules/backend/controller-swagger-docs.md); tests sit in __tests__/unit and
// __tests__/e2e next to the controller (.claude/rules/test-location.md).

const toPascalCase = (kebab) => kebab.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');

// From controller/__tests__/e2e/ back to src/.
const E2E_TO_SRC = '../../../../..';

function controller({ moduleName, className, auth }) {
  const jwt = auth === 'jwt';
  const swagger = [
    'ApiInternalServerErrorResponse',
    'ApiOkResponse',
    'ApiOperation',
    'ApiTags',
    ...(jwt ? ['ApiBearerAuth', 'ApiUnauthorizedResponse'] : []),
  ].sort();
  return `import { Controller, Get } from '@nestjs/common';
import { ${swagger.join(', ')} } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../shared/errors';
import { ${className}ExampleResponse } from './${moduleName}.response';

@ApiTags('${moduleName}')
${jwt ? '@ApiBearerAuth()\n' : ''}@Controller('${moduleName}')
export class ${className}Controller {
  @Get()
  @ApiOperation({ summary: 'Check that the ${moduleName} module answers' })
  @ApiOkResponse({ type: ${className}ExampleResponse })
${jwt ? "  @ApiUnauthorizedResponse({ type: ApiErrorResponse, description: 'Missing or invalid token' })\n" : ''}  @ApiInternalServerErrorResponse({ type: ApiErrorResponse, description: 'Unexpected error' })
  getExample(): ${className}ExampleResponse {
    return {
      module: '${moduleName}',
      message: '${moduleName} endpoint is working',
    };
  }
}
`;
}

const response = ({ moduleName, className }) => `import { ApiProperty } from '@nestjs/swagger';

export class ${className}ExampleResponse {
  @ApiProperty({ example: '${moduleName}' })
  module!: string;

  @ApiProperty({ example: '${moduleName} endpoint is working' })
  message!: string;
}
`;

const controllerUnitSpec = ({ moduleName, className }) => `import { ${className}Controller } from '../../${moduleName}.controller';

describe('${className}Controller', () => {
  it('answers the example payload', () => {
    expect(new ${className}Controller().getExample()).toEqual({
      module: '${moduleName}',
      message: '${moduleName} endpoint is working',
    });
  });
});
`;

function controllerE2eSpec({ moduleName, className, auth }) {
  const jwt = auth === 'jwt';
  const imports = [
    "import { INestApplication } from '@nestjs/common';",
    ...(jwt ? ["import { JwtService } from '@nestjs/jwt';"] : []),
    "import { Test } from '@nestjs/testing';",
    "import request from 'supertest';",
    "import { App } from 'supertest/types';",
    `import { AppModule } from '${E2E_TO_SRC}/app.module';`,
    `import { applyApiPrefix } from '${E2E_TO_SRC}/shared/http/api-prefix.config';`,
    ...(jwt ? [`import { JwtPayload } from '${E2E_TO_SRC}/shared/types/jwt-payload.type';`] : []),
  ];
  const tokenSetup = jwt
    ? `
    const payload: JwtPayload = { sub: 'e2e-user', name: 'E2E User', email: 'e2e@example.com' };
    token = app.get(JwtService).sign(payload);`
    : '';
  const cases = jwt
    ? `  it('GET /api/v1/${moduleName} refuses a request without a token', () => {
    return request(app.getHttpServer()).get('/api/v1/${moduleName}').expect(401);
  });

  it('GET /api/v1/${moduleName} answers the example payload with a token', () => {
    return request(app.getHttpServer())
      .get('/api/v1/${moduleName}')
      .set('Authorization', \`Bearer \${token}\`)
      .expect(200)
      .expect({ module: '${moduleName}', message: '${moduleName} endpoint is working' });
  });`
    : `  it('GET /api/v1/${moduleName} answers the example payload', () => {
    return request(app.getHttpServer())
      .get('/api/v1/${moduleName}')
      .expect(200)
      .expect({ module: '${moduleName}', message: '${moduleName} endpoint is working' });
  });`;
  return `${imports.join('\n')}

// Routes answer under /api/v1, as in main.ts. Needs what the app needs to start: Postgres running${jwt ? ' and JWT_SECRET in .env' : ''}.
describe('${className}Controller (e2e)', () => {
  let app: INestApplication<App>;
${jwt ? '  let token: string;\n' : ''}
  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    applyApiPrefix(app);
    await app.init();${tokenSetup}
  });

  afterEach(async () => {
    await app.close();
  });

${cases}
});
`;
}

const prismaAdapter = ({ className }) => `import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../db/prisma.service';

// Implements the module's repository and query contracts (see prisma-adapter-mapping).
@Injectable()
export class ${className}Prisma {
  constructor(private readonly prisma: PrismaService) {}

  get client() {
    return this.prisma.client;
  }
}
`;

const nestModule = ({ moduleName, className }) => `import { Module } from '@nestjs/common';
import { DbModule } from '../../db/db.module';
import { ${className}Controller } from './controller/${moduleName}.controller';
import { ${className}Prisma } from './provider/${moduleName}.prisma';

@Module({
  imports: [DbModule],
  controllers: [${className}Controller],
  providers: [${className}Prisma],
  exports: [${className}Prisma],
})
export class ${className}Module {}
`;

/** { relative path: content } for the backend module, by the project's auth answer. */
export function renderBackendModuleFiles({ moduleName, auth }) {
  if (auth !== 'jwt' && auth !== 'none') throw new Error(`auth must be "jwt" or "none" (got "${auth}")`);
  const ctx = { moduleName, className: toPascalCase(moduleName), auth };
  return {
    [`controller/${moduleName}.controller.ts`]: controller(ctx),
    [`controller/${moduleName}.response.ts`]: response(ctx),
    [`controller/__tests__/unit/${moduleName}.controller.spec.ts`]: controllerUnitSpec(ctx),
    [`controller/__tests__/e2e/${moduleName}.controller.e2e-spec.ts`]: controllerE2eSpec(ctx),
    [`provider/${moduleName}.prisma.ts`]: prismaAdapter(ctx),
    [`${moduleName}.module.ts`]: nestModule(ctx),
    'index.ts': `export * from './${moduleName}.module';\n`,
  };
}
