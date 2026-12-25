interface RunUiOperationOptions<T> {
  action: () => T | Promise<T>;
  fallbackError: string;
  setBusy: (isBusy: boolean) => void;
  setError: (message: string | null) => void;
  startBusy?: boolean;
}

async function runUiOperation<T>({
  action,
  fallbackError,
  setBusy,
  setError,
  startBusy = true,
}: RunUiOperationOptions<T>): Promise<T | undefined> {
  if (startBusy) {
    setBusy(true);
  }
  setError(null);

  try {
    return await action();
  } catch (error) {
    setError(error instanceof Error ? error.message : fallbackError);
    return undefined;
  } finally {
    setBusy(false);
  }
}

export function runBusyErrorOperation<T>(
  setBusy: (isBusy: boolean) => void,
  setError: (message: string | null) => void,
  fallbackError: string,
  action: () => T | Promise<T>,
): Promise<T | undefined> {
  return runUiOperation({ action, fallbackError, setBusy, setError });
}

export function runFinishLoadingOperation<T>(
  setBusy: (isBusy: boolean) => void,
  setError: (message: string | null) => void,
  fallbackError: string,
  action: () => T | Promise<T>,
): Promise<T | undefined> {
  return runUiOperation({
    action,
    fallbackError,
    setBusy,
    setError,
    startBusy: false,
  });
}
