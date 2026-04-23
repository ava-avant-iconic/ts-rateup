// ─── Types ───────────────────────────────────────────────────────────────────

/** A single timestamped data point */
export interface DataPoint {
  readonly timestamp: number;
  readonly value: number;
}

/** Configuration for MovingAverage */
export interface MovingAverageOptions {
  /** Window size (number of data points). Default: 5 */
  readonly windowSize?: number;
}

/** Configuration for RollingRate */
export interface RollingRateOptions {
  /** Window duration in milliseconds. Default: 60000 (1 min) */
  readonly windowMs?: number;
}

/** Configuration for SlopeDetector */
export interface SlopeDetectorOptions {
  /** Minimum number of points to compute slope. Default: 2 */
  readonly minPoints?: number;
  /** Slope threshold to trigger direction change. Default: 0 */
  readonly threshold?: number;
}

/** Slope direction enum */
export enum SlopeDirection {
  Flat = 'flat',
  Rising = 'rising',
  Falling = 'falling',
}

/** Result of a slope computation */
export interface SlopeResult {
  readonly slope: number;
  readonly direction: SlopeDirection;
}

/** Configuration for RateNormalizer */
export interface RateNormalizerOptions {
  /** Target interval in milliseconds for rate normalization. Default: 1000 (per second) */
  readonly intervalMs?: number;
}

/** Summary statistics for a series */
export interface SeriesSummary {
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  readonly median: number;
  readonly variance: number;
  readonly stddev: number;
  readonly count: number;
}

// ─── MovingAverage ──────────────────────────────────────────────────────────

/**
 * Computes simple and weighted moving averages over a fixed-size sliding window.
 */
export class MovingAverage {
  private readonly windowSize: number;
  private readonly buffer: number[] = [];

  constructor(options: MovingAverageOptions = {}) {
    this.windowSize = options.windowSize ?? 5;
    if (this.windowSize < 1) {
      throw new RangeError('windowSize must be >= 1');
    }
  }

  /** Push a new value and return the updated simple moving average */
  push(value: number): number {
    this.buffer.push(value);
    if (this.buffer.length > this.windowSize) {
      this.buffer.shift();
    }
    return this.sma();
  }

  /** Current simple moving average */
  sma(): number {
    if (this.buffer.length === 0) {
      return 0;
    }
    const sum = this.buffer.reduce((a, b) => a + b, 0);
    return sum / this.buffer.length;
  }

  /** Weighted moving average (linear weights: oldest=1 … newest=N) */
  wma(): number {
    if (this.buffer.length === 0) {
      return 0;
    }
    const n = this.buffer.length;
    let weightedSum = 0;
    let weightTotal = 0;
    for (let i = 0; i < n; i++) {
      const weight = i + 1;
      weightedSum += this.buffer[i] * weight;
      weightTotal += weight;
    }
    return weightedSum / weightTotal;
  }

  /** Reset the buffer */
  reset(): void {
    this.buffer.length = 0;
  }

  /** Number of values currently in the window */
  get size(): number {
    return this.buffer.length;
  }
}

// ─── RollingRate ────────────────────────────────────────────────────────────

/**
 * Computes rolling rate (events per second) over a time window.
 */
export class RollingRate {
  private readonly windowMs: number;
  private readonly points: DataPoint[] = [];

  constructor(options: RollingRateOptions = {}) {
    this.windowMs = options.windowMs ?? 60_000;
    if (this.windowMs < 1) {
      throw new RangeError('windowMs must be >= 1');
    }
  }

  /** Record a new data point */
  record(value: number, timestamp: number = Date.now()): void {
    this.points.push({ timestamp, value });
    this.evict(timestamp);
  }

  /** Current rate (units per second) */
  rate(): number {
    if (this.points.length < 2) {
      return 0;
    }
    const totalValue = this.points.reduce((sum, p) => sum + p.value, 0);
    const durationMs = this.points[this.points.length - 1].timestamp - this.points[0].timestamp;
    if (durationMs <= 0) {
      return 0;
    }
    return (totalValue / durationMs) * 1000;
  }

  /** Number of active points in the window */
  get count(): number {
    return this.points.length;
  }

  /** Reset all points */
  reset(): void {
    this.points.length = 0;
  }

  private evict(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.points.length > 0 && this.points[0].timestamp < cutoff) {
      this.points.shift();
    }
  }
}

// ─── SlopeDetector ──────────────────────────────────────────────────────────

/**
 * Detects slope direction and magnitude from a stream of timestamped values.
 * Uses least-squares linear regression.
 */
