import type { IPinnedInput } from '../../sourceFiles';

/** MiniHulkMechs, BattleTech Blackjack Collection, thingiverse.com/thing:7053742,
 * CC BY-NC-SA 4.0. The three kit pieces for a print, in assembly order.
 * The opposite arm is mirrored after the cuts so that its bores match. */
const inputs = {
  'BJ-1 Torso v2': {
    original: 'BJ-1 Torso v2 (repaired).stl',
    sha256: 'b862754f975a039b10d4e626907d012cb5f1cd4e1684564b8f77e9b9bdf55232',
  },
  'BJ-1 Arm_Right': {
    original: 'BJ-1 Arm_Right (repaired).stl',
    sha256: '4538fac01fc50ced3ff5b2493cb4ffcdcc70cb7f04a845cabac646892c73e9b4',
  },
  'Legs - Static': {
    original: 'Legs - Static (repaired).stl',
    sha256: 'de2f2b556614fa9b5c1b96265cf72c7f6b14b4c0ba4bcbab77d5a8be2f981c0e',
  },
  'BJ-1DB Torso v2': {
    original: 'BJ-1DB Torso v2 (repaired).stl',
    sha256: '9fb97042c926a3eaa368fddfdc228147c4139b5150d2a0295df9643a836c64d5',
  },
  'BJ-1DB Arm_right': {
    original: 'BJ-1DB Arm_right (repaired).stl',
    sha256: '58a3f6047780200a99b6e6bc52f434228565444793cee53f98483c762eacc33e',
  },
  'BJ-1DC Torso v2': {
    original: 'BJ-1DC Torso v2 (repaired).stl',
    sha256: '8a31d8419a7afba1f6dd99d359a4279c39d627e032a9579bfdea5331093f927c',
  },
  'Legs - Static no JJ': {
    original: 'Legs - Static no JJ (repaired).stl',
    sha256: '26c7c569e74d19280788f83211f3fc206288a868f8808ab11789642697a40186',
  },
  'BJ-1X Arm_right': {
    original: 'BJ-1X Arm_right (repaired).stl',
    sha256: '62f6d62a2596b4bcc3066b5c48a62cb2c2ef75b3af037e98508ea1a3308b367f',
  },
  'BJ-2 Torso v2': {
    original: 'BJ-2 Torso v2 (repaired).stl',
    sha256: '28c8ea65642a3b18550d35ede36f42d22e361ae9f9b48f4e0546eadd2410e1eb',
  },
  'BJ-2 Arm_right': {
    original: 'BJ-2 Arm_right (repaired).stl',
    sha256: '6430fc948c6feb238173cd79422cfebfe7e70958e75e21ee98cc30452e52338e',
  },
  'BJ-2r Torso v2': {
    original: 'BJ-2r Torso v2 (repaired).stl',
    sha256: '90918f7c023b863df9ebfc702b1fa80b28cdd54435c248e52d8b1bd7b22b9f70',
  },
  'BJ-3 Arm_right': {
    original: 'BJ-3 Arm_right (repaired).stl',
    sha256: '9ea2e142c0e1724742293121a41bb95f24dfe824831b45793340bf70afada4fa',
  },
  'BJ-4 Arm_right': {
    original: 'BJ-4 Arm_right (repaired).stl',
    sha256: '02b90384bb1fea9a71a699bd5da89fe2c001d316f113cab6148af0673aaec427',
  },
  'BJ-5 Torso': {
    original: 'BJ-5 Torso (repaired).stl',
    sha256: 'a19732519cc3dbaa1e76da616109d7a2ebdb652ca10867ef3b0c0ddc03df81ff',
  },
  'BJ-5 Arm_right': {
    original: 'BJ-5 Arm_right (repaired).stl',
    sha256: '056ac01d11fa3c8aeaa893652f908fcd7640b1c07d8fa0d8573a666724a98084',
  },
} satisfies Record<string, IPinnedInput>;
export const BLACKJACK_KITS = {
  'bj-1': [
    inputs['BJ-1 Torso v2'],
    inputs['BJ-1 Arm_Right'],
    inputs['Legs - Static'],
  ],
  'bj-1db': [
    inputs['BJ-1DB Torso v2'],
    inputs['BJ-1DB Arm_right'],
    inputs['Legs - Static'],
  ],
  'bj-1dc': [
    inputs['BJ-1DC Torso v2'],
    inputs['BJ-1 Arm_Right'],
    inputs['Legs - Static no JJ'],
  ],
  'bj-1x': [
    inputs['BJ-1 Torso v2'],
    inputs['BJ-1X Arm_right'],
    inputs['Legs - Static no JJ'],
  ],
  'bj-2': [
    inputs['BJ-2 Torso v2'],
    inputs['BJ-2 Arm_right'],
    inputs['Legs - Static'],
  ],
  'bj-2r': [
    inputs['BJ-2r Torso v2'],
    inputs['BJ-2 Arm_right'],
    inputs['Legs - Static'],
  ],
  'bj-3': [
    inputs['BJ-1 Torso v2'],
    inputs['BJ-3 Arm_right'],
    inputs['Legs - Static'],
  ],
  'bj-4': [
    inputs['BJ-1DB Torso v2'],
    inputs['BJ-4 Arm_right'],
    inputs['Legs - Static'],
  ],
  'bj-5': [
    inputs['BJ-5 Torso'],
    inputs['BJ-5 Arm_right'],
    inputs['Legs - Static'],
  ],
} as const;
export type Kit = keyof typeof BLACKJACK_KITS;
