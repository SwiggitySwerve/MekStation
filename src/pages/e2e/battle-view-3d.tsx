// THROWAWAY SPIKE (1.4.1, 2026-12-09). Never merged.
// /e2e/battle-view-3d?view=3d|iso&units=8|16|24&heading=0..5&orbit=1
// Same scenario in the 3D view (lazy chunk) or today's isometric SVG board.
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useCallback, useMemo, useState } from 'react';

import type { BattleView3DPick } from '@/spike/battleView3d/BattleView3D';
import type { IHexCoordinate } from '@/types/gameplay';

import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import {
  SPIKE_BOARD_RADIUS,
  spikeHexTerrain,
  spikeTerrainAt,
  spikeTokens,
} from '@/spike/battleView3d/scenario';
import { coordToBoardLabel } from '@/utils/gameplay/hexMath';

const BattleView3D = dynamic(
  () => import('@/spike/battleView3d/BattleView3D'),
  {
    ssr: false,
    loading: () => (
      <div
        data-testid="battle-view-3d-loading"
        style={{ color: '#cbd5e1', padding: 24 }}
      >
        Loading 3D View...
      </div>
    ),
  },
);

const isTestEnv =
  process.env.NODE_ENV === 'development' ||
  process.env.NODE_ENV === 'test' ||
  process.env.NEXT_PUBLIC_E2E_MODE === 'true';

const HEADING_LABELS = [
  'North',
  'Northwest',
  'Southwest',
  'South',
  'Southeast',
  'Northeast',
];

function intParam(v: string | string[] | undefined, fallback: number): number {
  const n = typeof v === 'string' ? Number.parseInt(v, 10) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
}

function samePick(a: BattleView3DPick, b: BattleView3DPick): boolean {
  return (
    a.unitId === b.unitId && a.hex?.q === b.hex?.q && a.hex?.r === b.hex?.r
  );
}

const EMPTY: BattleView3DPick = { hex: null, unitId: null };

export default function BattleView3DSpikePage(): React.JSX.Element {
  const router = useRouter();
  const view = router.query.view === 'iso' ? 'iso' : '3d';
  const units = intParam(router.query.units, 16);
  const orbit = router.query.orbit === '1';
  const cameraDistance = intParam(router.query.dist, 40);
  const focusParts =
    typeof router.query.focus === 'string'
      ? router.query.focus.split(',').map(Number)
      : [];
  const focus =
    focusParts.length === 2 && focusParts.every(Number.isFinite)
      ? { q: focusParts[0], r: focusParts[1] }
      : null;
  const [heading, setHeading] = useState<number | null>(null);
  const headingStep =
    (((heading ?? intParam(router.query.heading, 0)) % 6) + 6) % 6;
  const tokens = useMemo(() => spikeTokens(units), [units]);
  const [hover, setHover] = useState<BattleView3DPick>(EMPTY);
  const [selected, setSelected] = useState<BattleView3DPick>(EMPTY);

  const onHover = useCallback(
    (p: BattleView3DPick) => setHover((prev) => (samePick(prev, p) ? prev : p)),
    [],
  );
  const onSelect = useCallback((p: BattleView3DPick) => setSelected(p), []);
  const unitAtHex = useCallback(
    (hex: IHexCoordinate | null) =>
      hex
        ? (tokens.find((t) => t.position.q === hex.q && t.position.r === hex.r)
            ?.unitId ?? null)
        : null,
    [tokens],
  );

  if (!isTestEnv) return <main style={{ padding: 40 }}>Not Available</main>;
  if (!router.isReady) return <main data-testid="battle-view-spike-booting" />;

  const describe = (p: BattleView3DPick): string => {
    if (!p.hex) return '—';
    const t = spikeTerrainAt(p.hex);
    const unit = p.unitId
      ? tokens.find((u) => u.unitId === p.unitId)
      : undefined;
    const terrain = t
      ? `${t.features[0]?.type ?? 'clear'} · Level ${t.elevation}`
      : '';
    const unitText = unit
      ? ` · ${unit.name} (${unit.unitType === 'mech' ? unit.weightClass : unit.unitType})`
      : '';
    return `Hex ${coordToBoardLabel(p.hex)} [${p.hex.q},${p.hex.r}] · ${terrain}${unitText}`;
  };

  return (
    <main
      data-testid="battle-view-spike"
      data-view={view}
      data-units={tokens.length}
      data-heading={headingStep}
      style={{
        // Below the 56px app-shell top bar; a 1280x776 viewport gives a 1280x720 stage.
        position: 'fixed',
        top: 56,
        left: 0,
        right: 0,
        bottom: 0,
        background: '#0f172a',
        overflow: 'hidden',
      }}
      onKeyDown={(e) => {
        if (view !== '3d') return;
        if (e.key === 'q' || e.key === 'Q') setHeading(headingStep - 1);
        if (e.key === 'e' || e.key === 'E') setHeading(headingStep + 1);
      }}
      tabIndex={-1}
    >
      {view === '3d' ? (
        <BattleView3D
          hexTerrain={spikeHexTerrain}
          tokens={tokens}
          headingStep={headingStep}
          orbit={orbit}
          cameraDistance={cameraDistance}
          focus={focus}
          selectedUnitId={selected.unitId}
          hoveredUnitId={hover.unitId}
          onHover={onHover}
          onSelect={onSelect}
        />
      ) : (
        <HexMapDisplay
          mapId="battle-view-spike-iso"
          radius={SPIKE_BOARD_RADIUS}
          tokens={tokens.map((t) => ({
            ...t,
            isSelected: t.unitId === selected.unitId,
          }))}
          hexTerrain={spikeHexTerrain}
          selectedHex={selected.hex}
          projectionMode="isometric2d"
          className="h-full w-full"
          onHexHover={(hex) => onHover({ hex, unitId: unitAtHex(hex) })}
          onHexClick={(hex) => onSelect({ hex, unitId: unitAtHex(hex) })}
          onTokenClick={(unitId) =>
            onSelect({
              hex: tokens.find((t) => t.unitId === unitId)?.position ?? null,
              unitId,
            })
          }
        />
      )}
      <section
        data-testid="battle-view-spike-overlay"
        style={{
          position: 'absolute',
          left: 12,
          top: 12,
          maxWidth: 520,
          padding: '8px 12px',
          borderRadius: 6,
          background: 'rgba(15,23,42,0.82)',
          color: '#e2e8f0',
          font: '12px/1.5 system-ui, sans-serif',
          pointerEvents: 'none',
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 13 }}>
          Battle View Spike · {view === '3d' ? '3D View' : 'Isometric View'} ·{' '}
          {tokens.length} Units
        </div>
        <div data-testid="pick-hover">Hover: {describe(hover)}</div>
        <div data-testid="pick-selected">Selected: {describe(selected)}</div>
        {view === '3d' && (
          <div>Heading: {HEADING_LABELS[headingStep]} (Q / E)</div>
        )}
      </section>
      {view === '3d' && (
        <nav
          aria-label="Camera Headings"
          style={{
            position: 'absolute',
            bottom: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            gap: 6,
          }}
        >
          {HEADING_LABELS.map((label, i) => (
            <button
              key={label}
              type="button"
              data-testid={`heading-${i}`}
              aria-pressed={i === headingStep}
              onClick={() => setHeading(i)}
              style={{
                padding: '4px 10px',
                borderRadius: 4,
                border: '1px solid #475569',
                background:
                  i === headingStep ? '#2563eb' : 'rgba(15,23,42,0.85)',
                color: '#f1f5f9',
                font: '12px system-ui, sans-serif',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
    </main>
  );
}
