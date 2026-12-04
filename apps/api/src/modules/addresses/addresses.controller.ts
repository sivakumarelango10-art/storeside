import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { AddressesService } from './addresses.service';
import { CreateAddressDto, UpdateAddressDto, UserAddressResponseDto } from './dto/address.dto';

@ApiTags('Customer Addresses')
@ApiBearerAuth('supabase-jwt')
@Controller('account/addresses')
export class AddressesController {
  constructor(private readonly addressesService: AddressesService) {}

  @Get()
  @ApiOperation({ summary: 'List delivery addresses belonging to the current customer' })
  @ApiOkResponse({ type: [UserAddressResponseDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async listAddresses(@CurrentUser() user: AuthenticatedUser) {
    const items = await this.addressesService.listAddresses(user.id);
    return ok(items);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a delivery address for the current customer' })
  @ApiCreatedResponse({ type: UserAddressResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async createAddress(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateAddressDto) {
    const address = await this.addressesService.createAddress(user.id, dto);
    return ok(address);
  }

  @Patch(':addressId')
  @ApiOperation({ summary: 'Update a customer delivery address' })
  @ApiOkResponse({ type: UserAddressResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Body() dto: UpdateAddressDto,
  ) {
    const address = await this.addressesService.updateAddress(user.id, addressId, dto);
    return ok(address);
  }

  @Post(':addressId/default')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set a delivery address as the default address' })
  @ApiOkResponse({ type: UserAddressResponseDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async setDefaultAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
  ) {
    const address = await this.addressesService.setDefaultAddress(user.id, addressId);
    return ok(address);
  }

  @Delete(':addressId')
  @ApiOperation({ summary: 'Delete a customer delivery address' })
  @ApiOkResponse({ description: 'Deleted confirmation' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async deleteAddress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
  ) {
    const result = await this.addressesService.deleteAddress(user.id, addressId);
    return ok(result);
  }
}
