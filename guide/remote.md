# Remote access from your phone

Remote access lets your phone browse, search, and play your library over your home network or Tailscale. It is **off by default**. To browse a library from another PC that runs Meguri, see [Browsing another PC's libraries](./other-pcs).

1.  Open **Settings → Remote access** and turn it on. Windows may ask whether to allow Meguri through the firewall.
2.  Under **Shared workspaces**, check the workspaces the phone may see, or turn on **Share all workspaces**. Nothing is shared until you do.
3.  Under **Connect a phone**, keep **Pair a new phone**, pick the address the phone connects through (**Tailscale** also works away from home, the **Home network** only on the same Wi-Fi), choose **Show QR code** and scan it with the phone. The code is valid for five minutes and works once.
4.  Over a home network address or a Tailscale IP address, the phone warns about the certificate once, because Meguri made it itself. If the warning shows a fingerprint, check that it matches the one in the settings, then continue.

Over a home network address or a Tailscale IP address, the phone cannot check that the certificate really comes from your computer, and many phones, Safari on iOS among them, show no fingerprint in the warning. With [Tailscale's certificate](#remote-tailscale), the phone verifies the connection itself and shows no warning, and **Connect a phone** picks its name for you. So pair on a network you trust, or through the Tailscale certificate.

A paired phone sees everything about the files in the shared workspaces, including notes, play history, tags, ratings, and photo locations, but no file paths and nothing from other workspaces. With **Share all workspaces** on, every workspace is shared, including ones you add later, and a phone with two or more shared workspaces also gets an **All** view that searches them together. It can change three things: Watch Later, favorites and ratings. It cannot change anything else, and it cannot delete, move or rename files. Playing something on the phone does not add to your play history. Meguri listens only on private and Tailscale addresses of real network interfaces, skipping virtual ones such as Docker's, on port 47823 unless you change it under **Advanced → Port**. **Advanced** also lists the addresses it listens on.

Long press a file in the library (or right-click it on a tablet with a mouse) to add it to **Watch Later**, favorite it or rate it. The same controls are under the file name when a file is open, and files in **Watch Later** carry a small clock. The change is made in this PC's library and shows in its window at once. Playing a file on the phone keeps it in **Watch Later**, so what you mark on the phone is still there to watch on the PC; playing it on the PC takes it off.

A phone can also open your collections and **Watch Later**. They show only the files that are in shared workspaces, in the order you gave them, and the count is of those files.

A phone also sees, read-only, the libraries of the other PCs this PC is connected to (**Connect to other PCs**), relayed by this PC. What it sees, how to choose it under **Shared workspaces**, and what it shows when a PC cannot be reached are in [Phones and other PCs](./other-pcs#other-pcs-phones). The same **Shared workspaces** also decide what another PC paired through **Pair another Meguri** sees (see [What sharing with another PC means for your library](./other-pcs#other-pcs-sharing)).

A phone is paired through one address and works through that address only; to use another, pair again. **Open on a paired phone**, next to **Pair a new phone**, shows a QR code of the address you pick, so a paired phone can open Meguri again without typing it. **Paired devices** lists each phone with the address it paired through, and the address it last connected from and when. If you see a device you do not recognize, or one connecting from somewhere you do not expect, revoke it. **Revoke** disconnects it at once, and turning remote access off stops everything at once. The phone has its own player: seeking shows a preview frame, scenes sit under the file name, and it goes fullscreen. It seeks every video once its duration is known, including containers Meguri converts on the fly (mkv, avi, wmv, flv, ts). A download button saves the original file. Swipe left or right on a file to open the next or previous one in the list, or press the left and right arrow keys on a tablet. What plays also shows on the phone's lock screen and in its media notification, with its name, folder and cover: play, pause and seek from there, and next or previous opens the neighboring file the way a swipe does, carrying on playing if it was. Whether playback goes on with the screen locked is up to the phone's browser. Opening an audio file plays it, and it plays on when you close the file: a bar at the bottom of the library shows its name and position, pauses it, closes it, and opens the file again when you tap the name. Starting a video pauses it. An audio file shows a live spectrum, over its cover or in the whole frame when it has none; the button in the corner of the frame picks one of the twelve patterns or turns it off, for that phone only. With the file closed, there is no next or previous. At the bottom of the library, a status bar shows how many files the workspace holds and how many are shown, as in the desktop app. A sort button beside the view toggle orders the library by Added, Name, Captured, Created date or Rating, and switches the direction; a collection also offers its own manual order, which is how it opens. A workspace keeps the sort you pick on that phone, and a collection keeps it until you leave it.

The **Aa** button at the top of the phone's page sets the text size and the **Appearance**: **Light**, **Dark**, or **System**, which follows the phone's own setting. The colors are those of the theme on your computer, and the choice is for that phone only. A theme that comes only in light or only in dark looks the same either way.

## Control this PC's playback from your phone {#remote-playback}

Your phone can also be a remote for what plays on this PC, for example when the PC is connected to a TV. It is **off by default**: turn on **Let phones control playback** under **Settings → Remote access**. It applies to every paired phone, and never to another PC.

- Open a video or audio file on the phone and tap **Play on PC**, or long press it in the library and choose **Play on** with the PC's name. It carries on from where the phone was, and the phone pauses. A video opens in the file's details on the PC, and the window comes up even if it was hidden in the tray. Audio plays in the bar at the bottom and leaves the window as it is. A file played this way counts as played on the PC: it is added to your play history and leaves **Watch Later**.
- The remote that opens shows what the PC plays: play, pause, seek, skip 10 seconds back or forward, and set the volume or mute. Tapping the picture does the same: its left goes back 10 seconds, its middle plays or pauses, and its right goes forward 10 seconds. For a video, its scenes are listed below; tap one to move the PC there. Previous and next work while the PC plays a playlist. It controls whatever the PC plays, the same thing the keyboard's media keys control, including what was started on the PC itself.
- After you close the remote, a bar above the library shows what the PC plays. Tap it to open the remote again.
- When the PC plays a file from a workspace you do not share, the remote shows neither its name nor its picture, but it can still pause it, seek and change the volume.
- The volume is Meguri's own, not the PC's system volume.
- Each command shows a notice on the PC saying which phone sent it.

Several phones can control the PC at once, and the last command wins. Turning the switch off stops it at once.

## No certificate warning over Tailscale {#remote-tailscale}

If your phone reaches your computer through Tailscale, Meguri can use Tailscale's own certificate, which the phone already trusts, so there is no warning and the browser no longer marks the page “not secure”. It is **off by default**, because turning it on publishes the names of your computer and your tailnet in public certificate logs.

1.  Enable HTTPS certificates for your tailnet in the Tailscale admin console, as described in [Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https).
2.  Turn on remote access, then turn on **Use Tailscale's HTTPS certificate** under **Settings → Remote access → Advanced**. The line below the switch shows the name in use and when the certificate is valid until, or why it is not in use. **Check again** retries after you fix something.
3.  Pair the phone again through the name. **Connect a phone** then offers an address like `my-pc.my-tailnet.ts.net` instead of the Tailscale IP address.

On Linux, Tailscale lets only root or its operator get a certificate. If Settings says Tailscale does not allow it, run this once in a terminal yourself (Meguri never runs it for you): `sudo tailscale set --operator=$USER`. On macOS and Windows it is expected to work for the user running the Tailscale app, but this has not been verified; if it fails, the status line says why.

Your existing pairings keep working. A phone paired through the Tailscale IP address still sees the warning, because the name is a different site to the browser; pair it once more through the name to lose it. Addresses on your home network keep the certificate Meguri made itself, so they still warn once. Meguri renews the Tailscale certificate on its own, and a failure never stops remote access: it falls back to its own certificate.

## Install the phone app {#remote-install}

On Android, Chrome can add the phone app to your home screen. Open it through the Tailscale name above, then choose **Install app** (or **Add to Home screen**) in Chrome's menu. It opens like an app, with the logo you picked on your computer and no address bar. Opened by an IP address, Chrome may only add a shortcut. The installed app always goes to the address it was installed from.
