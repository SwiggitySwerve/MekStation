/**
 * Asked-for against actual Battle Value, both sides' pilots, why the enemy
 * roster missed its target, and a redraw that keeps everything else.
 */
import { useId } from 'react';

import type { IQuickGameForce } from '@/types/quickgame';

import { useBattleViewer } from '@/components/gameplay/battleSidesContext';
import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { Button, Card } from '@/components/ui';
import {
  describeOpponentBalance,
  type OpponentFit,
} from '@/lib/quick-game/quickGameOpponent';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { plural } from '@/utils/formatting/plural';

const FIT: Readonly<Record<OpponentFit, { label: string; style: string }>> = {
  close: {
    label: 'Close to Asked',
    style: 'bg-emerald-500/20 text-emerald-300',
  },
  weaker: { label: 'Weaker Than Asked', style: 'bg-sky-500/20 text-sky-300' },
  stronger: {
    label: 'Stronger Than Asked',
    style: 'bg-red-500/20 text-red-300',
  },
};

function range(values: readonly number[]): string {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? `${low}` : `${low}–${high}`;
}

function skills({ units }: IQuickGameForce): string {
  return `Gunnery ${range(units.map((unit) => unit.gunnery))}, Piloting ${range(units.map((unit) => unit.piloting))}`;
}

function Fact({
  term,
  tone = 'text-text-theme-primary',
  detail,
  children,
}: {
  readonly term: string;
  readonly tone?: string;
  readonly detail?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <dt className="text-text-theme-muted text-xs">{term}</dt>
      <dd className={`text-sm font-normal ${tone}`}>
        {children}
        {detail && (
          <span className="text-text-theme-muted block text-xs font-normal">
            {detail}
          </span>
        )}
      </dd>
    </div>
  );
}

export function QuickGameForceBalance(): React.ReactElement | null {
  const viewer = useBattleViewer();
  const playerLook = pickerLook('player', viewer);
  const opponentLook = pickerLook('opponent', viewer);
  const headingId = useId();
  const game = useQuickGameSelector((state) => state.game);
  const isLoading = useQuickGameSelector((state) => state.isLoading);
  const drawAnotherOpponent = useQuickGameSelector(
    (state) => state.drawAnotherOpponent,
  );
  if (!game?.scenario || !game.opponentForce) return null;
  const { playerForce, opponentForce, scenarioConfig } = game;
  const { asked, askedFrom, actual, fit, reasons } = describeOpponentBalance(
    game.scenario,
    opponentForce,
    scenarioConfig.aiTier,
  );
  const share = (value: number, of: number): string =>
    of > 0 ? `${Math.round((value / of) * 100)}%` : '0%';

  return (
    <Card className="bg-surface-base/50 mb-6">
      <section aria-labelledby={headingId} className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3
            id={headingId}
            className="text-text-theme-secondary text-sm font-semibold"
          >
            Force Balance
          </h3>
          <span
            className={`rounded-tag px-2 py-0.5 text-xs font-semibold ${FIT[fit].style}`}
          >
            {FIT[fit].label}
          </span>
        </div>
        <div className="bg-surface-raised relative h-4 overflow-hidden rounded-full">
          <div className={`absolute inset-0 ${opponentLook.bar}`} />
          <div
            className={`absolute inset-y-0 left-0 ${playerLook.bar}`}
            style={{
              width: share(playerForce.totalBV, playerForce.totalBV + actual),
            }}
          />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3">
          <Fact term="Your Force" tone={playerLook.text}>
            {playerForce.totalBV.toLocaleString()} BV
          </Fact>
          <Fact term="Asked For" detail={askedFrom}>
            {asked.toLocaleString()} BV
          </Fact>
          <Fact
            term="Actual"
            tone={opponentLook.text}
            detail={`${share(actual, asked)} of asked, ${share(actual, playerForce.totalBV)} of your force`}
          >
            {actual.toLocaleString()} BV
          </Fact>
          <Fact term="Your Pilots" tone={playerLook.text}>
            {skills(playerForce)}
          </Fact>
          <Fact term="Enemy Pilots" tone={opponentLook.text}>
            {scenarioConfig.aiTier ?? 'Regular'} · {skills(opponentForce)}
          </Fact>
        </dl>
        {reasons.length > 0 && (
          <div className="mt-3">
            <h4 className="text-text-theme-secondary text-xs font-semibold">
              Why It Differs
            </h4>
            <ul className="text-text-theme-secondary mt-1 list-disc pl-4 text-sm">
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={drawAnotherOpponent}
            disabled={isLoading}
            data-testid="another-opponent-btn"
          >
            Another Opponent
          </Button>
          <p className="text-text-theme-muted text-xs">
            Keeps your force, the map and the scenario.
          </p>
        </div>
        <p role="status" className="sr-only">
          Opposition: {plural(opponentForce.units.length, 'unit')},{' '}
          {actual.toLocaleString()} BV
        </p>
      </section>
    </Card>
  );
}
