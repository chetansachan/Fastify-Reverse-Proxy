export type Clock = () => number;

export const systemClock: Clock = () => Date.now();

export function createManualClock(start = 0): { now: Clock; advance: (ms: number) => void; set: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}
