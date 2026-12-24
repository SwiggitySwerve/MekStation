/**
 * Folders for saved designs, pilots or forces: choose which of them the page
 * lists, make, rename and delete folders, and file the ticked ones. The server
 * keeps one set of folders for all three; a page counts only its own kind.
 */
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui';

import {
  FOLDER_ITEM_KINDS,
  heldKindWords,
  type FolderItemKind,
} from './folderItemKinds';
import {
  addUnitsToFolder,
  createUnitFolder,
  deleteUnitFolder,
  removeUnitsFromFolder,
  renameUnitFolder,
  type IUnitFolder,
} from './unitFolderApi';
import {
  AddToFolderDialog,
  DeleteFolderDialog,
  FolderNameDialog,
} from './UnitFolderDialogs';
import { folderNameProblem, folderPath } from './unitFolderNames';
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

type OpenDialog = 'create' | 'rename' | 'delete' | 'add' | null;

interface Notice {
  readonly tone: 'success' | 'error';
  readonly text: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed.';
}

function ViewButton({
  label,
  count,
  active,
  quiet,
  onClick,
}: {
  readonly label: string;
  readonly count?: number;
  readonly active: boolean;
  /** Marks the open view by its outline, where the page has its own primary. */
  readonly quiet: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant={active && !quiet ? 'primary' : 'secondary'}
      size="sm"
      aria-pressed={active}
      onClick={onClick}
      className={`max-w-full ${active && quiet ? '!border-accent !bg-accent/10' : ''}`}
    >
      <span className="min-w-0 text-left [overflow-wrap:anywhere]">
        {label}
      </span>
      {count !== undefined && (
        <span className="bg-surface-deep text-text-theme-primary rounded-full px-2 py-0.5 text-xs font-semibold">
          {count}
        </span>
      )}
    </Button>
  );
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
  const counted = (count: number): string =>
    `${count} ${count === 1 ? words.one : words.many}`;
  // The pilot and force pages already have a primary button in their header.
  const quiet = kind !== 'unit';
  const { state, reload } = useUnitFolders(kind);
  const [view, setView] = useState(ALL);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removing, setRemoving] = useState(false);

  const ready = state.status === 'ready';
  const folders: readonly IUnitFolder[] = ready ? state.folders : [];
  const labelled = folders
    .map((folder) => ({ folder, label: folderPath(folder, folders) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const open = labelled.find((entry) => entry.folder.id === view);
  const activeView = ready && (view === UNFILED || open) ? view : ALL;

  const unfiled = itemIds.filter(
    (id) => !folders.some((folder) => folder.itemIds.has(id)),
  );
  const membersOf = (folder: IUnitFolder): string[] =>
    itemIds.filter((id) => folder.itemIds.has(id));
  const ticked = itemIds.filter((id) => selectedIds.has(id));
  const tickedInOpen = open
    ? ticked.filter((id) => open.folder.itemIds.has(id))
    : [];

  const shown =
    activeView === ALL
      ? null
      : activeView === UNFILED || !open
        ? unfiled
        : membersOf(open.folder);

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
    setView(next);
    setNotice(null);
  }

  function openDialog(next: OpenDialog): void {
    setNotice(null);
    setDialog(next);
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

  async function create(name: string): Promise<string | null> {
    const problem = folderNameProblem(name, folders);
    if (problem) return problem;
    return change(async () => {
      await createUnitFolder(name.trim());
      return { tone: 'success', text: `Folder "${name.trim()}" created.` };
    });
  }

  async function rename(
    folder: IUnitFolder,
    name: string,
  ): Promise<string | null> {
    const problem = folderNameProblem(name, folders, folder.id);
    if (problem) return problem;
    return change(async () => {
      await renameUnitFolder(folder.id, name.trim());
      return { tone: 'success', text: `Folder renamed to "${name.trim()}".` };
    });
  }

  async function remove(folder: IUnitFolder): Promise<string | null> {
    const held = heldKindWords(folder.held, kind);
    return change(async () => {
      await deleteUnitFolder(folder.id);
      setView(ALL);
      return {
        tone: 'success',
        text: `Folder "${folder.name}" deleted. Its ${held} stay saved.`,
      };
    });
  }

  async function addTicked(folderId: string): Promise<string | null> {
    const target = labelled.find((entry) => entry.folder.id === folderId);
    if (!target) return 'Choose a folder.';
    const fresh = ticked.filter((id) => !target.folder.itemIds.has(id));
    const present = ticked.length - fresh.length;
    return change(async () => {
      const { added, failed } = fresh.length
        ? await addUnitsToFolder(folderId, fresh, kind)
        : { added: 0, failed: 0 };
      const parts = [`Added ${counted(added)} to "${target.label}".`];
      if (present) parts.push(`${counted(present)} already there.`);
      if (failed) parts.push(`${counted(failed)} could not be added.`);
      return { tone: failed ? 'error' : 'success', text: parts.join(' ') };
    });
  }

  async function removeTicked(folder: IUnitFolder): Promise<void> {
    setRemoving(true);
    setNotice(null);
    const failed = await removeUnitsFromFolder(folder.id, tickedInOpen, kind);
    const removed = tickedInOpen.length - failed;
    await reload();
    setRemoving(false);
    const parts = [`Removed ${counted(removed)} from "${folder.name}".`];
    if (failed) parts.push(`${counted(failed)} could not be removed.`);
    setNotice({ tone: failed ? 'error' : 'success', text: parts.join(' ') });
  }

  return (
    <section aria-label={words.regionLabel} className="mb-6 min-w-0 space-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <ViewButton
          label={words.allLabel}
          count={itemIds.length}
          active={activeView === ALL}
          quiet={quiet}
          onClick={() => choose(ALL)}
        />
        {ready && (
          <>
            <ViewButton
              label="Not In A Folder"
              count={unfiled.length}
              active={activeView === UNFILED}
              quiet={quiet}
              onClick={() => choose(UNFILED)}
            />
            {labelled.map(({ folder, label }) => (
              <ViewButton
                key={folder.id}
                label={label}
                count={membersOf(folder).length}
                active={activeView === folder.id}
                quiet={quiet}
                onClick={() => choose(folder.id)}
              />
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openDialog('create')}
            >
              New Folder
            </Button>
          </>
        )}
      </div>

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
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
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
                  <Button onClick={onClearSelection}>Clear Selection</Button>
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
                  onClick={() => void removeTicked(open.folder)}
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

      {dialog === 'create' && (
        <FolderNameDialog
          title="New Folder"
          submitLabel="Create Folder"
          onSubmit={create}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'rename' && open && (
        <FolderNameDialog
          title="Rename Folder"
          submitLabel="Save Name"
          initialName={open.folder.name}
          onSubmit={(name) => rename(open.folder, name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && open && (
        <DeleteFolderDialog
          folderName={open.label}
          heldWords={heldKindWords(open.folder.held, kind)}
          hasSubfolders={folders.some(
            (folder) => folder.parentId === open.folder.id,
          )}
          onSubmit={() => remove(open.folder)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'add' && (
        <AddToFolderDialog
          options={labelled.map(({ folder, label }) => ({
            value: folder.id,
            label,
          }))}
          onSubmit={addTicked}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
