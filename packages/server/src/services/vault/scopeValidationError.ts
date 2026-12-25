import type { PermissionScopeType } from '@/types/vault';

/** What a grant or a share link still needs to name its scope, if anything. */
export function scopeValidationError(scope: {
  readonly scopeType: PermissionScopeType;
  readonly scopeId?: string | null;
  readonly scopeCategory?: string | null;
}): string | null {
  const { scopeType, scopeId, scopeCategory } = scope;
  if ((scopeType === 'item' || scopeType === 'folder') && !scopeId)
    return `Scope ID is required for ${scopeType} scope`;
  if (scopeType === 'category' && !scopeCategory)
    return 'Category is required for category scope';
  return null;
}
