import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../../app.module';
import { applyApiPrefix } from '../../shared/http/api-prefix.config';
import { JwtPayload } from '../../shared/types/jwt-payload.type';

// Routes answer under /api/v1, as in main.ts, and sit behind the global JWT guard unless marked @Public().
describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let token: string;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    applyApiPrefix(app);
    await app.init();

    // Signed with the app's own JwtService, so it uses the JWT_SECRET the app reads.
    const payload: JwtPayload = {
      sub: 'e2e-user',
      name: 'E2E User',
      email: 'e2e@example.com',
    };
    token = app.get(JwtService).sign(payload);
  });

  it('/api/v1 (GET) without a token is refused', () => {
    return request(app.getHttpServer()).get('/api/v1').expect(401);
  });

  it('/api/v1 (GET) with an invalid token is refused', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .set('Authorization', 'Bearer not-a-valid-token')
      .expect(401);
  });

  it('/api/v1 (GET) with a valid token', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect('Hello World!');
  });

  afterEach(async () => {
    await app.close();
  });
});
