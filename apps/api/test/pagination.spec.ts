import { describe, expect, it } from 'vitest';
import { buildPaginationMeta } from '../src/common/dto/pagination-query.dto';

describe('buildPaginationMeta', () => {
  it('calculates zero pages when total is zero', () => {
    expect(buildPaginationMeta(1, 20, 0)).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
  });

  it('calculates totalPages accurately for partial final page', () => {
    expect(buildPaginationMeta(2, 20, 45)).toEqual({
      page: 2,
      limit: 20,
      total: 45,
      totalPages: 3,
    });
  });

  it('clamps negative total to zero', () => {
    expect(buildPaginationMeta(1, 10, -5)).toEqual({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
    });
  });
});
