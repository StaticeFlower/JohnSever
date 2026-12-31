import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../../../common/errors/api-error.js';
import { SESSION_COOKIE_NAME } from '../identity.constants.js';
import type { CurrentUserPayload } from '../identity.schemas.js';
import { IdentityService } from '../identity.service.js';

export interface AuthenticatedRequest extends Request {
  user: CurrentUserPayload;
  authSession: {
    sessionId: string;
  };
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly identityService: IdentityService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[SESSION_COOKIE_NAME];

    const authenticated = await this.identityService.authenticateSessionToken(
      typeof rawToken === 'string' ? rawToken : undefined,
    );

    request.user = authenticated.user;
    request.authSession = { sessionId: authenticated.sessionId };
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUserPayload => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'กรุณาเข้าสู่ระบบก่อนใช้งาน',
      );
    }
    return request.user;
  },
);
