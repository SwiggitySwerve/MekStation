/**
 * Folders for saved designs, pilots or forces: choose which of them the page
 * lists, make, rename, move and delete folders, and file the ticked ones. The
 * server keeps one set of folders for all three; a page counts only its own
 * kind. A folder also counts and lists what is in the folders inside it
 * (folderTree.ts).
 */
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui';

import {
  FolderBarDialogs,
  type IFolderNotice as Notice,
  type IOpenDialog,
} from './FolderBarDialogs';
import {
  countedItems,
  FOLDER_ITEM_KINDS,
  joinWords,
  type FolderItemKind,
} from './folderItemKinds';
import { childFolders, folderSubtree, folderTrail } from './folderTree';
import { FolderViews, ViewButton } from './FolderViews';
import { removeFilings, type IUnitFolder } from './unitFolderApi';
import { folderPath } from './unitFolderNames';
import { useUnitFolders } from './useUnitFolders';

interface UnitFolderBarProps {
  /** Ids of all saved designs that exist now. */
  readonly unitIds: readonly string[];
  /** Designs the player has ticked on the page. */
  readonly selectedIds: ReadonlySet<string>;
  /** null = all designs; otherwise only these ids are shown. */
  readonly onFilterChange: (ids: ReadonlySet<string> | null) => void;
}

interface FolderBarProps {
  readonly kind: FolderItemKind;
  /** Ids of everything of this kind that the page can list. */
  readonly itemIds: readonly string[];
  /** What the player has ticked on the page. */
  readonly selectedIds: ReadonlySet<string>;
  /** null = everything; otherwise only these ids are shown. */
  readonly onFilterChange: (ids: ReadonlySet<string> | null) => void;
  /** Told which sort of view is open, for the page's empty state. */
  readonly onViewChange?: (view: FolderViewKind) => void;
  /** When given, the bar counts the ticked ones and offers to untick them. */
  readonly onClearSelection?: () => void;
}

export type FolderViewKind = 'all' | 'unfiled' | 'folder';

/** Folder ids are "folder-<uuid>", so these two cannot collide with one. */
const ALL = 'all';
const UNFILED = 'unfiled';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed.';
}

/** The folder bar of the Custom Units page. */
export function UnitFolderBar({
  unitIds,
  selectedIds,
  onFilterChange,
}: UnitFolderBarProps): React.ReactElement {
  return (
    <FolderBar
      kind="unit"
      itemIds={unitIds}
      selectedIds={selectedIds}
      onFilterChange={onFilterChange}
    />
  );
}

