'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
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
};

const AppContext = createContext<AppContextValue>({
  themeMode: 'light',
  toggleTheme: () => {},
  netlifyUser: null,
  netlifyReady: false,
  openNetlifyLogin: () => {},
  logoutNetlify: () => {}
});

export function useAppContext() {
  return useContext(AppContext);
}

export function FluentProviders({ children }: { children: React.ReactNode }) {
  const [renderer] = useState(() => createDOMRenderer());
  const didRenderRef = React.useRef(false);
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
          init: () => void;
          on: (event: string, cb: (user?: any) => void) => void;
          currentUser: () => any;
          open: (tab?: string) => void;
          logout: () => void;
        };
        const syncUser = (u: any) => {
          if (!u) {
            setNetlifyUser(null);
            window.localStorage.removeItem('conlang_netlify_jwt');
            return;
          }
          const jwt = u?.token?.access_token ?? '';
          if (jwt) window.localStorage.setItem('conlang_netlify_jwt', jwt);
          setNetlifyUser({
            email: u.email ?? 'user',
            token: jwt,
            roles: Array.isArray(u?.app_metadata?.roles) ? u.app_metadata.roles : []
          });
        };

        try {
          widget.init();
          syncUser(widget.currentUser());
          widget.on('login', (u: any) => syncUser(u));
          widget.on('logout', () => syncUser(null));
          setNetlifyReady(true);
        } catch {
          setNetlifyReady(false);
        }
      })
      .catch(() => setNetlifyReady(false));
    return () => { active = false; };
  }, []);

  const toggleTheme = () => {
    setThemeMode(prev => {
      const next = prev === 'light' ? 'dark' : 'light';
      window.localStorage.setItem('conlang_theme', next);
      return next;
    });
  };

  const openNetlifyLogin = () => {
    import('netlify-identity-widget').then(mod => {
      const widget = (mod.default ?? mod) as { open: (tab?: string) => void };
      widget.open('login');
    }).catch(() => {});
  };

  const logoutNetlify = () => {
    import('netlify-identity-widget').then(mod => {
      const widget = (mod.default ?? mod) as { logout: () => void };
      widget.logout();
    }).catch(() => {});
  };

  const ctx = useMemo(
    () => ({ themeMode, toggleTheme, netlifyUser, netlifyReady, openNetlifyLogin, logoutNetlify }),
    [themeMode, netlifyUser, netlifyReady]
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
