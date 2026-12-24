/**
 * How folders are named on screen, and which names a player may give one.
 */
import type { IUnitFolder } from './unitFolderApi';

const MAX_NAME_LENGTH = 100;

/** "Parent / Child" for a nested folder, the plain name for a top-level one. */
export function folderPath(
  folder: IUnitFolder,
  folders: readonly IUnitFolder[],
): string {
  const names = [folder.name];
  const seen = new Set([folder.id]);
  let parentId = folder.parentId;
  while (parentId !== null && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = folders.find((candidate) => candidate.id === parentId);
    if (!parent) break;
    names.unshift(parent.name);
    parentId = parent.parentId;
  }
  return names.join(' / ');
}

/**
 * Why `name` cannot be used, or null when it can. `renamingId` is the folder
 * being renamed, which may keep its own name in another case.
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
  const taken = folders.some(
    (folder) =>
      folder.id !== renamingId &&
      folder.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  return taken ? `A folder named "${trimmed}" already exists.` : null;
}
