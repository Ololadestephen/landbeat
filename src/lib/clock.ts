export type MonotonicClock = {
  now: () => number;
};

export const browserClock: MonotonicClock = {
  now: () => performance.now(),
};
