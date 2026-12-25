import type {
  ContentCategory,
  PermissionLevel,
  ShareableContentType,
} from '@/types/vault';

/** Whether a request names a permission level the vault can grant. */
export function isPermissionLevel(level: unknown): level is PermissionLevel {
  return ['read', 'write', 'admin'].includes(level as string);
}

/** Whether a request names a category the vault can share as a whole. */
export function isContentCategory(
  category: unknown,
): category is ContentCategory {
  return ['units', 'pilots', 'forces', 'encounters'].includes(
    category as string,
  );
}

/** Splits an item grant's `type:id`; null when it names no shareable item. */
export function parseItemScope(scopeId: string | null): {
  id: string;
  type: ShareableContentType;
} | null {
  if (!scopeId) return null;
  const separatorIndex = scopeId.indexOf(':');
  if (separatorIndex <= 0 || separatorIndex === scopeId.length - 1) {
    return null;
  }

  const type = scopeId.slice(0, separatorIndex);
  if (!['unit', 'pilot', 'force', 'encounter'].includes(type)) return null;

  return {
    type: type as ShareableContentType,
    id: scopeId.slice(separatorIndex + 1),
  };
}
