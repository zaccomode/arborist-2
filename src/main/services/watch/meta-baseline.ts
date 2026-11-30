import { promises as fs } from 'fs'
import { join } from 'path'
import {
  MISSING_FILE,
  snapshotFromStats,
  snapshotsDiffer,
  type FileSnapshot
} from '../../../shared/file-snapshot'
import { normaliseForCompare } from '../../../shared/paths'
import type { GitWatchPaths } from './git-paths'

async function snapshot(path: string): Promise<FileSnapshot> {
  try {
    return snapshotFromStats(await fs.stat(path))
  } catch {
    return MISSING_FILE
  }
}

/**
 * Everything under `refs/heads`, the directory itself included, as absolute
 * paths. Nested branch names (`feature/x`) make it a tree, not a list.
 */
async function listRefsHeads(refsHeads: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(refsHeads, { recursive: true })
    return [refsHeads, ...entries.map((entry) => join(refsHeads, entry))]
  } catch {
    return [refsHeads]
  }
}

/**
 * The watcher's own record of the git metadata files, so it forwards a
 * metadata event only when the file it names has really changed. See
 * `file-snapshot.ts` for why chokidar's word alone isn't enough (#158).
 *
 * One instance per `watch()` selection. `seed()` runs before the metadata
 * watchers start, so any event they report is compared with how the files
 * stood before watching began. A path the seed never saw (a branch created
 * since) counts as previously missing, so its first event always goes
 * through.
 */
export class MetaBaseline {
  #snapshots = new Map<string, FileSnapshot>()
  #platform: NodeJS.Platform

  constructor(platform: NodeJS.Platform = process.platform) {
    this.#platform = platform
  }

  async seed(paths: GitWatchPaths): Promise<void> {
    const all = [
      paths.index,
      paths.head,
      paths.packedRefs,
      ...(await listRefsHeads(paths.refsHeads))
    ]
    const snapshots = await Promise.all(all.map(snapshot))
    all.forEach((path, i) => this.#snapshots.set(this.#key(path), snapshots[i]))
  }

  /**
   * Whether `path` differs from its last recorded state, recording the new
   * state either way, so a burst of events for one change passes once.
   */
  async changed(path: string): Promise<boolean> {
    const key = this.#key(path)
    const previous = this.#snapshots.get(key) ?? MISSING_FILE
    const current = await snapshot(path)
    this.#snapshots.set(key, current)
    return snapshotsDiffer(previous, current, this.#platform)
  }

  #key(path: string): string {
    return normaliseForCompare(path, this.#platform)
  }
}
