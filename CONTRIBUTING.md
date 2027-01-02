# Contributing to Meguri

Thanks for your interest in contributing! Meguri is a personal-scale desktop app,
and contributions of all kinds — bug reports, features, docs, translations — are
welcome. This guide explains the branch model and the workflow for sending a pull
request.

## Start with a conversation

For a new feature or another larger change, please talk with us before sending
a pull request. Share what you'd like to solve and what you have in mind, and
let's agree on the direction together before the implementation starts.

We would much rather shape a feature with you from the beginning than see your
time go into work that later has to change course. A short conversation up
front makes things smoother for both of us.

Where to start depends on how far along your idea is:

- **An idea that is still taking shape**: start a thread in [Ideas] in
  Discussions.
- **A concrete proposal you'd like to implement**: open an [issue][issues].
- **A bug report**: open an [issue][issues].
- **A question about using or building Meguri**: ask in [Q&A] in Discussions.

An idea discussed in Ideas becomes an issue once we agree on the direction;
the issue is where the implementation is tracked and what your pull request
links to.

You are welcome to send a pull request directly for:

- Bug fixes
- Documentation and translation updates
- Small, self-contained improvements
- A tour of a feature that has none yet: the pet explains it in a few steps, and
  adding one takes little more than writing the text. See
  [docs/tours.md](docs/tours.md)

