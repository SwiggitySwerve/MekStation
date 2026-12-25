import { Button, LoadingState, Notice } from '@/components/ui';

interface QuickGameScreenLoadingProps {
  message: string;
  /** Fill the window instead of standing below the Quick Game header. */
  fullPage?: boolean;
  /** Set by `next/dynamic` once the screen's code failed to arrive. */
  error?: Error | null;
  retry?: () => void;
}

/** Stands in for a Quick Game screen whose code is being fetched, or was not. */
export function QuickGameScreenLoading({
  message,
  fullPage = false,
  error,
  retry,
}: QuickGameScreenLoadingProps): React.ReactElement {
  if (!error) return <LoadingState fullPage={fullPage} message={message} />;
  return (
    <div
      className={`flex items-center justify-center p-4 ${fullPage ? 'bg-surface-deep min-h-screen' : ''}`}
    >
      <Notice
        className="max-w-md"
        action={<Button onClick={retry}>Try Again</Button>}
      >
        This screen could not be loaded. Check the connection to MekStation and
        try again.
      </Notice>
    </div>
  );
}
