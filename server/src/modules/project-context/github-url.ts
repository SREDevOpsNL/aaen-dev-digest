/** The document's GitHub blob URL at the pinned commit (AC-15). Pure. */
export function githubBlobUrl(owner: string, name: string, sha: string, path: string): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/blob/${sha}/${encodedPath}`;
}
