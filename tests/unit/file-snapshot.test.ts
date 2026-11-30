import { describe, it, expect } from 'vitest'
import {
  MISSING_FILE,
  snapshotFromStats,
  snapshotsDiffer,
  type FileSnapshot
} from '../../src/shared/file-snapshot'

const stats = { size: 41, mtimeMs: 1_000, ino: 7 }
const base = snapshotFromStats(stats)
const variant = (change: Partial<typeof stats>): FileSnapshot =>
  snapshotFromStats({ ...stats, ...change })

describe('snapshotsDiffer', () => {
  it('treats an identical file as unchanged on every platform', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      expect(snapshotsDiffer(base, variant({}), platform)).toBe(false)
    }
  })

  it('reports a file that appeared or went away', () => {
    expect(snapshotsDiffer(MISSING_FILE, base, 'linux')).toBe(true)
    expect(snapshotsDiffer(base, MISSING_FILE, 'linux')).toBe(true)
  })

  it('treats a file missing both times as unchanged', () => {
    expect(snapshotsDiffer(MISSING_FILE, MISSING_FILE, 'win32')).toBe(false)
  })

  it('reports a change in size or modification time', () => {
    expect(snapshotsDiffer(base, variant({ size: 42 }), 'win32')).toBe(true)
    expect(snapshotsDiffer(base, variant({ mtimeMs: 1_001 }), 'win32')).toBe(true)
  })

  it('counts a new inode as a change off Windows: a rename onto the same path', () => {
    expect(snapshotsDiffer(base, variant({ ino: 8 }), 'darwin')).toBe(true)
    expect(snapshotsDiffer(base, variant({ ino: 8 }), 'linux')).toBe(true)
  })

  it('ignores the inode on Windows, where it is not a stable identity', () => {
    expect(snapshotsDiffer(base, variant({ ino: 8 }), 'win32')).toBe(false)
  })

  it('ignores an inode of 0, which means the volume reports none', () => {
    expect(snapshotsDiffer(base, variant({ ino: 0 }), 'linux')).toBe(false)
  })
})
