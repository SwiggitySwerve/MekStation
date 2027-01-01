/**
 * What kind of battle it is. The units come on the next page, or in the lobby
 * with hidden information, so this form
 * has the same height for every team size.
 *
 * Sizes come from the layout table the server seats players by, and the
 * limits under a field from the values its control enforces.
 */
import dynamic from 'next/dynamic';
import { useState } from 'react';

import type { TeamLayout } from '@/types/multiplayer/Lobby';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import { CoreRuleFolds } from '@/components/gameplay/CoreRuleFolds';
import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import {
  Button,
  Checkbox,
  Input,
  LoadingState,
  Notice,
  Select,
} from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import {
  HOSTED_BATTLE_RULES,
  isSetupRuleOn,
  ruleGroupTitle,
  withSetupRule,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';
import {
  type IMatchDraft,
  playedUnits,
  unitsFit,
} from '@/lib/multiplayer/client/matchDraft';
import { MAX_SPECTATORS_PER_MATCH } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { CUSTOM_OBJECTIVE_MAX_LENGTH, TerrainPreset } from '@/types/encounter';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import {
  defaultSeats,
  hasTwoSides,
  HOSTED_LAYOUTS,
  MAX_SIDE_SEATS,
  seatLayoutSpec,
} from '@/types/multiplayer/Lobby';
import { titleWords } from '@/utils/formatting/titleWords';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import {
  hidesInformation,
  HIDDEN_INFORMATION_HELP,
  HIDDEN_INFORMATION_OPTIONS,
} from '@/utils/gameplay/hiddenInformation';
import {
  MINEFIELD_HELP,
  MINEFIELD_OPTIONS,
  minefieldSettingOf,
  minefieldSummary,
} from '@/utils/gameplay/minefields/minefieldSetting';

import {
  CUSTOM_OBJECTIVE,
  OBJECTIVE_NEEDS_TWO_SIDES,
  OBJECTIVE_OPTIONS,
  objectiveSummary,
  playedObjective,
} from './matchObjective';
import { teamSize } from './teamSize';

/** The drawing brings the battle map and rules code, so it comes when opened. */
const DeploymentZonePreview = dynamic(
  () =>
    import('@/components/gameplay/DeploymentZonePreview').then(
      (module) => module.DeploymentZonePreview,
    ),
  {
    loading: ({ error, retry }) =>
      error ? (
        <Notice
          action={
            <Button type="button" variant="secondary" onClick={retry}>
              Try Again
            </Button>
          }
        >
          The map preview could not be loaded.
        </Notice>
      ) : (
        <LoadingState message="Loading map preview..." />
      ),
  },
);

export interface ICreateMatchFormProps {
  readonly draft: IMatchDraft;
  readonly onChange: (patch: Partial<IMatchDraft>) => void;
  /** Goes on to the units, or creates the match when they come later. */
  readonly onSubmit: () => void;
  readonly busy?: boolean;
  readonly error?: string | null;
  /** Shown until the player types another one. */
  readonly defaultName?: string;
  /** Another step comes first, so this button is not the main one. */
  readonly secondary?: boolean;
}

/** "1 vs 2 Players"; everyone alone says so. */
const LAYOUT_OPTIONS = HOSTED_LAYOUTS.map((layout) => {
  const seats = defaultSeats(layout);
  return {
    value: layout,
    label: hasTwoSides(layout)
      ? `${teamSize(seats)} Players`
      : `Free-for-All (${seats.length})`,
  };
});

const UNIT_OPTIONS = Array.from({ length: MAX_SIDE_SEATS }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1),
}));

const PLAYER_LIMITS = `Up to ${MAX_SIDE_SEATS} units per side. At least one person must play; AI can fill other seats. Up to ${MAX_SPECTATORS_PER_MATCH} people can watch once the battle starts.`;

