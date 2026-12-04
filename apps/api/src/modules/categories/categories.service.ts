import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Category, Prisma } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { RequestAuditMeta } from '../../common/utils/request-context';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation, MAX_CATEGORY_TREE_DEPTH } from '../catalog/catalog.utils';
import { CategoryDto } from './dto/category-response.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { CategoryListView, ListCategoriesQueryDto } from './dto/list-categories-query.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

const ALLOWED_SORT_FIELDS = new Set(['sortOrder', 'name', 'createdAt', 'updatedAt']);

export function mapCategory(row: Category): CategoryDto {
  return {
    id: row.id,
    storeId: row.storeId,
    parentId: row.parentId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Assembles flat category DTOs into a sorted parent-child tree without duplicating nodes.
 */
export function buildCategoryTree(items: readonly CategoryDto[]): CategoryDto[] {
  const nodeMap = new Map<string, CategoryDto>();
  for (const item of items) {
    nodeMap.set(item.id, { ...item, children: [] });
  }

  const roots: CategoryDto[] = [];
  for (const item of items) {
    const node = nodeMap.get(item.id)!;
    if (item.parentId && nodeMap.has(item.parentId)) {
      nodeMap.get(item.parentId)!.children!.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

function toAuditSnapshot(category: Category): Record<string, unknown> {
  return {
    id: category.id,
    parentId: category.parentId,
    name: category.name,
    slug: category.slug,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
  };
}

/**
 * Manages store-scoped categories and subcategories with hierarchy cycle and depth enforcement.
 */
@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async createCategory(
    actorId: string,
    storeId: string,
    dto: CreateCategoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<CategoryDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (dto.parentId) {
          await this.validateHierarchy(tx, storeId, null, dto.parentId);
        }

        const existingSlug = await tx.category.findUnique({
          where: { storeId_slug: { storeId, slug: dto.slug } },
          select: { id: true },
        });
        if (existingSlug) {
          throw new ConflictException({
            code: ERROR_CODES.SLUG_TAKEN,
            message: 'Category slug is already in use in this store',
          });
        }

        const created = await tx.category.create({
          data: {
            storeId,
            parentId: dto.parentId ?? null,
            name: dto.name,
            slug: dto.slug,
            description: dto.description ?? null,
            sortOrder: dto.sortOrder ?? 0,
            isActive: dto.isActive ?? true,
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'category.created',
            resourceType: 'category',
            resourceId: created.id,
            afterData: toAuditSnapshot(created),
            ...auditMeta,
          },
          tx,
        );

        return mapCategory(created);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Category slug is already in use in this store',
        });
      }
      throw error;
    }
  }

  async listCategories(
    storeId: string,
    query: ListCategoriesQueryDto,
  ): Promise<{ items: CategoryDto[]; meta: PaginationMeta }> {
    const sortField =
      query.sortBy && ALLOWED_SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'sortOrder';
    const sortDir = query.sortOrder === SortOrder.DESC ? 'desc' : 'asc';

    const where: Prisma.CategoryWhereInput = {
      storeId,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.parentId !== undefined
        ? { parentId: query.parentId.toLowerCase() === 'root' ? null : query.parentId }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (query.view === CategoryListView.TREE) {
      const rows = await this.prisma.category.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { name: 'asc' }],
      });
      const tree = buildCategoryTree(rows.map(mapCategory));
      return {
        items: tree,
        meta: buildPaginationMeta(1, Math.max(rows.length, 1), rows.length),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [total, rows] = await Promise.all([
      this.prisma.category.count({ where }),
      this.prisma.category.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [{ [sortField]: sortDir }, { name: 'asc' }],
      }),
    ]);

    return {
      items: rows.map(mapCategory),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  async getCategory(storeId: string, categoryId: string): Promise<CategoryDto> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, storeId },
    });
    if (!category) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Category not found in this store',
      });
    }

    const children = await this.prisma.category.findMany({
      where: { storeId, parentId: category.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    return {
      ...mapCategory(category),
      children: children.map(mapCategory),
    };
  }

  async updateCategory(
    actorId: string,
    storeId: string,
    categoryId: string,
    dto: UpdateCategoryDto,
    auditMeta: RequestAuditMeta,
  ): Promise<CategoryDto> {
    if (
      dto.name === undefined &&
      dto.slug === undefined &&
      dto.description === undefined &&
      dto.parentId === undefined &&
      dto.sortOrder === undefined &&
      dto.isActive === undefined
    ) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'At least one category field must be provided',
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.category.findFirst({
          where: { id: categoryId, storeId },
        });
        if (!existing) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Category not found in this store',
          });
        }

        if (dto.parentId !== undefined && dto.parentId !== null) {
          await this.validateHierarchy(tx, storeId, categoryId, dto.parentId);
        }

        if (dto.slug !== undefined && dto.slug !== existing.slug) {
          const conflict = await tx.category.findUnique({
            where: { storeId_slug: { storeId, slug: dto.slug } },
            select: { id: true },
          });
          if (conflict && conflict.id !== categoryId) {
            throw new ConflictException({
              code: ERROR_CODES.SLUG_TAKEN,
              message: 'Category slug is already in use in this store',
            });
          }
        }

        const updated = await tx.category.update({
          where: { id: existing.id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.auditService.record(
          {
            storeId,
            actorId,
            action: 'category.updated',
            resourceType: 'category',
            resourceId: updated.id,
            beforeData: toAuditSnapshot(existing),
            afterData: toAuditSnapshot(updated),
            ...auditMeta,
          },
          tx,
        );

        return mapCategory(updated);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: ERROR_CODES.SLUG_TAKEN,
          message: 'Category slug is already in use in this store',
        });
      }
      throw error;
    }
  }

  async deleteCategory(
    actorId: string,
    storeId: string,
    categoryId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ deletedCategoryId: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findFirst({
        where: { id: categoryId, storeId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Category not found in this store',
        });
      }

      await tx.category.delete({ where: { id: existing.id } });

      await this.auditService.record(
        {
          storeId,
          actorId,
          action: 'category.deleted',
          resourceType: 'category',
          resourceId: existing.id,
          beforeData: toAuditSnapshot(existing),
          afterData: null,
          ...auditMeta,
        },
        tx,
      );

      return { deletedCategoryId: existing.id };
    });
  }

  private async validateHierarchy(
    tx: Prisma.TransactionClient,
    storeId: string,
    targetCategoryId: string | null,
    proposedParentId: string,
  ): Promise<void> {
    if (targetCategoryId && targetCategoryId === proposedParentId) {
      throw new BadRequestException({
        code: ERROR_CODES.INVALID_CATEGORY_HIERARCHY,
        message: 'Category cannot be its own parent',
      });
    }

    const storeCategories = await tx.category.findMany({
      where: { storeId },
      select: { id: true, parentId: true },
    });

    const parentById = new Map<string, string | null>();
    const childrenById = new Map<string, string[]>();
    for (const cat of storeCategories) {
      parentById.set(cat.id, cat.parentId);
      if (cat.parentId) {
        const list = childrenById.get(cat.parentId) ?? [];
        list.push(cat.id);
        childrenById.set(cat.parentId, list);
      }
    }

    if (!parentById.has(proposedParentId)) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Parent category not found in this store',
      });
    }

    // Walk upward from proposedParentId to prevent cycles and measure ancestor depth
    let ancestorDepth = 0;
    const visited = new Set<string>();
    let current: string | null = proposedParentId;

    while (current) {
      if (targetCategoryId && current === targetCategoryId) {
        throw new BadRequestException({
          code: ERROR_CODES.INVALID_CATEGORY_HIERARCHY,
          message: 'Category cannot be moved under one of its own descendants',
        });
      }
      if (visited.has(current)) {
        throw new BadRequestException({
          code: ERROR_CODES.INVALID_CATEGORY_HIERARCHY,
          message: 'Detected cycle in category hierarchy',
        });
      }
      visited.add(current);
      ancestorDepth += 1;
      current = parentById.get(current) ?? null;
    }

    const subtreeHeight = targetCategoryId
      ? this.measureSubtreeHeight(targetCategoryId, childrenById)
      : 1;
    if (ancestorDepth + subtreeHeight > MAX_CATEGORY_TREE_DEPTH) {
      throw new BadRequestException({
        code: ERROR_CODES.INVALID_CATEGORY_HIERARCHY,
        message: `Category nesting depth cannot exceed ${MAX_CATEGORY_TREE_DEPTH} levels`,
      });
    }
  }

  private measureSubtreeHeight(rootId: string, childrenById: Map<string, string[]>): number {
    const children = childrenById.get(rootId) ?? [];
    if (children.length === 0) {
      return 1;
    }
    let maxChildHeight = 0;
    for (const childId of children) {
      maxChildHeight = Math.max(maxChildHeight, this.measureSubtreeHeight(childId, childrenById));
    }
    return 1 + maxChildHeight;
  }
}
