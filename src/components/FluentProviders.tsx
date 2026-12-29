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

type ThemeMode = 'light' | 'dark';

type AppContextValue = {
  themeMode: ThemeMode;
  toggleTheme: () => void;
  netlifyUser: { email: string; token: string; roles: string[] } | null;
  netlifyReady: boolean;
  openNetlifyLogin: () => void;
  logoutNetlify: () => void;
  getNetlifyJwt: () => Promise<string | null>;
};

const AppContext = createContext<AppContextValue>({
  themeMode: 'light',
  toggleTheme: () => {},
  netlifyUser: null,
  netlifyReady: false,
  openNetlifyLogin: () => {},
  logoutNetlify: () => {},
  getNetlifyJwt: async () => null
});

export function useAppContext() {
  return useContext(AppContext);
}

const JWT_STORAGE_KEY = 'conlang_netlify_jwt';

export function FluentProviders({ children }: { children: React.ReactNode }) {
  const [renderer] = useState(() => createDOMRenderer());
  const didRenderRef = useRef(false);
  const widgetRef = useRef<any>(null);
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
    import('netlify-identity-widget')
      .then(mod => {
        if (!active) return;
        const widget = (mod.default ?? mod) as {
          init: (opts?: Record<string, unknown>) => void;
          on: (event: string, cb: (user?: any) => void) => void;
          currentUser: () => any;
          open: (tab?: string) => void;
          close: () => void;
          logout: () => void;
        };
        widgetRef.current = widget;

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

        try {
          const siteUrl = (process.env.NEXT_PUBLIC_NETLIFY_SITE_URL ?? '').trim().replace(/\/+$/, '');
          if (siteUrl) {
            widget.init({ APIUrl: `${siteUrl}/.netlify/identity` });
          } else {
            widget.init();
          }
          syncUser(widget.currentUser());
          widget.on('login', (u: any) => {
            syncUser(u);
            try { widget.close(); } catch { /* ignore */ }
          });
          widget.on('logout', () => syncUser(null));
          setNetlifyReady(true);
        } catch {
          setNetlifyReady(false);
        }
      })
      .catch(() => setNetlifyReady(false));
    return () => { active = false; };
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeMode(prev => {
      const next = prev === 'light' ? 'dark' : 'light';
      window.localStorage.setItem('conlang_theme', next);
      return next;
    });
  }, []);

  const openNetlifyLogin = useCallback(() => {
    import('netlify-identity-widget').then(mod => {
      const widget = (mod.default ?? mod) as { open: (tab?: string) => void };
      widget.open('login');
    }).catch(() => {});
  }, []);

  const logoutNetlify = useCallback(() => {
    import('netlify-identity-widget').then(mod => {
      const widget = (mod.default ?? mod) as { logout: () => void };
      widget.logout();
    }).catch(() => {});
  }, []);

  const getNetlifyJwt = useCallback(async (): Promise<string | null> => {
    const widget = widgetRef.current;
    const current = widget?.currentUser?.();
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
