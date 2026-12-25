import type { ShareableContentType } from '@/types/vault';

/** Whether a request names a kind of item the vault can share. */
export function isShareableContentType(
  type: unknown,
): type is ShareableContentType {
  return ['unit', 'pilot', 'force', 'encounter'].includes(type as string);
}
