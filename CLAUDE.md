# Arborist v2

Cross-platform (macOS + Windows) git worktree manager. Electron + React + TypeScript + Tailwind v4 + shadcn/ui. See README.md for layout and commands.

## Changing dependencies: use npm 11

`package.json` pins `packageManager` to npm 11. Node 22 bundles npm 10, which silently drops the `"libc"` fields from the glibc/musl native packages in `package-lock.json` whenever it rewrites the lockfile (#139). Run lockfile-changing commands through npm 11, e.g. `npx npm@11 install <pkg>`, and check that `grep -c '"libc"' package-lock.json` hasn't dropped. Plain `npm ci` doesn't rewrite the lockfile, so any npm is fine for that.

## UI components: always use the shadcn CLI

Never hand-write components that shadcn provides. `src/renderer/src/components/ui/` is owned by the CLI:

```bash
npx shadcn@latest add <component> --overwrite --yes
```

Then run `npx prettier --write` on the generated files (the CLI emits its own style). ESLint rules the generated code doesn't satisfy are already relaxed for that directory in `eslint.config.mjs` — relax rules there rather than editing generated files, or `--overwrite` will reintroduce the problem.

Plumbing that makes the CLI work here (don't break it):

- `components.json` at the root is hand-authored because `shadcn init` can't detect electron-vite's split config.
- `shadcn apply` (a preset change) runs `init` underneath, which stops at "We could not detect a supported framework" for the same reason. Run it with a throwaway `vite.config.ts` (`export default {}`) at the root, and delete that file afterwards. `shadcn add` doesn't need it.
- The root `tsconfig.json` carries `baseUrl`/`paths` purely so the CLI can resolve the `@/` alias — it compiles nothing (`files: []`). Keep its paths in sync with `tsconfig.web.json`. **Symptom of breakage:** the CLI reports success but writes into a literal `./@/` directory at the repo root.

If the CLI misbehaves, diagnose and fix the plumbing — don't fall back to hand-copying component source.

**One exception, for blocked containers.** Some cloud containers deny `ui.shadcn.com`, where the CLI fetches its registry, and the failure reads as `Request was cancelled`. Confirm it is the network rather than the plumbing (`curl -sS -o /dev/null -w '%{http_code}' https://ui.shadcn.com/r/styles/radix-mira/input.json` returns `000`), then run the CLI through `scripts/shadcn-offline.ts`, with the same arguments you would give it:

```bash
node scripts/shadcn-offline.ts add <component> --overwrite --yes
npx prettier --write src/renderer/src/components/ui
```

Copying a component's source file by hand no longer works. The project uses the `radix-mira` style (#89), and the site generates each style's components from shared sources by applying that style's tokens. The script does the same build from the upstream source tree on GitHub, which is usually reachable, using the installed `shadcn` package's own transforms. It then serves the result locally and points the CLI at it through `REGISTRY_URL`. The CLI does all the writing, npm dependencies included, so a later `--overwrite` from a machine with access is a no-op. It builds from `main`, as the site does; pass `--ref <git ref>` to pin another. It does not cover `shadcn apply`, which also needs the site's per-preset `/init` response.

## Before opening a pull request

Every PR that touches behaviour or UI needs all four of these. Do them in order, before opening the PR, not after review asks for them.

**1. Cover the change with scenarios.** Add or update scenarios in `scripts/screenshots/scenarios.ts` for the UI this change _affects_, which is wider than the UI it edits: a change to a shared component affects every screen that renders one. Capture the states the change actually alters, including the ones that are easy to skip — empty, error, and loading states, and the state partway through a flow. If a change alters a before-and-after, capture both in a single scenario using `shot`.

**2. Unit test the logic.** Run `npm test`, and extend it: a PR that changes behaviour without touching `tests/` is a PR whose behaviour nobody has pinned down. Logic that can live in `src/shared` as a pure function is far cheaper to test there than through the UI, so prefer moving it.

**3. Check for visual regressions.** Regenerate every scenario. PNGs are written to the gitignored `.screenshots/` and never committed. What is committed is `docs/screenshots/manifest.json`, the SHA-256 of every capture by scenario, step and theme, so the regression check is its diff:

```bash
xvfb-run -a npm run screenshot
git diff docs/screenshots/manifest.json   # names exactly which captures changed
```

Each changed hash is a changed image: `<scenario>-<step>-<theme>.png` in `.screenshots/`, or `<scenario>-<theme>.png` for the `""` step of a scenario that never calls `shot`. Then **open each changed PNG and look at it**. The diff says a capture changed, not what changed, so an unreviewed diff here is worth nothing. Every changed image must be either an intended result of this PR or a bug you then fix. An image you can't explain is a regression until proven otherwise — the traps below all produce a plausible-looking wrong image rather than an error, and a `bg-primary` button once came out mid-grey in both themes and read as a real styling bug.

The runner also regenerates the key-screens table in `docs/screenshots/README.md` from the manifest, for scenarios that set `key`, so commit that alongside it.

Captures are deterministic within one environment: re-running a scenario unchanged reproduces byte-identical PNGs, which is what makes this check meaningful. **Across** environments they are not, because font rasterisation differs between macOS and Linux. The committed manifest is generated in the Linux cloud container, so regenerate it there too. Regenerating on macOS will change every hash at once, which is the signature of this problem rather than of a real regression.

**4. Put the screenshots in the PR body.** Upload the captures this change affects and embed them, before and after where there's a meaningful pair:

```bash
node scripts/upload-screenshots.ts --pr <number> .screenshots/<files>
```

Each PR's captures go into a bucket of their own, `arborist-2/screenshots/pr-<number>`, which the first upload creates. So open the PR first and upload with its number, then edit the body to embed them. Don't call the CLI with a `--bucket` of your own: the wrapper is what keeps every PR's captures where the next person will look for them, and the PR number is recorded on each upload as well.

The wrapper runs the image host's CLI, which is vendored in `scripts/vendor/` and pinned by its SHA-256, so it is reviewed like the rest of the repo rather than run as whatever its URL serves that day (#154). Don't download and run it from the image host instead; updating it is its own PR, as `scripts/vendor/README.md` describes.

Paste the markdown exactly as the upload prints it. It starts with `!`; without it GitHub shows a link instead of the image. After saving the PR body, read it back and check the `!` survived: some PR-editing tools strip it from images on outside hosts. A "before" image is `https://cdn.isaacshea.com/i/<hash>.png`, with `<hash>` taken from the base branch's `docs/screenshots/manifest.json`; it is already uploaded, and its URL doesn't depend on any branch or bucket, so an image from before per-PR buckets works the same way. Never commit PNGs.

In a cloud session the token is a network secret that the egress proxy adds to requests to `media.isaacshea.com`; elsewhere, set `CDN_TOKEN`. The upload hashes locally and skips sending anything already stored, so uploading a capture twice is harmless.

## Design reference

`concept.png` at the repo root is the authoritative UI concept (dark theme, two-pane layout: project switcher above the sidebar panel, worktree detail pane at right). Read it whenever making layout or styling decisions — the v2 plan's "UI reference" section describes the same screenshot in prose.

## Previewing UI changes visually

Screenshot the real Electron window. `npm run screenshot` builds, launches the app under Playwright's `_electron`, and writes a dark and a light PNG per scenario into the gitignored `.screenshots/`, recording each one's hash in `docs/screenshots/manifest.json`. Compare the dark captures against `concept.png`.

On Linux, including cloud containers, prefix it with a virtual display:

```bash
xvfb-run -a npm run screenshot                  # every scenario
xvfb-run -a npm run screenshot -- shell         # just the named ones
xvfb-run -a npm run screenshot -- --out /tmp/x  # a preview: PNGs to /tmp/x, manifest untouched
```

This is the full app with preload and IPC, so it's the accurate reference. Prefer it over loading the renderer in a browser.

### Capturing a state other than the opening screen

Add a scenario to `scripts/screenshots/scenarios.ts` rather than editing the runner. A scenario names the output and optionally supplies `drive`, which receives the Electron window as a Playwright page, so anything the e2e tests can do — click, type, hover, drag — is available:

```ts
{
  name: 'project-switcher-open',
  description: 'The project switcher menu, expanded.',
  drive: async (window) => {
    await window.getByRole('button', { name: 'No project' }).click()
    await window.getByRole('menu').waitFor({ state: 'visible' })
  }
}
```

Wait on the end state, as above, rather than sleeping: a capture that races the UI it is showing fails intermittently and is easy to mistake for a styling bug. That includes anything that arrives on its own schedule after the element you just waited for, such as an async hint under a field, or the project still loading behind a dialog you opened straight after adding it (the `addProject` helper waits for that). A race doesn't always fail: it can just change the manifest hash on some runs, so check a new scenario by running it a few times with `--out` and comparing the PNGs. A run with `--out` leaves `docs/screenshots/manifest.json` and the README table alone, so only a run without it records hashes; `npm test` fails if the manifest's scenarios or the key-screens table drift from `scenarios.ts`. Each scenario gets its own Electron launch and a throwaway `--user-data-dir`, so captures can't leak state into each other or depend on whatever is already stored on the machine.

### Capturing several points in one flow

`drive` receives a second argument, `shot`, which captures the window as it currently stands. A before and an after belong in **one** scenario rather than two, since they share the setup that got the app there:

```ts
{
  name: 'create-worktree',
  description: 'The worktree list either side of creating one.',
  drive: async (window, shot) => {
    await shot('before')
    await window.getByRole('button', { name: 'New worktree' }).click()
    await window.getByLabel('Branch').fill('feature/thing')
    await shot('dialog-filled')
    await window.getByRole('button', { name: 'Create' }).click()
    await window.getByRole('listitem').filter({ hasText: 'feature/thing' }).waitFor()
    await shot('after')
  }
}
```

Each call writes `<scenario>-<step>-<theme>.png`, so the example produces six images. A scenario that never calls `shot` is captured once at the end, as `<scenario>-<theme>.png`. Reusing a step name within a scenario is an error rather than a silent overwrite.

Eight things the runner handles that are easy to get wrong in a hand-rolled capture. All eight produce a plausible-looking wrong image rather than an error, which is the dangerous kind:

- **Wait for the theme class, not just `emulateMedia`.** `main.tsx` mirrors `prefers-color-scheme` onto a `.dark` class from a change listener, so the class lands a tick after `emulateMedia` resolves.
- **Turn off CSS animations and transitions for the whole session.** The runner injects a stylesheet that sets both to `none`, because captures show end states. Chromium rasterises a layer being scaled (a dialog or palette zooming in) at the intermediate scale and only re-rasterises it at the final scale lazily, so whether a capture caught that was a race. Nothing in the DOM shows it, and a handful of captures flipped between two renderings a few anti-aliased pixels apart. The two points below are kept as a backstop for script-driven animations the stylesheet can't reach.
- **Pin the date of commits the app makes.** The runner launches with fixed `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE`, so a commit or stash made through the UI gets the same sha every run, rather than one taken from the clock.
- **Anchor the renderer's clock.** Pinned commit dates aren't enough on their own: the renderer measures ages against its own `Date.now()`, so "10mo" became "11mo" a month later and changed hashes in PRs that hadn't touched those screens (#197). The runner sets `ARBORIST_CLOCK_START` to `SCREENSHOT_NOW` (`scripts/screenshots/clock.ts`), and the preload installs `anchorClock` (`src/shared/clock.ts`) before any page script runs, so "now" starts there on every run. Registering a Playwright init script after launch instead races the first page load. Only `Date` moves; timers and `requestAnimationFrame` stay real, so the waits below still work.
- **Screenshot with `animations: 'disabled'`.** Buttons carry `transition-all`, so a theme swap animates their colours. Capturing mid-transition renders a blend of both themes — a `bg-primary` button came out mid-grey in both schemes, which reads as a styling bug that isn't there.
- **Wait for the colour transitions to finish, as well.** `animations: 'disabled'` does not save every element: a textarea carries `transition-[color]`, so after a theme swap its own text fades from one theme's colour to the other's, and a capture in between shows a note as near-invisible against the new background — an empty-looking box rather than an obviously wrong colour. The runner waits for every `CSSTransition` to stop running, and excludes animations, since a spinner never finishes.
- **Park the pointer after clicking.** It otherwise rests on whatever was clicked and the capture picks up its `hover:` styling: the ping button measured RGB 209 hovered against 229 at rest. Set `keepPointer` on the scenario to capture a hover state deliberately.
- **Wait for `#root > *`.** The window is created with `show: false` and revealed on `ready-to-show`, so capturing earlier catches a blank frame.

### Running the app in a container

`npm run dev` works, but needs both a virtual display and the sandbox disabled, because Electron refuses to run as root:

```bash
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run dev
```

Without `ELECTRON_DISABLE_SANDBOX` Electron aborts with `Running as root without --no-sandbox is not supported`, and because electron-vite supervises the Electron process, that takes the renderer server down with it. Expect GPU and IPv6 socket errors in the log; they're noise from the headless environment, not failures. `npm run test:e2e` needs the same `xvfb-run` prefix, but not the env var, since Playwright passes `--no-sandbox` itself.

Falling back to the renderer in a browser (electron-vite also serves it at http://localhost:5173) only verifies layout: there's no preload, so `window.arborist` is undefined and any IPC-backed interaction errors.

If port 5173 is busy, check for an orphaned process from a previous run (`lsof -nP -iTCP:5173 -sTCP:LISTEN`). Killing the electron-vite CLI does not always kill the Electron app it spawned — `pkill -f "arborist-2/node_modules/electron/dist"` cleans up the leftover app.
