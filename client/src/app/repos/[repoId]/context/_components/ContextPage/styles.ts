import type { CSSProperties } from "react";

export const s = {
  page: { padding: "24px 32px", maxWidth: 1280 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 12, marginBottom: 4 } satisfies CSSProperties,
  heading: { fontSize: 22, fontWeight: 700, flex: 1 } satisfies CSSProperties,
  muted: { color: "var(--text-muted)", fontSize: 13, lineHeight: 1.5 } satisfies CSSProperties,
  columns: { display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start", marginTop: 16 } satisfies CSSProperties,
  // No overflow clipping here: the row popovers are absolutely positioned.
  list: { flex: "1 1 420px", minWidth: 0 } satisfies CSSProperties,
  preview: { flex: "1 1 460px", minWidth: 0 } satisfies CSSProperties,
  filter: { width: "100%", border: "1px solid var(--border)", background: "var(--bg-primary)", color: "var(--text-primary)", borderRadius: 7, padding: "7px 10px", fontSize: 13, marginBottom: 12 } satisfies CSSProperties,
  folder: { fontSize: 12, fontWeight: 700, color: "var(--text-muted)", margin: "14px 0 6px", overflowWrap: "anywhere" } satisfies CSSProperties,
  rows: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  row: (active: boolean): CSSProperties => ({ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "6px 8px", borderRadius: 7, border: `1px solid ${active ? "var(--border-strong)" : "transparent"}`, background: active ? "var(--bg-hover)" : "transparent" }),
  select: { flex: "1 1 160px", minWidth: 0, textAlign: "left", background: "transparent", border: 0, color: "var(--text-primary)", fontSize: 13, cursor: "pointer", overflowWrap: "anywhere" } satisfies CSSProperties,
  tokens: { color: "var(--text-muted)", fontSize: 12, whiteSpace: "nowrap" } satisfies CSSProperties,
  // The row popovers anchor `right: 0`, so their triggers must stay at the row's
  // right edge, also when the row wraps; otherwise a panel opens off the page.
  actions: { display: "flex", gap: 8, marginLeft: "auto", flexShrink: 0 } satisfies CSSProperties,
  footer: { display: "flex", flexWrap: "wrap", gap: 16, marginTop: 20, paddingTop: 12, borderTop: "1px solid var(--border)", color: "var(--text-muted)", fontSize: 12 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
} as const;
