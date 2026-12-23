import { useEffect, useRef } from 'react';
import { create } from 'zustand';

import type { PageMenuCommand } from '@/components/settings/useElectron';

/**
 * What each desktop menu command does on the current page. A command without
 * an entry is grey in the menu. In a browser nothing reads this.
 */
export const usePageMenuCommands = create<
  Partial<Record<PageMenuCommand, () => void>>
>(() => ({}));

/** Offer a desktop menu command while the calling component is mounted. */
export function usePageMenuCommand(
  command: PageMenuCommand,
  enabled: boolean,
  run: () => void,
): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const handler = (): void => latest.current();
    usePageMenuCommands.setState({ [command]: handler });
    return () => {
      if (usePageMenuCommands.getState()[command] === handler) {
        usePageMenuCommands.setState({ [command]: undefined });
      }
    };
  }, [command, enabled]);
}
