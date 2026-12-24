import Head from 'next/head';
import Link from 'next/link';

import { buttonClasses, PageLayout } from '@/components/ui';

export default function NotFoundPage(): React.ReactElement {
  return (
    <>
      <Head>
        <title>Page Not Found | MekStation</title>
      </Head>

      <PageLayout
        title="Page Not Found"
        subtitle="This route does not exist or has moved."
      >
        <div
          className="flex flex-wrap gap-2"
          data-testid="global-not-found-recovery"
        >
          <Link
            prefetch={false}
            href="/replay-library"
            className={buttonClasses()}
          >
            Open Replay Library
          </Link>
          <Link prefetch={false} href="/gameplay" className={buttonClasses()}>
            Open Gameplay
          </Link>
          <Link prefetch={false} href="/" className={buttonClasses('primary')}>
            Go to Dashboard
          </Link>
        </div>
      </PageLayout>
    </>
  );
}
