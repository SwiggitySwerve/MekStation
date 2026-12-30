import React, { useMemo, useRef } from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';

import { BattleSection } from '@/components/gameplay/compactBattle/BattleWindow';
import { FOG_DETAIL_LABEL } from '@/components/gameplay/fogDetailLabels';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { KnowledgeTrail } from '@/lib/battle-session/fogView/knowledgeTrail';
import {
  FOG_DETAILS,
  type FogDetail,
  type IFogContact,
} from '@/types/gameplay/FogView';
import { battleSides } from '@/utils/gameplay/battleSides';

/** What the side knows of one unit: in sight, seen earlier, or not found. */
function KnownSign({
  contact,
}: {
  readonly contact: IFogContact | undefined;
}): React.ReactElement {
  if (!contact)
    return <LogSign icon="unavailable" word="Not Found" title="Not Found" />;
  const known = FOG_DETAIL_LABEL[contact.detail];
  if (contact.seen)
    return (
      <>
        <LogSign icon="eye" word="In Sight:" title="In Sight" /> {known}
      </>
    );
  return (
    <>
      <KindSign kind="turns" word="Seen on Round" /> {contact.turn}: {known}
    </>
  );
}

/** What is still news to the side, from least to most. */
function newsFor(contact: IFogContact | undefined): readonly FogDetail[] {
  const known = contact ? FOG_DETAILS.indexOf(contact.detail) : -1;
  return FOG_DETAILS.filter(
    (detail, step) => step > known || (detail === 'contact' && !contact?.seen),
  );
}

interface GameMasterRevealProps {
  /** The whole battle: the game master sees everything. */
  readonly session: IGameSession;
  /** The names of the sides in this match. */
  readonly sideNames: Readonly<Partial<Record<GameSide, string>>>;
  readonly disabled: boolean;
  readonly onReveal: (
    unitId: string,
    detail: FogDetail,
    toSide: GameSide,
  ) => void;
}

/**
 * For the host who runs a match with hidden information without a side: what
 * each side knows about the units of the others, and more to tell them.
 */
export function GameMasterReveal({
  session,
  sideNames,
  disabled,
  onReveal,
}: GameMasterRevealProps): React.ReactElement {
  const trail = useRef<KnowledgeTrail>(null);
  trail.current ??= new KnowledgeTrail();
  const knowledge = useMemo(
    () => trail.current!.after(session.events),
    [session.events],
  );
  return (
    <section
      aria-labelledby="game-master-reveal"
      data-testid="game-master-reveal"
      className="flex flex-col gap-1"
    >
      <div>
        <h3
          id="game-master-reveal"
          className="text-text-theme-primary text-sm font-semibold"
        >
          Reveal Units
        </h3>
        <p className="text-text-theme-secondary text-sm">
          You run this battle and see everything. What you reveal is told to
          that side at once and stays in the record.
        </p>
      </div>
      {battleSides(session.units).map((learner) => {
        const units = session.units.filter(
          ({ id, side }) =>
            side !== learner &&
            session.currentState.units[id]?.hasRetreated !== true,
        );
        const name = sideNames[learner] ?? 'The Other Side';
        return (
          <BattleSection key={learner}>
            <h4 className="text-text-theme-secondary text-sm font-normal">
              What {name} Knows
            </h4>
            {units.map((unit) => {
              const contact = knowledge[learner]?.[unit.id];
              const news = newsFor(contact);
              return (
                <details
                  name={`reveal-${learner}`}
                  key={unit.id}
                  data-testid={`reveal-${learner}-${unit.id}`}
                >
                  <summary className="min-h-11 cursor-pointer content-center py-1">
                    <span className="inline-flex w-[calc(100%-1.5rem)] min-w-0 flex-wrap justify-between gap-x-2">
                      <span className="text-text-theme-primary">
                        {unit.name}
                      </span>
                      <span>
                        <KnownSign contact={contact} />
                      </span>
                    </span>
                  </summary>
                  {news.length > 0 ? (
                    <div className="flex flex-col">
                      <span className="text-text-theme-secondary text-sm">
                        Reveal to {name}:
                      </span>
                      {news.map((detail) => (
                        <button
                          type="button"
                          className="min-h-11 text-left disabled:opacity-60"
                          key={detail}
                          disabled={disabled}
                          onClick={() => onReveal(unit.id, detail, learner)}
                        >
                          <AppIcon
                            name="eye"
                            size="inline"
                            className="mr-2 inline"
                          />
                          {FOG_DETAIL_LABEL[detail]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-text-theme-secondary text-sm">
                      {name} knows everything about this unit.
                    </p>
                  )}
                </details>
              );
            })}
          </BattleSection>
        );
      })}
    </section>
  );
}
