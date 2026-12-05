import { describe, expect, it } from 'vitest'
import { SCREENSHOT_NOW } from '../../scripts/screenshots/clock'
import { anchorClock } from '../../src/shared/clock'
import { formatCommitTimestamp, formatRelativeDate } from '../../src/shared/format'

/**
 * A `Date` whose real "now" the test controls, so the machine's clock moving
 * on can be simulated without waiting for it.
 */
function machineClock(startMs: number): {
  global: { Date: DateConstructor }
  advance(ms: number): void
} {
  let real = startMs
  const FakeNative = new Proxy(Date, {
    construct(target, args, newTarget) {
      return Reflect.construct(target, args.length === 0 ? [real] : args, newTarget)
    },
    get(target, property, receiver) {
      if (property === 'now') return () => real
      return Reflect.get(target, property, receiver)
    }
  })
  return { global: { Date: FakeNative }, advance: (ms) => (real += ms) }
}

const DAY = 24 * 60 * 60 * 1000
// The date the screenshot fixtures give their commits.
const FIXTURE_COMMIT = '2026-01-05T09:26:00Z'

describe('anchorClock (#197)', () => {
  it('starts "now" at the anchor, whatever the machine clock says', () => {
    for (const machine of [
      Date.parse('2026-11-20T00:00:00Z'),
      Date.parse('2031-03-01T00:00:00Z')
    ]) {
      const clock = machineClock(machine)
      anchorClock(SCREENSHOT_NOW, clock.global)
      expect(clock.global.Date.now()).toBe(SCREENSHOT_NOW)
      expect(new clock.global.Date().getTime()).toBe(SCREENSHOT_NOW)
    }
  })

  it('lets time run on at real speed from there', () => {
    const clock = machineClock(Date.parse('2027-06-01T00:00:00Z'))
    anchorClock(SCREENSHOT_NOW, clock.global)
    clock.advance(1500)
    expect(clock.global.Date.now()).toBe(SCREENSHOT_NOW + 1500)
  })

  it('leaves explicit dates, statics and instanceof alone', () => {
    const clock = machineClock(Date.parse('2027-06-01T00:00:00Z'))
    anchorClock(SCREENSHOT_NOW, clock.global)
    const D = clock.global.Date
    expect(new D(FIXTURE_COMMIT).toISOString()).toBe('2026-01-05T09:26:00.000Z')
    expect(new D(2026, 0, 5).getFullYear()).toBe(2026)
    expect(D.parse(FIXTURE_COMMIT)).toBe(Date.parse(FIXTURE_COMMIT))
    expect(D.UTC(2026, 0, 5)).toBe(Date.UTC(2026, 0, 5))
    expect(new D() instanceof D).toBe(true)
    expect(new D() instanceof Date).toBe(true)
  })

  it('returns now as a string when called without new', () => {
    const clock = machineClock(Date.parse('2027-06-01T00:00:00Z'))
    anchorClock(SCREENSHOT_NOW, clock.global)
    const call = clock.global.Date as unknown as () => string
    expect(call()).toBe(new Date(SCREENSHOT_NOW).toString())
  })

  it('keeps the ages the captures show the same as the months go by', () => {
    // What #197 is about: the same commit read "10mo", then "11mo" a month later.
    const ages = [Date.parse('2026-11-20T00:00:00Z'), Date.parse('2026-12-25T00:00:00Z')].map(
      (machine) => {
        const clock = machineClock(machine)
        anchorClock(SCREENSHOT_NOW, clock.global)
        const now = new clock.global.Date()
        return [formatCommitTimestamp(FIXTURE_COMMIT, now), formatRelativeDate(FIXTURE_COMMIT, now)]
      }
    )
    expect(ages[0]).toEqual(ages[1])
    expect(ages[0][0]).toMatch(/^10mo /)
    // Far enough back that the sidebar shows a date, not "N days ago".
    expect(ages[0][1]).not.toMatch(/ago|Today|Yesterday/)
  })

  it('puts the anchor well after every pinned commit date', () => {
    expect(SCREENSHOT_NOW - Date.parse('2026-01-05T12:00:00Z')).toBeGreaterThan(30 * DAY)
  })
})
