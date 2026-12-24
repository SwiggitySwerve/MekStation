/**
 * AwardEarnedToast Component
 * Toast notification displayed when an award is earned.
 * Features animated entrance and rarity-based glow effects.
 */
import React, { useEffect, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  IAward,
  AwardRarity,
  getRarityColor,
  getRarityBackground,
} from '@/types/award';

import {
  getRarityGlowClass,
  getRarityBorderClass,
  getRarityAccentBg,
} from './awardRarityStyles';

// =============================================================================
// Types
// =============================================================================

interface AwardEarnedToastProps {
  award: IAward;
  pilotName: string;
  onDismiss: () => void;
  autoDismissMs?: number;
  className?: string;
}

const RARITY_LABELS: Record<AwardRarity, string> = {
  [AwardRarity.Common]: 'Common',
  [AwardRarity.Uncommon]: 'Uncommon',
  [AwardRarity.Rare]: 'Rare',
  [AwardRarity.Legendary]: 'Legendary',
};

// =============================================================================
// Component
// =============================================================================

export function AwardEarnedToast({
  award,
  pilotName,
  onDismiss,
  autoDismissMs = 5000,
  className = '',
}: AwardEarnedToastProps): React.ReactElement {
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const rarityColor = getRarityColor(award.rarity);
  const rarityBg = getRarityBackground(award.rarity);
  const rarityGlow = getRarityGlowClass(award.rarity);
  const rarityBorder = getRarityBorderClass(award.rarity);
  const rarityAccent = getRarityAccentBg(award.rarity);
  const iconLetter = award.name.charAt(0).toUpperCase();

  const isLegendary = award.rarity === AwardRarity.Legendary;

  // Animate in on mount
  useEffect(() => {
    const showTimer = setTimeout(() => setIsVisible(true), 50);
    return () => clearTimeout(showTimer);
  }, []);

  const handleDismiss = React.useCallback(() => {
    setIsExiting(true);
    setTimeout(() => {
      onDismiss();
    }, 300);
  }, [onDismiss]);

  // Auto-dismiss timer
  useEffect(() => {
    if (autoDismissMs <= 0) return;

    const dismissTimer = setTimeout(() => {
      handleDismiss();
    }, autoDismissMs);

    return () => clearTimeout(dismissTimer);
  }, [autoDismissMs, handleDismiss]);

  return (
    <div
      className={`pointer-events-auto transform transition-all duration-300 ease-out ${
        isVisible && !isExiting
          ? 'translate-y-0 opacity-100'
          : 'translate-y-4 opacity-0'
      } ${className} `}
    >
      <div
        className={`bg-surface-base/95 relative overflow-hidden border backdrop-blur-sm ${rarityBorder} rounded-xl shadow-2xl ${rarityGlow} `}
      >
        {/* Gradient accent at top */}
        <div
          className={`absolute top-0 right-0 left-0 h-1 bg-gradient-to-r ${rarityAccent} to-transparent`}
        />

        {/* Legendary shimmer effect */}
        {isLegendary && (
          <div className="animate-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-amber-400/5 to-transparent" />
        )}

        {/* Content */}
        <div className="relative p-4">
          {/* Header */}
          <div className="flex items-start gap-3">
            {/* Award Icon */}
            <div
              className={`h-12 w-12 flex-shrink-0 rounded-full border-2 ${rarityBg} flex items-center justify-center text-lg font-bold uppercase ${rarityColor} ${isLegendary ? 'ring-offset-surface-base ring-2 ring-amber-400/30 ring-offset-1' : ''} `}
            >
              {iconLetter}
            </div>

            {/* Text Content */}
            <div className="min-w-0 flex-1">
              <p className="text-accent mb-1 text-xs font-medium tracking-wider uppercase">
                Award Earned!
              </p>
              <h4 className="text-text-theme-primary truncate text-base font-bold">
                {award.name}
              </h4>
              <p className="text-text-theme-muted mt-0.5 truncate text-xs">
                {pilotName}
              </p>
            </div>

            {/* Close Button */}
            <button
              type="button"
              aria-label={`Dismiss ${award.name} for ${pilotName}`}
              onClick={handleDismiss}
              className="text-text-theme-muted hover:text-text-theme-primary hover:bg-surface-raised flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full transition-colors"
            >
              <AppIcon name="close" size="inline" />
            </button>
          </div>

          {/* Description: left out on phones, where three cards would fill the screen. */}
          <p className="text-text-theme-secondary mt-3 hidden text-sm sm:line-clamp-2">
            {award.description}
          </p>

          {/* Rarity Badge */}
          <div className="mt-3 flex items-center justify-between">
            <span
              className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium tracking-wider uppercase ${rarityBg} ${rarityColor} `}
            >
              {RARITY_LABELS[award.rarity]}
            </span>

            {/* Progress indicator */}
            <div className="bg-surface-deep mx-3 h-1 flex-1 overflow-hidden rounded-full">
              <div
                className="bg-accent h-full transition-all duration-[5000ms] ease-linear"
                style={{
                  width: isVisible ? '0%' : '100%',
                  transitionDuration: `${autoDismissMs}ms`,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Toast Container for Multiple Toasts
// =============================================================================

interface AwardToastContainerProps {
  toasts: Array<{
    id: string;
    award: IAward;
    pilotName: string;
  }>;
  onDismiss: (id: string) => void;
}

/** How many cards show at once; the rest wait and are only counted. */
const SHOWN = 3;

/**
 * The messages at the bottom of the screen: at most three cards and a count
 * of the others. The region is always on the page, so a screen reader hears
 * what is added to it.
 */
export function AwardToastContainer({
  toasts,
  onDismiss,
}: AwardToastContainerProps): React.ReactElement {
  const waiting = toasts.length - SHOWN;
  return (
    <div
      role="status"
      aria-label="Awards earned"
      className="pointer-events-none fixed right-3 bottom-20 z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 md:right-6 md:bottom-6"
    >
      {toasts.slice(0, SHOWN).map((toast) => (
        <ContainedToast key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
      {waiting > 0 && (
        <p className="bg-surface-base border-border-theme-subtle text-text-theme-primary pointer-events-auto rounded-lg border px-3 py-2 text-sm shadow-lg">
          And {waiting} more {waiting === 1 ? 'award' : 'awards'}.
        </p>
      )}
    </div>
  );
}

/** One card, with a dismiss handler that keeps its auto-dismiss timer. */
function ContainedToast({
  toast,
  onDismiss,
}: {
  toast: AwardToastContainerProps['toasts'][number];
  onDismiss: (id: string) => void;
}): React.ReactElement {
  const dismiss = React.useCallback(
    () => onDismiss(toast.id),
    [onDismiss, toast.id],
  );
  return (
    <AwardEarnedToast
      award={toast.award}
      pilotName={toast.pilotName}
      onDismiss={dismiss}
    />
  );
}

export default AwardEarnedToast;
