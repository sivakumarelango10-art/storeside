import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProductMedia } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ALLOWED_MEDIA_MIME_TYPES,
  buildStoragePublicUrl,
  MAX_MEDIA_FILE_SIZE_BYTES,
  MIME_TYPE_EXTENSIONS,
  toSafeNullableNumber,
} from '../catalog/catalog.utils';
import { SupabaseService } from '../supabase/supabase.service';
import {
  CreateMediaUploadUrlDto,
  MediaUploadUrlResponseDto,
  RegisterMediaDto,
  ReorderMediaDto,
  UpdateMediaDto,
} from './dto/media.dto';
import { ProductMediaDto } from './dto/product-response.dto';
import { mapMedia } from './products.mapper';

const MEDIA_FILE_SEGMENT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}\.(jpg|jpeg|png|webp)$/i;
const ALLOWED_EXTENSIONS_BY_MIME: Record<string, ReadonlySet<string>> = {
  'image/jpeg': new Set(['jpg', 'jpeg']),
  'image/png': new Set(['png']),
  'image/webp': new Set(['webp']),
};

function assertExtensionMatchesMimeType(storagePath: string, mimeType: string): void {
  const ext = storagePath.split('.').pop()?.toLowerCase() ?? '';
  const allowed = ALLOWED_EXTENSIONS_BY_MIME[mimeType];
  if (!allowed || !allowed.has(ext)) {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Storage path file extension does not match declared mimeType',
    });
  }
}

/**
 * Validates that a product media storage path is strictly scoped under `stores/{storeId}/products/{productId}/`
 * with no path traversal, control sequences, or disallowed file extensions.
 */
export function assertValidProductMediaPath(
  storeId: string,
  productId: string,
  storagePath: string,
): void {
  if (
    storagePath.includes('..') ||
    storagePath.startsWith('/') ||
    storagePath.includes('\\') ||
    storagePath.includes('?') ||
    storagePath.includes('#')
  ) {
    throw new BadRequestException({
      code: ERROR_CODES.INVALID_STORAGE_PATH,
      message: 'Storage path contains disallowed traversal or query characters',
    });
  }

  const expectedPrefix = `stores/${storeId}/products/${productId}/`;
  if (!storagePath.startsWith(expectedPrefix) || storagePath.length <= expectedPrefix.length) {
    throw new BadRequestException({
      code: ERROR_CODES.INVALID_STORAGE_PATH,
      message: 'Storage path must reside within the store and product media prefix',
    });
  }

  const fileSegment = storagePath.slice(expectedPrefix.length);
  if (!MEDIA_FILE_SEGMENT_PATTERN.test(fileSegment)) {
    throw new BadRequestException({
      code: ERROR_CODES.INVALID_STORAGE_PATH,
      message:
        'Storage path filename must be a clean image filename ending in jpg, jpeg, png, or webp',
    });
  }
}

function sanitizeBaseFileStem(fileName: string): string {
  const withoutDirs = fileName.split(/[\\/]/).pop() ?? 'image';
  const stem = withoutDirs.replace(/\.[^.]+$/, '');
  const cleaned = stem
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'media';
}

function toMediaAuditSnapshot(media: ProductMedia): Record<string, unknown> {
  return {
    id: media.id,
    productId: media.productId,
    storagePath: media.storagePath,
    mimeType: media.mimeType,
    sizeBytes: toSafeNullableNumber(media.sizeBytes),
    sortOrder: media.sortOrder,
    isPrimary: media.isPrimary,
  };
}

