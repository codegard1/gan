/**
 * Locating the Netlify Identity widget after it is loaded.
 *
 * Version 2 of `netlify-identity-widget` ships a single browser bundle. Loaded as a
 * module it exports nothing: it attaches itself to `window.netlifyIdentity` and
 * initialises itself. Older versions exported the widget as the default export.
 */
export type IdentityWidget = {
  init: (options?: Record<string, unknown>) => void;
  on: (event: string, callback: (user?: unknown) => void) => void;
  off?: (event: string, callback?: (user?: unknown) => void) => void;
  open: (tab?: string) => void;
  close: () => void;
  logout: () => void;
  currentUser: () => unknown;
};

function isWidget(value: unknown): value is IdentityWidget {
  const v = value as Record<string, unknown> | null | undefined;
  return Boolean(v) && typeof v!.open === 'function' && typeof v!.on === 'function' && typeof v!.init === 'function';
}

export function pickIdentityWidget(moduleNamespace: unknown, globalWidget: unknown): IdentityWidget | null {
  const ns = moduleNamespace as { default?: unknown } | null | undefined;
  for (const candidate of [ns?.default, ns, globalWidget]) {
    if (isWidget(candidate)) return candidate;
  }
  return null;
}

/** The identity endpoint to point the widget at, or null to keep the current site's own. */
export function customIdentityUrl(configuredSiteUrl: string | undefined, currentOrigin: string): string | null {
  const site = (configuredSiteUrl ?? '').trim().replace(/\/+$/, '');
  if (!site || site === currentOrigin.replace(/\/+$/, '')) return null;
  return `${site}/.netlify/identity`;
}
