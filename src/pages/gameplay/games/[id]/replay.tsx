/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { useRouter } from 'next/router';

import { ReplayLoading } from '@/components/audit/replay/GameReplayPage.states';
import { useBattleViewport } from '@/components/common/BattleViewport';
import { GameReplayScreen } from '@/pages-modules/gameplay/games/GameReplayScreen';

export default function GameReplayPage(): React.ReactElement {
  useBattleViewport();
  const { id } = useRouter().query;
  if (typeof id !== 'string' || !id) return <ReplayLoading />;
  return <GameReplayScreen key={id} gameId={id} />;
}
