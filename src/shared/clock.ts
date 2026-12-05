/**
 * A movable clock for the renderer, used only when the screenshot runner asks
 * for one through `ARBORIST_CLOCK_START` (#197). Commit dates are pinned in
 * the fixtures, but the renderer measures ages against `Date.now()`, so
 * without this "10mo" became "11mo" as the months passed and changed
 * capture hashes in PRs that hadn't touched those screens.
 */

/**
 * Moves `globalObject.Date` so that "now" starts at `startMs` and then runs
 * at real speed. Only `Date` changes. Timers, `requestAnimationFrame` and
 * `performance` are left alone, because the screenshot runner's own waits
 * depend on them. (That is also why this isn't Playwright's `page.clock`, which fakes
 * all of them.) Time keeps running rather than being frozen, so anything
 * that measures an interval with `Date.now()`, such as React Query's
 * staleness or the auto-fetch throttle, behaves as it would for real. A
 * capture takes seconds, which no age shown on screen can resolve.
 *
 * The preload runs it through `contextBridge.executeInMainWorld`, which
 * serialises it, so it must not refer to anything outside its own body.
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
