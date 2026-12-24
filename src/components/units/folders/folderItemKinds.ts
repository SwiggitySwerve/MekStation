/**
 * The kinds of thing the folder screens file, and the words for each.
 */
export type FolderItemKind = 'unit' | 'pilot' | 'force';

export const FOLDER_ITEM_KINDS: Record<
  FolderItemKind,
  {
    readonly one: string;
    readonly many: string;
    readonly allLabel: string;
    readonly regionLabel: string;
  }
> = {
  unit: {
    one: 'design',
    many: 'designs',
    allLabel: 'All Designs',
    regionLabel: 'Design Folders',
  },
  pilot: {
    one: 'pilot',
    many: 'pilots',
    allLabel: 'All Pilots',
    regionLabel: 'Pilot Folders',
  },
  force: {
    one: 'force',
    many: 'forces',
    allLabel: 'All Forces',
    regionLabel: 'Force Folders',
  },
};

/** "1 design", "2 pilots". */
export function countedItems(count: number, kind: FolderItemKind): string {
  const { one, many } = FOLDER_ITEM_KINDS[kind];
  return `${count} ${count === 1 ? one : many}`;
}

/** "a", "a and b" or "a, b and c". */
export function joinWords(words: readonly string[]): string {
  if (words.length < 2) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * "designs", "designs and pilots" or "designs, pilots and forces": the kinds a
 * folder holds, the page's own kind first, or that kind alone when it holds
 * none.
 */
export function heldKindWords(
  held: ReadonlySet<FolderItemKind>,
  pageKind: FolderItemKind,
): string {
  const kinds = [pageKind, 'unit', 'pilot', 'force'] as const;
  const words = Array.from(new Set(kinds))
    .filter((kind) => held.has(kind))
    .map((kind) => FOLDER_ITEM_KINDS[kind].many);
  return joinWords(words) || FOLDER_ITEM_KINDS[pageKind].many;
}
