import {
  MovingAverage,
  RollingRate,
  SlopeDetector,
  SlopeDirection,
  RateNormalizer,
  summarize,
  ema,
  rateOfChange,
} from '../src/index';

// ─── MovingAverage ──────────────────────────────────────────────────────

describe('MovingAverage', () => {
  it('computes SMA correctly', () => {
    const ma = new MovingAverage({ windowSize: 3 });
    expect(ma.push(2)).toBe(2);
    expect(ma.push(4)).toBe(3);
    expect(ma.push(6)).toBe(4);
    // window slides: [4, 6, 8]
    expect(ma.push(8)).toBe(6);
  });

  it('computes WMA correctly', () => {
    const ma = new MovingAverage({ windowSize: 3 });
    ma.push(1);
    ma.push(2);
    ma.push(3);
    // weights: 1*1 + 2*2 + 3*3 = 1 + 4 + 9 = 14 / (1+2+3) = 14/6 ≈ 2.333
    expect(ma.wma()).toBeCloseTo(14 / 6, 10);
  });

  it('returns 0 for empty buffer', () => {
    const ma = new MovingAverage();
    expect(ma.sma()).toBe(0);
    expect(ma.wma()).toBe(0);
  });

  it('resets the buffer', () => {
    const ma = new MovingAverage();
    ma.push(1);
    ma.push(2);
    ma.reset();
    expect(ma.size).toBe(0);
    expect(ma.sma()).toBe(0);
  });

  it('throws on windowSize < 1', () => {
    expect(() => new MovingAverage({ windowSize: 0 })).toThrow(RangeError);
  });
});

// ─── RollingRate ────────────────────────────────────────────────────────

describe('RollingRate', () => {
  it('computes rate over a time window', () => {
    const rr = new RollingRate({ windowMs: 1000 });
    const base = 1000;
    rr.record(10, base);
    rr.record(20, base + 500);
    // total value = 30, duration = 500ms → rate = 30/500 * 1000 = 60/s
    expect(rr.rate()).toBeCloseTo(60, 5);
  });

  it('returns 0 with fewer than 2 points', () => {
    const rr = new RollingRate();
    rr.record(5);
    expect(rr.rate()).toBe(0);
  });

  it('evicts old points outside the window', () => {
    const rr = new RollingRate({ windowMs: 100 });
    const base = 1000;
    rr.record(10, base);
    rr.record(10, base + 50);
    // new point at base+200 evicts points before base+100
    rr.record(10, base + 200);
    expect(rr.count).toBe(1);
    expect(rr.rate()).toBe(0);
  });

  it('resets correctly', () => {
    const rr = new RollingRate();
    rr.record(1);
    rr.record(2);
    rr.reset();
    expect(rr.count).toBe(0);
  });

  it('throws on windowMs < 1', () => {
    expect(() => new RollingRate({ windowMs: 0 })).toThrow(RangeError);
  });
});

// ─── SlopeDetector ──────────────────────────────────────────────────────

describe('SlopeDetector', () => {
  it('detects rising slope', () => {
    const sd = new SlopeDetector();
    const base = 1000;
    sd.add(10, base);
    sd.add(20, base + 1000);
    const result = sd.compute();
    expect(result.slope).toBeCloseTo(0.01, 5);
    expect(result.direction).toBe(SlopeDirection.Rising);
  });

  it('detects falling slope', () => {
    const sd = new SlopeDetector();
    const base = 1000;
    sd.add(20, base);
    sd.add(10, base + 1000);
    const result = sd.compute();
    expect(result.slope).toBeCloseTo(-0.01, 5);
    expect(result.direction).toBe(SlopeDirection.Falling);
  });

  it('detects flat with threshold', () => {
    const sd = new SlopeDetector({ threshold: 0.1 });
    const base = 1000;
    sd.add(10, base);
    sd.add(10.05, base + 1000);
    const result = sd.compute();
    expect(result.direction).toBe(SlopeDirection.Flat);
  });

  it('returns flat with insufficient points', () => {
    const sd = new SlopeDetector({ minPoints: 3 });
    sd.add(1);
    sd.add(2);
    const result = sd.compute();
    expect(result.direction).toBe(SlopeDirection.Flat);
    expect(result.slope).toBe(0);
  });

  it('resets correctly', () => {
    const sd = new SlopeDetector();
    sd.add(1);
    sd.add(2);
    sd.reset();
    expect(sd.size).toBe(0);
  });

  it('throws on minPoints < 2', () => {
    expect(() => new SlopeDetector({ minPoints: 1 })).toThrow(RangeError);
  });
});

