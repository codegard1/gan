'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  FluentProvider,
  RendererProvider,
  SSRProvider,
  createDOMRenderer,
  renderToStyleElements,
  webDarkTheme,
  webLightTheme
} from '@fluentui/react-components';
import { useServerInsertedHTML } from 'next/navigation';
import { customIdentityUrl, pickIdentityWidget, type IdentityWidget } from '../auth/identity-widget';

type ThemeMode = 'light' | 'dark';

type AppContextValue = {
  themeMode: ThemeMode;
  toggleTheme: () => void;
  netlifyUser: { email: string; token: string; roles: string[] } | null;
  netlifyReady: boolean;
  /** Resolves false when the sign-in window could not be opened. */
  openNetlifyLogin: () => Promise<boolean>;
  logoutNetlify: () => void;
  getNetlifyJwt: () => Promise<string | null>;
};

const AppContext = createContext<AppContextValue>({
  themeMode: 'light',
  toggleTheme: () => {},
  netlifyUser: null,
  netlifyReady: false,
  openNetlifyLogin: async () => false,
  logoutNetlify: () => {},
  getNetlifyJwt: async () => null
});

export function useAppContext() {
  return useContext(AppContext);
}

const JWT_STORAGE_KEY = 'conlang_netlify_jwt';

async function loadIdentityWidget(): Promise<IdentityWidget> {
  const mod = await import('netlify-identity-widget');
  const widget = pickIdentityWidget(mod, (window as unknown as { netlifyIdentity?: unknown }).netlifyIdentity);
  if (!widget) throw new Error('The Netlify Identity widget loaded but exposed no API');
  return widget;
}

export function FluentProviders({ children }: { children: React.ReactNode }) {
  const [renderer] = useState(() => createDOMRenderer());
  const didRenderRef = useRef(false);
  const widgetRef = useRef<IdentityWidget | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [netlifyUser, setNetlifyUser] = useState<AppContextValue['netlifyUser']>(null);
  const [netlifyReady, setNetlifyReady] = useState(false);

  useServerInsertedHTML(() => {
    if (didRenderRef.current) return null;
    didRenderRef.current = true;
    return <>{renderToStyleElements(renderer)}</>;
  });

  useEffect(() => {
    const saved = window.localStorage.getItem('conlang_theme');
    if (saved === 'dark' || saved === 'light') {
      setThemeMode(saved);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let detach: (() => void) | null = null;

    const syncUser = (u: any) => {
      if (!u) {
        setNetlifyUser(null);
        window.localStorage.removeItem(JWT_STORAGE_KEY);
        return;
      }
      const jwt = u?.token?.access_token ?? '';
      if (jwt) window.localStorage.setItem(JWT_STORAGE_KEY, jwt);
      setNetlifyUser({
        email: u.email ?? 'user',
        token: jwt,
        roles: Array.isArray(u?.app_metadata?.roles) ? u.app_metadata.roles : []
      });
    };

    loadIdentityWidget()
      .then(widget => {
        if (!active) return;
        widgetRef.current = widget;

        // The widget initialises itself against this site as soon as it loads, and ignores
        // later init calls. To point it at another site, its frame has to be rebuilt.
        const apiUrl = customIdentityUrl(process.env.NEXT_PUBLIC_NETLIFY_SITE_URL, window.location.origin);
        if (apiUrl) {
          document.getElementById('netlify-identity-widget')?.remove();
          widget.init({ APIUrl: apiUrl });
        } else {
          widget.init();
        }

        const onLogin = (u: unknown) => {
          syncUser(u);
          try { widget.close(); } catch { /* ignore */ }
        };
        const onLogout = () => syncUser(null);
        widget.on('login', onLogin);
        widget.on('logout', onLogout);
        detach = () => {
          widget.off?.('login', onLogin);
          widget.off?.('logout', onLogout);
        };
        syncUser(widget.currentUser());
        setNetlifyReady(true);
      })
      .catch(error => {
        console.error('Netlify Identity could not be started', error);
        setNetlifyReady(false);
      });
    return () => {
      active = false;
      detach?.();
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeMode(prev => {
      const next = prev === 'light' ? 'dark' : 'light';
      window.localStorage.setItem('conlang_theme', next);
      return next;
    });
  }, []);

  const openNetlifyLogin = useCallback(async (): Promise<boolean> => {
    try {
      const widget = widgetRef.current ?? await loadIdentityWidget();
      widget.open('login');
      return true;
    } catch (error) {
      console.error('Netlify Identity sign-in could not be opened', error);
      return false;
    }
  }, []);

  const logoutNetlify = useCallback(() => {
    loadIdentityWidget()
      .then(widget => widget.logout())
      .catch(error => console.error('Netlify Identity sign-out failed', error));
  }, []);

  const getNetlifyJwt = useCallback(async (): Promise<string | null> => {
    const widget = widgetRef.current;
    const current = widget?.currentUser?.() as { jwt?: () => Promise<string>; token?: { access_token?: string } } | null | undefined;
    if (current) {
      if (typeof current.jwt === 'function') {
        try {
          const fresh = await current.jwt();
          if (fresh) {
            window.localStorage.setItem(JWT_STORAGE_KEY, fresh);
            return fresh;
          }
        } catch {
          // fallback to cached token
        }
      }
      const accessToken = current?.token?.access_token;
      if (typeof accessToken === 'string' && accessToken.length > 0) {
        window.localStorage.setItem(JWT_STORAGE_KEY, accessToken);
        return accessToken;
      }
    }
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(JWT_STORAGE_KEY);
    }
    return null;
  }, []);

  const ctx = useMemo(
    () => ({ themeMode, toggleTheme, netlifyUser, netlifyReady, openNetlifyLogin, logoutNetlify, getNetlifyJwt }),
    [themeMode, toggleTheme, netlifyUser, netlifyReady, openNetlifyLogin, logoutNetlify, getNetlifyJwt]
  );

  return (
    <AppContext.Provider value={ctx}>
      <RendererProvider renderer={renderer}>
        <SSRProvider>
          <FluentProvider theme={themeMode === 'dark' ? webDarkTheme : webLightTheme}>
            {children}
          </FluentProvider>
        </SSRProvider>
      </RendererProvider>
    </AppContext.Provider>
  );
}
