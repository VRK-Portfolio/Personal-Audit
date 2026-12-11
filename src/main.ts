import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ApiExceptionFilter } from './common/filters/http-exception.filter.js';
import cookieParser from 'cookie-parser';
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );
  
    app.enableCors({
    origin: ['http://localhost:5173', 'https://personal-audit.vijayrameshkumar.dev'],
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: 'Content-Type, Accept, Authorization',
  });
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
  
  await app.listen(process.env.PORT ?? 8000);
}
void bootstrap().catch((error: unknown) => {
  Logger.error(
    'Application startup failed',
    error instanceof Error ? error.stack : String(error),
    'Bootstrap',
  );
  process.exit(1);
});
