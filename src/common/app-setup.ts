import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './filters/api-exception.filter.js';

export interface ConfigureAppOptions {
  registerGlobalFilter?: boolean;
}

export function resolveWebOrigin(envOrigin = process.env.WEB_ORIGIN): string | string[] {
  if (!envOrigin || envOrigin.trim().length === 0) {
    return 'http://localhost:3000';
  }
  const origins = envOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return origins.length === 1 ? origins[0] : origins;
}

export function configureApp(
  app: INestApplication,
  options: ConfigureAppOptions = {},
): void {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.enableCors({
    origin: resolveWebOrigin(),
    credentials: true,
  });

  if (options.registerGlobalFilter) {
    app.useGlobalFilters(new ApiExceptionFilter());
  }
}
