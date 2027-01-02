/** Recharts takes literal colours; these mirror the tokens in globals.css. */
export const CHART = {
  bar: "#fecc4c",
  /** Outline that keeps the yellow bars visible on white. */
  barEdge: "#a87400",
  line: "#3085ff",
  lineStrong: "#1260cc",
  grid: "#e5e7f1",
  cursor: "#f1f3fb",
  tick: { fontSize: 12, fill: "#494d6d" },
  axis: { stroke: "#cfd2df", strokeWidth: 1 },
} as const;
