"use client";

import { useMemo, useState } from "react";

export type ChartBar = {
  tradingDate: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  adjustmentBasis: string;
};

export type ChartRange = "1mo" | "3mo" | "6mo" | "1y" | "2y";
type ChartType = "line" | "candles";
type SubChartMode = "rsi" | "macd" | "none";

function formatVal(value: number | null | undefined, isIndex: boolean): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (isIndex) {
    return value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function calcSma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcEma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function calcBollinger(values: number[], period = 20, mult = 2) {
  const upper: Array<number | null> = Array(values.length).fill(null);
  const middle = calcSma(values, period);
  const lower: Array<number | null> = Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const mid = middle[i]!;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      variance += (values[j] - mid) ** 2;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = mid + mult * sd;
    lower[i] = mid - mult * sd;
  }
  return { upper, middle, lower };
}

function calcRsi14(values: number[]): Array<number | null> {
  const out: Array<number | null> = Array(values.length).fill(null);
  if (values.length < 15) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= 14; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) gainSum += delta;
    else lossSum += -delta;
  }
  let avgGain = gainSum / 14;
  let avgLoss = lossSum / 14;
  out[14] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = 15; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * 13 + gain) / 14;
    avgLoss = (avgLoss * 13 + loss) / 14;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcMacd(values: number[]) {
  const ema12 = calcEma(values, 12);
  const ema26 = calcEma(values, 26);
  const macdLine: Array<number | null> = values.map((_, i) =>
    ema12[i] != null && ema26[i] != null ? ema12[i]! - ema26[i]! : null,
  );
  const validMacd = macdLine.filter((v): v is number => v != null);
  const rawSignal = calcEma(validMacd, 9);
  const signalLine: Array<number | null> = Array(values.length).fill(null);
  const histogram: Array<number | null> = Array(values.length).fill(null);

  let validIdx = 0;
  for (let i = 0; i < values.length; i++) {
    if (macdLine[i] != null) {
      const sig = rawSignal[validIdx] ?? null;
      signalLine[i] = sig;
      histogram[i] = sig != null ? macdLine[i]! - sig : null;
      validIdx++;
    }
  }
  return { macdLine, signalLine, histogram };
}

function buildSegmentedPath(
  series: Array<number | null>,
  xAt: (i: number) => number,
  yAt: (v: number) => number,
): string {
  let d = "";
  let started = false;
  for (let i = 0; i < series.length; i++) {
    const val = series[i];
    if (val == null || !Number.isFinite(val)) {
      started = false;
      continue;
    }
    const x = xAt(i).toFixed(1);
    const y = yAt(val).toFixed(1);
    d += started ? ` L ${x} ${y}` : ` M ${x} ${y}`;
    started = true;
  }
  return d.trim();
}

const SLICE_COUNTS: Record<ChartRange, number> = {
  "1mo": 22,
  "3mo": 63,
  "6mo": 126,
  "1y": 252,
  "2y": 505,
};

