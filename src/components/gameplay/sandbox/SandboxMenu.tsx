/**
 * What only the sandbox battle offers in its menu: back to the setup, another
 * map and a fresh start. Each asks first, since each ends the battle so far.
 */
import { useRouter } from 'next/router';
import React, { useEffect, useRef, useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  readSandboxSetup,
  SANDBOX_ROUTE,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattleFullscreen } from '../compactBattle/useBattleFullscreen';

import { BATTLE_MENU_ITEM } from '../compactBattle/GmToolsLink';
import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';

const LOST = 'Everything since the start is lost.';

/** The setup as it stands on another map of its terrain, with other dice. */
function onNewMap(): void {
  const setup = readSandboxSetup();
  if (setup?.map.kind !== 'preset') return;
  saveSandboxSetup({
    ...setup,
    map: { ...setup.map, mapNumber: newMapNumber() },
    seed: newMapNumber(),
  });
}

/** One action of the menu; its question takes the button's place. */
function MenuAction({
  open,
  icon,
  label,
  question,
  detail,
  testId,
  filled,
  outlined,
  onConfirm,
}: {
  readonly open: boolean;
  readonly icon: AppIconName;
  readonly label: string;
  readonly question: string;
  readonly detail: string;
  readonly testId: string;
  /** Confirmed with a filled red button. */
  readonly filled?: boolean;
  /** Drawn with a red outline in the menu. */
  readonly outlined?: boolean;
  readonly onConfirm: () => void;
}): React.ReactElement {
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!open) setAsking(false);
  }, [open]);
  useEffect(() => {
    if (asking || !cancelled.current) return;
    cancelled.current = false;
    trigger.current?.focus();
  }, [asking]);

  if (asking)
    return (
      <InlineOrderConfirmation
        title={question}
        confirmLabel={label}
        dangerConfirm={filled}
        testId={testId}
        onDismiss={() => setAsking(false)}
        onCancel={() => {
          cancelled.current = true;
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        <p className="text-tactical-text-secondary text-xs">{detail}</p>
      </InlineOrderConfirmation>
    );
  return (
    <button
      ref={trigger}
      type="button"
      className={BATTLE_MENU_ITEM}
      data-danger={outlined || undefined}
      title={label}
      aria-label={label}
      onClick={() => setAsking(true)}
    >
      <AppIcon name={icon} className="inline-block size-4" />
    </button>
  );
}

/** Draws nothing outside the sandbox battle. */
export function SandboxMenu({
  open,
  fullscreen,
}: {
  readonly open: boolean;
  readonly fullscreen: IBattleFullscreen;
}): React.ReactElement | null {
  const router = useRouter();
  const id = useGameplaySelector((state) => state.session?.id);
  const loadSession = useGameplaySelector((state) => state.loadSession);
  if (id !== SANDBOX_BATTLE_ID) return null;

  const map = readSandboxSetup()?.map;
  // Open ground and a loaded board have one map only.
  const otherMaps =
    map?.kind === 'preset' && map.terrain !== TerrainPreset.Clear;
  const restart = () => void loadSession(SANDBOX_BATTLE_ID);
  return (
    <>
      <MenuAction
        open={open}
        icon="edit"
        label="Change Setup"
        question="Change the setup?"
        detail={`${LOST} You will return to the sandbox.`}
        testId="sandbox-change-setup"
        onConfirm={() =>
          void fullscreen.exit().then(() => router.push(SANDBOX_ROUTE))
        }
      />
      {otherMaps && (
        <MenuAction
          open={open}
          icon="shuffle"
          label="New Map"
          question="Fight on a new map?"
          detail={LOST}
          testId="sandbox-new-map"
          filled
          onConfirm={() => {
            onNewMap();
            restart();
          }}
        />
      )}
      <MenuAction
        open={open}
        icon="restart"
        label="Reset Battle"
        question="Reset this battle?"
        detail={LOST}
        testId="sandbox-reset"
        filled
        outlined
        onConfirm={restart}
      />
    </>
  );
}
