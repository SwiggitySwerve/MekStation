/**
 * The sandbox setup: units for both sides and a map, then Fight. It opens with
 * the last setup and saves every choice as it is made. The map is a ready-made
 * terrain or a generated one.
 */
import { useRouter } from 'next/router';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { SandboxMap } from '@/types/battlefield/SandboxSetup';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import {
  MAP_RADIUS_OPTIONS,
  MAP_RADIUS_SELECT_OPTIONS,
  TERRAIN_PRESET_OPTIONS,
} from '@/components/gameplay/generatedEncounterMap';
import { UnitPicker } from '@/components/gameplay/UnitPicker';
import {
  sideBattleValue,
  toSelection,
} from '@/components/gameplay/UnitPicker.catalog';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import {
  Button,
  Card,
  Checkbox,
  PageLayout,
  Select,
  TabPanel,
  Tabs,
} from '@/components/ui';
import {
  FIRST_PRESET,
  FIRST_RECIPE,
  readSandboxDraft,
  SANDBOX_BATTLE_ROUTE,
  savedMapWasReplaced,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { fetchBattleValues } from '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';

import {
  GeneratedMapPanel,
  type IRecipeChoice,
  useBattlefield,
} from './GeneratedMapPanel';
import { useStartCheck } from './useStartCheck';

type PresetMap = Extract<SandboxMap, { kind: 'preset' }>;

const UNITS_PER_SIDE = 4;
/** How many designs fought with are kept to be offered first. */
const RECENT_KEPT = 8;
const MAP_KINDS = [
  { id: 'preset', label: 'Preset Maps' },
  { id: 'generated', label: 'Generated Maps' },
] as const;
type MapKind = (typeof MAP_KINDS)[number]['id'];

/** A first visit can fight at once: these two, yours and the enemy's. */
const FIRST_PAIR = ['hunchback-hbk-4g', 'centurion-cn9-a'] as const;

/** A side's chosen units and how they change. */
function useSide(onChoose: () => void) {
  const [units, setUnits] = useState<readonly ISkirmishUnitSelection[]>([]);
  return {
    units,
    setUnits,
    add: (unit: ISkirmishUnitSelection) => {
      onChoose();
      setUnits((all) => [...all, unit].slice(0, UNITS_PER_SIDE));
    },
    // A side may hold a design more than once: the last of them is meant.
    remove: (unitId: string) => {
      onChoose();
      setUnits((all) => {
        const last = all.findLastIndex((unit) => unit.unitId === unitId);
        return all.filter((_, index) => index !== last);
      });
    },
    replace: (unitId: string, next: ISkirmishUnitSelection) => {
      onChoose();
      setUnits((all) => {
        const last = all.findLastIndex((unit) => unit.unitId === unitId);
        return all.map((unit, index) => (index === last ? next : unit));
      });
    },
  };
}

export default function SandboxPage(): React.ReactElement {
  const router = useRouter();
  // Nothing is stored until there is a choice to keep.
  const chosen = useRef(false);
  const choose = () => {
    chosen.current = true;
  };
  const player = useSide(choose);
  const opponent = useSide(choose);
  const [battleValues, setBattleValues] =
    useState<Readonly<Record<string, number>>>();
  // Each kind keeps its own map while the other is shown.
  const [kind, setKind] = useState<MapKind>('preset');
  const [preset, setPreset] = useState<PresetMap>(FIRST_PRESET);
  const [generated, setGenerated] = useState<IRecipeChoice>({
    recipe: FIRST_RECIPE,
  });
  const [finishCrippled, setFinishCrippled] = useState(true);
  const [recent, setRecent] = useState<readonly string[]>();
  /** The stored map could not be drawn and the first one stands in. */
  const [mapLost, setMapLost] = useState(false);
  const battlefield = useBattlefield(
    kind === 'generated' ? generated : undefined,
  );
  const { result, drawing } = battlefield;
  const map: SandboxMap = useMemo(
    () =>
      kind === 'preset'
        ? preset
        : { kind: 'generated', recipe: generated.recipe },
    [kind, preset, generated.recipe],
  );
  const { setUnits: setPlayer } = player;
  const { setUnits: setOpponent } = opponent;

  // Storage is read after the first draw: the server has none.
  useEffect(() => {
    const last = readSandboxDraft();
    if (!last) {
      let left = false;
      void getCanonicalUnitService()
        .getIndex()
        .then((index) => {
          const [mine, theirs] = FIRST_PAIR.map((id) =>
            index.find((entry) => entry.id === id),
          );
          if (left || !mine || !theirs) return;
          chosen.current = true;
          // Never over a unit chosen while the index was loading.
          setPlayer((now) => (now.length ? now : [toSelection(mine)]));
          setOpponent((now) => (now.length ? now : [toSelection(theirs)]));
        })
        // The picker reports a catalog that cannot be read.
        .catch(() => {});
      return () => {
        left = true;
      };
    }
    setMapLost(savedMapWasReplaced());
    setPlayer(last.player);
    setOpponent(last.opponent);
    setFinishCrippled(last.finishCrippled !== false);
    setRecent(last.recent);
    if (last.map.kind === 'preset') setPreset(last.map);
    if (last.map.kind === 'generated') {
      setKind('generated');
      setGenerated({ recipe: last.map.recipe });
    }
  }, [setPlayer, setOpponent]);

  // As chosen, so that a reload keeps it.
  useEffect(() => {
    if (!chosen.current) return;
    const kept = readSandboxDraft();
    saveSandboxSetup({
      version: 1,
      player: player.units,
      opponent: opponent.units,
      map,
      seed: newMapNumber(),
      finishCrippled,
      // Kept by others: the battle's panel and Fight.
      resets: kept?.resets,
      recent: kept?.recent,
    });
  }, [player.units, opponent.units, map, finishCrippled]);

  // Without an answer no value is shown.
  useEffect(() => {
    fetchBattleValues()
      .then(setBattleValues)
      .catch(() => {});
  }, []);

  const changeMap = (change: Partial<PresetMap>) => {
    choose();
    setMapLost(false);
    setPreset((now) => ({ ...now, ...change }));
  };

  const mine = sideBattleValue(player.units, battleValues);
  const theirs = sideBattleValue(opponent.units, battleValues);
  const manned = hasBothSides({
    player: player.units,
    opponent: opponent.units,
  });
  const mapReason = drawing
    ? 'Waiting for the map'
    : kind === 'generated' && !result?.ok
      ? 'This map cannot be fought on.'
      : undefined;
  const ready = manned && !mapReason;
  const starts = useStartCheck(
    useMemo(
      () =>
        ready
          ? { player: player.units, opponent: opponent.units, map }
          : undefined,
      [ready, player.units, opponent.units, map],
    ),
  );
  const reason = !manned
    ? 'Choose at least one unit for each side.'
    : (mapReason ??
      (starts.checking ? 'Checking start places' : starts.reason));
  const fight = () => {
    const kept = readSandboxDraft();
    const used = [
      ...new Set([
        ...[...player.units, ...opponent.units].map((unit) => unit.unitId),
        ...(kept?.recent ?? []),
      ]),
    ].slice(0, RECENT_KEPT);
    saveSandboxSetup({
      version: 1,
      player: player.units,
      opponent: opponent.units,
      map,
      seed: newMapNumber(),
      finishCrippled,
      resets: kept?.resets,
      recent: used,
    });
    setRecent(used);
    void router.push(SANDBOX_BATTLE_ROUTE);
  };

  return (
    <PageLayout
      title="Sandbox"
      subtitle="Choose units for both sides and a map, then fight. The computer plays the enemy. Every pilot has gunnery 4 and piloting 5."
      backLink={{ href: '/gameplay', label: 'Gameplay' }}
    >
      <div className="grid grid-cols-1 items-start gap-x-4 md:grid-cols-2">
        <UnitPicker
          side="player"
          title="Your Units"
          maxUnits={UNITS_PER_SIDE}
          sandbox
          battleValues={battleValues}
          copies
          recent={recent}
          selectedUnits={player.units}
          onAdd={player.add}
          onRemove={player.remove}
          onReplace={player.replace}
        />
        <UnitPicker
          side="opponent"
          title="Enemy Units"
          maxUnits={UNITS_PER_SIDE}
          sandbox
          battleValues={battleValues}
          copies
          recent={recent}
          selectedUnits={opponent.units}
          onAdd={opponent.add}
          onRemove={opponent.remove}
          onReplace={opponent.replace}
        />
      </div>

      <Card className="mb-6">
        <div className="p-4">
          <h2 className="text-text-theme-primary mb-3 font-semibold">Map</h2>
          {mapLost && (
            <p role="status" className="text-text-theme-secondary mb-3 text-sm">
              Your saved map cannot be drawn by this version, so the first map
              is shown. Your units are kept.
            </p>
          )}
          <Tabs
            idBase="sandbox-map"
            label="Kind of map"
            className="mb-4"
            tabs={MAP_KINDS}
            active={kind}
            onChange={(next) => {
              choose();
              setMapLost(false);
              setKind(next);
            }}
          />
          <TabPanel idBase="sandbox-map" active={kind}>
            {kind === 'generated' ? (
              <GeneratedMapPanel
                recipe={generated.recipe}
                battlefield={battlefield}
                opening={starts.opening}
                onChange={(next) => {
                  choose();
                  setMapLost(false);
                  setGenerated(next);
                }}
              />
            ) : (
              <>
                <div className="mb-4 flex max-w-xl flex-wrap items-end gap-4 [&>*:not(button)]:min-w-40 [&>*:not(button)]:flex-1">
                  <Select
                    label="Terrain"
                    id="sandbox-terrain"
                    value={preset.terrain}
                    onChange={(event) => {
                      const terrain = Object.values(TerrainPreset).find(
                        (preset) => preset === event.target.value,
                      );
                      if (terrain) changeMap({ terrain });
                    }}
                    options={TERRAIN_PRESET_OPTIONS}
                  />
                  <Select
                    label="Size"
                    id="sandbox-size"
                    value={String(preset.radius)}
                    onChange={(event) => {
                      const radius = MAP_RADIUS_OPTIONS.find(
                        (size) => String(size) === event.target.value,
                      );
                      if (radius) changeMap({ radius });
                    }}
                    options={MAP_RADIUS_SELECT_OPTIONS}
                  />
                  {preset.terrain !== TerrainPreset.Clear && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => changeMap({ mapNumber: newMapNumber() })}
                    >
                      New Map
                    </Button>
                  )}
                </div>
                <div className="max-w-4xl">
                  <DeploymentZonePreview
                    radius={preset.radius}
                    preset={preset.terrain}
                    mapNumber={preset.mapNumber}
                    sandbox
                  />
                </div>
              </>
            )}
          </TabPanel>
          <Checkbox
            className="mt-4"
            label="Computer Finishes Crippled Units"
            checked={finishCrippled}
            onChange={(on) => {
              choose();
              setFinishCrippled(on);
            }}
          />
        </div>
      </Card>

      <MatchActionBar docked>
        {reason && (
          <p
            id="sandbox-fight-reason"
            className="text-text-theme-muted text-sm"
          >
            {reason}
          </p>
        )}
        {mine !== undefined && theirs !== undefined && (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="sandbox-battle-values"
          >
            Battle Value {mine.toLocaleString()} against{' '}
            {theirs.toLocaleString()}
          </p>
        )}
        <Button
          variant="primary"
          className="ml-auto"
          disabled={!!reason}
          aria-describedby={reason ? 'sandbox-fight-reason' : undefined}
          onClick={fight}
        >
          Fight
        </Button>
      </MatchActionBar>
    </PageLayout>
  );
}
