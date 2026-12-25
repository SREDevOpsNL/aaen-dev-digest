/* Link rules for the preview of an untrusted repository document (AC-13, AC-14). */

const SAFE_SCHEMES = ["http:", "https:", "mailto:"];
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * The normalised URL, or null. A raw `http:/settings` or `http:agents` would be
 * resolved by the browser against the studio's own origin.
 */
function absolute(url: string): string | null {
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

/**
 * Where a link in a document goes, or null when it must stay inert.
 * A relative link resolves against the document's folder to a blob URL at the
 * pinned commit (`githubUrl` is the document's own), and never leaves it.
 * Only fragments under `inPagePrefix` (the ids this preview generated) stay
 * in the page.
 */
export function resolveDocHref(href: string, githubUrl: string, inPagePrefix?: string): string | null {
  const value = href.trim();
  if (!value) return null;
  // Footnotes jump within the preview and back.
  if (inPagePrefix && value.startsWith(`#${inPagePrefix}`)) return value;
  if (value.startsWith("//")) return absolute(`https:${value}`);
  const scheme = SCHEME.exec(value)?.[0].toLowerCase();
  if (scheme) return SAFE_SCHEMES.includes(scheme) ? absolute(value) : null;

  const root = /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[^/]+\//.exec(githubUrl)?.[0];
  if (!root) return null;
  // A leading slash means the repository root, as on GitHub.
  const resolved = value.startsWith("/")
    ? new URL(`.${value}`, root)
    // A bare query or fragment belongs to the document itself, not to its folder.
    : new URL(/^[?#]/.test(value) ? value : `./${value}`, githubUrl);
  return resolved.href.startsWith(root) ? resolved.href : null;
}
