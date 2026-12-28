import type { MultiplayerMode } from '@/lib/multiplayer/modeAvailability';

import {
  getModeNotice,
  getVaultSharingNotice,
} from '@/lib/multiplayer/modeAvailability';

interface ModeAvailabilityNoticeProps {
  readonly mode: MultiplayerMode;
  readonly compact?: boolean;
  readonly sentenceId?: string;
  readonly inlineBadge?: boolean;
  readonly sentenceOnly?: boolean;
  readonly describedBy?: string;
  readonly purpose?: 'vault-sharing';
}

export function ModeAvailabilityNotice({
  mode,
  compact = false,
  sentenceId,
  inlineBadge = false,
  sentenceOnly = false,
  describedBy,
  purpose,
}: ModeAvailabilityNoticeProps): React.ReactElement | null {
  const notice =
    purpose === 'vault-sharing' ? getVaultSharingNotice() : getModeNotice(mode);
  if (!notice) return null;

  return (
    <span
      aria-describedby={describedBy}
      className={`text-text-theme-secondary min-w-0 whitespace-normal ${compact ? 'inline-flex' : 'my-2 flex items-baseline gap-2 text-sm'}`}
    >
      {!sentenceOnly && (
        <span
          className={`border-edge-box text-text-theme-primary rounded-tag inline-block border font-semibold normal-case ${inlineBadge ? 'max-w-full px-1 text-xs leading-none' : 'shrink-0 px-2 py-0.5 text-xs'}`}
        >
          {notice.label}
        </span>
      )}
      {!compact && <span id={sentenceId}>{notice.sentence}</span>}
    </span>
  );
}
