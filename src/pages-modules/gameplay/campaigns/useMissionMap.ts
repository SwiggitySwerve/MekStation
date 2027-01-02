/**
 * The map of the battle on the launch page, made before the launch, which then
 * fights on this very one. An answer to an older question is dropped.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import {
  brokenMap,
  type IMadeMissionMap,
  type IMissionBoard,
  mapQuestion,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { plural } from '@/utils/formatting/plural';
import { titleWords } from '@/utils/formatting/titleWords';
import { logger } from '@/utils/logger';

/** Long enough for "Drawing the map" to be painted before the map is made. */
const AT_ONCE_MS = 30;
/** Nothing a launch waits for here takes this long, so it then stops waiting. */
export const GIVE_UP_MS = 20_000;

interface IAsked {
  readonly battle: IContractBattle;
  readonly units: number;
  readonly hidden: boolean;
}

interface IAnswered extends IAsked {
  readonly made: IMadeMissionMap;
  readonly attempt: number;
  readonly broke: boolean;
  /** Why the map is another one than the last of this battle. */
  readonly change?: string;
}

export interface IMissionMap {
  /** What the launch takes over; undefined until the answer is here. */
  readonly made?: IMadeMissionMap;
  /** The last map of this battle; of an earlier question while `drawing`. */
  readonly shown?: IMissionBoard;
  readonly drawing: boolean;
  /** The making broke off, so another try can help. */
  readonly broke: boolean;
  /** One line on why the picture is another one. */
  readonly change?: string;
  readonly retry: () => void;
}

const boardOf = (answered: IAnswered | undefined): IMissionBoard | undefined =>
  answered && !('failed' in answered.made.answer)
    ? answered.made.answer
    : undefined;

const isSameBattle = (a: IContractBattle, b: IContractBattle): boolean =>
  a.id === b.id && a.site?.seed === b.site?.seed;

/** Why `next` is another map than `last` of the same battle. */
function changeOf(
  last: IAnswered | undefined,
  next: IAsked,
  board: IMissionBoard,
): string | undefined {
  const before = boardOf(last);
  if (!last || !before || !isSameBattle(last.battle, next.battle))
    return board.changed;
  const climate = next.battle.site?.profile.climate;
  if (climate && climate !== last.battle.site?.profile.climate)
    return `The climate is ${titleWords(climate)} now.`;
  const grown = board.board.radius - before.board.radius;
  if (grown !== 0) {
    const need = next.units === 1 ? 'needs' : 'need';
    return `The map is ${grown > 0 ? 'larger' : 'smaller'} now: ${plural(next.units, 'unit')} ${need} ${grown > 0 ? 'more' : 'less'} room.`;
  }
  if (next.hidden !== last.hidden)
    return `The sides start ${next.hidden ? 'farther apart' : 'closer together'} now, so the map is another one.`;
  return last.change ?? board.changed;
}

/**
 * The map of `battle`; nothing without one or without a site. `units` are those
 * on the players' side (`unitsOnMap`), undefined while they are being read.
 */
export function useMissionMap(
  battle: IContractBattle | undefined,
  units: number | undefined,
  hidden: boolean,
): IMissionMap {
  const [answered, setAnswered] = useState<IAnswered>();
  const [attempt, setAttempt] = useState(0);
  const question =
    battle && units !== undefined
      ? mapQuestion(battle, units, hidden)
      : undefined;
  // The question says all the map follows from, so an equal one asks nothing.
  const asked = useRef<IAsked>(undefined);
  asked.current =
    battle && units !== undefined ? { battle, units, hidden } : undefined;

  useEffect(() => {
    const now = asked.current;
    if (!question || !now) return undefined;
    let open = true;
    const answer = (made: IMadeMissionMap['answer'], broke: boolean) => {
      if (!open) return;
      open = false;
      setAnswered((last) => ({
        ...now,
        made: { question, answer: made },
        attempt,
        broke,
        change: 'failed' in made ? undefined : changeOf(last, now, made),
      }));
    };
    const breakOff = () => answer(brokenMap(now.battle, now.units), true);
    const start = setTimeout(() => {
      missionBoard(now.battle, now.units, { hidden: now.hidden }).then(
        (made) => (made ? answer(made, false) : breakOff()),
        (error) => {
          logger.error('The map of the mission could not be drawn:', error);
          breakOff();
        },
      );
    }, AT_ONCE_MS);
    const giveUp = setTimeout(breakOff, GIVE_UP_MS);
    return () => {
      open = false;
      clearTimeout(start);
      clearTimeout(giveUp);
    };
  }, [question, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const drawing =
    !!battle?.site &&
    (!question ||
      answered?.made.question !== question ||
      answered.attempt !== attempt);
  const current = drawing || !question ? undefined : answered;
  return {
    made: current?.made,
    shown:
      battle?.site && answered && isSameBattle(answered.battle, battle)
        ? boardOf(answered)
        : undefined,
    drawing,
    broke: !!current?.broke,
    change: current?.change,
    retry,
  };
}
