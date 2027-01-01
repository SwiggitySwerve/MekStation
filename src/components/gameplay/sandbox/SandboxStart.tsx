/**
 * A sandbox battle that has just opened, by Fight, Reset or New Map, puts the
 * focus on the menu button and says so once. It draws nothing in other battles.
 */
import React, { useEffect, useState } from 'react';

import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export function SandboxStart({
  sessionId,
  menu,
}: {
  readonly sessionId: string;
  readonly menu: React.RefObject<HTMLButtonElement | null>;
}): React.ReactElement | null {
  const sandbox = sessionId === SANDBOX_BATTLE_ID;
  // Empty at first: a live region only says what is written into it later.
  const [words, setWords] = useState('');
  useEffect(() => {
    if (!sandbox) return;
    menu.current?.focus({ preventScroll: true });
    setWords('New battle.');
  }, [sandbox, menu]);
  if (!sandbox) return null;
  return (
    <span role="status" className="sr-only">
      {words}
    </span>
  );
}
