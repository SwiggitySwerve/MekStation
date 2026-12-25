import type {
  GamePhase,
  IGameSession,
  ITacticalCommandContext,
  TacticalActionPayload,
} from '@/types/gameplay';
import type {
  GmCombatInterventionCorrection,
  IGmAuthorityContext,
  IGmCascadePreview,
  IGmPrivateMetadata,
  IGmPublicEffect,
  IInterventionLedgerCommand,
} from '@/types/interventions';

import { plural } from '@/utils/formatting/plural';
import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';

import type { InterventionLedger } from './InterventionLedger';

import { ammoBinLabel } from '../campaign/repair/partDisplayName';
import { createGmCascadePreview } from './GmCascadePreviewPipeline';
import {
  GM_ROLL_INITIATIVE_PUBLIC_SUMMARY,
  planGmSequencedAdvancePhase,
} from './GmSequencedAdvancePhasePlan';

export const GM_TACTICAL_PREVIEW_ACTION_ID = 'gm-intervention.preview';

export const GM_TACTICAL_COMMAND_IDS = [
  'gm.advance-phase',
  'gm.set-position-facing',
  'gm.set-damage',
  'gm.set-heat-ammo',
  'gm.set-initiative',
  'gm.set-lifecycle',
  'gm.correct-attack',
  'gm.set-objective',
] as const;

export type GmTacticalCommandId = (typeof GM_TACTICAL_COMMAND_IDS)[number];

type CombatCorrectionBuilder = <TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
) => GmCombatInterventionCorrection;
type PublicSummaryBuilder = (unitName: string) => string;

export interface ICreateGmTacticalCommandPreviewInput<TState> {
  readonly ledger: InterventionLedger<TState>;
  readonly state: TState;
  readonly authority: IGmAuthorityContext;
  readonly commandId: GmTacticalCommandId;
  readonly ctx: ITacticalCommandContext;
  /** The live session identifies the physical window and eligible actors. */
  readonly session?: IGameSession;
  readonly reason?: string;
  readonly combatCorrection?: GmCombatInterventionCorrection;
  readonly visibleToPlayerIds?: readonly string[];
  readonly interventionId?: string;
}

const DEFAULT_COMBAT_CORRECTION_BUILDERS: Record<
  GmTacticalCommandId,
  CombatCorrectionBuilder
> = {
  'gm.advance-phase': (input) => ({
    family: 'turn-order',
    phase: advancePhaseTarget(input),
    activeUnitId: input.ctx.activeUnitId,
  }),
  'gm.set-position-facing': (input) => ({
    family: 'reposition-facing',
    unitId: selectedOrActiveUnitId(input.ctx),
    position: input.ctx.hoveredHex ?? undefined,
  }),
  'gm.set-damage': (input) => ({
    family: 'damage-critical',
    unitId: selectedOrActiveUnitId(input.ctx),
  }),
  'gm.set-heat-ammo': (input) => ({
    family: 'heat-ammo',
    unitId: selectedOrActiveUnitId(input.ctx),
  }),
  'gm.set-initiative': (input) => ({
    family: 'turn-order',
    activeUnitId: input.ctx.activeUnitId,
  }),
  'gm.set-lifecycle': (input) => ({
    family: 'lifecycle',
    unitId: selectedOrActiveUnitId(input.ctx),
    lifecycle: 'rescued',
  }),
  'gm.correct-attack': (input) => ({
    family: 'attack-resolution',
    unitId: selectedOrActiveUnitId(input.ctx),
    attackerId: '',
    attackSequence: 0,
    hit: false,
    changes: [],
  }),
  'gm.set-objective': () => ({
    family: 'objective-state',
  }),
};
const DEFAULT_REASON_BY_COMMAND: Record<GmTacticalCommandId, string> = {
  'gm.advance-phase': 'GM requested a tactical phase correction.',
  'gm.set-position-facing':
    'GM requested a tactical position or facing correction.',
  'gm.set-damage': 'GM requested a tactical damage correction.',
  'gm.set-heat-ammo': 'GM requested a tactical heat or ammunition correction.',
  'gm.set-initiative':
    'GM requested a tactical initiative or turn-order correction.',
  'gm.set-lifecycle': 'GM requested a tactical unit lifecycle correction.',
  'gm.correct-attack': 'GM requested a tactical attack-resolution correction.',
  'gm.set-objective': 'GM requested a tactical objective-state correction.',
};
const DEFAULT_PUBLIC_SUMMARY_BY_COMMAND: Record<
  GmTacticalCommandId,
  PublicSummaryBuilder
> = {
  'gm.advance-phase': () => 'GM advanced the battle to the next phase.',
  'gm.set-position-facing': (unitName) =>
    `GM correction of position and facing for ${unitName}.`,
  'gm.set-damage': (unitName) => `GM correction of damage for ${unitName}.`,
  'gm.set-heat-ammo': (unitName) => `GM correction of heat for ${unitName}.`,
  'gm.set-initiative': () => 'GM correction of initiative.',
  'gm.set-lifecycle': (unitName) => `GM marked ${unitName} as rescued.`,
  'gm.correct-attack': (unitName) =>
    `GM correction of an attack on ${unitName}.`,
  'gm.set-objective': () => 'GM correction of an objective marker.',
};

