import { createHash } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

const ISSUER = 'glimpse-api';
const AUDIENCE = 'glimpse-extension';

export interface TokenService {
  issueAnonymous(installId: string): Promise<{ token: string; expiresAt: number }>;
  verify(token: string): Promise<{ userId: string } | null>;
}

export function createTokenService(secret: string, ttlDays: number): TokenService {
  const key = new TextEncoder().encode(secret);

  return {
    async issueAnonymous(installId) {
      // Never put the raw install id in the token; derive a stable opaque user id.
      const userId = 'anon_' + createHash('sha256').update(installId).digest('hex').slice(0, 32);
      const expiresAt = Date.now() + ttlDays * 24 * 3600 * 1000;
      const token = await new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(Math.floor(expiresAt / 1000))
        .sign(key);
      return { token, expiresAt };
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: ['HS256'],
        });
        return payload.sub ? { userId: payload.sub } : null;
      } catch {
        return null;
      }
    },
  };
}
