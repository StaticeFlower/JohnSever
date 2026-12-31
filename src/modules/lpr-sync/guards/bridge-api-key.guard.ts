import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../../../common/errors/api-error.js';
import {
  BRIDGE_API_KEY_HEADER,
  LPR_SYNC_STORE,
  hashBridgeApiKey,
  safeCompareHexHashes,
} from '../lpr-sync.constants.js';
import type {
  LprBridgeCredentialRecord,
  LprSyncStore,
} from '../lpr-sync.types.js';

export interface BridgeAuthenticatedRequest extends Request {
  bridgeCredential?: LprBridgeCredentialRecord;
}

@Injectable()
export class BridgeApiKeyGuard implements CanActivate {
  constructor(
    @Inject(LPR_SYNC_STORE) private readonly store: LprSyncStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<BridgeAuthenticatedRequest>();
    const rawHeader = req.headers[BRIDGE_API_KEY_HEADER];
    const apiKey = Array.isArray(rawHeader)
      ? rawHeader[0]?.trim()
      : typeof rawHeader === 'string'
        ? rawHeader.trim()
        : '';

    if (!apiKey) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'กรุณาระบุ X-Bridge-Api-Key ให้ถูกต้อง',
      );
    }

    const rawLotId = req.params?.lotId;
    const lotId = Array.isArray(rawLotId) ? rawLotId[0] : rawLotId;
    if (!lotId || lotId.trim().length === 0) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'ไม่พบรหัสลานจอดรถสำหรับการยืนยันตัวตน Bridge',
      );
    }

    const incomingHash = hashBridgeApiKey(apiKey);
    const lotCredential = await this.store.findCredentialByLotId(lotId);

    if (
      lotCredential &&
      lotCredential.isActive &&
      safeCompareHexHashes(lotCredential.apiKeyHash, incomingHash)
    ) {
      req.bridgeCredential = lotCredential;
      return true;
    }

    // Check whether the provided API key belongs to a different lot -> 403 FORBIDDEN
    const foreignCredential = await this.store.findCredentialByKeyHash(incomingHash);
    if (foreignCredential && foreignCredential.isActive && foreignCredential.lotId !== lotId) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        'Bridge API Key นี้ไม่ได้รับอนุญาตให้เข้าถึงลานจอดรถที่ระบุ',
      );
    }

    throw new ApiError(
      HttpStatus.UNAUTHORIZED,
      'UNAUTHORIZED',
      'Bridge API Key ไม่ถูกต้องหรือถูกปิดใช้งาน',
    );
  }
}
