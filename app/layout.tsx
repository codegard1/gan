import type { Metadata } from 'next';
import React from 'react';
import { FluentProviders } from '../src/components/FluentProviders';
import './globals.css';

export const metadata: Metadata = {
  title: 'Conlang Workbench',
  description: 'A local-first and cloud-synced constructed language workbench for Gan'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <FluentProviders>{children}</FluentProviders>
      </body>
    </html>
  );
}
