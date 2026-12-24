/**
 * AwardDetailModal Component
 * Modal showing full award details, requirements progress, and lore.
 */
import React, { useId } from 'react';

import { Badge, Button, IconButton } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { checkAwardCriteria } from '@/lib/campaign/awards/awardCriteria';
import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import {
  IAward,
  IPilotAward,
  AwardRarity,
  AwardCategory,
  getRarityColor,
  getRarityBackground,
} from '@/types/award';

import { getRarityBadgeVariant, getRarityRingColor } from './awardRarityStyles';
import { usePilotCareerStats } from './usePilotCareerStats';

// =============================================================================
// Types
// =============================================================================

interface AwardDetailModalProps {
  award: IAward;
  pilotAward?: IPilotAward;
  pilotId: string;
  isOpen: boolean;
  onClose: () => void;
}

// =============================================================================
// Helpers
// =============================================================================

const CATEGORY_LABELS: Record<AwardCategory, string> = {
  [AwardCategory.Combat]: 'Combat',
  [AwardCategory.Survival]: 'Survival',
  [AwardCategory.Campaign]: 'Campaign',
  [AwardCategory.Service]: 'Service',
  [AwardCategory.Special]: 'Special',
};

const NO_STATS = derivePilotStats();

const RARITY_LABELS: Record<AwardRarity, string> = {
  [AwardRarity.Common]: 'Common',
  [AwardRarity.Uncommon]: 'Uncommon',
  [AwardRarity.Rare]: 'Rare',
  [AwardRarity.Legendary]: 'Legendary',
};

/** The stored calendar date (UTC midnight), with no shift into local time. */
function formatDate(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

// =============================================================================
// Component
// =============================================================================

export function AwardDetailModal({
  award,
  pilotAward,
  pilotId,
  isOpen,
  onClose,
}: AwardDetailModalProps): React.ReactElement | null {
  // Career progress, derived from the vault's battle records.
  const stats = usePilotCareerStats(pilotId);
  const progress = checkAwardCriteria(stats ?? NO_STATS, award);
  const isEarned = pilotAward !== undefined;

  const rarityColor = getRarityColor(award.rarity);
  const rarityBg = getRarityBackground(award.rarity);
  const rarityRing = getRarityRingColor(award.rarity);
  const iconLetter = award.name.charAt(0).toUpperCase();
  const titleId = useId();

  if (!isOpen) return null;

  // Its own layout (centred art and name), so the frame and not `Dialog`.
  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-md"
      ariaLabelledBy={titleId}
    >
      <div className="relative">
        {/* Close Button */}
        <IconButton
          icon="close"
          label="Close dialog"
          onClick={onClose}
          className="absolute top-3 right-3 z-10"
        />

        {/* Header with Icon */}
        <div className="border-border-theme-subtle relative border-b px-6 pt-8 pb-6 text-center">
          {/* Decorative glow for legendary */}
          {award.rarity === AwardRarity.Legendary && isEarned && (
            <div className="absolute inset-0 rounded-t-lg bg-gradient-to-b from-amber-500/10 to-transparent" />
          )}

          {/* Award Icon */}
          <div
            className={`relative inline-flex h-24 w-24 items-center justify-center rounded-full border-2 ${rarityBg} ${isEarned ? `${rarityColor} ring-4 ${rarityRing}` : 'text-text-theme-muted opacity-50'} mb-4 text-3xl font-bold uppercase`}
          >
            {isEarned ? iconLetter : <AppIcon name="lock" size="feature" />}
          </div>

          {/* Award Name */}
          <h2
            id={titleId}
            className={`mb-2 text-xl font-bold ${isEarned ? 'text-text-theme-primary' : 'text-text-theme-muted'}`}
          >
            {isEarned ? award.name : '???'}
          </h2>

          {/* Badges */}
          <div className="flex items-center justify-center gap-2">
            <Badge variant={getRarityBadgeVariant(award.rarity)} size="sm">
              {RARITY_LABELS[award.rarity]}
            </Badge>
            <Badge variant="slate" size="sm">
              {CATEGORY_LABELS[award.category]}
            </Badge>
            {award.repeatable && (
              <Badge variant="violet" size="sm">
                Repeatable
              </Badge>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="space-y-6 p-6">
          {/* Description */}
          <div>
            <h3 className="text-text-theme-muted mb-2 text-xs font-semibold tracking-wider uppercase">
              Description
            </h3>
            <p
              className={`text-sm leading-relaxed ${isEarned ? 'text-text-theme-secondary' : 'text-text-theme-muted italic'}`}
            >
              {isEarned
                ? award.description
                : 'Complete the requirements to reveal this award.'}
            </p>
          </div>

          {/* Requirements */}
          <div>
            <h3 className="text-text-theme-muted mb-2 text-xs font-semibold tracking-wider uppercase">
              Requirements
            </h3>
            <p className="text-text-theme-secondary mb-3 text-sm">
              {award.criteria.description}
            </p>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-text-theme-muted text-xs">
                  Career Progress
                </span>
                <span className="text-text-theme-secondary text-xs font-medium tabular-nums">
                  {progress.progress.current} / {progress.progress.target}
                </span>
              </div>
              <div className="bg-surface-deep h-3 overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isEarned
                      ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
                      : 'bg-gradient-to-r from-cyan-600 to-cyan-500'
                  } `}
                  style={{ width: `${progress.progress.percentage}%` }}
                />
              </div>
              <p className="text-text-theme-muted text-right text-xs">
                {progress.progress.percentage}% complete
              </p>
            </div>
          </div>

          {/* Earned Info */}
          {isEarned && pilotAward && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/20">
                  <AppIcon
                    name="check"
                    size="control"
                    className="text-emerald-400"
                  />
                </div>
                <div>
                  <p className="text-sm font-medium text-emerald-400">
                    Award Earned
                  </p>
                  <p className="text-text-theme-muted text-xs">
                    {formatDate(pilotAward.earnedAt)}
                    {pilotAward.timesEarned > 1 && (
                      <span className="ml-2 text-violet-400">
                        x{pilotAward.timesEarned}
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Not Earned Hint */}
          {!isEarned && (
            <div className="bg-surface-deep border-border-theme-subtle rounded-lg border p-4">
              <div className="flex items-center gap-3">
                <div className="bg-surface-raised flex h-10 w-10 items-center justify-center rounded-full">
                  <AppIcon
                    name="info"
                    size="control"
                    className="text-text-theme-muted"
                  />
                </div>
                <div>
                  <p className="text-text-theme-secondary text-sm font-medium">
                    Not Yet Earned
                  </p>
                  <p className="text-text-theme-muted text-xs">
                    Keep playing to unlock this award!
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-6">
          <Button variant="secondary" fullWidth onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </ModalOverlay>
  );
}