export function FolderBar({
  kind,
  itemIds,
  selectedIds,
  onFilterChange,
  onViewChange,
  onClearSelection,
}: FolderBarProps): React.ReactElement {
  const words = FOLDER_ITEM_KINDS[kind];
  const counted = (count: number): string => countedItems(count, kind);
  // The pilot and force pages already have a primary button in their header.
  const quiet = kind !== 'unit';
  const { state, reload } = useUnitFolders(kind);
  const [view, setView] = useState(ALL);
  const [dialog, setDialog] = useState<IOpenDialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removing, setRemoving] = useState(false);
  const section = useRef<HTMLElement>(null);
  // Set by an action whose button may be gone once it is done: put focus on the
  // open view's button, always ('view') or only if it fell off the page.
  const focusNext = useRef<'view' | 'if-lost' | null>(null);

  useEffect(() => {
    const wanted = focusNext.current;
    if (!wanted || dialog || removing) return;
    focusNext.current = null;
    const focused = document.activeElement;
    if (wanted === 'if-lost' && focused && focused !== document.body) return;
    section.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus();
  });

  const ready = state.status === 'ready';
  const folders: readonly IUnitFolder[] = ready ? state.folders : [];
  const open = folders.find((folder) => folder.id === view);
  const openTree = open ? folderSubtree(open, folders) : [];
  const trail = open ? folderTrail(open, folders) : [];
  const activeView = ready && (view === UNFILED || open) ? view : ALL;

  const unfiled = itemIds.filter(
    (id) => !folders.some((folder) => folder.itemIds.has(id)),
  );
  const membersOf = (folder: IUnitFolder): string[] => {
    const tree = folderSubtree(folder, folders);
    return itemIds.filter((id) =>
      tree.some((inside) => inside.itemIds.has(id)),
    );
  };
  const ticked = itemIds.filter((id) => selectedIds.has(id));
  const tickedInOpen = ticked.filter((id) =>
    openTree.some((folder) => folder.itemIds.has(id)),
  );

  const shown =
    activeView === ALL
      ? null
      : activeView === UNFILED || !open
        ? unfiled
        : membersOf(open);

  // The page may pass a new callback on every render, so it is called only when
  // the listed ids change, never because the callback did.
  const filterKey = JSON.stringify(shown);
  const report = useRef(onFilterChange);
  useEffect(() => {
    report.current = onFilterChange;
  });
  useEffect(() => {
    const ids = JSON.parse(filterKey) as string[] | null;
    report.current(ids === null ? null : new Set(ids));
  }, [filterKey]);

  const viewKind: FolderViewKind =
    activeView === ALL || activeView === UNFILED ? activeView : 'folder';
  const reportView = useRef(onViewChange);
  useEffect(() => {
    reportView.current = onViewChange;
  });
  useEffect(() => {
    reportView.current?.(viewKind);
  }, [viewKind]);

  function choose(next: string): void {
    // The chosen button may move to the trail, so follow it with the focus.
    if (next !== activeView) focusNext.current = 'view';
    setView(next);
    setNotice(null);
  }

  function openDialog(kind: IOpenDialog['kind']): void {
    setNotice(null);
    setDialog({ kind, folder: open ?? null, folders });
  }

  function closeDialog(): void {
    focusNext.current ??= 'if-lost';
    setDialog(null);
  }

  /** Runs one folder change for a dialog, then reloads what the server holds. */
  async function change(
    request: () => Promise<Notice>,
  ): Promise<string | null> {
    try {
      const result = await request();
      await reload();
      setNotice(result);
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }

  /** Takes the ticked ones out of the open folder and the folders inside it. */
  async function removeTicked(folder: IUnitFolder): Promise<void> {
    focusNext.current = 'if-lost';
    setRemoving(true);
    setNotice(null);
    const filings = openTree.flatMap((inside) =>
      tickedInOpen
        .filter((itemId) => inside.itemIds.has(itemId))
        .map((itemId) => ({ folderId: inside.id, itemId })),
    );
    const kept = await removeFilings(filings, kind);
    const failed = new Set(kept.map((filing) => filing.itemId)).size;
    const removed = tickedInOpen.length - failed;
    // Where something was in fact taken from, by full path.
    const sources = openTree
      .filter((inside) =>
        filings.some(
          (filing) => filing.folderId === inside.id && !kept.includes(filing),
        ),
      )
      .map((inside) => `"${folderPath(inside, folders)}"`);
    const from = joinWords(sources) || `"${folderPath(folder, folders)}"`;
    await reload();
    setRemoving(false);
    const parts = [`Removed ${counted(removed)} from ${from}.`];
    if (failed) parts.push(`${counted(failed)} could not be removed.`);
    setNotice({ tone: failed ? 'error' : 'success', text: parts.join(' ') });
  }

  const viewButton = (folder: IUnitFolder): React.ReactElement => (
    <ViewButton
      label={folder.name}
      count={membersOf(folder).length}
      active={activeView === folder.id}
      quiet={quiet}
      onClick={() => choose(folder.id)}
    />
  );
  const allButton = (
    <ViewButton
      label={words.allLabel}
      count={itemIds.length}
      active={activeView === ALL}
      quiet={quiet}
      onClick={() => choose(ALL)}
    />
  );

  return (
    <section
      ref={section}
      aria-label={words.regionLabel}
      className="mb-6 min-w-0 space-y-3"
    >
      <FolderViews
        all={allButton}
        unfiled={
          ready && (
            <ViewButton
              label="Not In A Folder"
              count={unfiled.length}
              active={activeView === UNFILED}
              quiet={quiet}
              onClick={() => choose(UNFILED)}
            />
          )
        }
        trail={trail}
        openPath={open ? folderPath(open, folders) : null}
        inside={childFolders(open?.id ?? null, folders).sort((a, b) =>
          a.name.localeCompare(b.name),
        )}
        renderFolder={viewButton}
        newFolder={
          ready && (
            <Button variant="ghost" onClick={() => openDialog('create')}>
              New Folder
            </Button>
          )
        }
      />

      {state.status === 'loading' && (
        <p role="status" className="text-text-theme-secondary text-sm">
          Loading folders
        </p>
      )}
      {state.status === 'error' && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="min-w-0 text-sm text-red-400">
            Folders could not be loaded, so all {words.many} are shown.{' '}
            {state.message}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              focusNext.current = 'if-lost';
              void reload();
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {ready && (open || ticked.length > 0) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {ticked.length > 0 && (
            <>
              {onClearSelection && (
                <>
                  <span className="text-text-theme-primary text-sm font-semibold">
                    {ticked.length} Selected
                  </span>
                  <Button
                    onClick={() => {
                      focusNext.current = 'if-lost';
                      onClearSelection();
                    }}
                  >
                    Clear Selection
                  </Button>
                </>
              )}
              {folders.length > 0 ? (
                <Button
                  variant={quiet ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={() => openDialog('add')}
                >
                  Add To Folder
                </Button>
              ) : (
                <span className="text-text-theme-secondary text-sm">
                  Make a folder to group the selected {words.many}.
                </span>
              )}
              {open && tickedInOpen.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={removing}
                  onClick={() => void removeTicked(open)}
                >
                  Remove From Folder
                </Button>
              )}
            </>
          )}
          {open && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openDialog('rename')}
              >
                Rename Folder
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openDialog('move')}
              >
                Move Folder
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => openDialog('delete')}
              >
                Delete Folder
              </Button>
            </>
          )}
        </div>
      )}

      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`text-sm [overflow-wrap:anywhere] ${
            notice.tone === 'error' ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {notice.text}
        </p>
      )}

      {dialog && (
        <FolderBarDialogs
          kind={kind}
          dialog={dialog}
          folders={folders}
          ticked={ticked}
          change={change}
          onDeleted={(parentId) => {
            focusNext.current = 'view';
            setView(parentId ?? ALL);
          }}
          onClose={closeDialog}
        />
      )}
    </section>
  );
}