/**
 * Manages product media signed uploads, metadata registration, primary image transitions, and reordering.
 */
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly supabaseService: SupabaseService,
    private readonly configService: ConfigService<ValidatedEnv, true>,
  ) {}

  private getMediaConfig(): { supabaseUrl: string | undefined; bucket: string } {
    return {
      supabaseUrl: this.configService.get('SUPABASE_URL', { infer: true }),
      bucket: this.configService.get('SUPABASE_STORAGE_BUCKET_MEDIA', { infer: true }),
    };
  }

  async listMedia(storeId: string, productId: string): Promise<ProductMediaDto[]> {
    await this.assertProductExists(this.prisma, storeId, productId);
    const { supabaseUrl, bucket } = this.getMediaConfig();

    const rows = await this.prisma.productMedia.findMany({
      where: { storeId, productId },
      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    return rows.map((row) => mapMedia(row, supabaseUrl, bucket));
  }

  async createUploadUrl(
    actorId: string,
    storeId: string,
    productId: string,
    dto: CreateMediaUploadUrlDto,
    auditMeta: RequestAuditMeta,
  ): Promise<MediaUploadUrlResponseDto> {
    if (!ALLOWED_MEDIA_MIME_TYPES.has(dto.mimeType)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Unsupported media MIME type',
      });
    }
    if (dto.sizeBytes <= 0 || dto.sizeBytes > MAX_MEDIA_FILE_SIZE_BYTES) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `Media sizeBytes must be between 1 and ${MAX_MEDIA_FILE_SIZE_BYTES} bytes`,
      });
    }

    await this.assertProductExists(this.prisma, storeId, productId);

    const ext = MIME_TYPE_EXTENSIONS[dto.mimeType] ?? 'webp';
    const stem = sanitizeBaseFileStem(dto.fileName);
    const storagePath = `stores/${storeId}/products/${productId}/${randomUUID()}-${stem}.${ext}`;
    const { supabaseUrl, bucket } = this.getMediaConfig();

    let signedData: { signedUrl: string; token: string; path: string } | null = null;
    try {
      const adminClient = await this.supabaseService.createAdminClient();
      const result = await adminClient.storage.from(bucket).createSignedUploadUrl(storagePath);
      if (result.error || !result.data) {
        this.logger.warn(
          `Signed upload URL creation failed for store=${storeId} product=${productId}: ${result.error?.message ?? 'empty response'}`,
        );
        throw new BadGatewayException({
          code: ERROR_CODES.MEDIA_STORAGE_ERROR,
          message: 'Failed to create signed upload URL from storage provider',
        });
      }
      signedData = result.data;
    } catch (error: unknown) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.warn(
        `Storage client unavailable when requesting signed upload URL for store=${storeId} product=${productId}`,
      );
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Media storage service is not configured',
      });
    }

    // Never persist signed upload tokens or signed URLs in audit logs
    await this.auditService.record({
      storeId,
      actorId,
      action: 'product_media.upload_url_requested',
      resourceType: 'product_media',
      resourceId: productId,
      afterData: {
        productId,
        bucket,
        storagePath,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
      },
      ...auditMeta,
    });

    return {
      bucket,
      storagePath,
      uploadUrl: signedData.signedUrl,
      token: signedData.token,
      publicUrl: buildStoragePublicUrl(supabaseUrl, bucket, storagePath),
    };
  }

  async registerMedia(
    actorId: string,
    storeId: string,
    productId: string,
    dto: RegisterMediaDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductMediaDto> {
    assertValidProductMediaPath(storeId, productId, dto.storagePath);

    if (!ALLOWED_MEDIA_MIME_TYPES.has(dto.mimeType)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Unsupported media MIME type',
      });
    }
    assertExtensionMatchesMimeType(dto.storagePath, dto.mimeType);
    if (dto.sizeBytes <= 0 || dto.sizeBytes > MAX_MEDIA_FILE_SIZE_BYTES) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `Media sizeBytes must be between 1 and ${MAX_MEDIA_FILE_SIZE_BYTES} bytes`,
      });
    }

    const { supabaseUrl, bucket } = this.getMediaConfig();

    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertProductExists(tx, storeId, productId);

      const duplicatePath = await tx.productMedia.findFirst({
        where: { storeId, productId, storagePath: dto.storagePath },
        select: { id: true },
      });
      if (duplicatePath) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Media storagePath is already registered on this product',
        });
      }

      const existingCount = await tx.productMedia.count({
        where: { storeId, productId },
      });
      const shouldBePrimary = Boolean(dto.isPrimary) || existingCount === 0;

      if (shouldBePrimary) {
        await tx.productMedia.updateMany({
          where: { storeId, productId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const row = await tx.productMedia.create({
        data: {
          storeId,
          productId,
          storagePath: dto.storagePath,
          altText: dto.altText ?? null,
          mimeType: dto.mimeType,
          sizeBytes: BigInt(dto.sizeBytes),
          sortOrder: dto.sortOrder ?? existingCount,
          isPrimary: shouldBePrimary,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product_media.created',
          resourceType: 'product_media',
          resourceId: row.id,
          afterData: toMediaAuditSnapshot(row),
          ...auditMeta,
        },
        tx,
      );

      return row;
    });

    return mapMedia(created, supabaseUrl, bucket);
  }

  async updateMedia(
    actorId: string,
    storeId: string,
    productId: string,
    mediaId: string,
    dto: UpdateMediaDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductMediaDto> {
    if (dto.altText === undefined && dto.sortOrder === undefined && dto.isPrimary === undefined) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one media field must be provided',
      });
    }

    const { supabaseUrl, bucket } = this.getMediaConfig();

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.assertProductExists(tx, storeId, productId);

      const existing = await tx.productMedia.findFirst({
        where: { id: mediaId, storeId, productId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product media item not found in this store',
        });
      }

      if (dto.isPrimary === false && existing.isPrimary) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Promote another media item with isPrimary=true instead of clearing it directly',
        });
      }

      if (dto.isPrimary === true && !existing.isPrimary) {
        await tx.productMedia.updateMany({
          where: { storeId, productId, isPrimary: true, id: { not: existing.id } },
          data: { isPrimary: false },
        });
      }

      const row = await tx.productMedia.update({
        where: { id: existing.id },
        data: {
          ...(dto.altText !== undefined ? { altText: dto.altText } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isPrimary !== undefined ? { isPrimary: dto.isPrimary } : {}),
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product_media.updated',
          resourceType: 'product_media',
          resourceId: row.id,
          beforeData: toMediaAuditSnapshot(existing),
          afterData: toMediaAuditSnapshot(row),
          ...auditMeta,
        },
        tx,
      );

      return row;
    });

    return mapMedia(updated, supabaseUrl, bucket);
  }

  async reorderMedia(
    actorId: string,
    storeId: string,
    productId: string,
    dto: ReorderMediaDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductMediaDto[]> {
    const { supabaseUrl, bucket } = this.getMediaConfig();

    const rows = await this.prisma.$transaction(async (tx) => {
      await this.assertProductExists(tx, storeId, productId);

      const existing = await tx.productMedia.findMany({
        where: { storeId, productId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });

      const existingIds = new Set(existing.map((m) => m.id));
      for (const id of dto.mediaIds) {
        if (!existingIds.has(id)) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'One or more media IDs were not found on this product',
          });
        }
      }

      if (dto.mediaIds.length !== existing.length) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'mediaIds must include every media item belonging to this product',
        });
      }

      for (let index = 0; index < dto.mediaIds.length; index += 1) {
        const mediaId = dto.mediaIds[index]!;
        await tx.productMedia.update({
          where: { id: mediaId },
          data: { sortOrder: index },
        });
      }

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product_media.reordered',
          resourceType: 'product_media',
          resourceId: productId,
          beforeData: { order: existing.map((m) => m.id) },
          afterData: { order: dto.mediaIds },
          ...auditMeta,
        },
        tx,
      );

      return tx.productMedia.findMany({
        where: { storeId, productId },
        orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
    });

    return rows.map((row) => mapMedia(row, supabaseUrl, bucket));
  }

  async deleteMedia(
    actorId: string,
    storeId: string,
    productId: string,
    mediaId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedMediaId: string }> {
    const { bucket } = this.getMediaConfig();

    const deleted = await this.prisma.$transaction(async (tx) => {
      await this.assertProductExists(tx, storeId, productId);

      const existing = await tx.productMedia.findFirst({
        where: { id: mediaId, storeId, productId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product media item not found in this store',
        });
      }

      await tx.productMedia.delete({ where: { id: existing.id } });

      if (existing.isPrimary) {
        const nextMedia = await tx.productMedia.findFirst({
          where: { storeId, productId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: { id: true },
        });
        if (nextMedia) {
          await tx.productMedia.update({
            where: { id: nextMedia.id },
            data: { isPrimary: true },
          });
        }
      }

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product_media.deleted',
          resourceType: 'product_media',
          resourceId: existing.id,
          beforeData: toMediaAuditSnapshot(existing),
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return existing;
    });

    // Best-effort storage object removal after transaction commit
    try {
      const adminClient = await this.supabaseService.createAdminClient();
      const removeResult = await adminClient.storage.from(bucket).remove([deleted.storagePath]);
      if (removeResult.error) {
        this.logger.warn(
          `Storage object cleanup warning for path=${deleted.storagePath}: ${removeResult.error.message}`,
        );
      }
    } catch {
      this.logger.warn(`Skipped storage object cleanup for path=${deleted.storagePath}`);
    }

    return { deletedMediaId: deleted.id };
  }

  private async assertProductExists(
    client: PrismaService | Prisma.TransactionClient,
    storeId: string,
    productId: string,
  ): Promise<void> {
    const product = await client.product.findFirst({
      where: { id: productId, storeId, deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found in this store',
      });
    }
  }
}
