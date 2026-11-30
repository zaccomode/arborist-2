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

/**
 * The file's current state: `MISSING_FILE` when it isn't there, or `null`
 * when the stat failed for some other reason. On Windows that happens for a
 * file being renamed over, or held open by antivirus (`EPERM`, `EBUSY`).
 * Recording such a file as missing would make the next event for it look
 * like a change, or hide a real one, so the caller has to treat `null` as
 * "don't know".
 */
async function snapshot(path: string): Promise<FileSnapshot | null> {
  try {
    return snapshotFromStats(await fs.stat(path))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? MISSING_FILE : null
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
 * One instance per `watch()` selection. `seed()` records `index`, `HEAD` and
 * `packed-refs` before the metadata watchers start, so any event they report
 * is compared with how the files stood before watching began. The loose
 * branch refs under `refs/heads`, which can run to thousands, are recorded
 * in the background instead, so they don't hold the watchers back.
 * `changed()` waits for that to finish before comparing anything. A path the
 * seed never saw, such as a branch created since, counts as previously
 * missing, so its first event always goes through.
 *
 * Calls for one path run one after another. On macOS and Windows `index` and
 * `HEAD` are watched twice, so their events routinely overlap. If they
 * didn't queue, the one that finished last could record an older state.
 */
export class MetaBaseline {
  #snapshots = new Map<string, FileSnapshot>()
  #queues = new Map<string, Promise<unknown>>()
  #refsSeeded: Promise<void> = Promise.resolve()
  #platform: NodeJS.Platform

  constructor(platform: NodeJS.Platform = process.platform) {
    this.#platform = platform
  }

  async seed(paths: GitWatchPaths): Promise<void> {
    this.#refsSeeded = listRefsHeads(paths.refsHeads).then((refs) => this.#record(refs))
    await this.#record([paths.index, paths.head, paths.packedRefs])
  }

  /**
   * Resolves once the background `refs/heads` walk `seed()` started has
   * recorded every loose ref. The watcher never needs it, since `changed()`
   * waits for the walk itself. A caller that changes refs straight after
   * `seed()` and expects the change to count does, or the walk can record
   * the already-changed state as the baseline.
   */
  settled(): Promise<void> {
    return this.#refsSeeded
  }

  /**
   * Whether `path` differs from its last recorded state, recording the new
   * state either way, so a burst of events for one change passes once. A
   * stat that fails for any reason other than the file being absent counts
   * as a change and records nothing, so the filter fails open.
   */
  changed(path: string): Promise<boolean> {
    const key = this.#key(path)
    const run = (this.#queues.get(key) ?? Promise.resolve()).then(() => this.#compare(path, key))
    this.#queues.set(
      key,
      run.catch(() => undefined)
    )
    return run
  }

  async #compare(path: string, key: string): Promise<boolean> {
    await this.#refsSeeded
    const current = await snapshot(path)
    if (current === null) return true
    const previous = this.#snapshots.get(key) ?? MISSING_FILE
    this.#snapshots.set(key, current)
    return snapshotsDiffer(previous, current, this.#platform)
  }

  async #record(paths: readonly string[]): Promise<void> {
    const snapshots = await Promise.all(paths.map(snapshot))
    paths.forEach((path, i) => {
      const current = snapshots[i]
      if (current !== null) this.#snapshots.set(this.#key(path), current)
    })
  }

  #key(path: string): string {
    return normaliseForCompare(path, this.#platform)
  }
}
