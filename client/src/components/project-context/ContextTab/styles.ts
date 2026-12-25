import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 820 } satisfies CSSProperties,
  muted: { color: "var(--text-muted)", fontSize: 13, lineHeight: 1.5 } satisfies CSSProperties,
  notice: { border: "1px solid var(--border)", background: "var(--bg-elevated)", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "var(--text-secondary)", margin: "8px 0 16px" } satisfies CSSProperties,
  control: { border: "1px solid var(--border)", background: "var(--bg-primary)", color: "var(--text-primary)", borderRadius: 7, padding: "6px 10px", fontSize: 13 } satisfies CSSProperties,
  heading: { fontSize: 14, fontWeight: 700, margin: "20px 0 8px" } satisfies CSSProperties,
  groupHead: { display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 12, margin: "12px 0 6px" } satisfies CSSProperties,
  rows: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  item: { border: "1px solid var(--border)", background: "var(--bg-elevated)", borderRadius: 8, padding: "8px 12px" } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  path: { flex: "1 1 200px", minWidth: 0, fontSize: 13, overflowWrap: "anywhere" } satisfies CSSProperties,
  warning: { color: "var(--warn)", fontSize: 12, lineHeight: 1.5, margin: "4px 0 0" } satisfies CSSProperties,
  button: { border: "1px solid var(--border)", background: "var(--bg-surface)", color: "var(--text-secondary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, display: "inline-grid", placeItems: "center", cursor: "pointer" } satisfies CSSProperties,
  preview: { marginTop: 10 } satisfies CSSProperties,
} as const;
