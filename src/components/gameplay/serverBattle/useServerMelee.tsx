/** A seat can propose one physical attack for the active unit. Keep the
 * target, hover and grip local to that activation until the server accepts it.
 */
import React, { useState } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameSession } from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { legalPhysicalOptions } from '@/lib/battle-session/planning/physicalAttackOptions';
import { projectSelectedUnit } from '@/lib/battle-session/planning/selectedUnit';
import { GamePhase } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { PhysicalAttackIntent } from '../PhysicalAttackPanel';

import {
  buildMeleeTargets,
  buildPhysicalAttackForecastInput,
  buildPhysicalAttackIntent,
  forecastTargetName,
  showZweihanderToggleFor,
} from '../PhysicalAttackPanel.model';
import {
  PHYSICAL_ATTACK_PREVIEW_ID,
  PhysicalAttackPreview,
} from '../PhysicalAttackPanel.preview';
import { PhysicalAttackPlanView } from '../PhysicalAttackPlanView';

interface IMeleeDraft {
  readonly key: string;
  readonly targetId: string;
  readonly hover?: IPhysicalAttackOption;
  /** The row whose preview asks for the Zweihander grip. */
  readonly preview?: string;
  readonly twoHanded?: boolean;
}

const rowKey = (option: IPhysicalAttackOption): string =>
  `${option.attackType}-${option.limb}`;

interface IServerMelee {
  readonly targetId: string | undefined;
  /** Ignores a unit that is no melee target of the acting unit. */
  readonly selectTarget: (unitId: string) => void;
  readonly intent: PhysicalAttackIntent | null;
  readonly render: (
    byTarget: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
  ) => React.ReactElement;
}

const physicalAction = (
  attackerId: string,
  targetId: string,
  { attackType, limb }: IPhysicalAttackOption,
) => ({
  kind: 'Physical' as const,
  attackerId,
  targetId,
  attackType,
  ...(limb ? { limb } : {}),
});

/** Undefined outside the physical phase, or when no unit can act. */
export function useServerMelee({
  key,
  session,
  actor,
  available,
  isHidden,
  tonnageByUnit,
  weapons,
  attackerJumpMP,
  send,
}: {
  readonly key: string;
  readonly session: IGameSession;
  readonly actor: string | null;
  readonly available: boolean;
  readonly isHidden: (unitId: string) => boolean;
  readonly tonnageByUnit: ReadonlyMap<string, number>;
  /** The acting unit's mounts: an arm that fired cannot join a swing. */
  readonly weapons: Parameters<
    typeof buildPhysicalAttackForecastInput
  >[0]['attackerWeapons'];
  /** The acting unit's jump MP, which limits a DFA on a flying target. */
  readonly attackerJumpMP?: number;
  readonly send: (order: CampaignAction) => void;
}): IServerMelee | undefined {
  const [draft, setDraft] = useState<IMeleeDraft | null>(null);
  if (session.currentState.phase !== GamePhase.PhysicalAttack || !actor) return;
  const selected = projectSelectedUnit(actor, session);
  if (!selected) return;
  // The server's physical order identifies an opposing unit, not a pod.
  const targets = buildMeleeTargets({ selected, session, isHidden }).filter(
    (t) => !t.selectedINarcPod,
  );
  const target =
    draft?.key === key
      ? targets.find((t) => t.id === draft.targetId)
      : undefined;
  const targetId = target?.id;
  const intent =
    targetId && draft?.hover
      ? buildPhysicalAttackIntent(
          draft.hover,
          selected,
          session.currentState.units[targetId],
          createRecoveredGridFromSession(session),
        )
      : null;
  // Quick Game's forecast and grip choice, for one row of the list.
  const renderPreview = (
    option: IPhysicalAttackOption,
    id: string,
    legal: boolean,
  ) => {
    const attackerTonnage = tonnageByUnit.get(actor);
    if (attackerTonnage === undefined) return null;
    const twoHanded = draft?.twoHanded === true;
    const input = buildPhysicalAttackForecastInput({
      selected,
      targetState: session.currentState.units[id] ?? null,
      session,
      physicalAttackPlan: {
        targetUnitId: id,
        attackType: option.attackType,
        limb: option.limb ?? null,
        twoHandedZweihander: twoHanded,
      },
      selectedTargetIsINarcPod: false,
      attackerTonnage,
      targetTonnage: tonnageByUnit.get(id),
      physicalGrid: createRecoveredGridFromSession(session),
      attackerWeapons: weapons,
      attackerJumpMP,
    });
    if (!input) return null;
    const grip = (next: Partial<IMeleeDraft>) =>
      setDraft({ key, targetId: id, ...next });
    return (
      <PhysicalAttackPreview
        attackInput={input}
        limb={option.limb}
        targetName={forecastTargetName(targets, id)}
        onDeclare={() => {
          if (available && legal)
            send({
              ...physicalAction(actor, id, option),
              ...(twoHanded ? { twoHandedZweihander: true as const } : {}),
            });
        }}
        onClose={() => grip({})}
        unavailable={!available || !legal}
        showZweihanderToggle={showZweihanderToggleFor(
          option.attackType,
          selected.state.abilities,
          option.limb,
        )}
        zweihanderTwoHanded={twoHanded}
        onZweihanderTwoHandedChange={(next) =>
          grip({ preview: rowKey(option), twoHanded: next })
        }
      />
    );
  };
  return {
    targetId,
    selectTarget: (id) => setDraft({ key, targetId: id }),
    intent,
    render: (
      byTarget: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
    ) => {
      const options = targetId ? (byTarget[targetId] ?? []) : [];
      const current = draft?.key === key ? draft : undefined;
      const previewed = options.find((o) => rowKey(o) === current?.preview);
      return (
        <fieldset disabled={!available} className="min-w-0">
          <PhysicalAttackPlanView
            pilotAbilities={selected.state.abilities}
            meleeTargets={targets}
            selectedTargetId={targetId}
            onSelectTarget={(t) => setDraft({ key, targetId: t.id })}
            hasTarget={!!targetId}
            options={options}
            onRowHover={(hover) =>
              targetId && setDraft({ ...current, key, targetId, hover })
            }
            onRowLeave={() =>
              targetId &&
              setDraft({ ...current, key, targetId, hover: undefined })
            }
            onPreview={(option) => {
              if (
                available &&
                targetId &&
                legalPhysicalOptions(options).includes(option)
              )
                setDraft({
                  key,
                  targetId,
                  preview: previewed === option ? undefined : rowKey(option),
                });
            }}
            onDeclare={(option) => {
              if (
                available &&
                targetId &&
                legalPhysicalOptions(options).includes(option)
              )
                setDraft({ key, targetId, preview: rowKey(option) });
            }}
            previewedOption={previewed}
            previewId={PHYSICAL_ATTACK_PREVIEW_ID}
            preview={
              previewed &&
              targetId &&
              renderPreview(
                previewed,
                targetId,
                legalPhysicalOptions(options).includes(previewed),
              )
            }
          />
        </fieldset>
      );
    },
  };
}