export function buildGmTacticalCommandIntent(
  commandId: GmTacticalCommandId,
  ctx: ITacticalCommandContext,
): TacticalActionPayload {
  return {
    commandId,
    activeUnitId: ctx.activeUnitId,
    selectedUnitId: ctx.selectedUnitId,
    targetUnitId: ctx.targetUnitId,
    phase: ctx.phase,
  };
}

export function isGmTacticalCommandId(
  commandId: string,
): commandId is GmTacticalCommandId {
  return GM_TACTICAL_COMMAND_IDS.includes(commandId as GmTacticalCommandId);
}

export function createGmTacticalCommandPreview<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
): IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect> {
  const command = buildGmTacticalLedgerCommand(input);
  const preview = createGmCascadePreview({
    ledger: input.ledger,
    command,
    state: input.state,
    authority: input.authority,
    interventionId: input.interventionId,
  }) as IGmCascadePreview<IGmPrivateMetadata, IGmPublicEffect>;
  const plan =
    input.commandId === 'gm.advance-phase'
      ? planGmSequencedAdvancePhase(input.session)
      : undefined;
  // The engine would refuse this advance, so the preview must not promise it.
  return plan?.kind === 'blocked' && preview.status !== 'rejected'
    ? {
        ...preview,
        status: 'blocked',
        reason: plan.reason,
        publicEffect: undefined,
        projectedEvents: [],
      }
    : preview;
}

export function buildGmTacticalLedgerCommand<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
): IInterventionLedgerCommand {
  return buildCombatCommand(
    input,
    input.combatCorrection ?? buildDefaultCombatCorrection(input),
  );
}

function buildCombatCommand<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
  correction: GmCombatInterventionCorrection,
): IInterventionLedgerCommand {
  const { authority, visibleToPlayerIds } = input;
  return {
    domain: 'combat',
    kind: 'fix',
    actorId: authority.actorId,
    targetRefs: targetRefsForCombatCorrection(authority.gameId, correction),
    payload: {
      correction,
      privateMetadata: buildPrivateMetadata(input),
      publicSummary: defaultPublicSummary(input, correction),
      visibleToPlayerIds,
    },
  };
}

/** Sequenced battles follow the engine; legacy battles keep the phase table. */
function advancePhaseTarget<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
): GamePhase {
  const plan = planGmSequencedAdvancePhase(input.session);
  if (!plan) return nextPhase(input.ctx.phase, input.session);
  return plan.kind === 'advance'
    ? plan.phase
    : (input.session?.currentState.phase ?? input.ctx.phase);
}

function buildDefaultCombatCorrection<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
): GmCombatInterventionCorrection {
  return DEFAULT_COMBAT_CORRECTION_BUILDERS[input.commandId](input);
}

function targetRefsForCombatCorrection(
  gameId: string,
  correction: GmCombatInterventionCorrection,
): readonly string[] {
  switch (correction.family) {
    case 'reposition-facing':
    case 'damage-critical':
    case 'heat-ammo':
    case 'lifecycle':
    case 'attack-resolution':
      return [`unit:${correction.unitId}`];
    case 'turn-order':
      return [`game:${gameId}`, `game:${gameId}:turn-order`];
    case 'objective-state':
      return [
        `game:${gameId}`,
        correction.objectiveId
          ? `objective:${correction.objectiveId}`
          : `objective:${correction.hexKey ?? 'unresolved'}`,
      ];
  }
}

function buildPrivateMetadata<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
): IGmPrivateMetadata {
  return {
    reason: input.reason ?? DEFAULT_REASON_BY_COMMAND[input.commandId],
  };
}

function defaultPublicSummary<TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
  correction: GmCombatInterventionCorrection,
): string {
  if (
    input.commandId === 'gm.advance-phase' &&
    planGmSequencedAdvancePhase(input.session)?.kind === 'roll-initiative'
  ) {
    return GM_ROLL_INITIATIVE_PUBLIC_SUMMARY;
  }
  // The one command corrects heat or a bin, so a bin is named here.
  if (correction.family === 'heat-ammo' && correction.ammoState) {
    const bins = Object.values(correction.ammoState).map(
      (bin) => `${ammoBinLabel(bin)}, ${plural(bin.remainingRounds, 'round')}`,
    );
    return `GM correction of ammunition for ${unitNameForSummary(input.session, correction.unitId)}: ${bins.join('; ')}.`;
  }
  return DEFAULT_PUBLIC_SUMMARY_BY_COMMAND[input.commandId](
    'unitId' in correction
      ? unitNameForSummary(input.session, correction.unitId)
      : 'the combat state',
  );
}

/** Summaries reach the screen, so they name the unit and never its id. */
function unitNameForSummary(
  session: IGameSession | undefined,
  unitId: string,
): string {
  return session?.units.find((unit) => unit.id === unitId)?.name ?? 'the unit';
}

function selectedOrActiveUnitId(ctx: ITacticalCommandContext): string {
  return ctx.selectedUnitId ?? ctx.activeUnitId ?? 'unselected';
}
