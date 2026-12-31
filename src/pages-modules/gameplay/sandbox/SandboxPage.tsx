/**
 * The sandbox setup: units for both sides and a map, then Fight. It opens with
 * the last setup and saves only when a battle is started.
 */
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';

import type { SandboxMap } from '@/types/battlefield/SandboxSetup';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import {
  MAP_RADIUS_OPTIONS,
  MAP_RADIUS_SELECT_OPTIONS,
  TERRAIN_PRESET_OPTIONS,
} from '@/components/gameplay/generatedEncounterMap';
import { UnitPicker } from '@/components/gameplay/UnitPicker';
import { Button, Card, PageLayout, Select } from '@/components/ui';
import {
  readSandboxSetup,
  SANDBOX_BATTLE_ROUTE,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';

type PresetMap = Extract<SandboxMap, { kind: 'preset' }>;

const UNITS_PER_SIDE = 4;
const FIRST_MAP: PresetMap = {
  kind: 'preset',
  terrain: TerrainPreset.LightWoods,
  radius: 8,
};

/** A side's chosen units and how they change. */
function useSide() {
  const [units, setUnits] = useState<readonly ISkirmishUnitSelection[]>([]);
  return {
    units,
    setUnits,
    add: (unit: ISkirmishUnitSelection) =>
      setUnits((all) => [...all, unit].slice(0, UNITS_PER_SIDE)),
    remove: (unitId: string) =>
      setUnits((all) => all.filter((unit) => unit.unitId !== unitId)),
  };
}

export default function SandboxPage(): React.ReactElement {
  const router = useRouter();
  const player = useSide();
  const opponent = useSide();
  const [map, setMap] = useState<PresetMap>(FIRST_MAP);
  const { setUnits: setPlayer } = player;
  const { setUnits: setOpponent } = opponent;

  // Storage is read after the first draw: the server has none.
  useEffect(() => {
    const last = readSandboxSetup();
    if (!last) return;
    setPlayer(last.player);
    setOpponent(last.opponent);
    if (last.map.kind === 'preset') setMap(last.map);
  }, [setPlayer, setOpponent]);

  const ready = player.units.length > 0 && opponent.units.length > 0;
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
      subtitle="Choose units for both sides and a map, then fight."
      backLink={{ href: '/gameplay', label: 'Gameplay' }}
    >
      <p className="text-text-theme-secondary mb-3 text-sm">
        Every pilot has gunnery 4 and piloting 5.
      </p>
      <div className="grid grid-cols-1 items-start gap-x-4 md:grid-cols-2">
        <UnitPicker
          side="player"
          title="Your Units"
          maxUnits={UNITS_PER_SIDE}
          needsPilots={false}
          selectedUnits={player.units}
          onAdd={player.add}
          onRemove={player.remove}
        />
        <UnitPicker
          side="opponent"
          title="Enemy Units"
          maxUnits={UNITS_PER_SIDE}
          needsPilots={false}
          selectedUnits={opponent.units}
          onAdd={opponent.add}
          onRemove={opponent.remove}
        />
      </div>

      <Card className="mb-6">
        <div className="p-4">
          <h2 className="text-text-theme-primary mb-3 font-semibold">Map</h2>
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Terrain"
              id="sandbox-terrain"
              value={map.terrain}
              onChange={(event) => {
                const terrain = Object.values(TerrainPreset).find(
                  (preset) => preset === event.target.value,
                );
                if (terrain) setMap((now) => ({ ...now, terrain }));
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
                if (radius) setMap((now) => ({ ...now, radius }));
              }}
              options={MAP_RADIUS_SELECT_OPTIONS}
            />
          </div>
          <div className="mx-auto max-w-xl">
            <DeploymentZonePreview
              radius={map.radius}
              preset={map.terrain}
              mapNumber={map.mapNumber}
              onNewMap={(mapNumber) => setMap((now) => ({ ...now, mapNumber }))}
            />
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {!ready && (
          <p
            id="sandbox-fight-reason"
            className="text-text-theme-muted text-sm"
          >
            Choose at least one unit for each side.
          </p>
        )}
        <Button
          variant="primary"
          disabled={!ready}
          aria-describedby={ready ? undefined : 'sandbox-fight-reason'}
          onClick={fight}
        >
          Fight
        </Button>
      </div>
    </PageLayout>
  );
}
