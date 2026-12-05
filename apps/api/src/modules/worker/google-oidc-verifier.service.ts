import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicKey, JsonWebKey as NodeJsonWebKey, KeyObject, verify } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { ValidatedEnv } from '../../config/env.validation';

export interface VerifiedGoogleOidcClaims {
  sub?: string;
  email: string;
  emailVerified: boolean;
  issuer: string;
  audience: string;
  expiresAt: number;
}

interface GoogleJwk extends NodeJsonWebKey {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
}

interface CachedJwks {
  keys: GoogleJwk[];
  expiresAtMs: number;
}

const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const CLOCK_SKEW_SECONDS = 30;
const DEFAULT_JWKS_CACHE_MS = 300_000;

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(paddingLength), 'base64');
}

function parseJsonSegment(segment: string, label: string): Record<string, unknown> {
  try {
    const decoded = decodeBase64UrlToBuffer(segment).toString('utf8');
    const parsed: unknown = JSON.parse(decoded);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid ${label}`);
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new UnauthorizedException({
      code: ERROR_CODES.INVALID_TOKEN,
      message: `Malformed OIDC token ${label}`,
    });
  }
}

function parseMaxAgeMs(cacheControlHeader: string | null): number {
  if (!cacheControlHeader) {
    return DEFAULT_JWKS_CACHE_MS;
  }
  const match = /max-age=(\d+)/i.exec(cacheControlHeader);
  if (!match?.[1]) {
    return DEFAULT_JWKS_CACHE_MS;
  }
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_JWKS_CACHE_MS;
  }
  return Math.min(seconds * 1000, 3_600_000);
}

/**
 * Cryptographically verifies Google-signed OIDC ID tokens (`RS256`) issued by Cloud Tasks
 * and Cloud Scheduler using Google's OIDC JWKS, enforcing `iss`, `aud`, `exp`, `nbf`, and
 * `email_verified`.
 */
@Injectable()
export class GoogleOidcVerifierService {
  private cachedJwks: CachedJwks | null = null;
  private inFlightJwksFetch: Promise<GoogleJwk[]> | null = null;

  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  async verifyIdToken(token: string, expectedAudience: string): Promise<VerifiedGoogleOidcClaims> {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Malformed bearer OIDC token',
      });
    }

    const [headerSeg, payloadSeg, signatureSeg] = parts;
    const header = parseJsonSegment(headerSeg, 'header');
    const payload = parseJsonSegment(payloadSeg, 'payload');

    if (header['alg'] !== 'RS256') {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Unsupported OIDC token signing algorithm',
      });
    }

    const kid =
      typeof header['kid'] === 'string' && header['kid'].trim() ? header['kid'].trim() : null;
    if (!kid) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'OIDC token header missing key identifier (kid)',
      });
    }

    const keyObject = await this.resolvePublicKey(kid);
    const signingInput = Buffer.from(`${headerSeg}.${payloadSeg}`, 'ascii');
    const signature = decodeBase64UrlToBuffer(signatureSeg);

    let signatureValid = false;
    try {
      signatureValid = verify('RSA-SHA256', signingInput, keyObject, signature);
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Invalid OIDC token signature',
      });
    }

    const iss = typeof payload['iss'] === 'string' ? payload['iss'] : '';
    if (!VALID_GOOGLE_ISSUERS.has(iss)) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Untrusted OIDC token issuer',
      });
    }

    const aud = payload['aud'];
    if (typeof aud !== 'string' || aud !== expectedAudience) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'OIDC token audience mismatch',
      });
    }

    const exp = payload['exp'];
    if (typeof exp !== 'number' || !Number.isFinite(exp)) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'OIDC token missing expiration claim',
      });
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (nowSeconds - CLOCK_SKEW_SECONDS > exp) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'OIDC token has expired',
      });
    }

    const nbf = payload['nbf'];
    if (nbf !== undefined) {
      if (
        typeof nbf !== 'number' ||
        !Number.isFinite(nbf) ||
        nowSeconds + CLOCK_SKEW_SECONDS < nbf
      ) {
        throw new UnauthorizedException({
          code: ERROR_CODES.INVALID_TOKEN,
          message: 'OIDC token is not yet valid',
        });
      }
    }

    const emailVerified = payload['email_verified'] === true;
    const email = typeof payload['email'] === 'string' ? payload['email'].trim() : '';
    if (!emailVerified || !email) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'OIDC token missing verified email claim',
      });
    }

    return {
      sub: typeof payload['sub'] === 'string' ? payload['sub'] : undefined,
      email,
      emailVerified,
      issuer: iss,
      audience: aud,
      expiresAt: exp,
    };
  }

  private isTrustedRsaSignatureJwk(jwk: GoogleJwk, kid: string): boolean {
    return (
      jwk.kid === kid &&
      jwk.kty === 'RSA' &&
      (!jwk.use || jwk.use === 'sig') &&
      (!jwk.alg || jwk.alg === 'RS256')
    );
  }

  private async resolvePublicKey(kid: string): Promise<KeyObject> {
    let jwks = await this.getJwks(false);
    let matched = jwks.find((k) => this.isTrustedRsaSignatureJwk(k, kid));

    if (!matched) {
      jwks = await this.getJwks(true);
      matched = jwks.find((k) => this.isTrustedRsaSignatureJwk(k, kid));
    }

    if (!matched) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Unknown OIDC signing key identifier',
      });
    }

    try {
      return createPublicKey({ key: matched, format: 'jwk' });
    } catch {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Malformed OIDC JWK key material',
      });
    }
  }

  private async getJwks(forceRefresh: boolean): Promise<GoogleJwk[]> {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const inlineJwks = this.configService.get('GOOGLE_OIDC_JWKS', { infer: true });
    if (nodeEnv !== 'production' && inlineJwks) {
      return this.parseJwksJson(inlineJwks);
    }

    const nowMs = Date.now();
    if (!forceRefresh && this.cachedJwks && this.cachedJwks.expiresAtMs > nowMs) {
      return this.cachedJwks.keys;
    }

    if (!this.inFlightJwksFetch) {
      const jwksUrl = this.configService.get('GOOGLE_OIDC_JWKS_URL', { infer: true });
      this.inFlightJwksFetch = this.fetchRemoteJwks(jwksUrl).finally(() => {
        this.inFlightJwksFetch = null;
      });
    }

    return this.inFlightJwksFetch;
  }

  private parseJwksJson(rawJson: string): GoogleJwk[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new UnauthorizedException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Invalid GOOGLE_OIDC_JWKS configuration',
      });
    }

    const keys = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          Array.isArray((parsed as { keys?: unknown }).keys)
        ? (parsed as { keys: unknown[] }).keys
        : null;

    if (!keys) {
      throw new UnauthorizedException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'GOOGLE_OIDC_JWKS did not contain a valid JWK set',
      });
    }

    return keys.filter((k): k is GoogleJwk => typeof k === 'object' && k !== null);
  }

  private async fetchRemoteJwks(jwksUrl: string): Promise<GoogleJwk[]> {
    const response = await fetch(jwksUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      throw new UnauthorizedException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Unable to fetch Google OIDC public keys',
      });
    }

    const text = await response.text();
    const keys = this.parseJwksJson(text);
    const maxAgeMs = parseMaxAgeMs(response.headers.get('cache-control'));
    this.cachedJwks = {
      keys,
      expiresAtMs: Date.now() + maxAgeMs,
    };
    return keys;
  }
}
