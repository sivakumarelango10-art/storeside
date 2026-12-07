import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { PAYMENT_GATEWAY_TOKEN, PaymentGatewayProvider } from './payment-gateway.interface';

export const ADDITIONAL_PAYMENT_GATEWAYS_TOKEN = Symbol('ADDITIONAL_PAYMENT_GATEWAYS');

/**
 * Resolves registered payment gateway providers by normalized name while preserving the
 * existing primary `PAYMENT_GATEWAY_TOKEN` contract.
 */
@Injectable()
export class PaymentGatewayRegistry {
  private readonly providers = new Map<string, PaymentGatewayProvider>();

  constructor(
    @Inject(PAYMENT_GATEWAY_TOKEN)
    primaryGateway: PaymentGatewayProvider,
    @Optional()
    @Inject(ADDITIONAL_PAYMENT_GATEWAYS_TOKEN)
    additionalGateways: readonly PaymentGatewayProvider[] = [],
  ) {
    this.register(primaryGateway);
    for (const adapter of additionalGateways) {
      this.register(adapter);
    }
  }

  register(provider: PaymentGatewayProvider): void {
    const key = provider.providerName.trim().toLowerCase();
    if (!key) {
      return;
    }
    this.providers.set(key, provider);
  }

  hasProvider(providerName: string): boolean {
    return this.providers.has(providerName.trim().toLowerCase());
  }

  getProvider(providerName: string): PaymentGatewayProvider {
    const key = providerName.trim().toLowerCase();
    const resolved = this.providers.get(key);
    if (!resolved) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_PROVIDER_UNSUPPORTED,
        message: `Unsupported or unconfigured payment provider "${providerName}"`,
      });
    }
    return resolved;
  }

  listProviderNames(): string[] {
    return Array.from(this.providers.keys()).sort();
  }
}
