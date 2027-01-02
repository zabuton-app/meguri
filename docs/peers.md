# Other PCs (peers)

Meguri can open the shared workspaces of another PC's Meguri, read-only. The
other PC runs the same HTTPS host that serves phones (see
[Remote access](architecture.md#remote-access)); this PC connects to it as a
client. In this document the PC that serves is the **host** and the PC that
connects keeps a **peer** record for it. The same PC can be both at once.

The feature is **off by default**. The switch is `peers.enabled` ("Connect to
other PCs"); while it is off no peer is contacted and no request goes out. It
never writes to the other PC: browsing, searching and playing only.

The code is in three places:

- `electron/peers/` is the client side: pairing
  ([pairPeer.ts](../electron/peers/pairPeer.ts)), the HTTPS client
  ([client.ts](../electron/peers/client.ts)), the status monitor
  ([monitor.ts](../electron/peers/monitor.ts)), the IPC router
  ([router.ts](../electron/peers/router.ts)), the media relay
  ([media.ts](../electron/peers/media.ts)), downloads
  ([download.ts](../electron/peers/download.ts)), the config writers
  ([config.ts](../electron/peers/config.ts)) and the token sealing
  ([tokenCipher.ts](../electron/peers/tokenCipher.ts)).
- `electron/remote/` is the host side, shared with phones. Peers add the device
  kind, the PC pairing code and, for phones, the relay to the host's own peers
  ([peerShare.ts](../electron/remote/peerShare.ts)).
- [electron/ipc/peers.ts](../electron/ipc/peers.ts) holds the Settings
  channels (`peers_*`, `peer_*`), and
  [electron/ipc/remoteAccess.ts](../electron/ipc/remoteAccess.ts) the host's
  `remote_peer_code_start`. Everything is wired up in `startApp()`
  ([app.ts](../electron/app.ts)).

## Pairing and trust

### The pairing code

The host's Settings → Remote access shows **Pair another Meguri**
([PairAnotherMeguri.tsx](../src/routes/Settings/PairAnotherMeguri.tsx)), which
calls `remote_peer_code_start`. It starts a one-time secret and returns a text,
`meguri-pair:` plus base64url JSON ([peerCode.ts](../shared/peerCode.ts)):

- `v` (always `1`; another value is refused as `version`);
- `name`, the host's name (`os.hostname()`, cut to `PEER_NAME_MAX`, 64);
- `addresses`, the IP addresses the host listens on. Never the Tailscale name,
  which would present Tailscale's certificate instead of the pinned one;
- `port`, `secret`, `fingerprint` (the host certificate's SHA-256 fingerprint)
  and `expiresAt`.

The user carries the text to the other PC by any means and pastes it under
**Add a PC** in the same Settings tab
([AddPcDialog.tsx](../src/routes/Settings/AddPcDialog.tsx)).
`peer_code_inspect` decodes it without contacting anyone: the name, the number
of addresses, the expiry, and `knownPeerId` when a stored peer has the same
fingerprint, so the dialog can offer to replace that pairing. Pasted text may
be wrapped or end a sentence; whitespace and trailing `.` or `,` are stripped
before decoding.

The secret comes from a `PairingCodes`
([pairing.ts](../electron/remote/pairing.ts)): one live secret, five minutes,
dropped when redeemed (wrong secrets do not drop it). The host keeps **two**
instances, `pairing` for the phone's QR code and `peerPairing` for PC codes, so
a phone code and a PC code can be live at once. Turning remote access off
clears both.

### Pairing

`peer_add` is refused while the switch is off. Otherwise `addPeer`
([pairPeer.ts](../electron/peers/pairPeer.ts)) calls `POST /api/pair` with the
secret and this PC's name, as a phone does. The host tries the phone code
first, then the PC code; **which code matched decides the device's `kind`**
(`phone` or `pc`), never the request. The host answers with a device token in
the `meguri_token` cookie and stores only its hash
([tokens.ts](../electron/remote/tokens.ts)).

The code is spent once the host has answered, so `addPeer` stores the peer
before anything else can fail. On a re-pairing (`replaceId`, or a stored peer
with the same fingerprint) it keeps the peer's ID, name, workspaces,
collections and `collapsed` flag. It then reads the host (`readHost`: `hello`
and `workspaces_list`) to fill in the address list, the port and the
workspaces; a failure there is logged, and the check that `peer_add` starts
right after (`monitor.check(id, true)`) tries again.

A failed pairing is one of `format`, `version`, `expired`, `unreachable` (with
the addresses tried), or `rejected` (a wrong secret, or a wrong certificate:
something else answered at the code's address).

### Device kinds

`RemoteDevice.kind` ([appConfig.ts](../electron/core/appConfig.ts)) is
`"phone"` or `"pc"`; devices stored before PCs could pair are phones. The host
treats both alike for its own workspaces. The kind matters for one thing: only
a `phone` is relayed to the host's own peers (see
[The phone relay](#the-phone-relay)). Both kinds appear in the host's
**Paired devices** list and are revoked there.

### The pinned certificate

The host's certificate is self-signed and names no address
([cert.ts](../electron/remote/cert.ts)), so no chain or name check could pass.
`PeerClient` connects with `rejectUnauthorized: false` and compares
`fingerprint256` with the stored fingerprint on `secureConnect`, before a byte
of the request is sent. A mismatch on one address moves on to the next (a
stale address may now belong to another machine); only when no address passes
does the call fail with `cert_changed`. The user then pairs again.

### What is stored

Each peer is a `PeerRecord` ([appConfig.ts](../electron/core/appConfig.ts)) in
the `peers` setting of the library database (`items`, next to `enabled`; see
[App settings](data-model.md#app-settings)). It is written only through
[config.ts](../electron/peers/config.ts), each writer going through
`updateConfig()` and changing only `peers`.

| Field             | Content                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `id`              | A UUID made at pairing; the `peerId` in remote workspace IDs.                            |
| `name`            | The host's name from the code, renamable on this PC (`peer_rename`, 1 to 64 characters). |
| `addresses`       | IP addresses only, at most 16, no zone ID (`peerAddresses`).                             |
| `port`            | 1024 to 65535 (`isPeerPort`).                                                            |
| `fingerprint`     | The pinned certificate fingerprint.                                                      |
| `lastGoodAddress` | The address that answered last; tried first.                                             |
| `token`           | `{ scheme, value }`, sealed by `tokenCipher`.                                            |
| `workspaces`      | The host's shared workspaces: `{ id, name, emoji? }`, `id` the host's own hex ID.        |
| `collections`     | The host's listed collections: `{ id, name, emoji?, locked, count }`, never their items. |
| `lastConnectedAt` | Unix seconds of the last successful check.                                               |
| `collapsed`       | Whether the rail group is collapsed.                                                     |

What a host says about itself is checked the same way when it answers
(`readHost`) and when the record is read back (`parsePeer`): a workspace ID must
be 1 to 32 hex characters, a collection ID a lowercase UUID or `watch-later`,
names are cut to 200 characters, and an emoji longer than 16 is dropped. A
hostile or buggy host cannot make this PC dial an arbitrary name or fill its
settings.

The token is sealed by `electronTokenCipher`
([tokenCipher.ts](../electron/peers/tokenCipher.ts)): with Electron's
`safeStorage` (`scheme: "safe"`, base64) when that is real encryption, and as
plain text (`scheme: "plain"`) when it is not: `safeStorage` unavailable, or on
Linux the `basic_text` backend, whose fixed key protects nothing. The cipher is
made only after `app.whenReady()`, since `safeStorage` reports no encryption
before it. A token sealed as plain stays so, and Settings shows a notice
(`PeersState.encrypted` is false while any token is plain). A sealed token that
no longer opens makes the peer `unauthorized`.

What leaves main for the renderer is `PeersState` and its `PeerView`s
([schema.ts](../shared/ipc/schema.ts)), built by `peerViews`
([peers.ts](../electron/ipc/peers.ts)): no token, address or fingerprint, and
workspace and collection IDs already in their remote form.

## Connection and status

### The client

[PeerClient](../electron/peers/client.ts) speaks to the host's HTTPS server.
It tries `lastGood` first, then the other addresses in order, and moves on
only while no address has passed the pin: once one has, the host is reached,
and sending the request elsewhere would only make it do the work twice. Each
address gets 8 seconds to connect, handshake and pass the pin; a call or a media
request then waits up to 60 seconds for its response headers (a call's body
gets as long again, a media body has no limit). An answer body over 16 MiB is
`bad_response`.

- `hello()` is `GET /api/hello`. With a valid token the host also answers its
  current addresses and port; without one it answers only `protocol`. `503`
  (remote access off) and `403` (address not allowed) are `offline`.
- `pair()` is `POST /api/pair`.
- `call(channel, hostWorkspaceId, input)` is `POST /api/call/<channel>` with
  `Authorization: Bearer <token>` and `X-Meguri: 1`. `401` is `unauthorized`,
  `404` `not_found`, any other non-200 `bad_response`.
- `media(path, headers)` returns the host's response as it is.

Failures are a `PeerError` with one of `offline`, `unauthorized`,
`cert_changed`, `host_old`, `client_old`, `not_found`, `bad_response` or
`timeout`.

One client per peer is kept (`peerClients`), so the last good address carries
over from one call to the next. It is rebuilt when the record's addresses,
port, fingerprint or sealed token change, and dropped when the peer is removed.

### The monitor

[PeerMonitor](../electron/peers/monitor.ts) keeps each peer's status in memory
(it is not stored). A check is `readHost`: `hello`, then `workspaces_list`. A
successful one stores the host's addresses (kept when it names none), port,
last good address, workspaces, collections and `lastConnectedAt`, and fires
`peers:changed` when the status or a stored field changed.

A check runs:

- for every peer when the monitor starts and when the switch turns on;
- after a pairing, as `fresh`: the running check, made with the old token, is
  superseded and its result dropped;
- on `peer_check` (Settings' "Check again"), and when the rail expands a
  collapsed PC that is `offline`;
- when a forwarded answer names a workspace the record lacks
  (`onForeignWorkspace`);
- when a reported failure is `offline` or `not_found` (unless the peer is
  already offline);
- every 30 seconds for each peer that is `offline` or still `checking`.

A check that is already running answers a second request for the same peer. A
result is dropped when the peer was removed or the switch turned off while the
host answered.

The router, the media relay and downloads report their failures with
`report(peerId, failure)`. Only a failure that says something about the peer as
a whole changes its status. `unauthorized`, `cert_changed`, `host_old` and
`client_old` are taken as they are. `offline` starts a check instead, so a
network blip does not swap the view for the offline screen. `not_found` also
starts a check, since the host may have stopped sharing a workspace.
`bad_response` and `timeout` fail the one call and leave the status alone.
Within a check itself any failure that is not about the peer counts as
`offline`.

### Statuses

`PeerStatus` ([schema.ts](../shared/ipc/schema.ts)):

| Status         | Meaning                                                          | Retried                |
| -------------- | ---------------------------------------------------------------- | ---------------------- |
| `checking`     | Not settled since the app started.                               | Every 30 s             |
| `online`       | The last check succeeded.                                        | On a reported failure  |
| `offline`      | No address answered, or the host has remote access off.          | Every 30 s             |
| `unauthorized` | The host revoked this PC (`401`), or its token cannot be opened. | No: waits for the user |
| `cert_changed` | No address presented the pinned certificate.                     | No: pair again         |
| `host_old`     | The host's `REMOTE_PROTOCOL` is lower than this PC's.            | No: update the host    |
| `client_old`   | The host's `REMOTE_PROTOCOL` is higher than this PC's.           | No: update this PC     |

Settings and the rail show these through `statusText`
([remote.ts](../src/lib/remote.ts)): "Access was removed" for `unauthorized`,
"Its certificate changed" for `cert_changed`, and "Update Meguri on that PC" or
"on this PC" for the version mismatch.

### Protocol version

`REMOTE_PROTOCOL` and `REMOTE_SCHEMA_HASH` live in
[protocol.ts](../electron/remote/protocol.ts). Only the version crosses the
wire: `hello` returns it, and `PeerClient.hello()` refuses any other number
(`host_old` when lower, `client_old` when higher). There is no negotiation and
no range: both PCs must speak the same version. The phone page always comes
from the host it talks to, so the version only matters between PCs.

`REMOTE_SCHEMA_HASH` is never sent. It is the SHA-256 of the JSON Schema of
every `REMOTE_CHANNELS` entry's input and output, except the `write` and `phoneOnly`
ones, which only phones call, and `protocol.test.ts` fails
when the code's hash differs from the recorded one, so the wire contract cannot
change by accident. When it changes, record the new hash, and raise
`REMOTE_PROTOCOL` if a release has already shipped the current number.

`POST /api/pair` does not check the version: a PC can pair with a host of
another version, and the check that follows marks it `host_old` or
`client_old`.

## Workspace IDs

A peer's workspace is addressed as `remote:<peerId>:<hostId>`
(`remoteWorkspaceId` and `parseRemoteWorkspaceId` in
[workspaceIds.ts](../shared/workspaceIds.ts)):

- `peerId` is the peer record's UUID;
- `hostId` is the workspace's own ID on the host (hex), `__all__` (`ALL_ID`)
  for the host's All, or `collection:<id>` for one of the host's collections,
  where `<id>` is a lowercase UUID or `watch-later` (`isCollectionId`).

`parseRemoteWorkspaceId` rejects anything else, so an ID cannot smuggle in a
path. The renderer only ever holds these IDs, never an address or a token.
`MAX_WORKSPACE_ID` (128) caps any workspace or collection ID crossing IPC; it
leaves room for the longest remote ID, a collection's
(`remote:` + UUID + `:collection:` + UUID, 91 characters).

A PC's **All** (`peerViews` sets `allId`) exists while its record has two or
more workspaces, as on the host itself. Its **collections** are those the
host's `workspaces_list` listed: a collection is listed when it has a file in a
shared workspace, Watch Later even when empty, and none when nothing is shared
(`sharedCollections` in [shared.ts](../electron/remote/shared.ts)). The record
keeps only their `count`; the files come from the host on each call, filtered
to its shared workspaces.

The active workspace can be a remote one. `workspace_switch` accepts a remote
ID only while the switch is on and the stored record names it
(`sharesWorkspace` in [peers.ts](../electron/ipc/peers.ts)); nothing is
scanned. It is stored as is in the workspace config and read back with
`Workspaces.activeRemote()`. `leaveRemote()` moves to the first local workspace
when the peer is removed, when the switch turns off, and at startup when the
stored peer or its workspace is gone or the switch is off. While the app runs,
a PC that stops sharing the open workspace does not move the view; the
renderer shows a state screen instead (see [Renderer](#renderer)).

## Routing

The renderer calls the same IPC channels for a remote workspace as for a local
one. `handle()` ([ipcHandler.ts](../electron/core/ipcHandler.ts)) validates the
input, then asks the peer router ([router.ts](../electron/peers/router.ts)),
installed with `installPeerRouter()`. It runs the local handler only when the
router answers `null`, so a local call never waits on a peer.

### Route classes

`PEER_ROUTES` has an entry for every channel, typed over `ChannelName`, so a
new channel fails typecheck until it is classified; a test also checks that its
keys are exactly `INVOKE_CHANNELS` and `PRELOAD_INVOKE_CHANNELS`.

- **`forward`** (`{ forward: true, scope }`): sent to the host as
  `POST /api/call/<channel>`. The type allows it only for channels in
  `REMOTE_CHANNELS`. Today: `workspace_stats`, `files_search`, `files_random`,
  `tags_list_all`, `graph_build`, `timeline_counts`, `activity_days`,
  `history_list`, `duplicates_list` and `missing_files_list` with
  `scope: "active"`; `file_get`, `file_photo_details` and `file_subtitles` with
  `scope: "input"`.
- **`empty`** (`{ empty: (input) => output }`): what the view already shows for
  "nothing", without a call. A reader with no remote channel (`folders_list`,
  `tags_list`, `files_by_ids`, `graph_layout_get`, ...) and the player's
  bookkeeping (`file_record_play`, `file_save_position`): no play history is
  kept for a remote file on either side (a phone's plays on its own host are). `scan_start` answers `""`.
- **`local`**: always the local handler. Settings, the window, the global
  channels, and those that work on local workspaces by their own IDs.
- **`refuse`**: a call that targets a remote workspace throws "Not available on
  a remote workspace". Every writer (ratings, tags, notes, collection edits,
  bookmarks, graph layout) and every OS action (`open_folder`, `drag_files`,
  `copy_file_path`, `command_run`, ...).

`app_status` is `local` but answered by the router itself while a remote
workspace is active: `root` is the workspace's name (or "All", or the
collection's name), and `remote` carries the peer ID, the PC's name, the
workspace, the status and `shared` (false once the stored record no longer
names the workspace, or, for All, no longer has two).

### Choosing the target

- `scope: "active"` targets `Workspaces.activeRemote()`. With no remote
  workspace active the call runs locally.
- `scope: "input"` targets the first remote ID the input names under a
  `workspaceId` or `scope` key, at any depth. A call about a local file runs
  locally even while a remote workspace is open.
- `empty` and `refuse` use the input's IDs when it names any, else the active
  remote workspace. A call that names only local IDs, or none while a local
  workspace is open, runs locally.
- `forwardTo(channel, remoteId, input)`, used only by the
  [phone relay](#the-phone-relay), takes the target explicitly: a phone names
  its workspace, while `scope: "active"` would follow whatever the desktop has
  open. It rejects a channel that is not `forward`, and a malformed ID.

### Checks on a forwarded answer

`forward()` in the router:

1. finds the stored peer (else "Not available on a remote workspace") and its
   client (`monitor.client()`, null while the switch is off or the token does
   not open: "is not connected");
2. sends the host's own ID as the call's `workspaceId`, and rewrites the
   input's `workspaceId` to it too, since the host refuses an input that names
   another workspace than the call;
3. parses the answer with the channel's `REMOTE_CHANNELS` output schema; a
   mismatch is `bad_response`;
4. maps every workspace ID in the answer to its remote form
   (`mapWorkspaceIds`): each `workspaceId` value, and each string of a
   `workspaceIds` or `workspaces` array. An ID that is neither the target nor
   in the stored workspace list fails the call as `bad_response` and asks the
   monitor for a fresh list.

A failure is reported to the monitor and rethrown with the PC's name and a
plain reason ("is offline", "no longer shares this workspace", "took too long
to answer", ...).

### Desktop to another PC

```text
Renderer             Main (this PC)                      Host (other PC)
   |                       |                                    |
   | files_search(input)   |                                    |
   |---------------------->| handle(): validate input           |
   |                       | router.route(): forward, "active"  |
   |                       | target remote:P:H                  |
   |                       | PeerClient.call: TLS, pin checked  |
   |                       |----------------------------------->|
   |                       |  POST /api/call/files_search       |
   |                       |  { workspaceId: H, input }         |
   |                       |                                    | callRemote(..., "pc")
   |                       |<-----------------------------------|
   |                       | output schema; H -> remote:P:H     |
   |<----------------------|                                    |
   | rows                  |                                    |
   |                       |                                    |
   | GET <mediaBase>/ws/remote:P:H/thumb/42                     |
   |---------------------->| media server -> relayPeerMedia     |
   |                       |----------------------------------->|
   |                       |  GET /ws/H/thumb/42 (Bearer)       |
   |                       |<-----------------------------------|
   |<----------------------| thumbnail bytes                    |
```

## Media

### IDs in media URLs

Media URLs keep their usual form, `<mediaBase>/ws/<workspaceId>/<kind>/<fileId>`
with `kind` one of `thumb`, `media`, `frame`, `waveform` or `download`. For a
remote file the workspace ID is its remote ID. Rows of an All or a collection
carry each file's own workspace ID, so a media URL always names one of the
PC's workspaces, never its All or a collection.

The colons of a remote ID may or may not be percent-encoded (`thumbUrl`
encodes, most other helpers do not). The local media server
([server.ts](../electron/core/server.ts)) and the host's media route both match
the ID as one path segment and `decodeURIComponent` it before
`parseRemoteWorkspaceId`; a malformed escape is refused.

### The media relay

The local media server hands a request for a remote ID to the `peerMedia`
callback from `startApp()`, after its usual token check. A remote All is `404`
there, as is an unknown peer, the switch off or a token that does not open.
Otherwise [relayPeerMedia](../electron/peers/media.ts) fetches it from the
host:

- The upstream path is built from checked parts (`peerMediaPath`): a `kind`
  from the fixed list, a hex host ID, a numeric file ID, so a collection ID is
  `404`. Nothing of the renderer's request reaches the host but the query
  string and the `Range`, `If-None-Match` and `If-Modified-Since` headers.
- The client adds the token itself. The renderer never sees the peer's address
  or token.
- A redirect is answered `502`, never followed; `304` passes. A `401` is
  reported as `unauthorized` and answered `401`.
- Only the headers a player needs go back (`content-type`, `content-length`,
  `content-range`, `accept-ranges`, `etag`, `last-modified`, `cache-control`,
  `content-disposition`). A `content-type` the local media server never sends
  goes back as `application/octet-stream`, and `content-disposition` only on a
  `download`, always as `attachment`.
- A failure to reach the host is reported to the monitor and answered `504`
  (`offline`, `timeout`) or `502` (anything else).
- When the player goes away, the upstream request is destroyed.

### Download

A remote file's detail view offers **Download**
([DownloadButton.tsx](../src/components/DownloadButton.tsx)), which calls
`peer_file_download` ([download.ts](../electron/peers/download.ts)). Main owns
the save dialog and the stream, since the host wants the auth header: it asks
for a path in Downloads (the file name reduced to its base name), fetches the
host's `download` route, and writes to a `.part` file beside the target, renamed
when done and removed on failure. A body that stalls for 60 seconds fails. A
`401` or a failure of the host is reported to the monitor; a disk error keeps
its own message.

## The phone relay

A phone paired with a host also sees, read-only, the PCs that host is connected
to. The host relays the calls and the media; the phone never learns a PC's
address or token, and the other PC sees only the host, as a device of kind
`pc`.

### Phones only, one hop

Only a caller whose device `kind` is `phone` is relayed. In `callRemote`
([channels.ts](../electron/remote/channels.ts)) the peers a caller may see are
`deps.peers.shared()` for a phone and `[]` for a PC, so a PC gets an empty
`peers` list from `workspaces_list` and `404` for any remote ID; the media
route answers `404` for a remote ID to a PC. The host's calls to the other PC
are made as a `pc` device, so that PC relays nothing further: a relay is one
hop at most.

### The share set

What a phone may see of the host's peers is `sharedPeers`
([peerShare.ts](../electron/remote/peerShare.ts)), computed on every call (also
for every relayed thumbnail) from the settings and the monitor's statuses. It
is separate from `sharedIds` ([shared.ts](../electron/remote/shared.ts)), which
counts the host's own workspaces only, so the host's All and collections are
unchanged by it.

- It is empty while `peers.enabled` is off. The selection is kept.
- A PC whose record has no workspaces is left out.
- With "share all" (`remoteAccess.shareAll`), every PC is listed in full: its
  workspaces, All and collections.
- Otherwise only the workspaces whose remote IDs are in
  `remoteAccess.sharedWorkspaceIds` are listed, and a PC with none is left out.
  A PC's All and collections span every workspace in its record, which the
  host cannot narrow, so they are offered only when **all** of its workspaces
  are checked. A workspace the PC adds later is unchecked, which withdraws its
  All and collections until it is checked too.

`peerTargetShared` answers whether an ID is a listed workspace, All or
collection of that set. `workspaces_list` returns the set as `peers`
(`SharedPeer`: a `PeerView` without `lastConnectedAt` and `collapsed`).

### Calls

`POST /api/call/<channel>` goes through the server's own checks first (see
[Remote access](architecture.md#remote-access): address, switch, token,
`X-Meguri`, body). `callRemote` then runs these checks in order:

1. The body is an object (`400`) and the channel is in `REMOTE_CHANNELS`
   (`404`).
2. A non-global channel needs a string `workspaceId` (`400`). For a remote ID:
   a PC's All or collection only on a channel marked `all` (`404`), and the ID
   must be in the caller's share set (`404`; always for a PC caller).
3. The input parses with the entry's input schema (`400`), and an input
   `workspaceId` must equal the call's (`404`).
4. The call is relayed with `forwardTo(channel, workspaceId, input)`, which
   runs the router's checks: the route is `forward`, the peer is stored and
   connected, its answer parses with the channel's output schema, and its
   workspace IDs belong to that peer. Any rejection is `503`.
5. The answer is parsed again with the channel's output schema, then scanned
   for this host's workspace roots (`containsHostPath`), as a local answer is.
   Either failing is `500`.

Workspace IDs in a relayed answer are already in their remote form
(`remote:<peerId>:<hostId>`), so the phone uses them as they are.

### Media for a phone

`GET /ws/<id>/<kind>/<fileId>` on the host decodes the ID. A remote ID is
served only to a `phone` whose share set lists it (`404` otherwise). The host
then relays it to its own local media server, as it does for its own files, and
that server relays it to the PC through `relayPeerMedia`, as for the desktop
above.

### Status codes the phone sees

For a relayed call, besides the server's own answers (`403` address not
allowed or no `X-Meguri`, `503` remote access off, `401` no valid token,
`413`/`415`/`400` for the body):

| Status | Cause                                                                                   |
| ------ | --------------------------------------------------------------------------------------- |
| `400`  | No `workspaceId`, or the input fails its schema.                                        |
| `404`  | Unknown channel, an ID outside the share set, an All or collection on a non-`all` call. |
| `503`  | The relay failed: PC offline or slow, access removed, certificate or version mismatch.  |
| `500`  | The answer failed the channel's output schema or held a host path.                      |

For media: `404` for an ID outside the share set, a remote All or collection,
an unknown PC or the switch off; `503` when the host's media server is not up;
`504` when the PC is offline or too slow; `502` for any other failure or a
redirect; `401` when the PC refused the host's token. Anything else is the PC's
own answer (`200`, `206`, `304`, `404`).

The phone shows a `404` as "not shared" and any other failure as an error
([bridge.ts](../src/phone/bridge.ts)). On a failed load of a PC's entry, or a
media element under `/ws/` that fails to load, it refetches `workspaces_list`,
so the PC's status is current; it names the PC and its status only when the
host itself answered ([LibraryPage.tsx](../src/phone/LibraryPage.tsx)).

### Phone to host to another PC

```text
Phone                Host                                    Other PC
  |                    |                                         |
  | POST /api/call/files_search                                  |
  | { workspaceId: remote:P:H, input } (cookie)                  |
  |------------------->| authenticate: device kind "phone"       |
  |                    | callRemote: share set, input schema     |
  |                    | router.forwardTo(): forward route       |
  |                    |---------------------------------------->|
  |                    |  POST /api/call/files_search (Bearer)   |
  |                    |  { workspaceId: H, input }              | callRemote(..., "pc")
  |                    |<----------------------------------------|
  |                    | router: output schema, IDs of P only    |
  |                    | channel output schema, host-path scan   |
  |<-------------------|                                         |
  | rows with remote:P:H IDs                                     |
  |                    |                                         |
  | GET /ws/remote:P:H/thumb/42                                  |
  |------------------->| kind "phone", share set                 |
  |                    | -> local media server -> relayPeerMedia |
  |                    |---------------------------------------->|
  |                    |  GET /ws/H/thumb/42                     |
  |<-------------------|<----------------------------------------|
```

## Settings

The Settings tab **Remote access** holds both directions, so the code one PC
shows is pasted on the other PC's same tab: **Share this PC**
(`RemoteAccessSection`, with **Pair another Meguri**) first, then **Browse
other PCs** ([OtherPcsSection.tsx](../src/routes/Settings/OtherPcsSection.tsx)).

- **Connect to other PCs** is the switch, `peers_set_enabled`. Turning it on
  starts the monitor. Turning it off stops it, leaves a remote workspace, and
  makes `monitor.client()` return `null`, so the router, the relay and
  downloads fail without a connection. The stored PCs are kept.
- The list of PCs shows each status, with **Rename** (`peer_rename`, this PC's
  label only), **Check again** (`peer_check`) and **Remove**, and **Add a PC**
  (`peer_code_inspect`, `peer_add`). The `peers:changed` event refreshes it.
- **The share setting and phones.** The host's share list shows, after its own
  workspaces, each connected PC's workspaces under the PC's name, while the
  switch is on. Checked ones are stored in `sharedWorkspaceIds` as remote IDs
  next to the host's own. A save (`remote_access_set`) keeps a remote ID only
  while that PC and the workspace in its record exist. "Share all" covers
  every PC as well. A note under the list tells the user that phones see these
  PCs through the host.
- **Removing a PC** (`peer_remove`, also from the rail group's menu) leaves its
  workspace if it is open, drops its IDs from the share set (`unsharePeer` in
  [config.ts](../electron/remote/config.ts)), removes the record and forgets
  its client. It removes nothing on the other PC: this PC stays in that host's
  **Paired devices** until it is revoked there.

## Renderer

- **Rail.** One group per PC after the local workspaces, while the switch is on
  ([PeerRailGroup.tsx](../src/components/PeerRailGroup.tsx)). The presentation
  is [PeerRailGroupView.tsx](../src/components/PeerRailGroupView.tsx), shared
  with the tablet rail ([WorkspaceRail.tsx](../src/phone/WorkspaceRail.tsx)):
  a pill with initials and a status dot, collapsible, then the PC's entries in
  the order of the PC's own rail: All, Watch Later, the other collections, a
  divider (only when there are both collections and workspaces), then the
  workspaces. Within each kind, entries keep the order the PC sends. On the
  desktop the pill's menu removes the PC; `collapsed` is stored in the peer
  record, on a tablet in `localStorage`.
- **Phone picker.** [WorkspacePicker.tsx](../src/phone/WorkspacePicker.tsx)
  lists the host's entries, then a heading per PC with its status and the same
  order (`peerEntries`).
- **Open workspace.** The header shows a chip with the PC and the workspace
  instead of a folder path ([RemoteChip.tsx](../src/components/RemoteChip.tsx)).
  A PC that is not `online`, or one that no longer shares the open workspace
  (`app_status.remote.shared`), shows a state screen in place of the library
  ([RemoteStateScreen.tsx](../src/components/RemoteStateScreen.tsx)) with the
  next step, and the library refetches once it answers.
- **Read-only.** Editing controls are not drawn for a remote file
  (`useReadOnly`); the router refuses the writers anyway.

## Adding a channel

Every new invoke channel needs a `PEER_ROUTES` entry (typecheck fails without
one; see also
[Adding a new IPC channel](architecture.md#adding-a-new-ipc-channel)). Pick:

- `refuse` for anything that writes or acts on the OS. This is the safe default.
- `local` for settings, the window, and channels that are not about the
  active workspace or name only local workspaces.
- `empty` for a reader the view needs on a remote workspace but that has no
  remote channel. Return what the view shows for "nothing".
- `forward` for a reader with a `REMOTE_CHANNELS` entry. Use
  `scope: "active"` when it reads the active view, `scope: "input"` when the
  input names the file's `workspaceId`.

To make a channel reachable from another PC, or from a phone through the relay:

1. Add the `REMOTE_CHANNELS` entry as described in
   [Allowing a channel remotely](architecture.md#allowing-a-channel-remotely).
   Mark it `all` only if it can run over every shared workspace; a PC's All and
   collections are relayed only on such channels.
2. Route it as `forward` in `PEER_ROUTES`. `forwardTo` refuses anything else,
   so this one entry decides both the desktop and the phone relay.
3. Keep workspace IDs in the output under the keys `mapWorkspaceIds` knows:
   `workspaceId`, or a `workspaceIds` or `workspaces` array of strings. An ID
   under another key is neither mapped to its remote form nor checked against
   the peer.
4. Record the new `REMOTE_SCHEMA_HASH`, and raise `REMOTE_PROTOCOL` if a
   release has shipped the current number.

A new media `kind` must be added to the media server's route, the host's
`MEDIA_ROUTE` ([server.ts](../electron/remote/server.ts)) and `KINDS` in
[media.ts](../electron/peers/media.ts).

Tests to add:

- [router.test.ts](../electron/peers/__tests__/router.test.ts): a `forward`
  channel is sent with the host's ID and its answer mapped back (a foreign ID
  fails); a `refuse` channel throws without calling the host; an `empty` one
  answers without a call.
- [channels.test.ts](../electron/remote/__tests__/channels.test.ts): the
  channel's scrubbing for its own workspaces, and, for a phone, that a call on a
  shared PC workspace reaches the relay while a PC caller or an unshared ID is
  `404`.
- [protocol.test.ts](../electron/remote/__tests__/protocol.test.ts) prints the
  new hash.
- For a media kind, [server.test.ts](../electron/remote/__tests__/server.test.ts)
  and the relay's tests.

What a peer, or a phone through the relay, must never do: reach anything the
host did not already share. Both use the same `REMOTE_CHANNELS` and the same
share checks, so the rules for a remote channel cover them.
