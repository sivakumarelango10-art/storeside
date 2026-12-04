import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProductVariant } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertBoundedJsonObject,
  formatOptionalMoney,
  formatRequiredMoney,
  isForeignKeyRestrictError,
  isUniqueViolation,
  toPrismaDecimal,
} from '../catalog/catalog.utils';
import { CreateVariantDto } from './dto/create-variant.dto';
import { ProductVariantDto } from './dto/product-response.dto';
import { UpdateVariantDto } from './dto/update-variant.dto';
import { mapVariant } from './products.mapper';

function toVariantAuditSnapshot(variant: ProductVariant): Record<string, unknown> {
  return {
    id: variant.id,
    productId: variant.productId,
    title: variant.title,
    sku: variant.sku,
    barcode: variant.barcode,
    price: formatRequiredMoney(variant.price),
    compareAtPrice: formatOptionalMoney(variant.compareAtPrice),
    isDefault: variant.isDefault,
    isActive: variant.isActive,
  };
}

/**
 * Manages product variants, per-store SKU uniqueness, and transactional default variant switching.
 * Inventory items and stock movements are deferred to Module 5.
 */
@Injectable()
export class VariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listVariants(storeId: string, productId: string): Promise<ProductVariantDto[]> {
    await this.assertProductExists(this.prisma, storeId, productId);

    const rows = await this.prisma.productVariant.findMany({
      where: { storeId, productId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

    return rows.map(mapVariant);
  }

  async createVariant(
    actorId: string,
    storeId: string,
    productId: string,
    dto: CreateVariantDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductVariantDto> {
    assertBoundedJsonObject(dto.options, 'options');

    const isActive = dto.isActive ?? true;
    if (dto.isDefault && !isActive) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'An inactive variant cannot be marked as default',
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertProductExists(tx, storeId, productId);

        const existingSku = await tx.productVariant.findUnique({
          where: { storeId_sku: { storeId, sku: dto.sku } },
          select: { id: true },
        });
        if (existingSku) {
          throw new ConflictException({
            code: ERROR_CODES.SKU_TAKEN,
            message: `Variant SKU "${dto.sku}" is already in use in this store`,
          });
        }

        const activeDefaultCount = await tx.productVariant.count({
          where: { storeId, productId, isDefault: true, isActive: true },
        });
        const shouldBeDefault = Boolean(dto.isDefault) || (activeDefaultCount === 0 && isActive);

        if (shouldBeDefault) {
          await tx.productVariant.updateMany({
            where: { storeId, productId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const created = await tx.productVariant.create({
          data: {
            storeId,
            productId,
            title: dto.title,
            sku: dto.sku,
            barcode: dto.barcode ?? null,
            price: toPrismaDecimal(dto.price),
            compareAtPrice: dto.compareAtPrice ? toPrismaDecimal(dto.compareAtPrice) : null,
            options: (dto.options ?? {}) as Prisma.InputJsonValue,
            isDefault: shouldBeDefault,
            isActive,
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product_variant.created',
            resourceType: 'product_variant',
            resourceId: created.id,
            afterData: toVariantAuditSnapshot(created),
            ...auditMeta,
          },
          tx,
        );

        return mapVariant(created);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SKU_TAKEN,
          message: `Variant SKU "${dto.sku}" is already in use in this store`,
        });
      }
      throw error;
    }
  }

  async updateVariant(
    actorId: string,
    storeId: string,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductVariantDto> {
    if (
      dto.title === undefined &&
      dto.sku === undefined &&
      dto.barcode === undefined &&
      dto.price === undefined &&
      dto.compareAtPrice === undefined &&
      dto.options === undefined &&
      dto.isDefault === undefined &&
      dto.isActive === undefined
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one variant field must be provided',
      });
    }

    assertBoundedJsonObject(dto.options, 'options');

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertProductExists(tx, storeId, productId);

        const existing = await tx.productVariant.findFirst({
          where: { id: variantId, storeId, productId },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product variant not found in this store',
          });
        }

        const nextIsActive = dto.isActive ?? existing.isActive;
        if (dto.isDefault === true && !nextIsActive) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'Cannot set an inactive variant as the default variant',
          });
        }

