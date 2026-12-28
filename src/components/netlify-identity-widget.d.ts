declare module 'netlify-identity-widget' {
  const widget: {
    init(options?: Record<string, unknown>): void;
    open(tabName?: string): void;
    close(): void;
    logout(): void;
    currentUser(): {
      email?: string;
      token?: { access_token?: string };
      app_metadata?: { roles?: string[] };
      jwt?: (force?: boolean) => Promise<string>;
    } | null;
    on(event: string, callback: (user?: unknown) => void): void;
    off(event: string, callback?: (user?: unknown) => void): void;
  };
  export default widget;
}