If you're not sure whether your change counts as larger, starting a discussion
or opening an issue is always welcome. Issues labelled
[`good first issue`](https://github.com/zabuton-app/meguri/labels/good%20first%20issue)
are meant for a first contribution, if you'd like to help but don't have a
change in mind yet. See [Labels](#labels) for what each label means.

## Network access

Meguri works offline by default, and that stays one of its defining traits
(see [Privacy](README.md#privacy)). A feature that needs the network is
welcome when it is worth it, but it has to meet all of the following and the
zabuton series' [13 Network Features](https://github.com/zabuton-app/guidelines/blob/main/13-network.md).
Please check an idea against them before you propose or build it.

These rules apply to every network feature, whether it makes requests to a
service or accepts connections from the user's other devices.

- **User data goes only where the user sends it.** It never goes to the
  Meguri project or any third party. A request to a service sends no file
  names, paths, tags, search queries, playback history or anything derived
  from them. A feature that accepts connections sends only to devices the
  user paired, and only what the user shared. No telemetry, analytics or
  usage reporting.
- **Off until the user turns it on.** The feature makes no request and
  accepts no connection until the user enables it, and the setting says what
  is sent and where.
- **The renderer stays off the network.** Requests are made and connections
  accepted by the main process. The renderer's Content Security Policy in
  [index.html](index.html) limits `connect-src` to the app itself and the
  local media server on `127.0.0.1`; do not widen it. Media from another
  device must be relayed by the main process through that server, so the
  policy still does not need widening.
- **What arrives from the network is untrusted input.** In an Electron app, a
  single XSS in the renderer can reach the IPC that reads and edits local
  files. Validate a response or a request before it reaches the renderer or
  the database, and describe this threat model in the issue. It has to be
  maintained for as long as the feature exists, not just designed once.
- **An offline alternative comes first.** When a local approach meets the
  same need, such as reading a sidecar file next to the media instead of
  querying an online service, use it.

Opening a link in the user's browser, such as **Report on GitHub** in the crash
report dialog, is not a request made by Meguri and is outside these rules.

### Accepting connections from other devices

A feature that lets the user's phone or another computer open the library
also follows the chapter's
[Accepting connections from other devices](https://github.com/zabuton-app/guidelines/blob/main/13-network.md#accepting-connections-from-other-devices)
section. In short:

- The user chooses which workspaces to share; none are shared by default.
- It listens only on private addresses and Tailscale's ranges, unless the
  user separately opts in to public addresses after a warning.
- Pairing is a one-way grant: each paired device has its own credential, and
  the host can list and revoke each one.
- Every request is authenticated, and encrypted by default. Plain HTTP is
  allowed only on a private LAN, after the user turns it on with a warning,
  and never on public addresses.
- It listens on a fixed port the user can change, and the settings show the
  addresses and port it listens on.
- Responses carry no absolute paths of the host, nothing from a workspace
  that is not shared, and nothing read from another device.

### The update check

The update check is the one named exception to "off until the user turns it
on". It is on by default so that users learn about new releases, including
security fixes, without having to look. It sends nothing but the app name and
version, and it can be turned off in **Settings → App → Updates**. The
[Privacy](README.md#privacy) section describes exactly what it does.

The exception covers the update check only. A new feature does not become on
by default by pointing at it.

## Labels

Issues and pull requests are labelled along a few independent axes. An issue
usually has one type label, one or two `area:` labels, a `feature:` label when
it belongs to a feature tracked across several issues, and a `status:` label
when something has to happen before the work can start. A pull request under
review has a `status:` label that says whose turn it is. Even the labels whose
meaning seems obvious are listed here, so everyone reads them the same way.

### Type

- `bug`: something does not work as intended.
- `enhancement`: a new feature, or an improvement to an existing one.
- `documentation`: a change to the README or `docs/` only.
- `question`: a question rather than a change; more information is requested.

### Area

Where in the code the change lands. These follow the directory layout, so the
label tells you where to start reading.

- `area: ui`: renderer views and components under `src/`, themes,
  accessibility.
- `area: player`: playback UI and behaviour: the video player, the Player
  route, audio.
- `area: scan`: scanning, folder watching and move detection (`scan.ts`,
  `scanManager.ts`).
- `area: db`: schema, queries, the query worker, full-text search, the
  cross-workspace (`All`) merge.
- `area: media-server`: the local media server (`server.ts`), ffmpeg remux and
  transcode, thumbnail serving.
- `area: ipc`: the IPC boundary: `shared/ipc`, the preload script, the
  renderer IPC client.
- `area: app`: main-process foundation: config, tray, updater, CSP,
  permissions.
- `area: i18n`: the translation mechanism and the locale files.
- `area: tests`: test infrastructure and E2E tests.
- `area: ci`: GitHub workflows, builds, releases, store submission.
- `area: deps`: dependency updates.

### Feature

A user-facing feature whose work spans several areas. Add it alongside the
`area:` labels, so all the issues about one feature can be found together.

- `feature: subtitles`: embedded subtitles: track selection, extraction and
  display.

### Status

What has to happen before the work can start. An issue without a `status:`
label is ready to be worked on.

- `status: needs repro`: found by reading the code and not yet reproduced in
  the running app. Reproduce it first; if you can't, say so in the issue. A
  fix should come with a test or reproduction steps.
- `status: needs design`: the scope or design is not settled. Join the
  discussion in the issue instead of sending a pull request.
- `status: blocked`: waiting on another issue or pull request, named in the
  issue.
- `status: proposal`: a suggestion from a contributor, waiting for a
  maintainer decision.
- `on hold`: paused on purpose until there is demand or an external blocker is
  resolved.

On a pull request, the `status:` label says whose turn it is. It has one of
these at a time, and a pull request nobody has reviewed yet has neither.

- `status: in review`: a maintainer is reviewing it, or will review the
  changes you pushed or the reply you gave. Nothing is needed from you.
- `status: changes requested`: a maintainer has reviewed it and is waiting for
  you to address the feedback, given in a review or in a comment. Push your
  changes or reply, and it goes back to `status: in review`.

### Other

- `good first issue`: small and well scoped, with the files to change named in
  the issue. These are meant for people who haven't had a pull request merged
  in Meguri yet. Please work on one at a time: have at most one open pull
  request for a `good first issue`, and pick up the next one only after it is
  merged or closed. Once your first pull request is merged, move on to issues
  labelled `help wanted` and leave these for the next newcomer. Please leave a
  short comment when you pick one up so two people don't work on the same
  issue; there's no need to wait for a reply before you start. If an issue was
  claimed but has seen no activity for two weeks, feel free to take it over.
- `help wanted`: the maintainers would welcome help with this one.
- `performance`: about speed, memory or resource use. Can be combined with any
  area.
- `dependencies`: added by Dependabot to its dependency update pull requests.
- `javascript`: added by Dependabot to pull requests that update JavaScript
  packages.
- `duplicate`: the same issue or pull request already exists; the original is
  linked.
- `invalid`: not a valid report or change, for example a misunderstanding or a
  change unrelated to Meguri.
- `wontfix`: understood, but will not be worked on, with the reason given in
  the issue.

## Branching model

Meguri follows a simple **GitHub Flow**:

- `main` is the single long-lived branch and is always kept in a releasable state.
- All work happens on short-lived topic branches cut from `main`.
- Changes land on `main` exclusively through pull requests.

There is no `develop` or `release` branch. Releases are marked with tags
(see [Releases](#releases)), not branches.

### Branch naming

Topic branch names are not enforced, but a `type/short-description` style keeps
things readable:

| Prefix      | Use for                                    |
| ----------- | ------------------------------------------ |
| `feat/`     | New features                               |
| `fix/`      | Bug fixes                                  |
| `docs/`     | Documentation changes                      |
| `chore/`    | Tooling, dependencies, maintenance         |
| `refactor/` | Internal refactors with no behavior change |

Example: `feat/scene-bookmark-export`.

## Sending a pull request

External contributors work through a fork:

1. **Fork** this repository to your own account.
2. Clone your fork and create a topic branch from `main`:

   ```bash
   git switch -c feat/my-change
   ```

3. Make your changes, then run the checks locally (see [Development](#development)).
4. Push the branch to your fork and open a pull request.
5. **Target the `main` branch** of this repository. `main` is the default branch,
   so it is preselected as the PR base — please keep it as the base.

A few notes:

- For a new feature or another larger change, please link the issue where we
  discussed the direction (see [Start with a conversation](#start-with-a-conversation)).
- Keep each PR focused on a single concern; smaller PRs are easier to review.
- Pull requests are merged with **squash merge**, so your branch can contain as
  many work-in-progress commits as you like — they will be collapsed into one.
- CI (type check + tests) runs automatically on every pull request, including
  PRs from forks. Please make sure it passes.

## Development

Requirements: Node.js 22.22+, Python 3 and a C/C++ toolchain (`make` and a
compiler; on Windows, the Visual Studio C++ build tools). `npm install` runs
`electron-builder install-app-deps`, which always runs node-gyp for
better-sqlite3, even though the package ships prebuilt binaries.

```bash
npm install        # postinstall prepares native dependencies for Electron
npm run dev        # start in development mode
```

No extra install flags are needed. `package.json` carries an `overrides` entry
that pins the `react` peer of `@emoji-mart/react` to the version the root project
uses, and that alone is enough: `npm install` and `npm ci` both succeed on React
19, including under `--strict-peer-deps`. Do not add `--legacy-peer-deps`, which
would relax peer resolution for every dependency rather than this one.

The override is load-bearing. `@emoji-mart/react` was last published in 2023 and
still declares a peer range of `^16.8 || ^17 || ^18`, so removing the entry makes
`npm install` fail with `ERESOLVE` on React 19. Note that `package-lock.json`
keeps recording that original range — it mirrors the package's own metadata,
while `overrides` is applied when the dependency graph is resolved, so the
recorded range is not what installs are checked against.

The package itself is safe on React 19: its implementation only uses `useRef`,
`useEffect` and `createElement`, none of which changed. Keep the override until
upstream ships a release that accepts React 19.

Before opening a pull request, run the same checks CI runs:

```bash
npm run typecheck     # type-check src, electron and e2e
npm test              # run the test suites (core, then renderer)
npm run lint          # ESLint
npm run format:check  # Prettier (npm run format to fix)
```

See [Architecture](README.md#architecture) in the README for the overview, and
[docs/](docs/README.md) for the full developer architecture reference (process
boundaries, IPC, data model, media pipeline, renderer, build/CI).

### An initial folder

Folders are added from within the app (the "+" in the left sidebar). To
provide one at startup, set it in an environment variable; once added, it is
kept in the settings:

```bash
MEGURI_ROOT=/path/to/media npm run dev
```

### Trying changes without touching your own library

Development mode uses the same data directory as the installed app (see
[Where Data Is Stored](README.md#where-data-is-stored)), so a branch that
changes the database writes to your real library, tags, notes and settings. To try such a
branch safely, give Electron a throwaway profile with `--user-data-dir`:

```bash
npm run dev -- -- --user-data-dir=/tmp/meguri-dev
```

The first `--` passes the rest to `electron-vite`, and the second passes
`--user-data-dir` on to Electron. The app starts with an empty library and no
workspaces; add a folder to try it on. Delete the directory to start over.

### Docker development mode

```bash
docker compose up --build dev
```

The Docker dev container seeds its initial workspace list from
`samples/config.json` into the persisted app data volume on first run. To
reset a local Docker workspace back to the sample state, remove the Docker
volume or run the seed step with `MEGURI_SEED_SAMPLE_CONFIG=force`.

To try the subtitle features, generate sample videos with embedded subtitle
tracks into `samples/subtitles/` (with the bundled ffmpeg; Git ignores the
videos):

```bash
node scripts/dev/make-subtitle-samples.mjs [output-dir]
```

The seeded workspaces do not include that folder: in the container, add
`/media/library/subtitles` as a workspace, or open it with
`MEGURI_ROOT=samples/subtitles npm run dev`.

### Building packages

```bash
npm run build      # build main / preload / renderer
npm run dist       # this platform's packages (electron-builder; see [Download](README.md#download))
```

### End-to-end tests

E2E tests (Playwright + Electron). Builds the app first, then launches the
packaged main process against fixture media in `e2e/fixtures/media/`. Run them
under virtual framebuffers (Linux, needs `Xvfb`; each Playwright worker gets its
own display) so no windows appear on your desktop; CI runs the same script:

```bash
npm run test:e2e:headless
```

To watch the app while debugging, run on the current display instead:

```bash
npm run test:e2e
```

The tests launch the Electron app, not Playwright's browsers, so CI installs no
Playwright browsers. On a fresh Ubuntu/Debian machine that lacks the libraries
Electron needs, `npm run test:e2e:install` pulls them in.

### The user guide

The user guide is a [VitePress](https://vitepress.dev/) site in `guide/`,
published at <https://zabuton-app.github.io/meguri/guide/>. It is a package of
its own, so the app's `npm install` does not install it:

```bash
npm --prefix guide install
npm --prefix guide run dev     # preview at http://localhost:5173/meguri/guide/
npm --prefix guide run build   # fails on a dead link
npm --prefix guide run check   # every language has every page; old links resolve
```

Each page is one Markdown file. English is at the top of `guide/`, and each
language (`ja`, `zh-CN`, `ko`, `fr`, `es`) has a folder with the same file
names. To add a page:

1. Write `guide/<slug>.md` in English, and the same file in every language
   folder.
2. Add the slug to `SECTIONS` in `guide/.vitepress/sidebar.mts`, where it should
   appear in the sidebar.
3. Add the page's title to `pages` in each `guide/.vitepress/labels/<lang>.mts`.

A pull request that changes the guide changes it in all six languages. If you
can only write English, send it in English: a maintainer adds the translations
to the same pull request before it is merged. Words that appear in the app
(menus, buttons, settings) follow the app's own translations in
`src/i18n/locales/`.

### Translated READMEs

`docs/readme/README.<lang>.md` are short versions of the [README](README.md) in
the same five languages. They cover the introduction, the main features, the
downloads and the key points of privacy, and link to the guide and the English
README for the rest. A change to one of those parts of the README changes the
translations too; other changes do not need to. As with the guide, you can send
it in English only and a maintainer adds the translations.

## Releases

Releases use **Semantic Versioning** with a `v` prefix and an annotated tag:

```bash
git tag -a v1.2.0 -m "Release v1.2.0"
git push origin v1.2.0
```

- `MAJOR` — incompatible / breaking changes
- `MINOR` — backward-compatible feature additions
- `PATCH` — backward-compatible bug fixes

Pushing a `v*` tag triggers the release build workflow
([.github/workflows/build.yml](.github/workflows/build.yml)), which produces the
distributable packages for Linux, Windows, and macOS. Tagging and releasing is
done by maintainers.

### Testing release candidates

Before some releases, a release candidate (`vX.Y.Z-rc.N`) is published as a
pre-release on the [releases page](https://github.com/zabuton-app/meguri/releases).
The app never offers it as an update. To hear about one:

- subscribe to the [releases feed](https://github.com/zabuton-app/meguri/releases.atom),
  which lists release candidates as well as stable releases, or
- on GitHub, choose **Watch → Custom → Releases** on the repository to be
  notified about published releases.

The notes of each release candidate say what to test and where to report what
you find.

An installed release candidate uses the same data directory as the stable app.
To keep it away from your own library, start it with
`--user-data-dir=<an empty folder>` and add a copy of your media.

A release candidate runs under the version number of the release it leads to, so
the app does not tell you about the next candidate or that stable release.
Install those by hand from the releases page.

## License

By contributing, you agree that your contributions will be licensed under the
[MIT License](LICENSE) that covers this project.

[Ideas]: https://github.com/zabuton-app/meguri/discussions/categories/ideas
[Q&A]: https://github.com/zabuton-app/meguri/discussions/categories/q-a
[issues]: https://github.com/zabuton-app/meguri/issues
