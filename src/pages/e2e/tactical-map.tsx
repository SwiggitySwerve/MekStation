import dynamic from 'next/dynamic';

const isTestEnv =
  process.env.NODE_ENV === 'development' ||
  process.env.NODE_ENV === 'test' ||
  process.env.NEXT_PUBLIC_E2E_MODE === 'true';

function NotAvailable(): React.JSX.Element {
  return <main style={{ padding: 40 }}>Not Available</main>;
}

const Harness = dynamic(
  () => import('@/pages-modules/test-pages/TacticalMapE2EHarness'),
  {
    ssr: false,
    loading: () => (
      <main
        className="bg-surface-deep text-text-theme-primary min-h-screen p-4"
        data-testid="tactical-map-e2e-loading"
      >
        Loading tactical map harness...
      </main>
    ),
  },
);

export default function TacticalMapE2EPage(): React.JSX.Element {
  return isTestEnv ? <Harness /> : <NotAvailable />;
}
