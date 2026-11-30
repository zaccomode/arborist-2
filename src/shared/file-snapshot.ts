/**
 * What the worktree watcher remembers about one git metadata file (`index`,
 * `HEAD`, `packed-refs`, a branch under `refs/heads`), so a watcher event
 * for it can be checked against the file itself before it is forwarded.
 *
 * chokidar 6's polling backend, which the metadata watchers use on Windows
 * (see `metaWatchOptions`), reported `index`, `HEAD` and `refs` changes on
 * `windows-latest` right after a watch started, when nothing had changed
 * (#158). The baseline its first poll compares against is chokidar's own
 * business, and differs by platform in ways CI could show but not explain,
 * so the watcher keeps its own: a snapshot of each file taken before the
 * watch starts, compared on every event. An event whose file looks exactly
 * as it did is dropped. Every real change git makes to these files replaces
 * them through a lockfile rename, which writes a new modification time.
 *
 * One known limit: on Windows the inode is not compared (see below), and a
 * loose branch ref is always 41 bytes, so a ref update is noticed by its
 * modification time alone. NTFS keeps 100ns times, so this only matters on
 * coarse-grained volumes (FAT32 at 2s, some SMB shares), where two updates
 * to one branch inside a single tick look identical and the second is
 * dropped until the next change. Creation time can't stand in for the
 * inode there: NTFS "tunnelling" carries a file's creation time over to a
 * new file created under the same name, which is exactly what a lockfile
 * rename does.
 *
 * Pure data and a pure comparison, so the platform rules are tested here
 * rather than only on a Windows runner.
 */
export type FileSnapshot =
  | { readonly missing: true }
  | {
      readonly missing: false
      readonly size: number
      readonly mtimeMs: number
      readonly ino: number
    }

export const MISSING_FILE: FileSnapshot = Object.freeze({ missing: true })

/** The fields of an `fs.Stats` a snapshot keeps. */
export function snapshotFromStats(stats: {
  size: number
  mtimeMs: number
  ino: number
}): FileSnapshot {
  return { missing: false, size: stats.size, mtimeMs: stats.mtimeMs, ino: stats.ino }
}

/**
 * Whether `current` is a different file state from `previous`. A file that
 * appeared or went away differs; otherwise size and modification time
 * decide, plus the inode where it means something.
 *
 * Windows inode numbers are left out, as chokidar itself leaves them out:
 * Node reports `0` for some volumes, and NTFS file IDs are not guaranteed
 * stable across the stat calls a poll makes. Elsewhere a changed inode is a
 * real change even with an identical size and time, because it is exactly
 * what a lockfile rename onto the same path looks like.
 */
export function snapshotsDiffer(
  previous: FileSnapshot,
  current: FileSnapshot,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (previous.missing || current.missing) return previous.missing !== current.missing
  if (previous.size !== current.size || previous.mtimeMs !== current.mtimeMs) return true
  return (
    platform !== 'win32' && previous.ino !== 0 && current.ino !== 0 && previous.ino !== current.ino
  )
}
