// Idle awareness: combine the operating system's idle time with the last
// interaction seen inside ScreenWell. Requiring both avoids pausing while the
// user is active anywhere on the computer, and an unattended machine is
// treated as away after three minutes without input.
export const idleThresholdSeconds = 180;
// Minimum continuous idle time inside a rest step that counts as an
// evidence-based away rest (mirrors the camera step-away credit).
export const minIdleRestCreditSeconds = 15;

export function isAway(input: {
  enabled: boolean;
  systemIdleSeconds: number;
  /** Monotonic milliseconds since the last interaction inside ScreenWell. */
  inactiveMs: number;
}): boolean {
  return (
    input.enabled &&
    input.systemIdleSeconds >= idleThresholdSeconds &&
    input.inactiveMs >= idleThresholdSeconds * 1000
  );
}

/** Seconds of a rest step the user provably spent idle (away from the keys). */
export function idleRestCreditSeconds(systemIdleSeconds: number, restElapsedSeconds: number): number {
  return Math.max(0, Math.min(systemIdleSeconds, restElapsedSeconds));
}