export function StockIndicatorChart({
  history,
  range,
  isIndex = false,
}: {
  history: ChartBar[];
  range: ChartRange;
  isIndex?: boolean;
}) {
  const [chartType, setChartType] = useState<ChartType>("line");
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showEma20, setShowEma20] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [subChart, setSubChart] = useState<SubChartMode>("rsi");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const closes = history.map((b) => Number(b.close));
    const sma20 = calcSma(closes, 20);
    const sma50 = calcSma(closes, 50);
    const sma200 = calcSma(closes, 200);
    const ema20 = calcEma(closes, 20);
    const bb = calcBollinger(closes, 20, 2);
    const rsi = calcRsi14(closes);
    const macd = calcMacd(closes);

    const sliceCount = SLICE_COUNTS[range];
    const start = Math.max(0, history.length - sliceCount);
    return {
      bars: history.slice(start),
      sma20: sma20.slice(start),
      sma50: sma50.slice(start),
      sma200: sma200.slice(start),
      ema20: ema20.slice(start),
      bbUpper: bb.upper.slice(start),
      bbLower: bb.lower.slice(start),
      rsi: rsi.slice(start),
      macdLine: macd.macdLine.slice(start),
      macdSignal: macd.signalLine.slice(start),
      macdHist: macd.histogram.slice(start),
    };
  }, [history, range]);

  const bars = computed.bars;
  if (bars.length === 0) return null;

  const width = 760;
  const priceHeight = 250;
  const padLeft = 18;
  const padRight = 72;
  const padTop = 18;
  const volAreaHeight = showVolume ? 44 : 0;
  const padBottom = 18 + volAreaHeight;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = priceHeight - padTop - padBottom;

  const priceCandidates: number[] = [];
  bars.forEach((b, i) => {
    priceCandidates.push(Number(b.high), Number(b.low), Number(b.close));
    if (showSma20 && computed.sma20[i] != null) priceCandidates.push(computed.sma20[i]!);
    if (showSma50 && computed.sma50[i] != null) priceCandidates.push(computed.sma50[i]!);
    if (showSma200 && computed.sma200[i] != null) priceCandidates.push(computed.sma200[i]!);
    if (showEma20 && computed.ema20[i] != null) priceCandidates.push(computed.ema20[i]!);
    if (showBollinger && computed.bbUpper[i] != null && computed.bbLower[i] != null) {
      priceCandidates.push(computed.bbUpper[i]!, computed.bbLower[i]!);
    }
  });

  const minPrice = Math.min(...priceCandidates);
  const maxPrice = Math.max(...priceCandidates);
  const span = Math.max(maxPrice - minPrice, 0.01);
  const yMin = minPrice - span * 0.06;
  const yMax = maxPrice + span * 0.06;

  const xAt = (i: number) => padLeft + (i * plotWidth) / Math.max(1, bars.length - 1);
  const yAt = (v: number) => padTop + ((yMax - v) / Math.max(yMax - yMin, 0.01)) * plotHeight;

  const maxVol = Math.max(1, ...bars.map((b) => Number(b.volume) || 0));
  const isOverallUp = bars.length > 1 ? Number(bars.at(-1)!.close) >= Number(bars[0].close) : true;
  const mainStroke = isOverallUp ? "var(--green)" : "#b84032";

  const activeIdx =
    hoverIdx != null && hoverIdx >= 0 && hoverIdx < bars.length ? hoverIdx : bars.length - 1;
  const activeBar = bars[activeIdx];
  const activeSma20 = computed.sma20[activeIdx];
  const activeSma50 = computed.sma50[activeIdx];
  const activeSma200 = computed.sma200[activeIdx];
  const activeEma20 = computed.ema20[activeIdx];
  const activeBbUp = computed.bbUpper[activeIdx];
  const activeBbLow = computed.bbLower[activeIdx];
  const activeRsi = computed.rsi[activeIdx];
  const activeMacd = computed.macdLine[activeIdx];
  const activeSignal = computed.macdSignal[activeIdx];

  // Bollinger filled band polygon
  let bbPolygon = "";
  if (showBollinger) {
    const upperPts: string[] = [];
    const lowerPts: string[] = [];
    for (let i = 0; i < bars.length; i++) {
      if (computed.bbUpper[i] != null && computed.bbLower[i] != null) {
        const x = xAt(i).toFixed(1);
        upperPts.push(`${x},${yAt(computed.bbUpper[i]!).toFixed(1)}`);
        lowerPts.unshift(`${x},${yAt(computed.bbLower[i]!).toFixed(1)}`);
      }
    }
    if (upperPts.length > 1) {
      bbPolygon = [...upperPts, ...lowerPts].join(" ");
    }
  }

  // Price area fill path
  const linePath = buildSegmentedPath(
    bars.map((b) => Number(b.close)),
    xAt,
    yAt,
  );
  const areaPath =
    bars.length > 1
      ? `${linePath} L ${xAt(bars.length - 1).toFixed(1)} ${(padTop + plotHeight).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padTop + plotHeight).toFixed(1)} Z`
      : "";

  const candleWidth = Math.max(2, Math.min(9, (plotWidth / Math.max(1, bars.length)) * 0.62));
  const yTicks = [yMax, (yMax + yMin) / 2, yMin];

  function handlePointer(clientX: number, rect: DOMRect) {
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const ratio = (svgX - padLeft) / Math.max(1, plotWidth);
    const idx = Math.max(0, Math.min(bars.length - 1, Math.round(ratio * (bars.length - 1))));
    setHoverIdx(idx);
  }

  // Sub-chart scales
  const subHeight = 96;
  const macdValues: number[] = [];
  if (subChart === "macd") {
    bars.forEach((_, i) => {
      if (computed.macdLine[i] != null) macdValues.push(computed.macdLine[i]!);
      if (computed.macdSignal[i] != null) macdValues.push(computed.macdSignal[i]!);
      if (computed.macdHist[i] != null) macdValues.push(computed.macdHist[i]!);
    });
  }
  const macdAbsMax = Math.max(0.5, ...macdValues.map((v) => Math.abs(v)));
  const yMacd = (v: number) => 12 + ((macdAbsMax - v) / (2 * macdAbsMax)) * (subHeight - 24);
  const yRsi = (v: number) => 10 + ((100 - v) / 100) * (subHeight - 20);

  return (
    <div className="stock-chart">
      {/* Indicator toggles */}
      <div className="indicator-toolbar">
        <div className="indicator-group" role="group" aria-label="Chart type">
          <button
            type="button"
            className={`ind-pill ${chartType === "line" ? "active" : ""}`}
            onClick={() => setChartType("line")}
          >
            Line
          </button>
          <button
            type="button"
            className={`ind-pill ${chartType === "candles" ? "active" : ""}`}
            onClick={() => setChartType("candles")}
          >
            Candles
          </button>
        </div>

        <div className="indicator-group" role="group" aria-label="Price overlay indicators">
          <button
            type="button"
            className={`ind-pill ${showSma20 ? "active" : ""}`}
            onClick={() => setShowSma20((v) => !v)}
          >
            <span className="ind-dot" style={{ background: "#2563eb" }} />
            SMA 20
          </button>
          <button
            type="button"
            className={`ind-pill ${showSma50 ? "active" : ""}`}
            onClick={() => setShowSma50((v) => !v)}
          >
            <span className="ind-dot" style={{ background: "#d97706" }} />
            SMA 50
          </button>
          <button
            type="button"
            className={`ind-pill ${showSma200 ? "active" : ""}`}
            onClick={() => setShowSma200((v) => !v)}
          >
            <span className="ind-dot" style={{ background: "#7c3aed" }} />
            SMA 200
          </button>
          <button
            type="button"
            className={`ind-pill ${showEma20 ? "active" : ""}`}
            onClick={() => setShowEma20((v) => !v)}
          >
            <span className="ind-dot" style={{ background: "#0d9488" }} />
            EMA 20
          </button>
          <button
            type="button"
            className={`ind-pill ${showBollinger ? "active" : ""}`}
            onClick={() => setShowBollinger((v) => !v)}
          >
            <span className="ind-dot" style={{ background: "#475569" }} />
            Bollinger
          </button>
          <button
            type="button"
            className={`ind-pill ${showVolume ? "active" : ""}`}
            onClick={() => setShowVolume((v) => !v)}
          >
            Volume
          </button>
        </div>

        <div className="indicator-group" role="group" aria-label="Lower oscillator">
          <button
            type="button"
            className={`ind-pill ${subChart === "rsi" ? "active" : ""}`}
            onClick={() => setSubChart((v) => (v === "rsi" ? "none" : "rsi"))}
          >
            RSI (14)
          </button>
          <button
            type="button"
            className={`ind-pill ${subChart === "macd" ? "active" : ""}`}
            onClick={() => setSubChart((v) => (v === "macd" ? "none" : "macd"))}
          >
            MACD
          </button>
        </div>
      </div>

      {/* Interactive crosshair readout */}
      <div className="chart-readout">
        <strong>{activeBar.tradingDate}</strong>
        <span>O {formatVal(Number(activeBar.open), isIndex)}</span>
        <span>H {formatVal(Number(activeBar.high), isIndex)}</span>
        <span>L {formatVal(Number(activeBar.low), isIndex)}</span>
        <span>C {formatVal(Number(activeBar.close), isIndex)}</span>
        <span>Vol {(Number(activeBar.volume) || 0).toLocaleString("en-IN")}</span>
        {showSma20 && activeSma20 != null && (
          <span style={{ color: "#2563eb", fontWeight: 700 }}>SMA20 {formatVal(activeSma20, isIndex)}</span>
        )}
        {showSma50 && activeSma50 != null && (
          <span style={{ color: "#d97706", fontWeight: 700 }}>SMA50 {formatVal(activeSma50, isIndex)}</span>
        )}
        {showSma200 && activeSma200 != null && (
          <span style={{ color: "#7c3aed", fontWeight: 700 }}>SMA200 {formatVal(activeSma200, isIndex)}</span>
        )}
        {showEma20 && activeEma20 != null && (
          <span style={{ color: "#0d9488", fontWeight: 700 }}>EMA20 {formatVal(activeEma20, isIndex)}</span>
        )}
        {showBollinger && activeBbUp != null && activeBbLow != null && (
          <span style={{ color: "#475569", fontWeight: 700 }}>
            BB {formatVal(activeBbLow, isIndex)}–{formatVal(activeBbUp, isIndex)}
          </span>
        )}
      </div>

      {/* Main Price + Overlay SVG */}
      <svg
        viewBox={`0 0 ${width} ${priceHeight}`}
        role="img"
        aria-label={`Price and indicator chart from ${bars[0].tradingDate} to ${bars.at(-1)!.tradingDate}`}
        onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHoverIdx(null)}
        onTouchMove={(e) => {
          if (e.touches[0]) handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
        }}
        onTouchEnd={() => setHoverIdx(null)}
        style={{ touchAction: "pan-y", cursor: "crosshair" }}
      >
        {/* Horizontal gridlines & right Y-axis labels */}
        {yTicks.map((tick, idx) => {
          const y = yAt(tick);
          return (
            <g key={idx}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 3" />
              <text x={width - padRight + 6} y={y + 3} fontSize="10" fill="var(--muted)">
                {isIndex ? tick.toFixed(0) : `₹${tick.toFixed(0)}`}
              </text>
            </g>
          );
        })}

        {/* Bollinger Envelope */}
        {showBollinger && bbPolygon && (
          <>
            <polygon points={bbPolygon} fill="rgba(71, 85, 105, 0.10)" />
            <path d={buildSegmentedPath(computed.bbUpper, xAt, yAt)} fill="none" stroke="#64748b" strokeWidth="1.2" strokeDasharray="3 3" />
            <path d={buildSegmentedPath(computed.bbLower, xAt, yAt)} fill="none" stroke="#64748b" strokeWidth="1.2" strokeDasharray="3 3" />
          </>
        )}

        {/* Volume Histogram */}
        {showVolume &&
          bars.map((bar, i) => {
            const v = Number(bar.volume) || 0;
            const barH = (v / maxVol) * (volAreaHeight - 8);
            const isUp = Number(bar.close) >= Number(bar.open);
            const barW = Math.max(1.5, plotWidth / Math.max(1, bars.length) - 1);
            return (
              <rect
                key={`v-${bar.tradingDate}`}
                x={xAt(i) - barW / 2}
                y={priceHeight - 8 - barH}
                width={barW}
                height={barH}
                fill={isUp ? "rgba(22, 129, 93, 0.35)" : "rgba(184, 64, 50, 0.35)"}
              />
            );
          })}

        {/* Price Series: Line/Area OR Candlesticks */}
        {chartType === "line" ? (
          <>
            {areaPath && <path d={areaPath} fill={isOverallUp ? "rgba(22,129,93,0.10)" : "rgba(184,64,50,0.09)"} />}
            {linePath && <path d={linePath} fill="none" stroke={mainStroke} strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round" />}
          </>
        ) : (
          bars.map((bar, i) => {
            const open = Number(bar.open);
            const close = Number(bar.close);
            const high = Number(bar.high);
            const low = Number(bar.low);
            const up = close >= open;
            const col = up ? "#16815d" : "#b84032";
            const x = xAt(i);
            const topBody = yAt(Math.max(open, close));
            const botBody = yAt(Math.min(open, close));
            return (
              <g key={`c-${bar.tradingDate}`}>
                <line x1={x} x2={x} y1={yAt(high)} y2={yAt(low)} stroke={col} strokeWidth="1.1" />
                <rect
                  x={x - candleWidth / 2}
                  y={topBody}
                  width={candleWidth}
                  height={Math.max(1.5, botBody - topBody)}
                  fill={col}
                  rx="0.8"
                />
              </g>
            );
          })
        )}

        {/* Moving Average Overlays */}
        {showSma20 && (
          <path d={buildSegmentedPath(computed.sma20, xAt, yAt)} fill="none" stroke="#2563eb" strokeWidth="1.7" />
        )}
        {showSma50 && (
          <path d={buildSegmentedPath(computed.sma50, xAt, yAt)} fill="none" stroke="#d97706" strokeWidth="1.7" />
        )}
        {showSma200 && (
          <path d={buildSegmentedPath(computed.sma200, xAt, yAt)} fill="none" stroke="#7c3aed" strokeWidth="1.7" />
        )}
        {showEma20 && (
          <path d={buildSegmentedPath(computed.ema20, xAt, yAt)} fill="none" stroke="#0d9488" strokeWidth="1.6" strokeDasharray="4 2" />
        )}

        {/* Active Crosshair */}
        <line
          x1={xAt(activeIdx)}
          x2={xAt(activeIdx)}
          y1={padTop}
          y2={priceHeight - 6}
          stroke="var(--muted)"
          strokeWidth="1"
          strokeDasharray="3 3"
          opacity={hoverIdx != null ? 0.75 : 0.25}
        />
        <circle
          cx={xAt(activeIdx)}
          cy={yAt(Number(activeBar.close))}
          r="4"
          fill={mainStroke}
          stroke="var(--white)"
          strokeWidth="1.5"
        />
      </svg>

      {/* Lower Oscillator Panel: RSI(14) or MACD(12,26,9) */}
      {subChart === "rsi" && (
        <div className="subchart-wrap">
          <div className="subchart-head">
            <span>RSI (14)</span>
            <strong style={{ color: activeRsi != null && activeRsi >= 70 ? "#b84032" : activeRsi != null && activeRsi <= 30 ? "var(--green)" : "var(--ink)" }}>
              {activeRsi != null ? `${activeRsi.toFixed(1)} ${activeRsi >= 70 ? "(Overbought)" : activeRsi <= 30 ? "(Oversold)" : "(Neutral)"}` : "Needs 15+ sessions"}
            </strong>
          </div>
          <svg viewBox={`0 0 ${width} ${subHeight}`} role="img" aria-label="RSI 14 indicator panel">
            <rect x={padLeft} y={yRsi(70)} width={plotWidth} height={yRsi(30) - yRsi(70)} fill="rgba(22,129,93,0.05)" />
            <line x1={padLeft} x2={width - padRight} y1={yRsi(70)} y2={yRsi(70)} stroke="#d97706" strokeDasharray="3 3" strokeWidth="1" />
            <line x1={padLeft} x2={width - padRight} y1={yRsi(30)} y2={yRsi(30)} stroke="var(--green)" strokeDasharray="3 3" strokeWidth="1" />
            <text x={width - padRight + 6} y={yRsi(70) + 3} fontSize="9" fill="#d97706">70</text>
            <text x={width - padRight + 6} y={yRsi(30) + 3} fontSize="9" fill="var(--green)">30</text>
            <path d={buildSegmentedPath(computed.rsi, xAt, yRsi)} fill="none" stroke="#6366f1" strokeWidth="1.8" />
            {activeRsi != null && (
              <circle cx={xAt(activeIdx)} cy={yRsi(activeRsi)} r="3.5" fill="#6366f1" />
            )}
          </svg>
        </div>
      )}

      {subChart === "macd" && (
        <div className="subchart-wrap">
          <div className="subchart-head">
            <span>MACD (12, 26, 9)</span>
            <strong>
              {activeMacd != null
                ? `MACD ${activeMacd.toFixed(2)} · Signal ${activeSignal != null ? activeSignal.toFixed(2) : "—"}`
                : "Needs 35+ sessions"}
            </strong>
          </div>
          <svg viewBox={`0 0 ${width} ${subHeight}`} role="img" aria-label="MACD indicator panel">
            <line x1={padLeft} x2={width - padRight} y1={yMacd(0)} y2={yMacd(0)} stroke="var(--line)" />
            {bars.map((bar, i) => {
              const h = computed.macdHist[i];
              if (h == null) return null;
              const zeroY = yMacd(0);
              const valY = yMacd(h);
              const barW = Math.max(1.5, plotWidth / Math.max(1, bars.length) - 1);
              return (
                <rect
                  key={`m-${bar.tradingDate}`}
                  x={xAt(i) - barW / 2}
                  y={Math.min(zeroY, valY)}
                  width={barW}
                  height={Math.max(1, Math.abs(valY - zeroY))}
                  fill={h >= 0 ? "rgba(22, 129, 93, 0.55)" : "rgba(184, 64, 50, 0.55)"}
                />
              );
            })}
            <path d={buildSegmentedPath(computed.macdLine, xAt, yMacd)} fill="none" stroke="#2563eb" strokeWidth="1.6" />
            <path d={buildSegmentedPath(computed.macdSignal, xAt, yMacd)} fill="none" stroke="#d97706" strokeWidth="1.5" />
          </svg>
        </div>
      )}

      <div className="stock-chart-labels">
        <span>{bars[0].tradingDate}</span>
        <span>
          {bars[0].adjustmentBasis === "total_return" ? "Adjusted closes" : "Observed closes"} · {bars.length} sessions shown
          {history.length < 200 && showSma200 ? " (click 2Y for full SMA 200)" : ""}
        </span>
        <span>{bars.at(-1)!.tradingDate}</span>
      </div>
    </div>
  );
}
