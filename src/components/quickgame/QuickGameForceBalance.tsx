/**
 * How the enemy's Battle Value compares with what was asked for and with the
 * player's, why it differs, and a redraw that keeps everything else. Each
 * force's own figures stand on its card (`ForceDisplay`).
 */
import { useEffect, useId, useRef } from 'react';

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
  detail,
  children,
}: {
  readonly term: string;
  readonly detail?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <dt className="text-text-theme-muted text-xs">{term}</dt>
      <dd className="text-text-theme-primary text-sm font-normal">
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

interface IQuickGameForceBalanceProps {
  /** Another opponent is being drawn. */
  readonly drawing: boolean;
  /** The text that says why no other opponent can be drawn now, by its id. */
  readonly lockedBy?: string;
  /** The last press here failed. */
  readonly failed: boolean;
  readonly onDraw: () => void;
  readonly onStop: () => void;
}

export function QuickGameForceBalance({
  drawing,
  lockedBy,
  failed,
  onDraw,
  onStop,
}: IQuickGameForceBalanceProps): React.ReactElement | null {
  const playerLook = pickerLook('player');
  const opponentLook = pickerLook('opponent');
  const headingId = useId();
  const hintId = useId();
  const drawButton = useRef<HTMLButtonElement>(null);
  const stopped = useRef(false);
  // Stop goes away with the wait; focus returns to the button it stood beside.
  useEffect(() => {
    if (!drawing && stopped.current) drawButton.current?.focus();
    stopped.current = false;
  }, [drawing]);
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
  // Good pilots can lift a roster that fell short above what was asked: what
  // made the force stronger comes first.
  const pilotsLiftIt =
    fit === 'stronger' && actual > game.scenario.opFor.totalBV;
  const ordered = pilotsLiftIt ? [...reasons].reverse() : reasons;

  return (
    <Card className="mb-4">
      <section aria-labelledby={headingId}>
        <div
          aria-busy={drawing || undefined}
          className={drawing ? 'opacity-70' : undefined}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3
              id={headingId}
              className="text-text-theme-primary font-semibold"
            >
              Force Balance
            </h3>
            <span
              className={`rounded-tag px-2 py-0.5 text-xs font-semibold ${FIT[fit].style}`}
            >
              {FIT[fit].label}
            </span>
          </div>
          <p className="text-text-theme-primary mb-3 text-sm">
            The enemy has {share(actual, playerForce.totalBV)} of your Battle
            Value (BV).
          </p>
          <div className="bg-surface-raised relative h-4 overflow-hidden rounded-full">
            <div className={`absolute inset-0 ${opponentLook.bar}`} />
            <div
              className={`absolute inset-y-0 left-0 ${playerLook.bar}`}
              style={{
                width: share(playerForce.totalBV, playerForce.totalBV + actual),
              }}
            />
          </div>
          {/* Asked for as much as the player has, both would say it again. */}
          {asked !== playerForce.totalBV && (
            <dl className="mt-3 grid grid-cols-2 gap-3">
              <Fact term="Asked For" detail={askedFrom}>
                {asked.toLocaleString()} BV
              </Fact>
              <Fact term="Enemy Strength">{share(actual, asked)} of asked</Fact>
            </dl>
          )}
          {ordered.length > 0 && (
            <div className="mt-3">
              <h4 className="text-text-theme-secondary text-xs font-semibold">
                Why It Differs
              </h4>
              <ul className="text-text-theme-secondary mt-1 list-disc pl-4 text-sm">
                {ordered.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {failed && (
          <QuickGameError
            className="mt-3"
            title="No new opponent drawn. You can still fight this one."
          />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            ref={drawButton}
            variant="secondary"
            onClick={onDraw}
            isLoading={drawing}
            disabled={lockedBy !== undefined}
            aria-describedby={lockedBy ?? hintId}
            data-testid="another-opponent-btn"
          >
            Another Opponent
          </Button>
          {drawing ? (
            <Button
              variant="ghost"
              onClick={() => {
                stopped.current = true;
                onStop();
              }}
            >
              Stop Drawing
            </Button>
          ) : (
            <p id={hintId} className="text-text-theme-muted text-xs">
              Keeps your force, the map and the scenario.
            </p>
          )}
        </div>
        <p role="status" className="sr-only">
          Opposition: {plural(opponentForce.units.length, 'unit')},{' '}
          {actual.toLocaleString()} BV
        </p>
      </section>
    </Card>
  );
}
