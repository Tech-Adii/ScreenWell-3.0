import { describe, expect, it } from 'vitest';
import {
  idleRestCreditSeconds,
  idleThresholdSeconds,
  isAway,
  minIdleRestCreditSeconds,
} from '../../engine/idle';

describe('idle awareness', () => {
  it('requires both OS idle time and in-app inactivity past the threshold', () => {
    const away = {
      enabled: true,
      systemIdleSeconds: idleThresholdSeconds,
      inactiveMs: idleThresholdSeconds * 1000,
    };
    expect(isAway(away)).toBe(true);
    expect(isAway({ ...away, enabled: false })).toBe(false);
    expect(isAway({ ...away, systemIdleSeconds: idleThresholdSeconds - 1 })).toBe(false);
    expect(isAway({ ...away, inactiveMs: 1000 })).toBe(false);
  });
  it('credits only idle time that overlaps the rest step', () => {
    expect(idleRestCreditSeconds(25, 30)).toBe(25);
    expect(idleRestCreditSeconds(60, 30)).toBe(30);
    expect(idleRestCreditSeconds(3, 30)).toBe(3);
    expect(minIdleRestCreditSeconds).toBeLessThanOrEqual(30);
  });
});
