/**
 * How folders are named on screen, and which names a player may give one.
 */
import type { IUnitFolder } from './unitFolderApi';

import { folderTrail } from './folderTree';

const MAX_NAME_LENGTH = 100;

/** "Parent / Child" for a nested folder, the plain name for a top-level one. */
export function folderPath(
  folder: IUnitFolder,
  folders: readonly IUnitFolder[],
): string {
  return folderTrail(folder, folders)
    .map((step) => step.name)
    .join(' / ');
}

/**
 * Why `name` cannot be used, or null when it can. `renamingId` is the folder
 * being renamed, which may keep its own name in another case.
 *
 * The server accepts any name, so these screens decide: a name is unique among
 * all folders, not only beside its siblings. Then a move, or a delete that
 * moves folders up, cannot put two folders with one path side by side.
 */
export function folderNameProblem(
  name: string,
  folders: readonly IUnitFolder[],
  renamingId?: string,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Enter a folder name.';
  if (trimmed.length > MAX_NAME_LENGTH)
    return `A folder name can have at most ${MAX_NAME_LENGTH} characters.`;
  const taken = folders.find(
    (folder) =>
      folder.id !== renamingId &&
      folder.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (!taken) return null;
  const where =
    taken.parentId === null ? '' : ` at "${folderPath(taken, folders)}"`;
  return `A folder named "${trimmed}" already exists${where}.`;
}
