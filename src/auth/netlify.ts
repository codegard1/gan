import { timingSafeEqual } from 'node:crypto';

export type AuthUser = {
  email: string;
  roles: string[];
  provider: 'netlify-identity' | 'token';
};

export type AuthEvaluation = {
  netlifyIdentityEnabled: boolean;
  authRequired: boolean;
  authenticated: boolean;
  user: AuthUser | null;
};

type CachedUser = {
  user: AuthUser;
  expiresAt: number;
};

const userCache = new Map<string, CachedUser>();
const CACHE_TTL_MS = 60_000;

export function getNetlifySiteUrl(): string {
  return (
    process.env.NETLIFY_SITE_URL ??
    process.env.NEXT_PUBLIC_NETLIFY_SITE_URL ??
    process.env.URL ??
    ''
  ).trim().replace(/\/+$/, '');
}

export function isNetlifyIdentityEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_NETLIFY_IDENTITY_ENABLED === 'true') return true;
  if (process.env.NETLIFY_IDENTITY_ENABLED === 'true') return true;
  return Boolean(process.env.NETLIFY && getNetlifySiteUrl());
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function extractCredentials(headers: {
  get(name: string): string | null;
}): { customToken: string | null; bearerToken: string | null } {
  const custom = headers.get('x-conlang-token');
  const auth = headers.get('authorization');
  let bearer: string | null = null;
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const val = auth.slice(7).trim();
    bearer = val.length > 0 ? val : null;
  }
  return {
    customToken: custom && custom.trim().length > 0 ? custom.trim() : null,
    bearerToken: bearer
  };
}

export type VerifyNetlifyJwt = (jwt: string, siteUrl: string) => Promise<AuthUser | null>;

const defaultVerifyNetlifyJwt: VerifyNetlifyJwt = async (jwt: string, siteUrl: string) => {
  const cached = userCache.get(jwt);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }
  try {
    const res = await fetch(`${siteUrl}/.netlify/identity/user`, {
      headers: { Authorization: `Bearer ${jwt}` }
    });
    if (!res.ok) return null;
    const data = await res.json() as {
      email?: string;
      app_metadata?: { roles?: string[] };
    };
    if (!data.email) return null;
    const user: AuthUser = {
      email: data.email,
      roles: Array.isArray(data.app_metadata?.roles) ? data.app_metadata!.roles : [],
      provider: 'netlify-identity'
    };
    userCache.set(jwt, { user, expiresAt: Date.now() + CACHE_TTL_MS });
    return user;
  } catch {
    return null;
  }
};

export async function evaluateAuth(
  headers: { get(name: string): string | null },
  options: {
    configuredToken?: string;
    netlifySiteUrl?: string;
    netlifyIdentityEnabled?: boolean;
    verifyJwt?: VerifyNetlifyJwt;
  } = {}
): Promise<AuthEvaluation> {
  const configuredToken = (options.configuredToken ?? process.env.CONLANG_TOKEN ?? '').trim();
  const siteUrl = (options.netlifySiteUrl ?? getNetlifySiteUrl()).trim().replace(/\/+$/, '');
  const netlifyIdentityEnabled = options.netlifyIdentityEnabled ?? (Boolean(siteUrl) && isNetlifyIdentityEnabled());
  const authRequired = configuredToken.length > 0;
  const { customToken, bearerToken } = extractCredentials(headers);

  // Check shared CONLANG_TOKEN first
  if (configuredToken.length > 0) {
    if ((customToken && safeEqual(configuredToken, customToken)) || (bearerToken && safeEqual(configuredToken, bearerToken))) {
      return {
        netlifyIdentityEnabled,
        authRequired,
        authenticated: true,
        user: { email: 'token-admin', roles: ['admin'], provider: 'token' }
      };
    }
  }

  // Check Netlify Identity JWT if bearer token present and siteUrl configured
  if (bearerToken && siteUrl) {
    const verify = options.verifyJwt ?? defaultVerifyNetlifyJwt;
    const netlifyUser = await verify(bearerToken, siteUrl);
    if (netlifyUser) {
      return {
        netlifyIdentityEnabled: true,
        authRequired,
        authenticated: true,
        user: netlifyUser
      };
    }
  }

  return {
    netlifyIdentityEnabled,
    authRequired,
    authenticated: !authRequired,
    user: null
  };
}
