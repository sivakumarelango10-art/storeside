import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Product, ProductStatus, SubscriptionStatus } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertBoundedJsonObject,
  formatOptionalMoney,
  formatRequiredMoney,
  isUniqueViolation,
  toPrismaDecimal,
} from '../catalog/catalog.utils';
import { CreateProductDto } from './dto/create-product.dto';
import { ListProductsQueryDto } from './dto/list-products-query.dto';
import { ProductDetailDto, ProductSummaryDto } from './dto/product-response.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import {
  mapProductDetail,
  mapProductSummary,
  parseUniqueConstraintTarget,
  ProductWithRelations,
  toDecimalFilterRange,
} from './products.mapper';

const ALLOWED_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'title', 'basePrice']);

function toProductAuditSnapshot(product: Product, categoryIds?: string[]): Record<string, unknown> {
  return {
    id: product.id,
    title: product.title,
    slug: product.slug,
    status: product.status,
    basePrice: formatRequiredMoney(product.basePrice),
    compareAtPrice: formatOptionalMoney(product.compareAtPrice),
    currency: product.currency,
    skuPrefix: product.skuPrefix,
    deletedAt: product.deletedAt,
    ...(categoryIds !== undefined ? { categoryIds } : {}),
  };
}

/**
 * Manages seller product CRUD, category linking, plan limit enforcement, and soft deletion.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<ValidatedEnv, true>,
  ) {}

  private getMediaBucketConfig(): { supabaseUrl: string | undefined; bucket: string } {
    return {
      supabaseUrl: this.configService.get('SUPABASE_URL', { infer: true }),
      bucket: this.configService.get('SUPABASE_STORAGE_BUCKET_MEDIA', { infer: true }),
    };
  }

  async createProduct(
    actorId: string,
    storeId: string,
    dto: CreateProductDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductDetailDto> {
    assertBoundedJsonObject(dto.metadata, 'metadata');
    assertBoundedJsonObject(dto.defaultVariant?.options, 'defaultVariant.options');

    const categoryIds = dto.categoryIds ? Array.from(new Set(dto.categoryIds)) : [];

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await this.enforceProductPlanLimit(tx, storeId);

        const existingSlug = await tx.product.findUnique({
          where: { storeId_slug: { storeId, slug: dto.slug } },
          select: { id: true },
        });
        if (existingSlug) {
          throw new ConflictException({
            code: ERROR_CODES.SLUG_TAKEN,
            message: 'Product slug is already in use in this store',
          });
        }

        if (dto.defaultVariant) {
          const existingSku = await tx.productVariant.findUnique({
            where: { storeId_sku: { storeId, sku: dto.defaultVariant.sku } },
            select: { id: true },
          });
          if (existingSku) {
            throw new ConflictException({
              code: ERROR_CODES.SKU_TAKEN,
              message: `Variant SKU "${dto.defaultVariant.sku}" is already in use in this store`,
            });
          }
        }

        if (categoryIds.length > 0) {
          await this.assertStoreCategoriesExist(tx, storeId, categoryIds);
        }

        let currency = dto.currency;
        if (!currency) {
          const store = await tx.store.findUnique({
            where: { id: storeId },
            select: { defaultCurrency: true },
          });
          currency = store?.defaultCurrency ?? 'INR';
        }

        const product = await tx.product.create({
          data: {
            storeId,
            title: dto.title,
            slug: dto.slug,
            description: dto.description ?? null,
            status: dto.status ?? ProductStatus.draft,
            basePrice: toPrismaDecimal(dto.basePrice),
            compareAtPrice: dto.compareAtPrice ? toPrismaDecimal(dto.compareAtPrice) : null,
            currency,
            skuPrefix: dto.skuPrefix ?? null,
            metadata: (dto.metadata ?? {}) as Prisma.InputJsonValue,
          },
        });

        if (categoryIds.length > 0) {
          await tx.productCategory.createMany({
            data: categoryIds.map((categoryId) => ({
              storeId,
              productId: product.id,
              categoryId,
            })),
          });
        }

        if (dto.defaultVariant) {
          await tx.productVariant.create({
            data: {
              storeId,
              productId: product.id,
              title: dto.defaultVariant.title ?? product.title,
              sku: dto.defaultVariant.sku,
              barcode: dto.defaultVariant.barcode ?? null,
              price: toPrismaDecimal(dto.defaultVariant.price ?? dto.basePrice),
              compareAtPrice: dto.defaultVariant.compareAtPrice
                ? toPrismaDecimal(dto.defaultVariant.compareAtPrice)
                : null,
              options: (dto.defaultVariant.options ?? {}) as Prisma.InputJsonValue,
              isDefault: true,
              isActive: true,
            },
          });
        }

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'product.created',
            resourceType: 'product',
            resourceId: product.id,
            afterData: {
              ...toProductAuditSnapshot(product, categoryIds),
              defaultVariantSku: dto.defaultVariant?.sku ?? null,
            },
            ...auditMeta,
          },
          tx,
        );

        return this.loadProductDetailOrThrow(tx, storeId, product.id);
      });

      const { supabaseUrl, bucket } = this.getMediaBucketConfig();
      return mapProductDetail(created, supabaseUrl, bucket);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        const target = parseUniqueConstraintTarget(error);
        if (target.includes('sku')) {
          throw new ConflictException({
            code: ERROR_CODES.SKU_TAKEN,
            message: 'Variant SKU is already in use in this store',
          });
        }
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Product slug is already in use in this store',
        });
      }
      throw error;
    }
  }

  async listProducts(
    storeId: string,
    query: ListProductsQueryDto,
  ): Promise<{ items: ProductSummaryDto[]; meta: PaginationMeta }> {
    if (query.minPrice && query.maxPrice) {
      if (new Prisma.Decimal(query.minPrice).greaterThan(new Prisma.Decimal(query.maxPrice))) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: [{ field: 'minPrice', issue: 'minPrice cannot exceed maxPrice' }],
        });
      }
    }

    const sortField =
      query.sortBy && ALLOWED_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;
    const priceRange = toDecimalFilterRange(query.minPrice, query.maxPrice);

    const where: Prisma.ProductWhereInput = {
      storeId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.status ? { status: query.status } : {}),
      ...(priceRange ? { basePrice: priceRange } : {}),
      ...(query.categoryId
        ? {
            productCategories: {
              some: { categoryId: query.categoryId, storeId },
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
              { skuPrefix: { contains: query.search, mode: 'insensitive' } },
              {
                variants: {
                  some: {
                    storeId,
                    sku: { contains: query.search, mode: 'insensitive' },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: {
          productCategories: {
            include: {
              category: {
                select: { id: true, name: true, slug: true, isActive: true },
              },
            },
          },
          media: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            take: 1,
          },
          _count: {
            select: { variants: true },
          },
        },
      }),
    ]);

    const { supabaseUrl, bucket } = this.getMediaBucketConfig();
    return {
      items: rows.map((row) => mapProductSummary(row as ProductWithRelations, supabaseUrl, bucket)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getProduct(storeId: string, productId: string): Promise<ProductDetailDto> {
    const product = await this.loadProductDetailOrThrow(this.prisma, storeId, productId, false);
    const { supabaseUrl, bucket } = this.getMediaBucketConfig();
    return mapProductDetail(product, supabaseUrl, bucket);
  }

  async updateProduct(
    actorId: string,
    storeId: string,
    productId: string,
    dto: UpdateProductDto,
    auditMeta: RequestAuditMeta,
  ): Promise<ProductDetailDto> {
    if (
      dto.title === undefined &&
      dto.slug === undefined &&
      dto.description === undefined &&
      dto.status === undefined &&
      dto.basePrice === undefined &&
      dto.compareAtPrice === undefined &&
      dto.currency === undefined &&
      dto.skuPrefix === undefined &&
      dto.metadata === undefined &&
      dto.categoryIds === undefined
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one product field must be provided',
      });
    }

    assertBoundedJsonObject(dto.metadata, 'metadata');
    const nextCategoryIds = dto.categoryIds ? Array.from(new Set(dto.categoryIds)) : undefined;

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.product.findFirst({
          where: { id: productId, storeId, deletedAt: null },
          include: {
            productCategories: { select: { categoryId: true } },
          },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Product not found in this store',
          });
        }

        if (dto.slug !== undefined && dto.slug !== existing.slug) {
          const conflict = await tx.product.findUnique({
            where: { storeId_slug: { storeId, slug: dto.slug } },
            select: { id: true },
          });
          if (conflict && conflict.id !== existing.id) {
            throw new ConflictException({
              code: ERROR_CODES.SLUG_TAKEN,
              message: 'Product slug is already in use in this store',
            });
          }
        }

        if (nextCategoryIds !== undefined && nextCategoryIds.length > 0) {
          await this.assertStoreCategoriesExist(tx, storeId, nextCategoryIds);
        }

        const saved = await tx.product.update({
          where: { id: existing.id },
          data: {
            ...(dto.title !== undefined ? { title: dto.title } : {}),
            ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.basePrice !== undefined ? { basePrice: toPrismaDecimal(dto.basePrice) } : {}),
            ...(dto.compareAtPrice !== undefined
              ? {
                  compareAtPrice:
                    dto.compareAtPrice === null ? null : toPrismaDecimal(dto.compareAtPrice),
                }
              : {}),
            ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
            ...(dto.skuPrefix !== undefined ? { skuPrefix: dto.skuPrefix } : {}),
            ...(dto.metadata !== undefined
              ? { metadata: dto.metadata as Prisma.InputJsonValue }
              : {}),
          },
        });

        const previousCategoryIds = existing.productCategories.map((c) => c.categoryId);
        if (nextCategoryIds !== undefined) {
          await tx.productCategory.deleteMany({
            where: { storeId, productId: existing.id },
          });
          if (nextCategoryIds.length > 0) {
            await tx.productCategory.createMany({
              data: nextCategoryIds.map((categoryId) => ({
                storeId,
                productId: existing.id,
                categoryId,
              })),
            });
          }
        }

        const action =
          dto.status !== undefined && dto.status !== existing.status
            ? 'product.status_changed'
            : 'product.updated';

        await this.auditService.record(
          {
            storeId,
            actorId,
            action,
            resourceType: 'product',
            resourceId: saved.id,
            beforeData: toProductAuditSnapshot(existing, previousCategoryIds),
            afterData: toProductAuditSnapshot(
              saved,
              nextCategoryIds !== undefined ? nextCategoryIds : previousCategoryIds,
            ),
            ...auditMeta,
          },
          tx,
        );

        return this.loadProductDetailOrThrow(tx, storeId, saved.id);
      });

      const { supabaseUrl, bucket } = this.getMediaBucketConfig();
      return mapProductDetail(updated, supabaseUrl, bucket);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Product slug is already in use in this store',
        });
      }
      throw error;
    }
  }

  async deleteProduct(
    actorId: string,
    storeId: string,
    productId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedProductId: string; deletedAt: Date }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, storeId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Product not found in this store',
        });
      }

      const now = new Date();
      const archived = await tx.product.update({
        where: { id: existing.id },
        data: {
          status: ProductStatus.archived,
          deletedAt: now,
        },
      });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'product.deleted',
          resourceType: 'product',
          resourceId: existing.id,
          beforeData: toProductAuditSnapshot(existing),
          afterData: toProductAuditSnapshot(archived),
          ...auditMeta,
        },
        tx,
      );

      return { deletedProductId: existing.id, deletedAt: now };
    });
  }

  private async loadProductDetailOrThrow(
    client: PrismaService | Prisma.TransactionClient,
    storeId: string,
    productId: string,
    includeDeleted = false,
  ): Promise<ProductWithRelations> {
    const row = await client.product.findFirst({
      where: {
        id: productId,
        storeId,
        ...(includeDeleted ? {} : { deletedAt: null }),
      },
      include: {
        productCategories: {
          include: {
            category: {
              select: { id: true, name: true, slug: true, isActive: true },
            },
          },
        },
        variants: {
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        },
        media: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
      },
    });

    if (!row) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Product not found in this store',
      });
    }

    return row as ProductWithRelations;
  }

  private async assertStoreCategoriesExist(
    tx: Prisma.TransactionClient,
    storeId: string,
    categoryIds: string[],
  ): Promise<void> {
    const found = await tx.category.findMany({
      where: { storeId, id: { in: categoryIds } },
      select: { id: true },
    });
    if (found.length !== categoryIds.length) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'One or more categories were not found in this store',
      });
    }
  }

  private async enforceProductPlanLimit(
    tx: Prisma.TransactionClient,
    storeId: string,
  ): Promise<void> {
    const subscription = await tx.subscription.findFirst({
      where: {
        storeId,
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.past_due, SubscriptionStatus.pending],
        },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        plan: {
          select: {
            entitlements: {
              where: { key: 'max_products' },
              select: { limitValue: true, featureEnabled: true },
            },
          },
        },
      },
    });

    const entitlement = subscription?.plan.entitlements[0];
    if (!entitlement || entitlement.limitValue === null) {
      return;
    }

    const currentCount = await tx.product.count({
      where: { storeId, deletedAt: null },
    });

    if (currentCount >= entitlement.limitValue) {
      throw new ForbiddenException({
        code: ERROR_CODES.PLAN_LIMIT_EXCEEDED,
        message: `Store product limit (${entitlement.limitValue}) reached for current subscription plan`,
      });
    }
  }
}
