import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import {
  buildPaginationMeta,
  PaginationMeta,
  SortOrder,
} from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { sanitizeAuditPayload } from './admin-sanitizer.util';
import { AdminAuditLogsQueryDto, AdminAuditLogView } from './dto/admin.dto';

export interface AuditLogRowWithRelations {
  id: string;
  storeId: string | null;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeData: unknown;
  afterData: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  store?: { id: string; name: string; slug: string } | null;
  actor?: { id: string; email: string; fullName: string | null } | null;
}

export const AUDIT_LOG_INCLUDE = {
  store: {
    select: { id: true, name: true, slug: true },
  },
  actor: {
    select: { id: true, email: true, fullName: true },
  },
} as const;

export function mapAuditLogView(row: AuditLogRowWithRelations): AdminAuditLogView {
  return {
    id: row.id,
    storeId: row.storeId,
    storeName: row.store?.name ?? null,
    storeSlug: row.store?.slug ?? null,
    actorId: row.actorId,
    actorEmail: row.actor?.email ?? null,
    actorFullName: row.actor?.fullName ?? null,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    beforeData: sanitizeAuditPayload(row.beforeData),
    afterData: sanitizeAuditPayload(row.afterData),
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async listAuditLogs(
    query: AdminAuditLogsQueryDto,
  ): Promise<{ items: AdminAuditLogView[]; meta: PaginationMeta }> {
    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Filter start timestamp must not be later than end timestamp',
      });
    }

    const search = query.search?.trim();
    const where: Prisma.AuditLogWhereInput = {
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.storeId ? { storeId: query.storeId } : {}),
      ...(query.action?.trim()
        ? { action: { contains: query.action.trim(), mode: 'insensitive' } }
        : {}),
      ...(query.resourceType?.trim()
        ? { resourceType: { equals: query.resourceType.trim(), mode: 'insensitive' } }
        : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { resourceType: { contains: search, mode: 'insensitive' } },
              { actor: { email: { contains: search, mode: 'insensitive' } } },
              { actor: { fullName: { contains: search, mode: 'insensitive' } } },
              { store: { name: { contains: search, mode: 'insensitive' } } },
              { store: { slug: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const allowedSortFields = new Set(['createdAt', 'action', 'resourceType']);
    const sortField =
      query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    const sortDir = query.sortOrder === SortOrder.ASC ? 'asc' : 'desc';
    const skip = (query.page - 1) * query.limit;

    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [sortField]: sortDir },
        include: AUDIT_LOG_INCLUDE,
      }),
    ]);

    return {
      items: rows.map((row) => mapAuditLogView(row)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }
}
