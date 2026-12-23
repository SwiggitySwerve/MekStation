import {
  getCustomizerDraftStorageKey,
  type CustomizerDraftTarget,
} from '@/services/persistence/customizerDraftKeys';
import { safeGetItem } from '@/stores/utils/clientSafeStorage';
import { getUnitSaveState } from '@/unit-editor/unitSaveState';

/** Unknown persisted dirty state must not let a background draft close silently. */
export function isStoredCustomizerDraftModified(
  target: CustomizerDraftTarget,
): boolean {
  try {
    const raw = safeGetItem(getCustomizerDraftStorageKey(target));
    if (raw === null) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('state' in parsed))
      return true;
    const state = parsed.state;
    if (!state || typeof state !== 'object' || !('isModified' in state))
      return true;
    return (
      getUnitSaveState(
        {
          isModified:
            typeof state.isModified === 'boolean'
              ? state.isModified
              : undefined,
        },
        '',
        undefined,
      ).modification !== 'clean'
    );
  } catch {
    return true;
  }
}
