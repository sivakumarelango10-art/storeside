import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import {
  ListStorefrontProductsQueryDto,
  StorefrontCategoryDto,
  StorefrontOverviewDto,
  StorefrontProductDetailDto,
  StorefrontProductSummaryDto,
} from './dto/storefront.dto';
import { StorefrontService } from './storefront.service';

@ApiTags('Storefront')
@Public()
@Controller('storefront/:storeSlug')
export class StorefrontController {
  constructor(private readonly storefrontService: StorefrontService) {}

  @Get()
  @ApiOperation({ summary: 'Get active public storefront metadata and category navigation tree' })
  @ApiOkResponse({ type: StorefrontOverviewDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getStorefrontOverview(@Param('storeSlug') storeSlug: string) {
    const overview = await this.storefrontService.getOverview(storeSlug);
    return ok(overview);
  }

  @Get('categories')
  @ApiOperation({ summary: 'List active public categories as a nested hierarchy' })
  @ApiOkResponse({ type: [StorefrontCategoryDto] })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async listStorefrontCategories(@Param('storeSlug') storeSlug: string) {
    const categories = await this.storefrontService.listCategories(storeSlug);
    return ok(categories);
  }

  @Get('products')
  @ApiOperation({
    summary: 'List published storefront products with search, category/price filters, and sorting',
  })
  @ApiOkResponse({ type: [StorefrontProductSummaryDto] })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async listStorefrontProducts(
    @Param('storeSlug') storeSlug: string,
    @Query() query: ListStorefrontProductsQueryDto,
  ) {
    const { items, meta } = await this.storefrontService.listProducts(storeSlug, query);
    return okPaginated(items, meta);
  }

  @Get('products/:productSlug')
  @ApiOperation({
    summary: 'Get published storefront product details with active variants & media',
  })
  @ApiOkResponse({ type: StorefrontProductDetailDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getStorefrontProductDetail(
    @Param('storeSlug') storeSlug: string,
    @Param('productSlug') productSlug: string,
  ) {
    const product = await this.storefrontService.getProductDetail(storeSlug, productSlug);
    return ok(product);
  }
}
