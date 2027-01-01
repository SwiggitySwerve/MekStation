/**
 * Computer battles on the map shown: a button, the count while they run with
 * Stop, and what came of them. A result belongs to a map, forces and a number
 * of battles, and goes when one of them changes or the page is left.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { IBattleForces, IMapBattles } from '@/lib/sandbox/mapBattles';
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { Button, Select } from '@/components/ui';
import { battleWords } from '@/lib/sandbox/mapBattleWords';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { sizeOf } from '@/utils/gameplay/boardShape';

const NUMBERS = [100, 400] as const;

interface IRun {
  readonly done: number;
  readonly result?: IMapBattles;
  readonly error?: string;
  readonly ended?: boolean;
}

/** The designs of a side, whatever their order. */
const designsOf = (units: IBattleForces['player']): string =>
  units
    .map((unit) => unit.unitId)
    .sort()
    .join(' ');

export function MapBattles({
  recipe,
  forces,
  reason,
}: {
  readonly recipe: IBattlefieldRecipe;
  readonly forces: IBattleForces;
  /** Why no battle can be opened on the map; the page says it by Fight. */
  readonly reason?: string;
}): React.ReactElement {
  const [battles, setBattles] = useState<number>(NUMBERS[0]);
  const code = recipeText(recipe);
  const { player, opponent, finishCrippled } = forces;
  const of = [
    code,
    designsOf(player),
    designsOf(opponent),
    finishCrippled !== false,
    battles,
  ].join('|');
  const [run, setRun] = useState<IRun>();
  const current = useRef<AbortController>(undefined);
  useEffect(
    () => () => {
      current.current?.abort();
      current.current = undefined;
      setRun(undefined);
    },
    [of],
  );

  const start = async () => {
    const abort = new AbortController();
    current.current = abort;
    /** Whether this run is still the one the screen shows. */
    const wanted = () => current.current === abort;
    setRun({ done: 0 });
    try {
      // The engine loads when the first run is asked for.
      const [{ fightMap }, { playRunsInWorker }] = await Promise.all([
        import('@/lib/sandbox/mapBattles'),
        import('@/lib/encounters/playRunsInWorker'),
      ]);
      const result = await fightMap(recipe, forces, battles, {
        seed: recipe.seed,
        signal: abort.signal,
        playRuns: playRunsInWorker,
        onProgress: (done) => {
          if (wanted()) setRun({ done });
        },
      });
      if (wanted()) setRun({ done: result.battles, result, ended: true });
    } catch (error) {
      if (wanted())
        setRun({
          done: 0,
          ended: true,
          error: error instanceof Error ? error.message : String(error),
        });
    }
  };

  const running = !!run && !run.ended;
  const result = run?.result;
  const differ = designsOf(player) !== designsOf(opponent);
  return (
    <div className="border-edge-box flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <p
              role="status"
              className="text-text-theme-primary text-sm tabular-nums"
            >
              {`${run.done} of ${battles}`}
            </p>
            <Button
              type="button"
              variant="secondary"
              className="ml-auto"
              onClick={() => current.current?.abort()}
            >
              Stop
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              // The full name is kept where a phone shows a shorter one.
              aria-label="Test With Computer Battles"
              disabled={!!reason}
              aria-describedby={reason ? 'sandbox-fight-reason' : undefined}
              onClick={() => void start()}
            >
              <span className="md:hidden">Test Battles</span>
              <span className="max-md:hidden">Test With Computer Battles</span>
            </Button>
            <div className="w-40">
              <Select
                aria-label="Battles"
                value={String(battles)}
                onChange={(event) => setBattles(Number(event.target.value))}
                options={NUMBERS.map((number) => ({
                  value: String(number),
                  label: `${number} Battles`,
                }))}
              />
            </div>
          </>
        )}
      </div>
      {run?.error && (
        <p role="alert" className="text-sm text-red-400">
          {run.error}
        </p>
      )}
      {result && (
        <div
          role="status"
          data-testid="map-battles-result"
          className="text-text-theme-secondary text-sm"
        >
          {result.battles < battles && (
            <p>{`Stopped after ${result.battles} of ${battles} battles.`}</p>
          )}
          {result.battles > 0 &&
            battleWords(result, differ, sizeOf(recipe)).map((line) => (
              <p key={line}>{line}</p>
            ))}
        </div>
      )}
    </div>
  );
}
