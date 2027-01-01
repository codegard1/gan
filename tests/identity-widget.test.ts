import { describe, expect, it } from 'vitest';
import { customIdentityUrl, pickIdentityWidget } from '../src/auth/identity-widget.js';

const widget = () => ({ init() {}, on() {}, open() {}, close() {}, logout() {}, currentUser: () => null });

describe('Netlify Identity widget loading', () => {
  it('uses the default export when the package provides one', () => {
    const w = widget();
    expect(pickIdentityWidget({ default: w }, undefined)).toBe(w);
  });

  it('falls back to the global when the module exports nothing (widget v2)', () => {
    const w = widget();
    // What the bundler hands back for the v2 browser bundle: an empty module namespace.
    expect(pickIdentityWidget({}, w)).toBe(w);
    expect(pickIdentityWidget({ default: undefined }, w)).toBe(w);
  });

  it('reports failure instead of returning something unusable', () => {
    expect(pickIdentityWidget({}, undefined)).toBeNull();
    expect(pickIdentityWidget({ default: { open: 'nope' } }, null)).toBeNull();
  });

  it('only overrides the identity endpoint for a different site', () => {
    expect(customIdentityUrl(undefined, 'https://gan.example')).toBeNull();
    expect(customIdentityUrl('https://gan.example/', 'https://gan.example')).toBeNull();
    expect(customIdentityUrl('https://gan.example', 'http://localhost:3000')).toBe('https://gan.example/.netlify/identity');
  });
});
