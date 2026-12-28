import dynamic from 'next/dynamic';
import React from 'react';

import { CustomizerLoadingSkeleton } from '@/components/customizer/CustomizerLoadingSkeleton';

// Not server-rendered: Zustand's persist middleware would mismatch on hydration.
const CustomizerWithRouter = dynamic(
  () => import('@/components/customizer/CustomizerWithRouter'),
  {
    ssr: false,
    loading: () => (
      <CustomizerLoadingSkeleton
        label="Loading customizer"
        className="min-h-screen"
      />
    ),
  },
);

export default function CustomizerDynamicPage(): React.ReactElement {
  return <CustomizerWithRouter />;
}
