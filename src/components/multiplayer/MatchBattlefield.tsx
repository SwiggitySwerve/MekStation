/** The battlefield of a match being set up: a preset, a generated map or a board. */
import dynamic from 'next/dynamic';
import { useState } from 'react';

import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import { MAP_KINDS } from '@/components/gameplay/mapPicker/mapKinds';
import {
  Button,
  Input,
  LoadingState,
  Notice,
  Select,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  type IMatchDraft,
  playedBoard,
} from '@/lib/multiplayer/client/matchDraft';
import { TerrainPreset } from '@/types/encounter';
import { titleWords } from '@/utils/formatting/titleWords';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenInformationOf } from '@/utils/gameplay/hiddenInformation';

import type { IMatchMap } from './useMatchMap';

/** What stands there until the code of a map has arrived. */
const loadingMap = (waiting: string, failed: string) =>
  function MapLoading({
    error,
    retry,
  }: {
    readonly error?: Error | null;
    readonly retry?: () => void;
  }): React.ReactElement {
    return error ? (
      <Notice
        action={
          <Button type="button" variant="secondary" onClick={retry}>
            Try Again
          </Button>
        }
      >
        {failed}
      </Notice>
    ) : (
      <LoadingState message={waiting} />
    );
  };

/** The drawing brings the battle map and rules code, so it comes when opened. */
const DeploymentZonePreview = dynamic(
  () =>
    import('@/components/gameplay/DeploymentZonePreview').then(
      (module) => module.DeploymentZonePreview,
    ),
  {
    loading: loadingMap(
      'Loading map preview...',
      'The map preview could not be loaded.',
    ),
  },
);

const GeneratedMatchMap = dynamic(
  () =>
    import('./GeneratedMatchMap').then((module) => module.GeneratedMatchMap),
  {
    loading: loadingMap(
      'Loading the map generator...',
      'The map generator could not be loaded.',
    ),
  },
);

const TERRAIN_OPTIONS = Object.values(TerrainPreset).map((value) => ({
  value,
  label: titleWords(value),
}));

const MAP_RADIUS = { min: 4, max: 20 };

export function MatchBattlefield({
  draft,
  onChange,
  map,
  disabled,
}: {
  readonly draft: IMatchDraft;
  readonly onChange: (patch: Partial<IMatchDraft>) => void;
  /** `useMatchMap` of the draft: the form has it, as Create waits for it. */
  readonly map: IMatchMap;
  readonly disabled: boolean;
}): React.ReactElement {
  const { kind, twoSides } = map;
  const [open, setOpen] = useState(false);
  // Once chosen it stays, so that its choices outlast a look at another kind.
  const [wasGenerated, setWasGenerated] = useState(false);
  if (kind === 'generated' && !wasGenerated) setWasGenerated(true);
  const board = kind === 'board' ? playedBoard(draft) : undefined;
  const radius = board?.radius ?? draft.mapRadius;
  const terrain = draft.terrain ?? TerrainPreset.Clear;
  const chosen =
    kind === 'generated'
      ? 'Generated Map'
      : kind === 'board'
        ? (board?.name ?? 'No Board')
        : `${titleWords(terrain)}, Radius ${draft.mapRadius}`;

  return (
    <Disclosure
      title={open ? 'Battlefield' : `Battlefield · ${chosen}`}
      onOpenChange={setOpen}
    >
      <Tabs
        idBase="match-map"
        label="Kind of map"
        className="mb-3 max-sm:[&>button]:px-2"
        tabs={MAP_KINDS.map((tab) => ({
          ...tab,
          disabled: tab.id === 'generated' && !twoSides,
        }))}
        active={kind}
        onChange={(next) => {
          if (!disabled) map.choose(next);
        }}
      />
      <TabPanel idBase="match-map" active={kind} className="space-y-3">
        {!twoSides && (
          <p className="text-text-theme-secondary text-sm">
            Generated maps need two sides.
          </p>
        )}
        {map.aside && (
          <p className="text-text-theme-primary text-sm">
            {map.aside} is set aside. Load Board brings it back until you leave
            this page.
          </p>
        )}
        {kind === 'preset' && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="cm-mapRadius"
              label="Map Radius"
              description={`${MAP_RADIUS.min} to ${MAP_RADIUS.max} hexes`}
              variant="compact"
              type="number"
              {...MAP_RADIUS}
              value={draft.mapRadius}
              onChange={(e) => onChange({ mapRadius: Number(e.target.value) })}
            />
            <Select
              id="cm-terrain"
              label="Terrain"
              variant="compact"
              value={terrain}
              onChange={(e) =>
                onChange({ terrain: e.target.value as TerrainPreset })
              }
              options={TERRAIN_OPTIONS}
            />
          </div>
        )}
        {kind === 'board' && (
          <MapBoardControl
            board={board}
            disabled={disabled}
            onChange={map.setBoard}
          />
        )}
        {(wasGenerated || kind === 'generated') && (
          <GeneratedMatchMap
            draft={draft}
            onChange={onChange}
            isShown={kind === 'generated'}
            disabled={disabled}
            onDrawn={map.onDrawn}
          />
        )}
        {/* A radius still being typed can be any number. */}
        {open &&
          (kind === 'preset' || board) &&
          radius >= MAP_RADIUS.min &&
          radius <= MAP_RADIUS.max && (
            <DeploymentZonePreview
              size={hexagonOf(radius)}
              preset={terrain}
              mapNumber={draft.mapNumber}
              board={board}
              hiddenInformation={
                hiddenInformationOf(draft.hiddenInformation ?? '').fogDetail
              }
              serverStarts={twoSides ? 'compass' : 'none'}
              onNewMap={(mapNumber) => onChange({ mapNumber })}
              disabled={disabled}
            />
          )}
      </TabPanel>
    </Disclosure>
  );
}
