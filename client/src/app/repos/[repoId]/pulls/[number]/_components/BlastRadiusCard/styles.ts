import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    lineHeight: 1.55,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies CSSProperties,
  stats: { display: "flex", flexWrap: "wrap", gap: "10px 24px", margin: 0 } satisfies CSSProperties,
  stat: { display: "flex", flexDirection: "column-reverse" } satisfies CSSProperties,
  value: { fontSize: 22, fontWeight: 700, color: "var(--text-primary)", margin: 0 } satisfies CSSProperties,
  label: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  warn: {
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: 13,
    color: "var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  list: {
    margin: 0,
    paddingLeft: 18,
    display: "flex",
    flexDirection: "column",
    gap: 6,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  muted: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
