import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { VerifiedTokenClaims } from '../../common/interfaces/authenticated-user.interface';
import { ValidatedEnv } from '../../config/env.validation';

export const PRODUCT_MEDIA_BUCKET = 'product-media';

interface SupabaseServerCoreModule {
  resolveEnv: (overrides?: Record<string, unknown>) => {
    data: Record<string, unknown> | null;
    error: { message: string } | null;
  };
  verifyCredentials: (
    credentials: { token: string | null; apikey: string | null },
    options: { auth: 'user'; env?: Record<string, unknown> },
  ) => Promise<{
    data: {
      token: string | null;
      userClaims: {
        id: string;
        email?: string;
        userMetadata?: Record<string, unknown>;
      } | null;
      jwtClaims: Record<string, unknown> | null;
    } | null;
    error: { message: string; code?: string; status?: number } | null;
  }>;
  createContextClient: (options?: Record<string, unknown>) => SupabaseClient;
  createAdminClient: (options?: Record<string, unknown>) => SupabaseClient;
}

const SUPABASE_SERVER_CORE_SPECIFIER: string = '@supabase/server/core';

async function loadSupabaseCore(): Promise<SupabaseServerCoreModule> {
  if (process.env['VITEST']) {
    return (await import(
      /* @vite-ignore */ SUPABASE_SERVER_CORE_SPECIFIER
    )) as SupabaseServerCoreModule;
  }
  const importEsm = new Function('specifier', 'return import(specifier)') as <T>(
    specifier: string,
  ) => Promise<T>;
  return importEsm<SupabaseServerCoreModule>(SUPABASE_SERVER_CORE_SPECIFIER);
}

/**
 * Provides `@supabase/server` JWT verification and context/admin Supabase clients.
 */
@Injectable()
export class SupabaseService {
  private corePromise: Promise<SupabaseServerCoreModule> | null = null;

  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  private async getCore(): Promise<SupabaseServerCoreModule> {
    if (!this.corePromise) {
      this.corePromise = loadSupabaseCore();
    }
    return this.corePromise;
  }

  private buildEnvOverrides(): Record<string, unknown> {
    const url = this.configService.get('SUPABASE_URL', { infer: true });
    const publishableKey = this.configService.get('SUPABASE_PUBLISHABLE_KEY', { infer: true });
    const secretKey = this.configService.get('SUPABASE_SECRET_KEY', { infer: true });
    const jwksUrl = this.configService.get('SUPABASE_JWKS_URL', { infer: true });
    const jwksInline = this.configService.get('SUPABASE_JWKS', { infer: true });

    const overrides: Record<string, unknown> = {};
    if (url) overrides['url'] = url;
    if (publishableKey) overrides['publishableKeys'] = { default: publishableKey };
    if (secretKey) overrides['secretKeys'] = { default: secretKey };

    if (jwksInline) {
      try {
        const parsed = JSON.parse(jwksInline) as unknown;
        overrides['jwks'] = Array.isArray(parsed) ? { keys: parsed } : parsed;
      } catch {
        overrides['jwks'] = null;
      }
    } else if (jwksUrl) {
      overrides['jwks'] = new URL(jwksUrl);
    }

    return overrides;
  }

  private buildClientOptions(): Record<string, unknown> {
    if (typeof globalThis.WebSocket === 'undefined') {
      return {
        realtime: { transport: WebSocket },
      };
    }
    return {};
  }

  /**
   * Verifies a Supabase Auth bearer JWT using JWKS and returns normalized claims.
   * Never trusts `user_metadata` for roles or permissions.
   */
  async verifyUserToken(token: string): Promise<VerifiedTokenClaims> {
    const core = await this.getCore();
    const result = await core.verifyCredentials(
      { token, apikey: null },
      {
        auth: 'user',
        env: this.buildEnvOverrides(),
      },
    );

    if (result.error || !result.data?.userClaims?.id) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Invalid or expired authentication token',
      });
    }

    const email = result.data.userClaims.email?.trim().toLowerCase();
    if (!email) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Authentication token does not include an email claim',
      });
    }

    return {
      userId: result.data.userClaims.id,
      email,
      userMetadata: result.data.userClaims.userMetadata,
    };
  }

  /**
   * Creates a caller-scoped Supabase client enforcing PostgreSQL RLS policies.
   */
  async createUserClient(token: string): Promise<SupabaseClient> {
    const core = await this.getCore();
    return core.createContextClient({
      auth: { token },
      env: this.buildEnvOverrides(),
      supabaseOptions: this.buildClientOptions(),
    });
  }

  /**
   * Creates a server-side admin Supabase client. Never expose to browser code.
   */
  async createAdminClient(): Promise<SupabaseClient> {
    const core = await this.getCore();
    return core.createAdminClient({
      env: this.buildEnvOverrides(),
      supabaseOptions: this.buildClientOptions(),
    });
  }

  /**
   * Resolves a safe public URL for an object stored in the `product-media` bucket.
   */
  getPublicProductMediaUrl(storagePath: string): string {
    if (storagePath.startsWith('https://') || storagePath.startsWith('http://')) {
      return storagePath;
    }
    const baseUrl = this.configService.get('SUPABASE_URL', { infer: true })?.replace(/\/+$/, '');
    const cleanPath = storagePath.replace(/^\/+/, '');
    if (!baseUrl) {
      return `/storage/v1/object/public/${PRODUCT_MEDIA_BUCKET}/${cleanPath}`;
    }
    return `${baseUrl}/storage/v1/object/public/${PRODUCT_MEDIA_BUCKET}/${cleanPath}`;
  }

  /**
   * Generates a short-lived signed upload URL in the `product-media` bucket via admin credentials.
   */
  async createSignedProductMediaUpload(
    storagePath: string,
  ): Promise<{ signedUrl: string; token: string; path: string; publicUrl: string }> {
    const supabaseUrl = this.configService.get('SUPABASE_URL', { infer: true });
    const secretKey = this.configService.get('SUPABASE_SECRET_KEY', { infer: true });
    if (!supabaseUrl || !secretKey) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Supabase Storage is not configured',
      });
    }

    const admin = await this.createAdminClient();
    const { data, error } = await admin.storage
      .from(PRODUCT_MEDIA_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Failed to create signed upload URL for product media',
      });
    }

    return {
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path,
      publicUrl: this.getPublicProductMediaUrl(data.path),
    };
  }

  /**
   * Best-effort deletion of a product media object from Supabase Storage.
   */
  async removeProductMediaObject(storagePath: string): Promise<void> {
    if (storagePath.startsWith('https://') || storagePath.startsWith('http://')) {
      return;
    }
    const supabaseUrl = this.configService.get('SUPABASE_URL', { infer: true });
    const secretKey = this.configService.get('SUPABASE_SECRET_KEY', { infer: true });
    if (!supabaseUrl || !secretKey) {
      return;
    }

    try {
      const admin = await this.createAdminClient();
      await admin.storage.from(PRODUCT_MEDIA_BUCKET).remove([storagePath]);
    } catch {
      // Storage cleanup is best-effort so DB removal never leaves orphan state if storage is unreachable.
    }
  }
}
