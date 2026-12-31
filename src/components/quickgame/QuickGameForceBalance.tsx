/**
 * How the enemy's Battle Value compares with what was asked for and with the
 * player's, why it differs, and a redraw that keeps everything else. Each
 * force's own figures stand on its card (`ForceDisplay`).
 */
import { useId } from 'react';

import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { Button, Card } from '@/components/ui';
import {
  describeOpponentBalance,
  type OpponentFit,
} from '@/lib/quick-game/quickGameOpponent';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { plural } from '@/utils/formatting/plural';

import { QuickGameError } from './QuickGameError';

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

interface QuickGameForceBalanceProps {
  /** Why no other opponent can be drawn now. */
  readonly busy?: string;
  /** The last press here failed. */
  readonly failed: boolean;
  readonly onDraw: () => void;
}

export function QuickGameForceBalance({
  busy,
  failed,
  onDraw,
}: QuickGameForceBalanceProps): React.ReactElement | null {
  const playerLook = pickerLook('player');
  const opponentLook = pickerLook('opponent');
  const headingId = useId();
  const hintId = useId();
  const game = useQuickGameSelector((state) => state.game);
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
    <Card className="mb-4">
      <section aria-labelledby={headingId}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 id={headingId} className="text-text-theme-primary font-semibold">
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
        <dl className="mt-3 grid grid-cols-2 gap-3">
          <Fact term="Asked For" detail={askedFrom}>
            {asked.toLocaleString()} BV
          </Fact>
          <Fact
            term="Enemy Strength"
            tone={opponentLook.text}
            detail={`${share(actual, playerForce.totalBV)} of your force`}
          >
            {share(actual, asked)} of asked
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
        {failed && <QuickGameError className="mt-3" />}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            variant="secondary"
            onClick={onDraw}
            disabled={busy !== undefined}
            aria-describedby={hintId}
            data-testid="another-opponent-btn"
          >
            Another Opponent
          </Button>
          <p id={hintId} className="text-text-theme-muted text-xs">
            {busy ?? 'Keeps your force, the map and the scenario.'}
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
