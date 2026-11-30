import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MetaBaseline } from '../../src/main/services/watch/meta-baseline'
import type { GitWatchPaths } from '../../src/main/services/watch/git-paths'

let root: string
let paths: GitWatchPaths

/** Moves a file's modification time on, as a real git write would. */
async function touch(path: string, content: string): Promise<void> {
  await fs.writeFile(path, content, 'utf8')
  const later = new Date(Date.now() + 5_000)
  await fs.utimes(path, later, later)
}

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'arborist-meta-baseline-'))
  paths = {
    index: join(root, 'index'),
    head: join(root, 'HEAD'),
    refsHeads: join(root, 'refs', 'heads'),
    packedRefs: join(root, 'packed-refs')
  }
  await fs.mkdir(join(paths.refsHeads, 'feature'), { recursive: true })
  await fs.writeFile(paths.index, 'index', 'utf8')
  await fs.writeFile(paths.head, 'ref: refs/heads/main\n', 'utf8')
  await fs.writeFile(join(paths.refsHeads, 'main'), 'a'.repeat(40) + '\n', 'utf8')
  await fs.writeFile(join(paths.refsHeads, 'feature', 'x'), 'b'.repeat(40) + '\n', 'utf8')
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('MetaBaseline', () => {
  it('drops an event for a seeded file nothing has touched (#158)', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)

    expect(await baseline.changed(paths.index)).toBe(false)
    expect(await baseline.changed(paths.head)).toBe(false)
    expect(await baseline.changed(paths.packedRefs)).toBe(false)
    expect(await baseline.changed(join(paths.refsHeads, 'main'))).toBe(false)
    expect(await baseline.changed(join(paths.refsHeads, 'feature', 'x'))).toBe(false)
    expect(await baseline.changed(paths.refsHeads)).toBe(false)
  })

  it('passes a real change once, then drops repeats of the same event', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)

    await touch(paths.index, 'index, staged')

    expect(await baseline.changed(paths.index)).toBe(true)
    expect(await baseline.changed(paths.index)).toBe(false)
  })

  it('passes one change once even when overlapping events race for it', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)

    await touch(paths.index, 'index, staged')
    // The directory watch and the file poll both report it, at once.
    const results = await Promise.all([
      baseline.changed(paths.index),
      baseline.changed(paths.index),
      baseline.changed(paths.index)
    ])

    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await baseline.changed(paths.index)).toBe(false)
  })

  it('records a branch seeded in the background before comparing against it', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)

    // Straight after seed(), with the refs/heads walk possibly still running.
    expect(await baseline.changed(join(paths.refsHeads, 'feature', 'x'))).toBe(false)
  })

  it('passes a branch created after seeding, and packed-refs appearing', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)
    await baseline.settled()

    const created = join(paths.refsHeads, 'new')
    await fs.writeFile(created, 'c'.repeat(40) + '\n', 'utf8')
    await fs.writeFile(paths.packedRefs, '# pack-refs\n', 'utf8')

    expect(await baseline.changed(created)).toBe(true)
    expect(await baseline.changed(paths.packedRefs)).toBe(true)
  })

  it('passes a deleted branch', async () => {
    const baseline = new MetaBaseline()
    await baseline.seed(paths)
    await baseline.settled()

    await fs.rm(join(paths.refsHeads, 'feature', 'x'))

    expect(await baseline.changed(join(paths.refsHeads, 'feature', 'x'))).toBe(true)
  })
})
