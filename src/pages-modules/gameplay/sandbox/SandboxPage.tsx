/**
 * The sandbox setup: units for both sides and a map, then Fight. It opens with
 * the last setup and saves every choice as it is made. The map is a ready-made
 * terrain or a generated one; generated maps are shown one at a time or as a
 * sheet of many, which is loaded when it is first asked for.
 */
import { useRouter } from 'next/router';
import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { IMapChoice } from '@/types/battlefield/MapChoice';
import type {
  ISandboxSetup,
  SandboxGround,
  SandboxMap,
} from '@/types/battlefield/SandboxSetup';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import {
  MAP_RADIUS_OPTIONS,
  MAP_RADIUS_SELECT_OPTIONS,
  TERRAIN_PRESET_OPTIONS,
} from '@/components/gameplay/generatedEncounterMap';
import {
  type IAskedMap,
  useBattlefield,
} from '@/components/gameplay/mapPicker/useBattlefield';
import { usePlanets } from '@/components/gameplay/mapPicker/usePlanets';
import { UnitPicker } from '@/components/gameplay/UnitPicker';
import {
  sideBattleValue,
  toSelection,
} from '@/components/gameplay/UnitPicker.catalog';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import {
  Button,
  Card,
  LoadingState,
  PageLayout,
  Select,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { RIVER_TUNNEL_UNITS, riverTunnelGround } from '@/engine/riverTunnel';
import {
  FIRST_PRESET,
  FIRST_RECIPE,
  readSandboxDraft,
  SANDBOX_BATTLE_ROUTE,
  sandboxMapChosen,
  savedMapIsUnread,
  saveSandboxSetup,
  UNREAD_MAP,
} from '@/lib/sandbox/sandboxSetup';
import { fetchBattleValues } from '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { choiceOf } from '@/utils/gameplay/battlefield/siteChoice';
import { hexagonOf, sizeOfGrid } from '@/utils/gameplay/boardShape';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';

import type { IKeptSheet } from './useSheet';

import { BattleOptions } from './BattleOptions';
import { CHECKING_STARTS, CHOOSE_MAP, NO_MAP, UNMANNED } from './fightReasons';
import { GeneratedMapPanel } from './GeneratedMapPanel';
import { type MapView, MapViewSwitch } from './MapViewSwitch';
import { useStartCheck } from './useStartCheck';

const ManyMaps = lazy(() =>
  import('./ManyMaps').then((sheet) => ({ default: sheet.ManyMaps })),
);

type PresetMap = Extract<SandboxMap, { kind: 'preset' }>;

const UNITS_PER_SIDE = 4;
/** How many designs fought with are kept to be offered first. */
const RECENT_KEPT = 8;
const MAP_KINDS = [
  { id: 'preset', label: 'Preset Maps' },
  { id: 'generated', label: 'Generated Maps' },
] as const;
type MapKind = (typeof MAP_KINDS)[number]['id'];

/** The ready-made battle offered among the terrains, with its own units. */
const RIVER_TUNNEL = 'river-tunnel';
const PRESET_OPTIONS = [
  ...TERRAIN_PRESET_OPTIONS,
  { value: RIVER_TUNNEL, label: 'River Tunnel' },
];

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
  /** River Tunnel is chosen in place of a terrain. */
  const [tunnel, setTunnel] = useState(false);
  const [generated, setGenerated] = useState<IAskedMap>({
    recipe: FIRST_RECIPE,
  });
  const [finishCrippled, setFinishCrippled] = useState(true);
  const [recent, setRecent] = useState<readonly string[]>();
  /** The stored map could not be drawn; Fight waits until one is chosen. */
  const [mapLost, setMapLost] = useState(false);
  const [view, setView] = useState<MapView>('one');
  const many = kind === 'generated' && view === 'many';
  /** The sheet a map was opened from, to show it again. */
  const [opened, setOpened] = useState<{
    code: string;
    sheet: IAskedMap;
    from: number;
  }>();
  const mapHeading = useRef<HTMLHeadingElement>(null);
  /** The focus goes to the heading once it names the opened map. */
  const toHeading = useRef(false);
  /** A finished sheet, for the way back to it. */
  const keptSheet = useRef<IKeptSheet>(undefined);
  /** Where the bar of a phone takes the sheet's count and button. */
  const [sheetBar, setSheetBar] = useState<HTMLDivElement | null>(null);
  const battlefield = useBattlefield(
    kind === 'generated' && !many ? generated : undefined,
  );
  const { result, drawing } = battlefield;
  const { recipe, place, levels, works } = generated;
  const planets = usePlanets(kind === 'generated' ? place : undefined);
  const map: SandboxGround = useMemo(
    () =>
      kind === 'preset'
        ? tunnel
          ? { kind: RIVER_TUNNEL }
          : preset
        : { kind: 'generated', ...choiceOf({ recipe, place, levels, works }) },
    [kind, tunnel, preset, recipe, place, levels, works],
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
    setMapLost(savedMapIsUnread());
    setPlayer(last.player);
    setOpponent(last.opponent);
    setFinishCrippled(last.finishCrippled !== false);
    setRecent(last.recent);
    if (last.map.kind === 'preset') setPreset(last.map);
    setTunnel(last.map.kind === RIVER_TUNNEL);
    if (last.map.kind === 'generated') {
      setKind('generated');
      setGenerated(choiceOf(last.map));
    }
  }, [setPlayer, setOpponent]);

  /** The setup as chosen here, on `on`, with what others keep in it. */
  const setupOn = useCallback(
    (on: SandboxGround): ISandboxSetup => {
      const kept = readSandboxDraft();
      return {
        version: 1,
        player: player.units,
        opponent: opponent.units,
        map: on,
        seed: newMapNumber(),
        finishCrippled,
        // Kept by the resets form and by Fight.
        resets: kept?.resets,
        recent: kept?.recent,
      };
    },
    [player.units, opponent.units, finishCrippled],
  );

  // As chosen, so that a reload keeps it.
  useEffect(() => {
    if (chosen.current) saveSandboxSetup(setupOn(map));
  }, [setupOn, map, mapLost]);

  // Without an answer no value is shown.
  useEffect(() => {
    fetchBattleValues()
      .then(setBattleValues)
      .catch(() => {});
  }, []);

  /** The player has chosen, so a lost map is not waited for any more. */
  const mapChosen = () => {
    choose();
    sandboxMapChosen();
    setMapLost(false);
  };
  const changeMap = (change: Partial<PresetMap>) => {
    mapChosen();
    setTunnel(false);
    setPreset((now) => ({ ...now, ...change }));
  };
  /** The map, and both sides with the units it is made for. */
  const chooseRiverTunnel = () => {
    mapChosen();
    setTunnel(true);
    const service = getCanonicalUnitService();
    void Promise.all([
      service.getIndex(),
      service.getIndex({ family: 'infantry' }),
    ])
      .then((indexes) => {
        const all = indexes.flat().map(toSelection);
        const sideOf = (wanted: readonly string[]) =>
          wanted.flatMap(
            (unitId) => all.find((unit) => unit.unitId === unitId) ?? [],
          );
        setPlayer(sideOf(RIVER_TUNNEL_UNITS.player));
        setOpponent(sideOf(RIVER_TUNNEL_UNITS.opponent));
      })
      // The picker reports a catalog that cannot be read.
      .catch(() => {});
  };
  const tunnelGround = useMemo(
    () => (tunnel ? riverTunnelGround() : undefined),
    [tunnel],
  );

  const mine = sideBattleValue(player.units, battleValues);
  const theirs = sideBattleValue(opponent.units, battleValues);
  const manned = hasBothSides({
    player: player.units,
    opponent: opponent.units,
  });
  const mapReason = drawing
    ? 'Waiting for the map'
    : kind === 'generated' && !result?.ok
      ? NO_MAP
      : mapLost
        ? CHOOSE_MAP
        : undefined;
  // Many maps are fought on from among the marked ones.
  const ready = manned && !many && !mapReason;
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
    ? UNMANNED
    : (mapReason ?? (starts.checking ? CHECKING_STARTS : starts.reason));
  const fight = (on: SandboxGround) => {
    const setup = setupOn(on);
    const used = [
      ...new Set([
        ...[...player.units, ...opponent.units].map((unit) => unit.unitId),
        ...(setup.recent ?? []),
      ]),
    ].slice(0, RECENT_KEPT);
    saveSandboxSetup({ ...setup, recent: used });
    setRecent(used);
    void router.push(SANDBOX_BATTLE_ROUTE);
  };

  const chooseMap = (next: IAskedMap) => {
    mapChosen();
    setGenerated(next);
  };
  /** The sheet starts at the map number, or stands as a map left it. */
  const left = opened?.code === recipeText(recipe) ? opened : undefined;
  const sheet = left?.sheet ?? generated;
  const options = (className?: string) => (
    <BattleOptions
      setup={() => setupOn(map)}
      finishCrippled={finishCrippled}
      onFinishCrippled={(on) => {
        choose();
        setFinishCrippled(on);
      }}
      className={className}
    />
  );
  const openMap = (chosen: IMapChoice, from: number) => {
    setOpened({
      code: recipeText(chosen.recipe),
      sheet: choiceOf(sheet),
      from,
    });
    chooseMap(chosen);
    setView('one');
    toHeading.current = true;
  };
  // The sheet is long: the map is brought back into view.
  useEffect(() => {
    if (view !== 'one' || !toHeading.current) return;
    toHeading.current = false;
    mapHeading.current?.focus();
  }, [view]);
  const fightOn = (chosen: IBattlefieldRecipe) => {
    const at = planets.placeOf(chosen);
    const next = choiceOf({ recipe: chosen, place: at });
    chooseMap(next);
    fight({ kind: 'generated', ...next });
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
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2
              ref={mapHeading}
              tabIndex={-1}
              className="text-text-theme-primary scroll-mt-4 font-semibold outline-none"
            >
              {kind === 'generated' && !many
                ? `Map ${generated.recipe.seed}`
                : 'Map'}
            </h2>
            {/* No taller than the heading's line, so that nothing moves. */}
            {kind === 'generated' && (
              <MapViewSwitch
                view={view}
                onChange={setView}
                className="-my-2 pointer-coarse:-my-3"
              />
            )}
          </div>
          {mapLost && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p role="status" className="text-text-theme-secondary text-sm">
                {`${UNREAD_MAP} Choose a map, or use the one shown. Your units are kept.`}
              </p>
              <Button type="button" variant="secondary" onClick={mapChosen}>
                Use This Map
              </Button>
            </div>
          )}
          <Tabs
            idBase="sandbox-map"
            label="Kind of map"
            className="mb-4"
            tabs={MAP_KINDS}
            active={kind}
            onChange={(next) => {
              mapChosen();
              setKind(next);
            }}
          />
          <TabPanel idBase="sandbox-map" active={kind}>
            {many ? (
              <Suspense fallback={<LoadingState message="Loading..." />}>
                <ManyMaps
                  value={sheet}
                  planets={planets}
                  from={left?.from}
                  typed={sheet.typed}
                  onChange={(next, typed) => {
                    setOpened(undefined);
                    chooseMap({ ...next, typed });
                  }}
                  onOpen={openMap}
                  forces={{
                    player: player.units,
                    opponent: opponent.units,
                  }}
                  fightReason={manned ? undefined : UNMANNED}
                  onFightOn={fightOn}
                  bar={sheetBar}
                  kept={keptSheet}
                  options={options()}
                />
              </Suspense>
            ) : kind === 'generated' ? (
              <GeneratedMapPanel
                value={generated}
                planets={planets}
                battlefield={battlefield}
                opening={starts.opening}
                onChange={chooseMap}
                forces={{
                  player: player.units,
                  opponent: opponent.units,
                  finishCrippled,
                }}
                fightReason={reason}
              />
            ) : (
              <>
                <div className="mb-4 flex max-w-xl flex-wrap items-end gap-4 [&>*:not(button)]:min-w-40 [&>*:not(button)]:flex-1">
                  <Select
                    label="Terrain"
                    id="sandbox-terrain"
                    value={tunnel ? RIVER_TUNNEL : preset.terrain}
                    onChange={(event) => {
                      if (event.target.value === RIVER_TUNNEL)
                        return chooseRiverTunnel();
                      const terrain = Object.values(TerrainPreset).find(
                        (preset) => preset === event.target.value,
                      );
                      if (terrain) changeMap({ terrain });
                    }}
                    options={PRESET_OPTIONS}
                  />
                  {!tunnel && (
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
                  )}
                  {!tunnel && preset.terrain !== TerrainPreset.Clear && (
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
                    size={
                      tunnelGround
                        ? sizeOfGrid(tunnelGround)
                        : hexagonOf(preset.radius)
                    }
                    made={tunnelGround}
                    note={
                      tunnel
                        ? 'Hold the enemy base beyond the river for two rounds to win.'
                        : undefined
                    }
                    preset={preset.terrain}
                    mapNumber={preset.mapNumber}
                    sandbox
                  />
                </div>
              </>
            )}
          </TabPanel>
        </div>
      </Card>

      <MatchActionBar docked>
        {/* On a phone the sheet has the bar to itself. */}
        {many && (
          <div
            ref={setSheetBar}
            className="flex w-full items-center gap-2 md:hidden"
          />
        )}
        {reason && !many && (
          <p
            id="sandbox-fight-reason"
            className="text-text-theme-muted text-sm"
          >
            {reason}
          </p>
        )}
        {mine !== undefined && theirs !== undefined && (
          <p
            // On a phone each side already shows its own value.
            className={`text-text-theme-secondary text-sm ${kind === 'generated' ? 'max-md:hidden' : ''}`}
            data-testid="sandbox-battle-values"
          >
            Battle Value {mine.toLocaleString()} against{' '}
            {theirs.toLocaleString()}
          </p>
        )}
        {options(many ? 'max-md:hidden' : '')}
        {!many && (
          <Button
            variant="primary"
            className="ml-auto"
            disabled={!!reason}
            aria-describedby={reason ? 'sandbox-fight-reason' : undefined}
            onClick={() => fight(map)}
          >
            Fight
          </Button>
        )}
      </MatchActionBar>
    </PageLayout>
  );
}
