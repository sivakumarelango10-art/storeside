import { Injectable, NotFoundException } from '@nestjs/common';
import { UserAddress } from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { PrismaService } from '../../database/prisma.service';
import { CreateAddressDto, UpdateAddressDto, UserAddressResponseDto } from './dto/address.dto';

function normalizeNullable(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function mapUserAddress(row: UserAddress): UserAddressResponseDto {
  return {
    id: row.id,
    userId: row.userId,
    label: row.label,
    recipientName: row.recipientName,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    countryCode: row.countryCode,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Manages user-owned delivery addresses across the StoreSide marketplace.
 * Every operation enforces strict `userId` ownership isolation.
 */
@Injectable()
export class AddressesService {
  constructor(private readonly prisma: PrismaService) {}

  async listAddresses(userId: string): Promise<UserAddressResponseDto[]> {
    const rows = await this.prisma.userAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map(mapUserAddress);
  }

  async createAddress(userId: string, dto: CreateAddressDto): Promise<UserAddressResponseDto> {
    const created = await this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.userAddress.count({
        where: { userId },
      });
      const makeDefault = dto.isDefault === true || existingCount === 0;

      if (makeDefault && existingCount > 0) {
        await tx.userAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.userAddress.create({
        data: {
          userId,
          label: normalizeNullable(dto.label) ?? null,
          recipientName: dto.recipientName.trim(),
          phone: normalizeNullable(dto.phone) ?? null,
          line1: dto.line1.trim(),
          line2: normalizeNullable(dto.line2) ?? null,
          city: dto.city.trim(),
          state: dto.state.trim(),
          postalCode: dto.postalCode.trim(),
          countryCode: (dto.countryCode ?? 'IN').toUpperCase(),
          isDefault: makeDefault,
        },
      });
    });

    return mapUserAddress(created);
  }

  async updateAddress(
    userId: string,
    addressId: string,
    dto: UpdateAddressDto,
  ): Promise<UserAddressResponseDto> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Address not found',
        });
      }

      if (dto.isDefault === true && !existing.isDefault) {
        await tx.userAddress.updateMany({
          where: { userId, isDefault: true, id: { not: addressId } },
          data: { isDefault: false },
        });
      }

      return tx.userAddress.update({
        where: { id: addressId },
        data: {
          ...(dto.label !== undefined ? { label: normalizeNullable(dto.label) } : {}),
          ...(dto.recipientName !== undefined ? { recipientName: dto.recipientName.trim() } : {}),
          ...(dto.phone !== undefined ? { phone: normalizeNullable(dto.phone) } : {}),
          ...(dto.line1 !== undefined ? { line1: dto.line1.trim() } : {}),
          ...(dto.line2 !== undefined ? { line2: normalizeNullable(dto.line2) } : {}),
          ...(dto.city !== undefined ? { city: dto.city.trim() } : {}),
          ...(dto.state !== undefined ? { state: dto.state.trim() } : {}),
          ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode.trim() } : {}),
          ...(dto.countryCode !== undefined ? { countryCode: dto.countryCode.toUpperCase() } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
        },
      });
    });

    return mapUserAddress(updated);
  }

  async setDefaultAddress(userId: string, addressId: string): Promise<UserAddressResponseDto> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Address not found',
        });
      }

      await tx.userAddress.updateMany({
        where: { userId, isDefault: true, id: { not: addressId } },
        data: { isDefault: false },
      });

      return tx.userAddress.update({
        where: { id: addressId },
        data: { isDefault: true },
      });
    });

    return mapUserAddress(updated);
  }

  async deleteAddress(userId: string, addressId: string): Promise<{ deleted: true; id: string }> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Address not found',
        });
      }

      await tx.userAddress.delete({
        where: { id: addressId },
      });

      if (existing.isDefault) {
        const replacement = await tx.userAddress.findFirst({
          where: { userId },
          orderBy: { updatedAt: 'desc' },
        });
        if (replacement) {
          await tx.userAddress.update({
            where: { id: replacement.id },
            data: { isDefault: true },
          });
        }
      }
    });

    return { deleted: true, id: addressId };
  }
}
