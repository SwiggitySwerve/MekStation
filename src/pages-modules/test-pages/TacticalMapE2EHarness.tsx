import { useRouter } from 'next/router';
import { useState } from 'react';

import type { MapMovementKind } from '@/types/gameplay/MapMovementLegend';

import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { ELEVATION_BADGE_MIN_ZOOM } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.state';
import { buildMapViewBox } from '@/components/gameplay/HexMapDisplay/useMapInteraction.camera';
import {
  resolveTacticalMapE2EHarnessConfig,
  TacticalMapHarnessLayout,
} from '@/pages-modules/test-pages/tactical-map.e2e-harness-config';
import { tacticalMapTabletopUrbanViewProps } from '@/testing/tactical-map.tabletop-urban-scenario';
import { hexagonOf } from '@/utils/gameplay/boardShape';

// The standard card keeps every existing scenario's 680px frame; the
// full-viewport frame gives street-scale boards the whole 1920x1080 window
// less the heading.
const FRAME_CLASSES: Record<
  TacticalMapHarnessLayout,
  { readonly section: string; readonly frame: string }
> = {
  [TacticalMapHarnessLayout.Standard]: {
    section: 'mx-auto flex max-w-6xl flex-col gap-3',
    frame: 'h-[680px]',
  },
  [TacticalMapHarnessLayout.FullViewport]: {
    section: 'flex flex-col gap-3',
    frame: 'h-[calc(100vh-5rem)]',
  },
};

export default function TacticalMapE2EHarness(): React.JSX.Element {
  const router = useRouter();
  const [legendMode, setLegendMode] = useState<MapMovementKind>('run');
  const scenario =
    typeof router.query.scenario === 'string' ? router.query.scenario : '';
  const config = resolveTacticalMapE2EHarnessConfig(scenario, legendMode);
  const frameClasses = FRAME_CLASSES[config.layout];
  const view = tacticalMapTabletopUrbanViewProps(
    scenario,
    typeof router.query.view === 'string' ? router.query.view : undefined,
  );

  return (
    <main
      className="bg-surface-deep text-text-theme-primary min-h-screen p-4"
      data-testid="tactical-map-e2e-harness"
      data-badge-min-zoom={ELEVATION_BADGE_MIN_ZOOM}
      data-board-width={buildMapViewBox(hexagonOf(config.mapRadius)).width}
    >
      <section className={frameClasses.section}>
        <h1 className="text-lg font-semibold">Tactical Map E2E Harness</h1>
        <div
          className={`border-border-theme-subtle bg-surface-deep ${frameClasses.frame} overflow-hidden rounded border`}
          data-testid="tactical-map-e2e-frame"
          data-layout={config.layout}
        >
          {/* Mount the map only once the URL is parsed: before `isReady` the
              query is empty, and the map's default camera fits its first map
              once, so a default-scenario mount would keep a 3-hex fit. */}
          {router.isReady && (
            <HexMapDisplay
              className="h-full w-full"
              mapId="tactical-map-e2e"
              size={hexagonOf(config.mapRadius)}
              tokens={config.tokens}
              selectedHex={config.selectedHex}
              targetUnitId={config.targetUnitId}
              hexTerrain={config.hexTerrain}
              unitWeapons={config.unitWeapons}
              combatState={config.combatState}
              selectedWeaponIds={config.selectedWeaponIds}
              projectionMode={view.projectionMode}
              showCoordinates={view.showCoordinates}
              movementRange={config.movementRange}
              highlightPath={config.highlightPath}
              mpLegend={config.mpLegend}
              onMovementModeSelect={
                scenario === 'legend-mode-selection' ? setLegendMode : undefined
              }
            />
          )}
        </div>
      </section>
    </main>
  );
}
