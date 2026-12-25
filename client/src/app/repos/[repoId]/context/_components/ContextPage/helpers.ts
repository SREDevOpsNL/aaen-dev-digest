/** Pure helpers for the Project Context page. */

export interface FolderGroup<T> {
  /** "" for the repository root. */
  folder: string;
  items: T[];
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** Documents grouped by folder; folders and the paths in them are sorted. */
export function groupByFolder<T extends { path: string }>(docs: readonly T[]): FolderGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const doc of [...docs].sort((a, b) => byString(a.path, b.path))) {
    const folder = folderOf(doc.path);
    groups.set(folder, [...(groups.get(folder) ?? []), doc]);
  }
  return [...groups].sort(([a], [b]) => byString(a, b)).map(([folder, items]) => ({ folder, items }));
}

export function filterByPath<T extends { path: string }>(docs: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? docs.filter((d) => d.path.toLowerCase().includes(q)) : [...docs];
}

export const githubRepoUrl = (fullName: string) =>
  `https://github.com/${fullName.split("/").map(encodeURIComponent).join("/")}`;
