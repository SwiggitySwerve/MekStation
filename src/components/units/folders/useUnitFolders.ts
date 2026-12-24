import { useCallback, useEffect, useRef, useState } from 'react';

import type { FolderItemKind } from './folderItemKinds';

import { listUnitFolders, type IUnitFolder } from './unitFolderApi';

export type UnitFoldersState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly folders: readonly IUnitFolder[] };

/**
 * Loads the folders on mount and again on `reload`. A reload keeps the loaded
 * folders on screen until the new answer arrives; only the latest answer counts.
 */
export function useUnitFolders(kind: FolderItemKind = 'unit'): {
  readonly state: UnitFoldersState;
  readonly reload: () => Promise<void>;
} {
  const [state, setState] = useState<UnitFoldersState>({ status: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setState((current) =>
      current.status === 'ready' ? current : { status: 'loading' },
    );
    try {
      const folders = await listUnitFolders(kind);
      if (request === latest.current) setState({ status: 'ready', folders });
    } catch (error) {
      if (request === latest.current)
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Request failed.',
        });
    }
  }, [kind]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
