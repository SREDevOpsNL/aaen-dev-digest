/** Typed failures of the `GitClient` port, shared by its implementations. */

/** `readFileAt` was asked for a path that is not a regular file of that commit. */
export class GitPathNotFoundError extends Error {
  readonly code = 'git_path_not_found';

  constructor(
    readonly path: string,
    readonly sha: string,
  ) {
    super(`No regular file at this path in commit ${sha.slice(0, 7)}`);
    this.name = 'GitPathNotFoundError';
  }
}
