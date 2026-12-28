import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type {
  IElectronAPI,
  PageMenuCommand,
} from '@/components/settings/useElectron';

import {
  hydrateTabs,
  loadUnitIntoTab,
} from '@/components/customizer/tabs/useMultiUnitTabsController.helpers';
import { useToast } from '@/components/shared/Toast';
import { findLibraryEntry } from '@/components/units/findLibraryEntry';
import {
  UNIT_IMPORTED_EVENT,
  UnitImportDialog,
} from '@/components/units/UnitImportDialog';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { logger } from '@/utils/logger';

import { usePageMenuCommand, usePageMenuCommands } from './pageMenuCommands';
import { parseRecentUnit } from './recentUnits';

/** Every page offers these: elsewhere they open the customizer first. */
const CUSTOMIZER_COMMANDS: readonly PageMenuCommand[] = [
  'file:new',
  'file:open',
];

const isDialogOpen = (): boolean =>
  document.querySelector('[aria-modal="true"], dialog[open]') !== null;

const carriesFiles = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes('Files') ?? false;

/** Connects the desktop menu, Open Recent and dropped files to the page. */
export function DesktopBridge({
  api,
}: {
  readonly api: IElectronAPI;
}): React.ReactElement | null {
  // The desktop is interactive before any pack work starts, including disk checks.
  useEffect(() => {
    if (!api.miniatures) return;
    const idle = window.requestIdleCallback(() => {
      void api.miniatures?.('status').catch(() => undefined);
    });
    const stop = api.onMiniaturesArrived?.((previews) =>
      window.dispatchEvent(
        new Event(
          previews
            ? 'mekstation:previews-ready'
            : 'mekstation:miniatures-ready',
        ),
      ),
    );
    const wake = () => void api.miniatures?.('wake').catch(() => undefined);
    window.addEventListener('online', wake);
    return () => {
      window.cancelIdleCallback(idle);
      stop?.();
      window.removeEventListener('online', wake);
    };
  }, [api]);
  const router = useRouter();
  const { showToast } = useToast();
  const [importFiles, setImportFiles] = useState<readonly File[] | null>(null);
  usePageMenuCommand('file:import', true, () => setImportFiles([]));

  const latest = useRef({ router, showToast });
  useEffect(() => {
    latest.current = { router, showToast };
  });

  useEffect(() => {
    let waiting: PageMenuCommand | null = null;

    const publish = (): void => {
      const handlers = usePageMenuCommands.getState();
      const offered = (Object.keys(handlers) as PageMenuCommand[]).filter(
        (command) => handlers[command],
      );
      api.setPageMenuCommands([
        ...new Set([...CUSTOMIZER_COMMANDS, ...offered]),
      ]);
      const run = waiting && handlers[waiting];
      if (run) {
        waiting = null;
        run();
      }
    };
    publish();
    const unsubscribe = usePageMenuCommands.subscribe(publish);

    api.onMenuCommand((command) => {
      if (isDialogOpen()) return;
      const run = usePageMenuCommands.getState()[command];
      if (run) {
        run();
      } else if (CUSTOMIZER_COMMANDS.includes(command)) {
        waiting = command;
        void latest.current.router.push('/customizer');
      }
    });

    const openRecent = async (recentId: string): Promise<void> => {
      const recent = parseRecentUnit(recentId);
      const files = await api.getRecentFiles();
      await hydrateTabs();
      const openTab = files.find((file) => file.id === recentId)?.path;
      const showTab = (tabId: string): void => {
        void latest.current.router.push(`/customizer/${tabId}`);
      };
      const { tabs, createTab } = useTabManagerStore.getState();
      if (openTab && tabs.some((tab) => tab.id === openTab)) {
        showTab(openTab);
        return;
      }
      const unit = recent && (await findLibraryEntry(recent));
      if (!recent || !unit) {
        await api.removeRecentFile(recentId);
        latest.current.showToast({
          message: 'That unit is no longer in the library.',
          variant: 'error',
        });
        return;
      }
      await loadUnitIntoTab({
        unit,
        source: recent.source,
        createTab,
        navigateToTab: showTab,
        setIsLoadDialogOpen: () => undefined,
        setIsLoadingUnit: () => undefined,
        showToast: (config) => latest.current.showToast(config),
      });
    };
    api.onOpenUnit((recentId) => {
      openRecent(recentId).catch((error: unknown) => {
        logger.error('[DesktopBridge] Could not open a recent unit:', error);
        latest.current.showToast({
          message: 'Could not open that unit. Please try again.',
          variant: 'error',
        });
      });
    });

    return () => {
      unsubscribe();
      api.setPageMenuCommands([]);
      api.removeAllListeners('menu:command');
      api.removeAllListeners('open-unit');
    };
  }, [api]);

  useEffect(() => {
    // A page's own drop target has already claimed the event by now.
    const allowDrop = (event: DragEvent): void => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent): void => {
      if (event.defaultPrevented || !carriesFiles(event)) return;
      event.preventDefault();
      if (!isDialogOpen()) {
        setImportFiles(Array.from(event.dataTransfer?.files ?? []));
      }
    };
    window.addEventListener('dragover', allowDrop);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', allowDrop);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return (
    importFiles && (
      <UnitImportDialog
        initialFiles={importFiles}
        onClose={() => setImportFiles(null)}
        onImported={() => window.dispatchEvent(new Event(UNIT_IMPORTED_EVENT))}
      />
    )
  );
}
