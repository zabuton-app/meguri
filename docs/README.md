# Meguri Developer Documentation

This directory is the architecture reference for people working on Meguri's
source. It explains how the app is put together and why — the mechanisms,
invariants, data flow, and extension procedures behind the codebase.

For what the app is, how to install it, and how to use it, see the top-level
[README](../README.md). This set assumes you have already read it.

## What's here

- [Architecture](architecture.md) — process boundaries, the IPC type system,
  the tray-resident lifecycle, the workspace model, and collections.
- [Other PCs](peers.md) — connecting to another PC's Meguri: pairing and the
  pinned certificate, the peer router, the media relay, and the host's relay
  of its PCs to phones.
- [Data Model](data-model.md) — the SQLite schema, the `meta_key` design that
  makes user metadata durable, the versionless migration scheme, full-text
  search, and the query layer.
- [Media Pipeline](media-pipeline.md) — the scan pipeline (walk → sync →
  thumbnails/metadata) and the local HTTP media server (Range streaming,
  on-the-fly remux, frame previews).
- [Renderer](renderer.md) — the React app: routing, providers, data fetching,
  internationalization, theming, and content zoom.
- [Tours](tours.md) — how to add a tour, in which the pet explains a feature.
- [Note Markdown](note-markdown.md) — which Markdown a file's note and the
  note template read and write, and what changes after a round trip.
- [Build and CI](build-and-ci.md) — npm scripts, the electron-vite build, the
  two-project test setup, packaging, CI, and Docker-based development.
- [Crash Reports](crash-reports.md) — locating dumps and symbolizing native
  crashes from summaries or privately shared minidumps.
- [Overview Video](overview-video.md) — the tour on the download page: what is
  staged, and the credits of its sample media.

For people writing stylesheets rather than code:

- [Theming Meguri with CSS](theming.md) — installing CSS themes, the public
  API for theme files and `custom.css` (color variables, `data-slot`,
  `data-appearance`), contrast guidance, and sample themes.

## Where to start

Read in this order for a top-down picture:

1. [Architecture](architecture.md) — the spine; the other docs cross-reference
   it.
2. [Data Model](data-model.md)
3. [Media Pipeline](media-pipeline.md)
4. [Renderer](renderer.md)
5. [Build and CI](build-and-ci.md)

## Relationship to other docs

| Doc                                   | Audience                        | Role                                                                                    |
| ------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| [README](../README.md)                | Users and first-time developers | What the app is, install, basic usage, and the canonical "Where Data Is Stored" layout. |
| `docs/**` (this set)                  | Contributors                    | How the code works and why — the architecture reference.                                |
| [CLAUDE.md](../CLAUDE.md)             | Claude Code agent               | Concise agent guidance, conventions, and invariants.                                    |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Contributors                    | Branch model, pull-request flow, and releases.                                          |

The top-level [README](../README.md) remains the single source of truth for
install/usage and the on-disk storage layout. These docs link to it rather than
restating it.