/** Why the units of the larger side do not fit. */
function tooManyUnits(draft: IMatchDraft): string {
  const players = Math.max(...seatLayoutSpec(draft.layout).seats);
  const units = playedUnits(draft);
  return `${players} ${players === 1 ? 'player' : 'players'} with ${units} units each bring ${players * units}, but a side holds ${MAX_SIDE_SEATS}. Choose fewer players or units.`;
}

const TERRAIN_OPTIONS = Object.values(TerrainPreset).map((value) => ({
  value,
  label: titleWords(value),
}));

const MAP_RADIUS = { min: 4, max: 20 };
const TURN_LIMIT = { min: 5, max: 50 };

/** The heading of the folded conditions, with what is set in them. */
function conditionsTitle({ conditions, minefields }: IMatchDraft): string {
  const chosen = [
    minefieldSummary(minefieldSettingOf(minefields ?? '')),
    conditions &&
      Object.keys(conditions).length > 0 &&
      describeBattleConditions(conditions),
  ].filter(Boolean);
  return ['Battle Conditions', ...chosen].join(' · ');
}

export function CreateMatchForm({
  draft,
  onChange,
  onSubmit,
  busy,
  error,
  defaultName = 'MechWarrior',
  secondary,
}: ICreateMatchFormProps): React.ReactElement {
  const { layout, mapRadius, board, turnLimit, optionalRules } = draft;
  const [mapShown, setMapShown] = useState(false);
  const objective = playedObjective(draft);
  const fits = unitsFit(draft);
  const radius = board?.radius ?? mapRadius;
  const ruleBox = (rule: IBattleSetupRule) => (
    <Checkbox
      key={rule.id}
      label={rule.label}
      description={rule.description}
      checked={isSetupRuleOn(rule, optionalRules)}
      onChange={(on) =>
        onChange({ optionalRules: withSetupRule(rule, on, optionalRules) })
      }
    />
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="space-y-4"
    >
      <Input
        id="cm-displayName"
        label="Display Name"
        variant="compact"
        type="text"
        value={draft.displayName ?? defaultName}
        onChange={(e) => onChange({ displayName: e.target.value })}
        maxLength={64}
        required
      />
      <div className="space-y-1">
        <div className="grid grid-cols-2 gap-3">
          <Select
            id="cm-layout"
            label="Team Size"
            aria-describedby="cm-player-limits"
            variant="compact"
            value={layout}
            onChange={(e) => onChange({ layout: e.target.value as TeamLayout })}
            options={LAYOUT_OPTIONS}
          />
          <Select
            id="cm-unitsPerPlayer"
            label="Units per Player"
            aria-describedby="cm-player-limits"
            variant="compact"
            disabled={!hasTwoSides(layout)}
            value={String(playedUnits(draft))}
            onChange={(e) =>
              onChange({ unitsPerPlayer: Number(e.target.value) })
            }
            options={UNIT_OPTIONS}
          />
        </div>
        <p
          id="cm-player-limits"
          role={fits ? undefined : 'alert'}
          className={`text-sm ${fits ? 'text-text-theme-secondary' : 'text-red-400'}`}
        >
          {fits ? PLAYER_LIMITS : tooManyUnits(draft)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input
          id="cm-mapRadius"
          label="Map Radius"
          description={`${MAP_RADIUS.min} to ${MAP_RADIUS.max} hexes`}
          variant="compact"
          type="number"
          {...MAP_RADIUS}
          disabled={!!board}
          value={radius}
          onChange={(e) => onChange({ mapRadius: Number(e.target.value) })}
        />
        <Input
          id="cm-turnLimit"
          label="Turn Limit"
          description={`${TURN_LIMIT.min} to ${TURN_LIMIT.max} turns`}
          variant="compact"
          type="number"
          {...TURN_LIMIT}
          value={turnLimit}
          onChange={(e) => onChange({ turnLimit: Number(e.target.value) })}
        />
      </div>
      <Select
        id="cm-terrain"
        label="Terrain"
        variant="compact"
        disabled={!!board}
        value={draft.terrain ?? TerrainPreset.Clear}
        onChange={(e) => onChange({ terrain: e.target.value as TerrainPreset })}
        options={TERRAIN_OPTIONS}
      />
      <Disclosure
        title={['Map Board', ...(board ? [board.name] : [])].join(' · ')}
        onOpenChange={setMapShown}
      >
        <div className="space-y-2">
          <p className="text-text-theme-secondary text-sm">
            A MegaMek board replaces the map radius and the terrain.
          </p>
          <MapBoardControl
            board={board}
            disabled={!!busy}
            onChange={(next) => onChange({ board: next ?? undefined })}
          />
          {/* A radius still being typed can be any number. */}
          {mapShown && radius >= MAP_RADIUS.min && radius <= MAP_RADIUS.max && (
            <DeploymentZonePreview
              size={hexagonOf(radius)}
              preset={draft.terrain ?? TerrainPreset.Clear}
              mapNumber={draft.mapNumber}
              board={board}
              hiddenInformation={FOG_DETAILS.find(
                (detail) => detail === draft.hiddenInformation,
              )}
              serverStarts={hasTwoSides(layout) ? 'compass' : 'none'}
              onNewMap={(mapNumber) => onChange({ mapNumber })}
              disabled={busy}
            />
          )}
        </div>
      </Disclosure>
      <Select
        id="cm-objective"
        label="Objective"
        description={
          <span className="text-sm">
            {hasTwoSides(layout)
              ? objectiveSummary(objective)
              : OBJECTIVE_NEEDS_TWO_SIDES}
          </span>
        }
        variant="compact"
        disabled={!hasTwoSides(layout)}
        value={objective}
        onChange={(e) => onChange({ objective: e.target.value })}
        options={OBJECTIVE_OPTIONS}
      />
      {objective === CUSTOM_OBJECTIVE && (
        <Input
          id="cm-customObjective"
          label="Objective Description"
          variant="compact"
          type="text"
          required
          maxLength={CUSTOM_OBJECTIVE_MAX_LENGTH}
          value={draft.customObjective ?? ''}
          onChange={(e) => onChange({ customObjective: e.target.value })}
        />
      )}
      <Disclosure title={conditionsTitle(draft)}>
        <div className="space-y-4">
          <Select
            id="cm-minefields"
            label="Minefields"
            description={<span className="text-sm">{MINEFIELD_HELP}</span>}
            variant="compact"
            value={draft.minefields ?? ''}
            onChange={(e) => onChange({ minefields: e.target.value })}
            options={[...MINEFIELD_OPTIONS]}
          />
          <BattleConditionsControls
            conditions={draft.conditions}
            onChange={(conditions) => onChange({ conditions })}
          />
        </div>
      </Disclosure>
      <Select
        id="cm-hiddenInformation"
        label="Hidden Information"
        description={
          hidesInformation(draft) && (
            <span className="text-sm">{HIDDEN_INFORMATION_HELP}</span>
          )
        }
        variant="compact"
        value={draft.hiddenInformation ?? ''}
        onChange={(e) => onChange({ hiddenInformation: e.target.value })}
        options={[...HIDDEN_INFORMATION_OPTIONS]}
      />
      <Disclosure
        title={ruleGroupTitle(
          'Battle Rules',
          HOSTED_BATTLE_RULES,
          optionalRules,
        )}
      >
        <div className="space-y-4">{HOSTED_BATTLE_RULES.map(ruleBox)}</div>
      </Disclosure>
      <CoreRuleFolds folded stored={optionalRules} renderRule={ruleBox} />
      <Notice>{error}</Notice>
      <Button
        type="submit"
        variant={secondary ? 'secondary' : 'primary'}
        fullWidth
        disabled={busy || !fits}
        aria-describedby={fits ? undefined : 'cm-player-limits'}
      >
        {hidesInformation(draft) ? 'Create Match' : 'Choose Units'}
      </Button>
    </form>
  );
}
