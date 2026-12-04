# Remote access from your phone

Remote access lets your phone browse, search, and play your library over your home network or Tailscale. It is **off by default**. To browse a library from another PC that runs Meguri, see [Browsing another PC's libraries](./other-pcs).

1.  Open **Settings → Remote access** and turn it on. Windows may ask whether to allow Meguri through the firewall.
2.  Under **Shared workspaces**, check the workspaces the phone may see, or turn on **Share all workspaces**. Nothing is shared until you do.
3.  Under **Connect a phone**, keep **Pair a new phone**, pick the address the phone connects through (**Tailscale** also works away from home, the **Home network** only on the same Wi-Fi), choose **Show QR code** and scan it with the phone. The code is valid for five minutes and works once.
4.  The phone warns about the certificate, because Meguri made it itself. If it shows a fingerprint, check that it matches the one in the settings, then continue.

A paired phone sees everything about the files in the shared workspaces, including notes, play history, tags, ratings, and photo locations, but no file paths and nothing from other workspaces. With **Share all workspaces** on, every workspace is shared, including ones you add later, and a phone with two or more shared workspaces also gets an **All** view that searches them together. It is read-only, and playing something from the phone does not add to your play history. Meguri listens only on private and Tailscale addresses of real network interfaces, skipping virtual ones such as Docker's, on port 47823 unless you change it under **Advanced → Port**. **Advanced** also lists the addresses it listens on.

A phone can also open your collections and **Watch Later**. They show only the files that are in shared workspaces, in the order you gave them, and the count is of those files.

A phone also sees, read-only, the libraries of the other PCs this PC is connected to (**Connect to other PCs**, see [Browsing another PC's libraries](./other-pcs)). This PC relays them, so the phone needs no pairing with those PCs. **Share all workspaces** covers every connected PC's workspaces. Otherwise the list under **Shared workspaces** also shows each connected PC's workspaces under a heading with its name, and the phone sees only those you check; a PC's **All** and collections appear only when all of its workspaces are checked. Only phones get this: another PC paired with this one does not. Nothing is relayed while **Connect to other PCs** is off, and removing a PC also removes it from the selection. On the phone, each PC is a group after this PC's own entries, with its status; if the PC cannot be reached, opening its entry shows a short message with the PC's name and status.

A phone is paired through one address and works through that address only; to use another, pair again. **Open on a paired phone**, next to **Pair a new phone**, shows a QR code of the address you pick, so a paired phone can open Meguri again without typing it. **Paired devices** lists each phone with the address it paired through and when it last connected. **Revoke** disconnects it at once, and turning remote access off stops everything at once. The phone has its own player: seeking shows a preview frame, scenes sit under the file name, and it goes fullscreen. It seeks every video once its duration is known, including containers Meguri converts on the fly (mkv, avi, wmv, flv, ts). A download button saves the original file. Swipe left or right on a file to open the next or previous one in the list, or press the left and right arrow keys on a tablet.

## No certificate warning over Tailscale {#remote-tailscale}

If your phone reaches your computer through Tailscale, Meguri can use Tailscale's own certificate, which the phone already trusts, so there is no warning and the browser no longer marks the page “not secure”. It is **off by default**, because turning it on publishes the names of your computer and your tailnet in public certificate logs.

1.  Enable HTTPS certificates for your tailnet in the Tailscale admin console, as described in [Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https).
2.  Turn on remote access, then turn on **Use Tailscale's HTTPS certificate** under **Settings → Remote access → Advanced**. The line below the switch shows the name in use and when the certificate is valid until, or why it is not in use. **Check again** retries after you fix something.
3.  Pair the phone again through the name. **Connect a phone** then offers an address like `my-pc.my-tailnet.ts.net` instead of the Tailscale IP address.

On Linux, Tailscale lets only root or its operator get a certificate. If Settings says Tailscale does not allow it, run this once in a terminal yourself (Meguri never runs it for you): `sudo tailscale set --operator=$USER`. On macOS and Windows it is expected to work for the user running the Tailscale app, but this has not been verified; if it fails, the status line says why.

Your existing pairings keep working. A phone paired through the Tailscale IP address still sees the warning, because the name is a different site to the browser; pair it once more through the name to lose it. Addresses on your home network keep the certificate Meguri made itself, so they still warn once. Meguri renews the Tailscale certificate on its own, and a failure never stops remote access: it falls back to its own certificate.

## Install the phone app {#remote-install}

On Android, Chrome can add the phone app to your home screen. Open it through the Tailscale name above, then choose **Install app** (or **Add to Home screen**) in Chrome's menu. It opens like an app, with the logo you picked on your computer and no address bar. Opened by an IP address, Chrome may only add a shortcut. The installed app always goes to the address it was installed from.
