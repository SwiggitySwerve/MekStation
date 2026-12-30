import { BattleAction } from '../gameplay/compactBattle/BattleWindow';
import { useCopyText } from './useCopyText';

/** Plain HTTP guests can still copy the selected text by hand. */
export function BattleCopy({
  value,
  label,
  children,
}: React.PropsWithChildren<{ value: string; label: string }>) {
  const { text, state, copy } = useCopyText(value);
  return (
    <>
      <span ref={text} className="min-w-0 flex-1">
        {children}
      </span>
      <BattleAction
        icon={state === 'copied' ? 'check' : 'copy'}
        label={state === 'copied' ? 'Copied' : label}
        onClick={() => void copy()}
      />
      {state === 'selected' && (
        <span role="status" className="basis-full">
          Selected. Copy by hand.
        </span>
      )}
    </>
  );
}
