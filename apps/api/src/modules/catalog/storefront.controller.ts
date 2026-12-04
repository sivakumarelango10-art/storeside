import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import { CatalogService } from './catalog.service';
import {
  GetStorefrontProductQueryDto,
  ListStorefrontCategoriesQueryDto,
  ListStorefrontProductsQueryDto,
  ListStorefrontStoresQueryDto,
} from './dto/storefront-query.dto';

@ApiTags('Storefront')
@Public()
@Controller('storefront')
export class StorefrontController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('products')
  @ApiOperation({ summary: 'List published storefront products across active stores' })
  @ApiOkResponse({ description: 'Paginated published products' })
  async listProducts(@Query() query: ListStorefrontProductsQueryDto) {
    const { items, meta } = await this.catalogService.listStorefrontProducts(query);
    return okPaginated(items, meta);
  }

  @Get('products/:slug')
  @ApiOperation({ summary: 'Get a published product detail by slug' })
  @ApiOkResponse({ description: 'Published product details, variants, media, and related goods' })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getProductBySlug(
    @Param('slug') slug: string,
    @Query() query: GetStorefrontProductQueryDto,
  ) {
    const product = await this.catalogService.getStorefrontProductBySlug(slug, query);
    return ok(product);
  }

  @Get('categories')
  @ApiOperation({ summary: 'List active storefront categories with hierarchy and product counts' })
  @ApiOkResponse({ description: 'Active categories' })
  async listCategories(@Query() query: ListStorefrontCategoriesQueryDto) {
    const categories = await this.catalogService.listStorefrontCategories(query);
    return ok(categories);
  }

  @Get('stores')
  @ApiOperation({ summary: 'Discover active independent stores' })
  @ApiOkResponse({ description: 'Paginated public store summaries' })
  async listStores(@Query() query: ListStorefrontStoresQueryDto) {
    const { items, meta } = await this.catalogService.listStorefrontStores(query);
    return okPaginated(items, meta);
  }

  @Get('stores/:handle')
  @ApiOperation({ summary: 'Get public store details and published products by handle/slug' })
  @ApiOkResponse({ description: 'Public store details and published catalog' })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getStoreByHandle(
    @Param('handle') handle: string,
    @Query() query: ListStorefrontProductsQueryDto,
  ) {
    const storeDetail = await this.catalogService.getStorefrontStoreByHandle(handle, query);
    return ok(storeDetail);
  }
}
