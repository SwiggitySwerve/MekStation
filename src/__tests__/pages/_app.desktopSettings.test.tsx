import type { Router } from 'next/router';

import { act, render, screen } from '@testing-library/react';
import React from 'react';

import App from '@/pages/_app';

jest.mock('@/styles/globals.css', () => ({}));
jest.mock('next/router', () => ({
  useRouter: () => ({
    route: '/',
    pathname: '/',
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));
jest.mock('@/components/common/Layout', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/common/TopBar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/services/persistence/IndexedDBService', () => ({
  getIndexedDBService: () => ({ initialize: () => new Promise(() => {}) }),
}));

const Page = () => <p>Page</p>;
const router = {} as Router;

afterEach(() => {
  Reflect.deleteProperty(window, 'electronAPI');
});

it('opens Preferences with Export Data when the desktop menu asks for it', async () => {
  let openPreferences = (): void => {};
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      isElectron: true,
      getSettings: () => Promise.resolve({ version: 1 }),
      onSettingsChange: jest.fn(),
      onMenuCommand: jest.fn(),
      onOpenUnit: jest.fn(),
      setPageMenuCommands: jest.fn(),
      onOpenSettings: (callback: () => void) => {
        openPreferences = callback;
      },
      removeAllListeners: jest.fn(),
    },
  });
  await act(async () => {
    render(<App Component={Page} pageProps={{}} router={router} />);
  });

  await act(async () => openPreferences());
  act(() => screen.getByRole('button', { name: 'Data' }).click());

  expect(screen.getByRole('button', { name: 'Export Data' })).toBeEnabled();
});