export class SlopeDetector {
  private readonly minPoints: number;
  private readonly threshold: number;
  private readonly points: DataPoint[] = [];

  constructor(options: SlopeDetectorOptions = {}) {
    this.minPoints = options.minPoints ?? 2;
    this.threshold = options.threshold ?? 0;
    if (this.minPoints < 2) {
      throw new RangeError('minPoints must be >= 2');
    }
  }

  /** Add a data point */
  add(value: number, timestamp: number = Date.now()): void {
    this.points.push({ timestamp, value });
  }

  /** Compute the current slope via linear regression */
  compute(): SlopeResult {
    if (this.points.length < this.minPoints) {
      return { slope: 0, direction: SlopeDirection.Flat };
    }
    const n = this.points.length;
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumX2 = 0;

    for (const p of this.points) {
      sumX += p.timestamp;
      sumY += p.value;
      sumXY += p.timestamp * p.value;
      sumX2 += p.timestamp * p.timestamp;
    }

    const denominator = n * sumX2 - sumX * sumX;
    if (denominator === 0) {
      return { slope: 0, direction: SlopeDirection.Flat };
    }

    const slope = (n * sumXY - sumX * sumY) / denominator;

    let direction: SlopeDirection;
    if (Math.abs(slope) <= this.threshold) {
      direction = SlopeDirection.Flat;
    } else if (slope > 0) {
      direction = SlopeDirection.Rising;
    } else {
      direction = SlopeDirection.Falling;
    }

    return { slope, direction };
  }

  /** Number of collected points */
  get size(): number {
    return this.points.length;
  }

  /** Reset collected points */
  reset(): void {
    this.points.length = 0;
  }
}

// ─── RateNormalizer ─────────────────────────────────────────────────────────

/**
 * Normalizes a series of timestamped values to a target rate per interval.
 * Useful for converting irregular data into per-second or per-minute rates.
 */
export class RateNormalizer {
  private readonly intervalMs: number;
  private lastPoint: DataPoint | null = null;

  constructor(options: RateNormalizerOptions = {}) {
    this.intervalMs = options.intervalMs ?? 1000;
    if (this.intervalMs < 1) {
      throw new RangeError('intervalMs must be >= 1');
    }
  }

  /**
   * Feed a new data point. Returns the normalized rate per target interval,
   * or null if this is the first point (no delta yet).
   */
  feed(value: number, timestamp: number = Date.now()): number | null {
    const point: DataPoint = { timestamp, value };
    if (this.lastPoint === null) {
      this.lastPoint = point;
      return null;
    }

    const deltaMs = point.timestamp - this.lastPoint.timestamp;
    if (deltaMs <= 0) {
      this.lastPoint = point;
      return 0;
    }

    const deltaValue = point.value - this.lastPoint.value;
    const rate = (deltaValue / deltaMs) * this.intervalMs;

    this.lastPoint = point;
    return rate;
  }

  /** Reset internal state */
  reset(): void {
    this.lastPoint = null;
  }
}

// ─── Utility Functions ──────────────────────────────────────────────────────

/**
 * Compute summary statistics for an array of numbers.
 */
export function summarize(values: number[]): SeriesSummary {
  if (values.length === 0) {
    throw new Error('Cannot summarize an empty array');
  }

  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / n;

  const variance =
    sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const stddev = Math.sqrt(variance);

  const median =
    n % 2 === 0
      ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2
      : sorted[Math.floor(n / 2)];

  return {
    min: sorted[0],
    max: sorted[n - 1],
    mean,
    median,
    variance,
    stddev,
    count: n,
  };
}

/**
 * Compute the exponential moving average (EMA) for a series of values.
 * @param values - Array of numeric values
 * @param alpha - Smoothing factor (0 < alpha <= 1). Default: 0.3
 */
export function ema(values: number[], alpha: number = 0.3): number[] {
  if (values.length === 0) return [];
  if (alpha <= 0 || alpha > 1) {
    throw new RangeError('alpha must be in (0, 1]');
  }

  const result: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    result.push(alpha * values[i] + (1 - alpha) * result[i - 1]);
  }
  return result;
}

/**
 * Compute rate of change between consecutive data points.
 * Returns an array of rates (length = values.length - 1).
 */
export function rateOfChange(values: number[]): number[] {
  if (values.length < 2) return [];

  const rates: number[] = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] === 0) {
      rates.push(NaN);
    } else {
      rates.push((values[i] - values[i - 1]) / Math.abs(values[i - 1]));
    }
  }
  return rates;
}
