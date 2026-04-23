# ts-rateup

Zero-dep TypeScript library for computing rate-of-change metrics: moving averages, rolling rates, slope detection, and per-interval normalization for monitoring & analytics.

## Features

- **MovingAverage** — Simple (SMA) and weighted (WMA) moving averages over sliding windows
- **RollingRate** — Rolling event rate (units/sec) over a time window
- **SlopeDetector** — Slope direction & magnitude via linear regression (rising/falling/flat)
- **RateNormalizer** — Convert irregular time-series data to per-second or per-minute rates
- **Utility functions** — `summarize()`, `ema()`, `rateOfChange()`

## Install

```bash
npm install ts-rateup
```

## Quick Start

```typescript
import { MovingAverage, SlopeDirection } from 'ts-rateup';

const ma = new MovingAverage({ windowSize: 5 });
console.log(ma.push(10)); // 10
console.log(ma.push(20)); // 15
console.log(ma.push(30)); // 20
console.log(ma.wma());    // weighted moving average
```

```typescript
import { SlopeDetector } from 'ts-rateup';

const detector = new SlopeDetector({ threshold: 0.01 });
detector.add(100, Date.now() - 5000);
detector.add(120, Date.now());

const { slope, direction } = detector.compute();
// direction: SlopeDirection.Rising
```

## License

MIT
