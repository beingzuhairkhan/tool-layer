import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as express from 'express';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(express.json());
  app.use((error: any, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    if (error instanceof SyntaxError) {
      response.status(400).json({
        ok: false,
        error: { code: 'invalid_request', message: 'Request body must be valid JSON' }
      });
      return;
    }
    next(error);
  });
  app.enableCors();
  await app.listen(process.env.PORT ? Number(process.env.PORT) : 3000);
}
bootstrap();
