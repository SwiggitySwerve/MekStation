/**
 * What a card list needs to use the folder bar: the ticked cards, the ids the
 * open folder view lists, the tick box beside a card, and the words for a view
 * that lists nothing.
 */
import { useCallback, useState } from 'react';

import { Checkbox } from '@/components/ui';

import type { FolderViewKind } from './UnitFolderBar';

import { FOLDER_ITEM_KINDS, type FolderItemKind } from './folderItemKinds';

const NOTHING_TICKED: ReadonlySet<string> = new Set<string>();

interface IFolderListSelection {
  readonly selectedIds: ReadonlySet<string>;
  readonly setSelected: (id: string, ticked: boolean) => void;
  readonly clearSelection: () => void;
  /** null = everything; otherwise only these ids are listed. */
  readonly folderIds: ReadonlySet<string> | null;
  readonly setFolderIds: (ids: ReadonlySet<string> | null) => void;
  readonly view: FolderViewKind;
  readonly setView: (view: FolderViewKind) => void;
}

/** The page's side of the folder bar: ticks, listed ids and the open view. */
export function useFolderListSelection(): IFolderListSelection {
  const [selectedIds, setSelectedIds] = useState(NOTHING_TICKED);
  const [folderIds, setFolderIds] = useState<ReadonlySet<string> | null>(null);
  const [view, setView] = useState<FolderViewKind>('all');

  const setSelected = useCallback((id: string, ticked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (ticked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const clearSelection = useCallback(() => setSelectedIds(NOTHING_TICKED), []);

  return {
    selectedIds,
    setSelected,
    clearSelection,
    folderIds,
    setFolderIds,
    view,
    setView,
  };
}

/** What an empty folder view says; the page words its other empty states. */
export function folderEmptyText(
  kind: FolderItemKind,
  view: FolderViewKind,
): { readonly title: string; readonly message: string } {
  const { one, many, allLabel } = FOLDER_ITEM_KINDS[kind];
  return view === 'unfiled'
    ? {
        title: `Every ${one} is in a folder`,
        message: `Choose ${allLabel} to see everything.`,
      }
    : {
        title: `No ${many} in this folder`,
        message: `Choose ${allLabel} to see everything. Select ${many} there to add them to a folder.`,
      };
}

/**
 * A card with its tick box outside it, so that ticking never follows the card's
 * link: beside the card, or above it on a phone, where the card needs the whole
 * width.
 */
export function SelectableCard({
  name,
  selected,
  onSelectedChange,
  children,
}: {
  readonly name: string;
  readonly selected: boolean;
  readonly onSelectedChange: (selected: boolean) => void;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start">
      <Checkbox
        label={<span className="sr-only">Select {name}</span>}
        checked={selected}
        onChange={onSelectedChange}
        className="shrink-0 self-start [&_label]:min-w-6 [&_label]:justify-center pointer-coarse:[&_label]:min-w-11"
      />
      <div className="grid min-w-0 grid-cols-1 sm:flex-1">{children}</div>
    </div>
  );
}
