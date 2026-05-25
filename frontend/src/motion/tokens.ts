export const motion = {
  instant: 0.06,
  fast: 0.10,
  normal: 0.15,
  slow: 0.20,
  slower: 0.30,
  step6: 0.40,
  step7: 2.00,
  ease: {
    standard: 'power2.out',
    emphasized: 'expo.out',
    exit: 'power2.in',
    bounce: 'back.out(1.4)',
  },
  packetPerStage: 0.06,
  packetMax: 1.2,
} as const;

