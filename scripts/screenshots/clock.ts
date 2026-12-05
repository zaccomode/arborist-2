/**
 * The renderer's clock during a capture (#197).
 *
 * The fixtures and the runner pin every commit's date, but the renderer
 * measures ages against its own `Date.now()`, so "10mo" became "11mo" as the
 * calendar moved on and changed hashes in PRs that hadn't touched those
 * screens. The runner installs `anchorClock` in the window before the app
 * renders, so "now" starts at `SCREENSHOT_NOW` on every run, whatever the
 * machine's clock says.
 */

/**
 * The renderer's "now" when a capture starts. It is a fixed offset after the
 * fixtures' commits (2026-01-05, 09:00 to 12:00 UTC): ten months on, so
 * commit ages read "10mo", and dates in the sidebar are far enough back to
 * show as plain dates rather than "N days ago".
 */
export const SCREENSHOT_NOW = Date.parse('2026-11-05T12:00:00Z')

/**
 * Moves `globalObject.Date` so that "now" starts at `startMs` and then runs
 * at real speed. Only `Date` changes. Timers, `requestAnimationFrame` and
 * `performance` are left alone, because the runner's own waits depend on
 * them. (That is also why this isn't Playwright's `page.clock`, which fakes
 * all of them.) Time keeps running rather than being frozen, so anything
 * that measures an interval with `Date.now()`, such as React Query's
 * staleness or the auto-fetch throttle, behaves as it would for real. A
 * capture takes seconds, which no age shown on screen can resolve.
 *
 * It runs through `addInitScript`, which serialises it with `toString()`,
 * so it must not refer to anything outside its own body.
 */
export function anchorClock(
  startMs: number,
  globalObject: { Date: DateConstructor } = globalThis
): void {
  const NativeDate = globalObject.Date
  const offset = startMs - NativeDate.now()
  const now = (): number => NativeDate.now() + offset

  globalObject.Date = new Proxy(NativeDate, {
    // `new Date()` with no arguments is "now". Any other form names its own
    // time, so it passes straight through.
    construct(target, args, newTarget) {
      return Reflect.construct(target, args.length === 0 ? [now()] : args, newTarget)
    },
    // `Date()` called without `new` returns now as a string.
    apply() {
      return new NativeDate(now()).toString()
    },
    get(target, property, receiver) {
      if (property === 'now') return now
      return Reflect.get(target, property, receiver)
    }
  })
}
