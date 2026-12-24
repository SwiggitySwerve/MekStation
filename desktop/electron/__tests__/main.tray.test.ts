const mockBuildFromTemplate = jest.fn((template: unknown) => template);

jest.mock('electron', () => ({
  app: { quit: jest.fn() },
  Menu: { buildFromTemplate: mockBuildFromTemplate },
}));

import { buildTrayMenu } from '../main.tray';

interface ITrayItem {
  readonly click?: () => void;
  readonly label?: string;
}

it.each([
  ['New Unit', 'file:new'],
  ['Import Unit', 'file:import'],
])('%s shows the window and runs %s in the page', (label, command) => {
  const calls: string[] = [];
  buildTrayMenu({
    checkForUpdates: async () => undefined,
    handleOpenRecent: () => undefined,
    onMenuCommand: (sent) => calls.push(sent),
    recentFiles: [],
    showMainWindow: () => calls.push('show'),
  });
  const items = mockBuildFromTemplate.mock.lastCall?.[0] as ITrayItem[];

  items.find((item) => item.label === label)?.click?.();

  expect(calls).toEqual(['show', command]);
});

it('opens a new window without raising the old one', () => {
  const calls: string[] = [];
  buildTrayMenu({
    checkForUpdates: async () => undefined,
    handleOpenRecent: () => undefined,
    onMenuCommand: (sent) => calls.push(sent),
    recentFiles: [],
    showMainWindow: () => calls.push('show'),
  });
  const items = mockBuildFromTemplate.mock.lastCall?.[0] as ITrayItem[];

  items.find((item) => item.label === 'New Window')?.click?.();

  expect(calls).toEqual(['window:new']);
});