        if (dto.isDefault === false && existing.isDefault) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_ERROR,
            message:
              'Set isDefault=true on another variant instead of clearing the default flag directly',
          });
        }

        if (dto.sku !== undefined && dto.sku !== existing.sku) {
          const skuConflict = await tx.productVariant.findUnique({
            where: { storeId_sku: { storeId, sku: dto.sku } },
            select: { id: true },
          });
          if (skuConflict && skuConflict.id !== existing.id) {
            throw new ConflictException({
              code: ERROR_CODES.SKU_TAKEN,
              message: `Variant SKU "${dto.sku}" is already in use in this store`,
            });
          }
        }

        if (dto.isDefault === true && !existing.isDefault) {
          await tx.productVariant.updateMany({
            where: { storeId, productId, isDefault: true, id: { not: existing.id } },
            data: { isDefault: false },
          });
        }

        let resolvedDefault = dto.isDefault ?? existing.isDefault;
        if (dto.isActive === true && !existing.isActive && dto.isDefault === undefined) {
          const activeDefaultCount = await tx.productVariant.count({
            where: { storeId, productId, isDefault: true, isActive: true },
          });
          if (activeDefaultCount === 0) {
            resolvedDefault = true;
            await tx.productVariant.updateMany({
              where: { storeId, productId, isDefault: true, id: { not: existing.id } },
              data: { isDefault: false },
            });
          }
        }
        if (dto.isActive === false && existing.isDefault) {
          const replacement = await tx.productVariant.findFirst({
            where: { storeId, productId, isActive: true, id: { not: existing.id } },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
          });
          if (replacement) {
            resolvedDefault = false;
            await tx.productVariant.update({
              where: { id: existing.id },
              data: { isDefault: false },
            });
            await tx.productVariant.update({
              where: { id: replacement.id },
              data: { isDefault: true },
            });
          }
        }

        const updated = await tx.productVariant.update({
          where: { id: existing.id },
          data: {
            ...(dto.title !== undefined ? { title: dto.title } : {}),
            ...(dto.sku !== undefined ? { sku: dto.sku } : {}),
            ...(dto.barcode !== undefined ? { barcode: dto.barcode } : {}),
            ...(dto.price !== undefined ? { price: toPrismaDecimal(dto.price) } : {}),
            ...(dto.compareAtPrice !== undefined
              ? {
                  compareAtPrice:
                    dto.compareAtPrice === null ? null : toPrismaDecimal(dto.compareAtPrice),
                }
              : {}),
            ...(dto.options !== undefined ? { options: dto.options as Prisma.InputJsonValue } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            isDefault: resolvedDefault,
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product_variant.updated',
            resourceType: 'product_variant',
            resourceId: updated.id,
            beforeData: toVariantAuditSnapshot(existing),
            afterData: toVariantAuditSnapshot(updated),
            ...auditMeta,
          },
          tx,
        );

        return mapVariant(updated);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SKU_TAKEN,
          message: 'Variant SKU is already in use in this store',
        });
      }
      throw error;
    }
  }

  async deleteVariant(
    actorId: string,
    storeId: string,
    productId: string,
    variantId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedVariantId: string }> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertProductExists(tx, storeId, productId);

        const existing = await tx.productVariant.findFirst({
          where: { id: variantId, storeId, productId },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product variant not found in this store',
          });
        }

        const [orderRefs, movementRefs, reservationRefs] = await Promise.all([
          tx.orderItem.count({ where: { storeId, variantId: existing.id } }),
          tx.inventoryMovement.count({
            where: { storeId, inventoryItem: { variantId: existing.id } },
          }),
          tx.stockReservation.count({
            where: { storeId, inventoryItem: { variantId: existing.id } },
          }),
        ]);

        if (orderRefs > 0 || movementRefs > 0 || reservationRefs > 0) {
          throw new ConflictException({
            code: ERROR_CODES.RESOURCE_IN_USE,
            message:
              'Variant is referenced by orders, stock reservations, or inventory movements and cannot be deleted; deactivate it instead',
          });
        }

        await tx.productVariant.delete({ where: { id: existing.id } });

        if (existing.isDefault) {
          const nextActive = await tx.productVariant.findFirst({
            where: { storeId, productId, isActive: true },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
          });
          if (nextActive) {
            await tx.productVariant.update({
              where: { id: nextActive.id },
              data: { isDefault: true },
            });
          }
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product_variant.deleted',
            resourceType: 'product_variant',
            resourceId: existing.id,
            beforeData: toVariantAuditSnapshot(existing),
            afterData: null,
            ...auditMeta,
          },
          tx,
        );

        return { deletedVariantId: existing.id };
      });
    } catch (error: unknown) {
      if (isForeignKeyRestrictError(error)) {
        throw new ConflictException({
          code: ERROR_CODES.RESOURCE_IN_USE,
          message:
            'Variant is referenced by orders or inventory movements and cannot be deleted; deactivate it instead',
        });
      }
      throw error;
    }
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
