/**
 * Armor Diagram Settings
 *
 * Split-panel layout for selecting armor diagram variant.
 * Left: list with thumbnails, Right: large preview.
 * Uses draft/save pattern for consistency with appearance settings.
 *
 * Includes a mech type selector to preview different unit configurations
 * (Biped, Quad, Tripod, LAM, QuadVee).
 */

import React, { useEffect, useState } from 'react';

import type { MechConfigType } from '@/types/construction/MechConfigType';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { pressedTint } from '@/components/ui/choice';
import {
  resolveArmorDiagramVariant,
  useCustomizerSettingsStore,
} from '@/stores/useCustomizerSettingsStore';
import { MECH_CONFIG_DISPLAY_NAMES } from '@/types/construction/MechConfigType';

import {
  ArmorDiagramPreview,
  DIAGRAM_VARIANT_INFO,
} from './ArmorDiagramPreview';
import { getMechConfigTypes } from './shared/layout/useResolvedLayout';
import { ALL_VARIANTS, DEFAULT_VARIANT } from './shared/VariantConstants';
import { VariantThumbnail } from './VariantThumbnail';

interface ArmorDiagramSettingsProps {
  className?: string;
}

export function ArmorDiagramSettings({
  className = '',
}: ArmorDiagramSettingsProps): React.ReactElement {
  const initDraftCustomizer = useCustomizerSettingsStore(
    (s) => s.initDraftCustomizer,
  );
  const saveCustomizer = useCustomizerSettingsStore((s) => s.saveCustomizer);
  const hasUnsavedCustomizer = useCustomizerSettingsStore(
    (s) => s.hasUnsavedCustomizer,
  );
  const setDraftArmorDiagramVariant = useCustomizerSettingsStore(
    (s) => s.setDraftArmorDiagramVariant,
  );
  const storedEffectiveVariant = useCustomizerSettingsStore(
    (s) => s.draftCustomizer?.armorDiagramVariant ?? s.armorDiagramVariant,
  );

  // Track hydration to avoid SSR mismatch (server doesn't have localStorage values)
  const [hasMounted, setHasMounted] = useState(false);

  // Mech type selector for preview (local state, not persisted)
  const [previewMechType, setPreviewMechType] =
    useState<MechConfigType>('biped');

  // Use default on server, actual value after mount
  const effectiveVariant = hasMounted
    ? resolveArmorDiagramVariant(storedEffectiveVariant)
    : DEFAULT_VARIANT;

  // Initialize draft and mark as mounted
  useEffect(() => {
    setHasMounted(true);
    initDraftCustomizer();
  }, [initDraftCustomizer]);

  // Use centralized variant list
  const variants = ALL_VARIANTS;
  const mechConfigTypes = getMechConfigTypes();

  return (
    <div className={className}>
      {/* Mech Type Selector Bar */}
      <div className="mb-4 flex flex-wrap gap-2">
        {mechConfigTypes.map((configType) => {
          const isSelected = previewMechType === configType;
          return (
            <Button
              key={configType}
              aria-pressed={isSelected}
              onClick={() => setPreviewMechType(configType)}
              className={pressedTint}
            >
              {MECH_CONFIG_DISPLAY_NAMES[configType]}
            </Button>
          );
        })}
      </div>

      {/* Responsive layout: stacked on mobile, side-by-side on desktop */}
      <div className="flex flex-col gap-4 md:flex-row">
        {/* Variant list: full width on mobile, fixed width on desktop */}
        <div className="w-full space-y-1 md:w-48">
          {variants.map((variant) => {
            const info = DIAGRAM_VARIANT_INFO[variant];
            const isSelected = effectiveVariant === variant;

            return (
              <button
                key={variant}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setDraftArmorDiagramVariant(variant)}
                className={`rounded-control flex w-full items-center gap-3 px-3 py-2 text-left transition-colors ${
                  isSelected
                    ? 'bg-accent/15 border-accent border'
                    : 'bg-surface-raised/30 hover:bg-surface-raised hover:border-border-theme-strong border border-transparent'
                }`}
              >
                <VariantThumbnail variant={variant} />
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm font-normal ${isSelected ? 'text-accent' : 'text-text-theme-primary'}`}
                  >
                    {info.name}
                  </div>
                  <div className="text-text-theme-secondary truncate text-xs">
                    {info.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Preview: below on mobile, right side on desktop */}
        <div className="min-w-0 flex-1">
          <ArmorDiagramPreview
            variant={effectiveVariant}
            mechConfigType={previewMechType}
          />
        </div>
      </div>

      {/* Save indicator */}
      {hasUnsavedCustomizer && (
        <div className="rounded-control mt-4 flex flex-wrap items-center justify-between gap-2 border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="flex items-center gap-2">
            <AppIcon
              name="info"
              size="control"
              className="text-amber-400"
              aria-hidden="true"
            />
            <span className="text-sm text-amber-200">
              Save to keep this diagram style.
            </span>
          </div>
          <Button variant="primary" onClick={saveCustomizer}>
            Save Diagram Style
          </Button>
        </div>
      )}
    </div>
  );
}
