import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import {
  AuthenticatedRequest,
  StoreMembershipContext,
} from '../interfaces/authenticated-user.interface';

/**
 * Extracts the verified store membership context attached by StoreMemberGuard.
 */
export const CurrentStore = createParamDecorator(
  (property: keyof StoreMembershipContext | undefined, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const storeMembership = req.storeMembership;
    if (!storeMembership) {
      return undefined;
    }
    return property ? storeMembership[property] : storeMembership;
  },
);
