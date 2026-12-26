interface IFakeItem {
  readonly accelerator?: string;
  readonly click?: () => void;
  enabled?: boolean;
  readonly id?: string;
  readonly label?: string;
  readonly role?: string;
  readonly submenu?: readonly IFakeItem[];
}

const flatten = (items: readonly IFakeItem[]): IFakeItem[] =>
  items.flatMap((item) => [item, ...flatten(item.submenu ?? [])]);
const mockSetApplicationMenu = jest.fn();

jest.mock('electron', () => ({
  app: { name: 'MekStation' },
  Menu: {
    buildFromTemplate: (template: readonly IFakeItem[]) => ({
      getMenuItemById: (id: string) =>
        flatten(template).find((item) => item.id === id) ?? null,
      template,
    }),
    setApplicationMenu: mockSetApplicationMenu,
  },
}));

import { PAGE_MENU_COMMANDS } from '../../types/BaseTypes';
import { handleSettingsChange } from '../main.behavior';
import { MenuManager } from '../MenuManager';

function build() {
  const onMenuCommand = jest.fn();
  const onOpenRecent = jest.fn();
  const manager = new MenuManager({
    developmentMode: false,
    onMenuCommand,
    onOpenRecent,
  });
  manager.initialize();
  const items = () =>
    flatten(mockSetApplicationMenu.mock.lastCall?.[0].template);
  const item = (label: string) => {
    const found = items().find((entry) => entry.label === label);
    if (!found) throw new Error(`No menu item ${label}`);
    return found;
  };
  return { item, items, manager, onMenuCommand, onOpenRecent };
}

describe('desktop menu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('enables exactly the page commands the page can run now', () => {
    const { item, manager, onMenuCommand } = build();
    expect(item('Save...').enabled).toBe(false);
    expect(item('Undo').enabled).toBe(false);

    manager.setPageCommands(['file:save', 'edit:undo']);
    expect(item('Save...').enabled).toBe(true);
    expect(item('Undo').enabled).toBe(true);
    expect(item('Redo').enabled).toBe(false);
    item('Save...').click?.();
    expect(onMenuCommand).toHaveBeenCalledWith('file:save');

    manager.setPageCommands([]);
    expect(item('Save...').enabled).toBe(false);
  });

  it('offers the developer tools while the setting is on', () => {
    const { items, manager, onMenuCommand } = build();
    const tools = () =>
      items().find((entry) => entry.label === 'Toggle Developer Tools');
    const set = (newValue: boolean) =>
      handleSettingsChange({
        event: { key: 'enableDevTools', oldValue: !newValue, newValue },
        menuManager: manager,
        recentFilesService: null,
        sendToRenderer: jest.fn(),
        settingsService: null,
      });
    expect(tools()).toBeUndefined();

    set(true);
    tools()?.click?.();
    expect(onMenuCommand).toHaveBeenCalledWith('view:dev-tools');

    set(false);
    expect(tools()).toBeUndefined();
  });

  it('has one item for every page command', () => {
    const { items } = build();
    const ids = items().flatMap((entry) => (entry.id ? [entry.id] : []));
    expect(ids.sort()).toEqual([...PAGE_MENU_COMMANDS].sort());
  });

  it('keeps the enabled page commands when the recent list changes', () => {
    const { item, manager, onOpenRecent } = build();
    manager.setPageCommands(['file:print']);
    manager.updateRecentFiles([
      {
        id: 'canonical:battlemechs:atlas-as7-d',
        lastOpened: '2026-12-22T00:00:00.000Z',
        name: 'Atlas',
        path: '',
        tonnage: 100,
        unitType: 'BattleMech',
        variant: 'AS7-D',
      },
    ]);
    expect(item('Print...').enabled).toBe(true);
    item('Atlas AS7-D (100t)').click?.();
    expect(onOpenRecent).toHaveBeenCalledWith(
      'canonical:battlemechs:atlas-as7-d',
    );
  });

  it.each([
    ['win32', 'Ctrl+Shift+N'],
    ['linux', 'Ctrl+Shift+N'],
    ['darwin', 'Cmd+Shift+N'],
  ])('offers New Window in File on %s', (platform, accelerator) => {
    const real = process.platform;
    Object.defineProperty(process, 'platform', { value: platform });
    try {
      const { item, onMenuCommand } = build();
      const file = item('File').submenu ?? [];
      const entry = file.find((found) => found.label === 'New Window');
      expect(entry).toMatchObject({ accelerator });
      entry?.click?.();
      expect(onMenuCommand).toHaveBeenCalledWith('window:new');
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });

  it('zooms through the built-in roles', () => {
    const { item } = build();
    expect(item('Zoom In').role).toBe('zoomIn');
    expect(item('Zoom Out').role).toBe('zoomOut');
    expect(item('Reset Zoom').role).toBe('resetZoom');
  });
});
