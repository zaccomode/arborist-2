/**
 * The renderer's clock during a capture (#197).
 *
 * The fixtures and the runner pin every commit's date, but the renderer
 * measures ages against its own `Date.now()`, so "10mo" became "11mo" as the
 * calendar moved on and changed hashes in PRs that hadn't touched those
 * screens. The runner passes `SCREENSHOT_NOW` as `ARBORIST_CLOCK_START`. The
 * preload then installs `anchorClock` (src/shared/clock.ts) before any page
 * script runs, so "now" starts there on every run, whatever the machine's
 * clock says.
 */

/**
 * The renderer's "now" when a capture starts. It is a fixed offset after the
 * fixtures' commits (2026-01-05, 09:00 to 12:00 UTC): ten months on, so
 * commit ages read "10mo", and dates in the sidebar are far enough back to
 * show as plain dates rather than "N days ago".
 */
export const SCREENSHOT_NOW = Date.parse('2026-11-05T12:00:00Z')
