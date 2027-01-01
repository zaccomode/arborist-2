import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'

interface LockedPackage {
  version?: string
  libc?: string[]
}

const packages: Record<string, LockedPackage> = JSON.parse(
  readFileSync('package-lock.json', 'utf8')
).packages

/** Every locked copy of `name`, keyed by its path in the lockfile. */
function copiesOf(name: string): [string, string][] {
  return Object.entries(packages)
    .filter(([path, pkg]) => path.endsWith(`node_modules/${name}`) && pkg.version)
    .map(([path, pkg]) => [path, pkg.version!])
}

/**
 * `a` compared with `b` by semver precedence, as far as this test needs it:
 * build metadata is ignored, and a prerelease sorts before its release, so
 * `7.8.6-rc.0` still counts as inside a range that `7.8.6` fixes.
 */
function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => {
    const [core, pre] = v.split('+')[0].split(/-(.*)/s)
    return { core: core.split('.').map(Number), pre }
  })
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i]
  if (x.pre === y.pre) return 0
  if (x.pre === undefined) return 1
  if (y.pre === undefined) return -1
  return x.pre < y.pre ? -1 : 1
}

/**
 * Advisories cleared by pinning transitive versions rather than by a direct
 * bump, so nothing else stops a later lockfile rewrite from quietly bringing a
 * vulnerable copy back. Each `[from, fixed)` pair is an affected range.
 */
const cleared: { advisory: string; name: string; vulnerable: [string, string][] }[] = [
  // #220
  { advisory: 'GHSA-4fq2-59rh-c7cw', name: 'tar', vulnerable: [['8.0.0', '8.1.9']] },
  { advisory: 'GHSA-p9q2-3w37-w9wr', name: 'minimatch', vulnerable: [['11.0.0', '11.0.25']] },
  // #215
  {
    advisory: 'GHSA-rfgr-cjwv-66j6',
    name: 'semver',
    vulnerable: [
      ['6.0.0', '6.3.2'],
      ['7.0.0', '7.8.6']
    ]
  },
  // #221
  { advisory: 'GHSA-2xrw-5p2q-h55j', name: 'js-yaml', vulnerable: [['4.0.0', '4.3.3']] }
]

const within = (version: string, ranges: [string, string][]): boolean =>
  ranges.some(([from, fixed]) => compare(version, from) >= 0 && compare(version, fixed) < 0)

describe('compare', () => {
  it('orders versions numerically, not as strings', () => {
    expect(compare('7.10.0', '7.8.6')).toBeGreaterThan(0)
    expect(compare('7.8.6', '7.8.6')).toBe(0)
    expect(within('7.7.4', [['7.0.0', '7.8.6']])).toBe(true)
    expect(within('7.8.6', [['7.0.0', '7.8.6']])).toBe(false)
    expect(within('5.7.3', [['6.0.0', '6.3.2']])).toBe(false)
  })

  it('puts a prerelease before its release and ignores build metadata', () => {
    expect(compare('7.8.6-rc.0', '7.8.6')).toBeLessThan(0)
    expect(within('7.8.6-rc.0', [['7.0.0', '7.8.6']])).toBe(true)
    expect(compare('7.8.6+build.1', '7.8.6')).toBe(0)
    expect(within('7.8.5+build.1', [['7.0.0', '7.8.6']])).toBe(true)
  })
})

describe('package-lock.json', () => {
  it.each(cleared)('locks no copy of $name inside $advisory', ({ name, vulnerable }) => {
    const copies = copiesOf(name)
    expect(copies.length, `${name} is locked somewhere`).toBeGreaterThan(0)
    const affected = copies.filter(([, version]) => within(version, vulnerable))
    expect(affected).toEqual([])
  })

  // npm 10 drops these fields when it rewrites the lockfile, which breaks
  // `npm ci` on the platform that needed them (#139).
  it('keeps the libc field on every glibc and musl native package', () => {
    const native = Object.entries(packages).filter(([path]) => /-(gnu|musl)$/.test(path))
    expect(native.length).toBeGreaterThan(0)
    expect(native.filter(([, pkg]) => !pkg.libc).map(([path]) => path)).toEqual([])
  })
})
