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

import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';

import type { InterventionLedger } from './InterventionLedger';

import { createGmCascadePreview } from './GmCascadePreviewPipeline';
import { planGmSequencedAdvancePhase } from './GmSequencedAdvancePhasePlan';

export const GM_TACTICAL_PREVIEW_ACTION_ID = 'gm-intervention.preview';

export const GM_TACTICAL_COMMAND_IDS = [
  'gm.advance-phase',
  'gm.set-position-facing',
  'gm.set-damage',
  'gm.set-heat-ammo',
  'gm.set-initiative',
  'gm.set-lifecycle',
  'gm.correct-attack',
  'gm.restore-equipment',
  'gm.set-objective',
] as const;

export type GmTacticalCommandId = (typeof GM_TACTICAL_COMMAND_IDS)[number];

type CombatCorrectionBuilder = <TState>(
  input: ICreateGmTacticalCommandPreviewInput<TState>,
) => GmCombatInterventionCorrection;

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
  /** What the players read, for a correction of values. */
  readonly publicSummary?: string;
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
  'gm.restore-equipment': (input) => ({
    family: 'equipment-restore',
    unitId: selectedOrActiveUnitId(input.ctx),
    hitSequence: 0,
    location: '',
    componentName: '',
    componentDamage: {},
    gear: {},
    slots: [],
  }),
  'gm.set-objective': () => ({
    family: 'objective-state',
  }),
};
/** The ledger asks for a reason; the tools of a battle have no field for one. */
const DEFAULT_REASON = 'A game master correction.';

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
      publicSummary: input.publicSummary ?? advanceSummary(input),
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
    case 'equipment-restore':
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
    reason: input.reason ?? DEFAULT_REASON,
  };
}

/** What an advance does; any other correction comes with its own summary. */
function advanceSummary<TState>({
  commandId,
  session,
}: ICreateGmTacticalCommandPreviewInput<TState>): string | undefined {
  if (commandId !== 'gm.advance-phase') return undefined;
  return planGmSequencedAdvancePhase(session)?.kind === 'roll-initiative'
    ? 'Initiative is rolled. The winning side then chooses who acts first.'
    : 'The battle moves on to the next phase.';
}

function selectedOrActiveUnitId(ctx: ITacticalCommandContext): string {
  return ctx.selectedUnitId ?? ctx.activeUnitId ?? 'unselected';
}
