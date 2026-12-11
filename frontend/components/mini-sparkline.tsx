"use client";

export function MiniSparkline({
  values,
  positive,
  height = 36,
}: {
  values?: number[];
  positive: boolean;
  height?: number;
}) {
  if (!values || values.length < 2) {
    return <div style={{ height }} aria-hidden="true" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 0.0001);
  const width = 120;
  const padY = 4;
  const plotH = height - padY * 2;
  const pts = values
    .map((v, idx) => {
      const x = (idx * width) / Math.max(1, values.length - 1);
      const y = padY + ((max - v) / span) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const stroke = positive ? "#16815d" : "#b84032";
  const area = `${pts} ${width},${height} 0,${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: "100%", height, display: "block", overflow: "visible" }}
      aria-hidden="true"
    >
      <polygon points={area} fill={positive ? "rgba(22,129,93,0.12)" : "rgba(184,64,50,0.11)"} />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}
