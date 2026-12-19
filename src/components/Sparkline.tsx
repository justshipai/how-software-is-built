import { fillContinuousPoints, formatMonthShort } from "@/lib/time-series";

export interface SparklinePoint {
  period: string;
  count: number;
}

/**
 * Lightweight inline SVG area sparkline rendered strictly from real dated
 * trend_snapshots on a continuous chronological monthly axis (never fabricated).
 */
export function Sparkline({ points }: { points: SparklinePoint[] }) {
  const series = fillContinuousPoints(points);
  const activeCount = series.filter((p) => p.count > 0).length;
  if (series.length < 2 || activeCount < 2) return null;

  const width = 260;
  const height = 46;
  const padX = 4;
  const padY = 6;
  const maxVal = Math.max(...series.map((p) => p.count), 1);

  const coords = series.map((p, idx) => {
    const x =
      padX + (idx / Math.max(series.length - 1, 1)) * (width - padX * 2);
    const y =
      height - padY - (p.count / maxVal) * (height - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`)
    .join(" ");

  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height} L ${coords[0].x} ${height} Z`;

  const firstLabel = formatMonthShort(series[0].period);
  const lastLabel = formatMonthShort(series[series.length - 1].period);

  return (
    <div className="bt-sparkline-box" aria-hidden="true">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height="46"
        preserveAspectRatio="none"
        style={{ display: "block" }}
      >
        <defs>
          <linearGradient id="btSparkFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2554e8" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#2554e8" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line
          x1="0"
          y1={height - 1}
          x2={width}
          y2={height - 1}
          stroke="#e5e9f2"
          strokeWidth="1"
        />
        <path d={areaPath} fill="url(#btSparkFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="#2554e8"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={coords[coords.length - 1].x}
          cy={coords[coords.length - 1].y}
          r="3"
          fill="#2554e8"
        />
      </svg>
      <div className="bt-sparkline-labels">
        <span>{firstLabel}</span>
        <span>{lastLabel}</span>
      </div>
    </div>
  );
}
