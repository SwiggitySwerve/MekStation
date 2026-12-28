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
  ['New Unit', ['show', 'file:new']],
  ['Import Unit', ['show', 'file:import']],
  // A new window does not raise the old one.
  ['New Window', ['window:new']],
])('%s sends %j', (label, expected) => {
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

  expect(calls).toEqual(expected);
});
