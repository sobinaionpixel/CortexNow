import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { TokenService } from '@nestjs/authentication';
import { CredentialsService } from '../src/auth/credentials.service.js';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).overrideProvider(CredentialsService).useValue({
      findById: async (id: string) => id === 'test-admin' ? { id, role: 'SUPER_ADMIN', name: 'Test', email: 'test@example.com' } : null,
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('rejects anonymous requests to /', () => request(app.getHttpServer()).get('/').expect(401));

  it('serves / to a signed-in user', async () => {
    const { accessToken } = await app.get(TokenService).issue('test-admin', { method: 'password' });
    return request(app.getHttpServer())
      .get('/')
      .set('Authorization', 'Bearer ' + accessToken)
      .expect(200)
      .expect('Hello World!');
  });

  afterEach(async () => {
    await app.close();
  });
});