// ─── RateNormalizer ─────────────────────────────────────────────────────

describe('RateNormalizer', () => {
  it('returns null on first point', () => {
    const rn = new RateNormalizer();
    expect(rn.feed(100)).toBeNull();
  });

  it('normalizes to per-second rate', () => {
    const rn = new RateNormalizer({ intervalMs: 1000 });
    rn.feed(100, 1000);
    // 200 units over 2000ms = 100/ms * 1000ms = 100/s
    expect(rn.feed(300, 3000)).toBeCloseTo(100, 5);
  });

  it('normalizes to per-minute rate', () => {
    const rn = new RateNormalizer({ intervalMs: 60_000 });
    rn.feed(0, 0);
    // 600 units over 60_000ms → 1/ms * 60_000 = 600/min
    expect(rn.feed(600, 60_000)).toBeCloseTo(600, 5);
  });

  it('returns 0 for zero duration delta', () => {
    const rn = new RateNormalizer();
    rn.feed(100, 1000);
    expect(rn.feed(200, 1000)).toBe(0);
  });

  it('resets correctly', () => {
    const rn = new RateNormalizer();
    rn.feed(100);
    rn.reset();
    expect(rn.feed(200)).toBeNull();
  });

  it('throws on intervalMs < 1', () => {
    expect(() => new RateNormalizer({ intervalMs: 0 })).toThrow(RangeError);
  });
});

// ─── summarize ──────────────────────────────────────────────────────────

describe('summarize', () => {
  it('computes correct statistics', () => {
    const s = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(s.count).toBe(8);
    expect(s.min).toBe(2);
    expect(s.max).toBe(9);
    expect(s.mean).toBeCloseTo(5, 10);
    expect(s.median).toBeCloseTo(4.5, 10);
    expect(s.stddev).toBeCloseTo(2, 0);
  });

  it('computes median for odd-length array', () => {
    const s = summarize([1, 3, 5]);
    expect(s.median).toBe(3);
  });

  it('throws on empty array', () => {
    expect(() => summarize([])).toThrow('Cannot summarize an empty array');
  });
});

// ─── ema ────────────────────────────────────────────────────────────────

describe('ema', () => {
  it('computes exponential moving average', () => {
    const result = ema([1, 2, 3, 4, 5], 0.5);
    expect(result).toHaveLength(5);
    expect(result[0]).toBe(1);
    // result[1] = 0.5*2 + 0.5*1 = 1.5
    expect(result[1]).toBeCloseTo(1.5, 10);
    // result[2] = 0.5*3 + 0.5*1.5 = 2.25
    expect(result[2]).toBeCloseTo(2.25, 10);
  });

  it('returns empty for empty input', () => {
    expect(ema([])).toEqual([]);
  });

  it('throws on invalid alpha', () => {
    expect(() => ema([1], 0)).toThrow(RangeError);
    expect(() => ema([1], 1.5)).toThrow(RangeError);
  });
});

// ─── rateOfChange ───────────────────────────────────────────────────────

describe('rateOfChange', () => {
  it('computes rate of change', () => {
    const result = rateOfChange([100, 110, 121]);
    // (110-100)/100 = 0.1
    expect(result[0]).toBeCloseTo(0.1, 10);
    // (121-110)/110 = 0.1
    expect(result[1]).toBeCloseTo(0.1, 10);
  });

  it('returns NaN when previous value is 0', () => {
    const result = rateOfChange([0, 5]);
    expect(result[0]).toBeNaN();
  });

  it('returns empty for < 2 values', () => {
    expect(rateOfChange([5])).toEqual([]);
    expect(rateOfChange([])).toEqual([]);
  });
});
