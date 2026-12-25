import React from 'react';

/** Drawings of a campaign: people, units, money, results and records. */
export const campaignGlyphs = {
  mech: (
    <>
      <rect x="9" y="2" width="6" height="4" rx="1" />
      <rect x="6" y="7" width="12" height="8" rx="1" />
      <path d="M6 8H3v8h3M18 8h3v8h-3M8 15v7H5M16 15v7h3M9 10h6" />
    </>
  ),
  pilot: (
    <>
      <circle cx="12" cy="6" r="4" />
      <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
    </>
  ),
  force: (
    <>
      <circle cx="12" cy="6" r="3" />
      <circle cx="4" cy="9" r="2" />
      <circle cx="20" cy="9" r="2" />
      <path d="M7 22v-5a5 5 0 0 1 10 0v5M2 20v-4a3 3 0 0 1 3-3M22 20v-4a3 3 0 0 0-3-3" />
    </>
  ),
  customizer: (
    <path d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
  ),
  gameplay: (
    <path d="M7 6h10c3 0 4 3 5 10a3 3 0 0 1-5.5 1.5L15 15H9l-1.5 2.5A3 3 0 0 1 2 16C3 9 4 6 7 6ZM8 8.5v4M6 10.5h4M16 10.5h.01" />
  ),
  campaign: (
    <path d="M3 3v1.5M3 21v-6m0 0l2.77-.693a9 9 0 016.208.682l.108.054a9 9 0 006.086.71l3.114-.732a48.524 48.524 0 01-.005-10.499l-3.11.732a9 9 0 01-6.085-.711l-.108-.054a9 9 0 00-6.208-.682L3 4.5M3 15V4.5" />
  ),
  mission: (
    <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
  ),
  players: (
    <>
      <circle cx="8.5" cy="7" r="4" />
      <path d="M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M22 21v-2a5 5 0 0 0-4-4.9M16 3.2a4 4 0 0 1 0 7.6" />
    </>
  ),
  'add-person': (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M19 6v6M16 9h6" />
    </>
  ),
  money: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M15.5 8.5C15 7.4 13.7 7 12 7c-2 0-3.5.9-3.5 2.5S10 12 12 12s3.5.9 3.5 2.5S14 17 12 17c-1.7 0-3-.4-3.5-1.5M12 5v14" />
    </>
  ),
  star: (
    <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2l-5-4.9 6.9-1L12 2Z" />
  ),
  award: (
    <>
      <circle cx="12" cy="8" r="6" />
      <path d="m8.5 13-1.5 9 5-3 5 3-1.5-9" />
    </>
  ),
  trophy: (
    <path d="M7 3h10v7a5 5 0 0 1-10 0V3ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 15v6M7 21h10" />
  ),
  draw: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M7.5 9.5h9M7.5 14.5h9" />
    </>
  ),
  salary: (
    <>
      <circle cx="9" cy="6" r="4" />
      <path d="M2 21v-3a5 5 0 0 1 5-5h3" />
      <circle cx="17" cy="17" r="5" />
      <path d="M17 15v4" />
    </>
  ),
  repair: (
    <path d="M21 6a6 6 0 0 1-8 7l-7 8-3-3 8-7a6 6 0 0 1 7-8l-4 4 3 3 4-4Z" />
  ),
  medical: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z" />,
  missing: (
    <>
      <circle cx="12" cy="6" r="4" strokeDasharray="3 3" />
      <path d="M4 22v-3a8 8 0 0 1 16 0v3" strokeDasharray="3 3" />
    </>
  ),
  salvage: <path d="M12 2v5M8 7h8v4H8V7ZM12 11v3a4 4 0 1 1-4 4" />,
  contract: (
    <>
      <path d="M19 11V2H4v20h7M8 7h7M8 11h4" />
      <circle cx="17" cy="16" r="3" />
      <path d="m15.5 18.5-1 3.5 2.5-1.5 2.5 1.5-1-3.5" />
    </>
  ),
  purchase: (
    <>
      <path d="M2 3h3l3 12h11l3-9H6" />
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="18" cy="20" r="1.5" />
    </>
  ),
  'money-in': (
    <>
      <circle cx="8" cy="15" r="6" />
      <path d="M8 13v4M18 2v8M14 6h8" />
    </>
  ),
  'money-out': (
    <>
      <circle cx="8" cy="15" r="6" />
      <path d="M8 13v4M14 6h8" />
    </>
  ),
  travel: (
    <>
      <path d="M12 2c4 3 5 7 5 11l-2 4H9l-2-4c0-4 1-8 5-11Z" />
      <path d="M7 12l-4 5v3l6-3M17 12l4 5v3l-6-3M12 20v2" />
      <circle cx="12" cy="9" r="1.5" />
    </>
  ),
  defeat: (
    <>
      <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />
      <path d="m13 3-3 6 4 3-3 9" />
    </>
  ),
  'c-bills': <path d="M18 7a7.5 7.5 0 1 0 0 10M10 2v20M14 2v20" />,
  balance: (
    <>
      <path d="M18 7V3H5a2.5 2.5 0 0 0 0 5h16v13H5a2.5 2.5 0 0 1-2.5-2.5v-13" />
      <circle cx="16.5" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  loan: <path d="M2 9 12 2l10 7H2ZM5 9v9M10 9v9M14 9v9M19 9v9M2 21h20" />,
  sold: (
    <>
      <path d="M12 2h10v10L12 22 2 12 12 2Z" />
      <circle cx="17" cy="7" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  deserted: (
    <>
      <circle cx="15" cy="3.5" r="2" fill="currentColor" />
      <path d="M5 10l4-3h5l-3 7 5 3v5M11 14l-3 4H3M14 8l2 3h4" />
    </>
  ),
  promoted: <path d="m4 9 8-6 8 6M4 15l8-6 8 6M4 21l8-6 8 6" />,
  employer: (
    <>
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M8 7V3h8v4M2 13h20M12 11v4" />
    </>
  ),
  overhead: <path d="M4 22V3h11v19M15 9h5v13M2 22h20M8 7h3M8 11h3M8 15h3" />,
  food: (
    <path d="M7 2v20M3 2v5a4 4 0 0 0 8 0V2M17 22V2c3 2 4 5 4 8 0 2-1 4-4 4" />
  ),
  tax: (
    <>
      <path d="M19 5 5 19" />
      <circle cx="7" cy="7" r="3.5" />
      <circle cx="17" cy="17" r="3.5" />
    </>
  ),
  tired: (
    <>
      <rect x="2" y="7" width="17" height="10" rx="2" />
      <path d="M22 10.5v3M6 10.5v3" />
    </>
  ),
  ordered: <path d="M8 4H4v18h16V4h-4M8 2h8v4H8V2ZM8 11h8M8 16h5" />,
  prisoner: <path d="M3 3h18v18H3V3ZM8 3v18M12 3v18M16 3v18" />,
  standing: (
    <path d="M7 10v11H3V10h4ZM7 11l4-9a3 3 0 0 1 3 3v4h5a2 2 0 0 1 2 2.3l-1.3 8a2 2 0 0 1-2 1.7H7" />
  ),
  morale: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M8 14.5a5 5 0 0 0 8 0M8.5 9v.01M15.5 9v.01" />
    </>
  ),
  auction: (
    <path d="m13 3 7 7-3.5 3.5-7-7L13 3ZM13 10l-9 9M12 21h9M8 5l3-3M18.5 15.5l3-3" />
  ),
  difficulty: <path d="M4 21v-5M9.5 21v-9M15 21V8M20.5 21V3" />,
  comeback: <path d="M2 5l7 9 4-4 8-7m-6 0h6v6M2 21h20" />,
} satisfies Record<string, React.ReactNode>;
