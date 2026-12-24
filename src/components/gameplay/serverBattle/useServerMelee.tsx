/** A seat can propose one physical attack for the active unit. Keep the
 * target and hover local to that activation until the server accepts it.
 */
import React, { useState } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameSession } from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { legalPhysicalOptions } from '@/lib/battle-session/planning/physicalAttackOptions';
import { projectSelectedUnit } from '@/lib/battle-session/planning/selectedUnit';
import { GamePhase } from '@/types/gameplay';

import type { PhysicalAttackIntent } from '../PhysicalAttackPanel';

import {
  buildMeleeTargets,
  buildPhysicalAttackIntent,
} from '../PhysicalAttackPanel.model';
import { PhysicalAttackPlanView } from '../PhysicalAttackPlanView';
import { physicalAction } from '../soloBattle/soloBattleBoard.model';

interface IMeleeDraft {
  readonly key: string;
  readonly targetId: string;
  readonly hover?: IPhysicalAttackOption;
}

interface IServerMelee {
  readonly targetId: string | undefined;
  /** Ignores a unit that is no melee target of the acting unit. */
  readonly selectTarget: (unitId: string) => void;
  readonly intent: PhysicalAttackIntent | null;
  readonly render: (
    byTarget: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
  ) => React.ReactElement;
}

/** Undefined outside the physical phase, or when no unit can act. */
export function useServerMelee({
  key,
  session,
  actor,
  available,
  isHidden,
  send,
}: {
  readonly key: string;
  readonly session: IGameSession;
  readonly actor: string | null;
  readonly available: boolean;
  readonly isHidden: (unitId: string) => boolean;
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
        )
      : null;
  return {
    targetId,
    selectTarget: (id) => setDraft({ key, targetId: id }),
    intent,
    render: (
      byTarget: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
    ) => {
      const options = targetId ? (byTarget[targetId] ?? []) : [];
      return (
        <fieldset disabled={!available} className="min-w-0">
          <PhysicalAttackPlanView
            meleeTargets={targets}
            selectedTargetId={targetId}
            onSelectTarget={(t) => setDraft({ key, targetId: t.id })}
            hasTarget={!!targetId}
            options={options}
            onRowHover={(hover) =>
              targetId && setDraft({ key, targetId, hover })
            }
            onRowLeave={() => targetId && setDraft({ key, targetId })}
            onDeclare={(option) => {
              if (
                available &&
                targetId &&
                legalPhysicalOptions(options).includes(option)
              )
                send(physicalAction(actor, targetId, option));
            }}
          />
        </fieldset>
      );
    },
  };
}
