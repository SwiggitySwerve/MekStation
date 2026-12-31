/**
 * The sandbox setup: units for both sides and a map, then Fight. It opens with
 * the last setup and saves every choice as it is made.
 */
import { useRouter } from 'next/router';
import React, { useEffect, useRef, useState } from 'react';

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
import { Button, Card, PageLayout, Select } from '@/components/ui';
import {
  readSandboxDraft,
  SANDBOX_BATTLE_ROUTE,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { fetchBattleValues } from '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';

type PresetMap = Extract<SandboxMap, { kind: 'preset' }>;

const UNITS_PER_SIDE = 4;
const FIRST_MAP: PresetMap = {
  kind: 'preset',
  terrain: TerrainPreset.LightWoods,
  radius: 8,
};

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
    remove: (unitId: string) => {
      onChoose();
      setUnits((all) => all.filter((unit) => unit.unitId !== unitId));
    },
    replace: (unitId: string, next: ISkirmishUnitSelection) => {
      onChoose();
      setUnits((all) =>
        all.map((unit) => (unit.unitId === unitId ? next : unit)),
      );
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
  const [map, setMap] = useState<PresetMap>(FIRST_MAP);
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
    setPlayer(last.player);
    setOpponent(last.opponent);
    if (last.map.kind === 'preset') setMap(last.map);
  }, [setPlayer, setOpponent]);

  // As chosen, so that a reload keeps it.
  useEffect(() => {
    if (!chosen.current) return;
    saveSandboxSetup({
      version: 1,
      player: player.units,
      opponent: opponent.units,
      map,
      seed: newMapNumber(),
    });
  }, [player.units, opponent.units, map]);

  // Without an answer no value is shown.
  useEffect(() => {
    fetchBattleValues()
      .then(setBattleValues)
      .catch(() => {});
  }, []);

  const changeMap = (change: Partial<PresetMap>) => {
    choose();
    setMap((now) => ({ ...now, ...change }));
  };

  const ready = hasBothSides({
    player: player.units,
    opponent: opponent.units,
  });
  const mine = sideBattleValue(player.units, battleValues);
  const theirs = sideBattleValue(opponent.units, battleValues);
  const fight = () => {
    saveSandboxSetup({
      version: 1,
      player: player.units,
      opponent: opponent.units,
      map,
      seed: newMapNumber(),
    });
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
          selectedUnits={opponent.units}
          onAdd={opponent.add}
          onRemove={opponent.remove}
          onReplace={opponent.replace}
        />
      </div>

      <Card className="mb-6">
        <div className="p-4">
          <h2 className="text-text-theme-primary mb-3 font-semibold">Map</h2>
          <div className="mb-4 flex max-w-xl flex-wrap items-end gap-4 [&>*:not(button)]:min-w-40 [&>*:not(button)]:flex-1">
            <Select
              label="Terrain"
              id="sandbox-terrain"
              value={map.terrain}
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
              value={String(map.radius)}
              onChange={(event) => {
                const radius = MAP_RADIUS_OPTIONS.find(
                  (size) => String(size) === event.target.value,
                );
                if (radius) changeMap({ radius });
              }}
              options={MAP_RADIUS_SELECT_OPTIONS}
            />
            {map.terrain !== TerrainPreset.Clear && (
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
              radius={map.radius}
              preset={map.terrain}
              mapNumber={map.mapNumber}
              sandbox
            />
          </div>
        </div>
      </Card>

      <MatchActionBar docked>
        {!ready && (
          <p
            id="sandbox-fight-reason"
            className="text-text-theme-muted text-sm"
          >
            Choose at least one unit for each side.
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
          disabled={!ready}
          aria-describedby={ready ? undefined : 'sandbox-fight-reason'}
          onClick={fight}
        >
          Fight
        </Button>
      </MatchActionBar>
    </PageLayout>
  );
}
