import type { BackendKind } from '../db/repository.js';

export type AuthUser = {
  email: string;
  roles: string[];
  provider: 'netlify-identity';
};

export type AuthEvaluation = {
  netlifyIdentityEnabled: boolean;
  authRequired: boolean;
  authenticated: boolean;
  authorized: boolean;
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
    process.env.DEPLOY_PRIME_URL ??
    ''
  ).trim().replace(/\/+$/, '');
}

export function isNetlifyIdentityEnabled(siteUrl = getNetlifySiteUrl()): boolean {
  const flag = (
    process.env.NEXT_PUBLIC_NETLIFY_IDENTITY_ENABLED ??
    process.env.NETLIFY_IDENTITY_ENABLED ??
    ''
  ).trim().toLowerCase();
  if (flag === 'false') return false;
  if (flag === 'true') return true;
  return Boolean(siteUrl);
}

function parseAllowedEmails(override?: string[]): Set<string> {
  const list = override ?? (process.env.NETLIFY_ALLOWED_EMAILS ?? '').split(',');
  const out = new Set<string>();
  for (const item of list) {
    const trimmed = item.trim().toLowerCase();
    if (trimmed) out.add(trimmed);
  }
  return out;
}

function parseRequiredRole(override?: string): string {
  return (override ?? process.env.NETLIFY_REQUIRED_ROLE ?? '').trim().toLowerCase();
}

export function isUserAuthorized(
  user: AuthUser,
  options: { allowedEmails?: string[]; requiredRole?: string } = {}
): boolean {
  const allowedEmails = parseAllowedEmails(options.allowedEmails);
  if (allowedEmails.size > 0 && !allowedEmails.has(user.email.toLowerCase())) {
    return false;
  }
  const requiredRole = parseRequiredRole(options.requiredRole);
  if (requiredRole && !user.roles.some(r => r.toLowerCase() === requiredRole)) {
    return false;
  }
  return true;
}

export function extractBearerToken(headers: { get(name: string): string | null }): string | null {
  const auth = headers.get('authorization');
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const val = auth.slice(7).trim();
  return val.length > 0 ? val : null;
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
    backend?: BackendKind;
    authRequired?: boolean;
    netlifySiteUrl?: string;
    netlifyIdentityEnabled?: boolean;
    allowedEmails?: string[];
    requiredRole?: string;
    verifyJwt?: VerifyNetlifyJwt;
  } = {}
): Promise<AuthEvaluation> {
  const siteUrl = (options.netlifySiteUrl ?? getNetlifySiteUrl()).trim().replace(/\/+$/, '');
  const netlifyIdentityEnabled = options.netlifyIdentityEnabled ?? isNetlifyIdentityEnabled(siteUrl);
  const authRequired = options.authRequired ?? (options.backend === 'mongodb' || netlifyIdentityEnabled);
  const bearerToken = extractBearerToken(headers);

  if (bearerToken && (siteUrl || options.verifyJwt)) {
    const verify = options.verifyJwt ?? defaultVerifyNetlifyJwt;
    const netlifyUser = await verify(bearerToken, siteUrl || 'https://netlify.local');
    if (netlifyUser) {
      return {
        netlifyIdentityEnabled: true,
        authRequired,
        authenticated: true,
        authorized: isUserAuthorized(netlifyUser, {
          allowedEmails: options.allowedEmails,
          requiredRole: options.requiredRole
        }),
        user: netlifyUser
      };
    }
  }

  return {
    netlifyIdentityEnabled,
    authRequired,
    authenticated: false,
    authorized: !authRequired,
    user: null
  };
}
