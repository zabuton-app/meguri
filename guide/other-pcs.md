# Browsing another PC's libraries

Meguri can open the shared workspaces of another PC that runs Meguri, so you can browse, search, and play its library from this one. Everything is read-only: ratings are shown but nothing can be edited, and files can be downloaded. It is **off by default**.

## Who sees what {#other-pcs-overview}

Three kinds of device take part: this PC, the other PCs it is connected to, and the phones and tablets paired with each PC. **Settings → Remote access** has a part for each direction. Under **Share this PC**, **Shared workspaces** decides what every device paired with this PC may see, phones and PCs alike. Under **Browse other PCs**, **Connect to other PCs** lets this PC open the libraries of the PCs it has added.

![A diagram: studio-pc shares Videos and Pictures with a laptop through a pairing code, read-only and one way; a phone paired with studio-pc sees them through remote access, and a tablet paired with the laptop sees them relayed by the laptop, all on the home network or Tailscale](../docs/assets/other-pcs-overview.png)

Say studio-pc holds the library and shares two workspaces, Videos and Pictures, and a laptop has added studio-pc:

```text
studio-pc (holds the library, shares Videos and Pictures)
├── a phone paired with studio-pc
│     sees Videos and Pictures
└── laptop (added studio-pc under Add a PC)
      sees Videos and Pictures, and the collections and Watch Later holding their files
      └── a phone paired with laptop
            sees laptop's own library, and what laptop passes on of studio-pc
```

- Everything seen from another PC, or through it, is read-only. Nothing on studio-pc changes, and playing a file adds to the play history on neither side.
- It goes one way. Adding studio-pc on the laptop does not let studio-pc see the laptop's library; for that, pair the other way too.
- It goes one step for PCs. Another PC that adds the laptop sees the laptop's library, not studio-pc's. Only phones and tablets see past their PC, and only as far as that PC's share setting allows (see [Phones and other PCs](#other-pcs-phones)).

## Connect two PCs

### On the PC that holds the library

1.  Open **Settings → Remote access** and, under **Share this PC**, turn on remote access, then share the workspaces the other PC may see under **Shared workspaces** (see [Remote access from your phone](./remote)). Windows may ask whether to allow Meguri through the firewall.
2.  In the same tab, under **Pair another Meguri**, choose **Show pairing code** and copy the code with **Copy**. The code works once and expires after five minutes. **New code** makes another one.

![Settings → Remote access on the PC that holds the library, with a pairing code under Pair another Meguri](../docs/assets/other-pcs-pair.png)

### On the PC you browse from

1.  Open **Settings → Remote access** and, under **Browse other PCs**, turn on **Connect to other PCs**.
2.  Choose **Add a PC** and paste the code under **Pairing code**. The dialog shows the name of the other PC and how many minutes the code has left.
3.  Under **This PC's name**, enter the name the other PC lists this PC under in **Paired devices**, then choose **Add**.

![The Add a PC dialog with a code pasted, showing the other PC's name, its addresses and the time left](../docs/assets/other-pcs-add.png)

The PC you browse from needs no remote access of its own, unless its phones should see the other PC too.

## What sharing with another PC means for your library {#other-pcs-sharing}

A PC you give a code to sees the same workspaces as your phones: the ones checked under **Shared workspaces**, or every workspace with **Share all workspaces** on. There is no separate list per device. It sees what a phone sees about the files in them (see [Remote access from your phone](./remote)), and, when two or more are shared, an **All on** view of them together.

It also sees your **Watch Later** and each of your collections that holds files from a shared workspace. They show only those files, and their count is of those files. A collection with no file in a shared workspace is not listed; **Watch Later** is listed even when it is empty.

The phones and tablets paired with that PC see your shared workspaces too, through it, limited by that PC's own share setting (see [Phones and other PCs](#other-pcs-phones)). They need no pairing with your PC, so they do not appear under your **Paired devices**. Keep that in mind when you share.

To stop sharing a workspace, uncheck it: the other PC then says, in place of that workspace, that it is no longer shared. **Revoke** the PC under **Paired devices** to remove its access, or turn remote access off to stop everything at once.

## The rail

Each paired PC gets a group in the rail, after your own workspaces: a pill with the PC's initials and a status dot, then the PC's entries. Click the pill to collapse or expand the group; expanding the group of an offline PC checks it again at once. The header names the PC before the workspace and marks it **Read-only**, and the search field says which PC it searches.

![Another PC's Videos workspace open in Meguri: its group in the rail with All on, Watch Later and a collection above a divider and its two workspaces below, and its name in the header, marked read-only](../docs/assets/other-pcs-browse.png)

### Collections and Watch Later on another PC {#other-pcs-collections}

A PC's entries come in the same order as your own:

1.  **All on**, labelled with the PC's name, which searches its shared workspaces together. It is there when the PC shares two or more.
2.  **Watch Later**.
3.  Each of the PC's collections that holds files from a shared workspace, in the order set on that PC. Hover over one to see its count.
4.  A divider.
5.  The workspaces the PC shares.

**Watch Later** and the collections show only the files from the PC's shared workspaces. Sorted by **Manual order**, a collection follows the order set on that PC. Like the workspaces, they are read-only.

## Playing and downloading {#other-pcs-playing}

Files from another PC play in the usual player; the other PC reads and converts them as it would for itself. **Download**, in a file's details or its right-click menu, saves the original file to this PC.

This PC fetches the file straight from the other PC, so playback depends on the connection between the two. A phone that opens another PC's file goes through its own PC: the file travels from that PC to the phone's PC and on to the phone. Its speed depends on both connections, and both PCs must stay on.

## Phones and other PCs {#other-pcs-phones}

A phone or tablet paired with this PC also sees, read-only, the libraries of the other PCs this PC is connected to. This PC relays them, so the phone needs no pairing with those PCs. Only phones get this: another PC paired with this one does not.

On the phone, **Choose a workspace** lists this PC's own entries first, then a section for each PC, headed by its name and status, with its entries in the rail's order and each collection's count.

![The phone's Choose a workspace list: this PC's Watch Later and Music, then studio-pc, Online, with All, Watch Later, a collection and two workspaces](../docs/assets/other-pcs-phone.png)

On a tablet, the rail shows each PC as a group after this PC's own tiles, as on the desktop: a pill with its initials and status dot, which collapses the group. The tablet remembers which groups are collapsed; the desktop's stay as they are.

![A tablet with studio-pc's Videos open from studio-pc's group in the rail](../docs/assets/other-pcs-tablet.png)

### Choosing what phones see {#other-pcs-phone-share}

Under **Share this PC → Shared workspaces**:

- With **Share all workspaces** on, phones see every connected PC's workspaces, with each PC's **All**, **Watch Later** and collections.
- Otherwise, the list also shows each connected PC's workspaces under a heading with its name, and phones see only those you check. A PC's **All**, **Watch Later** and collections appear only when all of its workspaces are checked, since they span all of them.

The list shows a PC only while **Connect to other PCs** is on and the PC shares at least one workspace with this PC. A phone never sees more than the other PC shares with this one. While **Connect to other PCs** is off, nothing is relayed and phones see only this PC's own workspaces. Removing a PC also removes it from the selection.

### When a PC cannot be reached

The phone keeps listing a PC that cannot be reached, with its status, for example **Offline**. Opening one of its entries shows a short message with the PC's name and status, and **Retry**. Meguri on this PC keeps trying the other PC; the [statuses](#other-pcs-statuses) say what to do. When the phone cannot reach this PC itself, it says so instead.

## Removing a PC

Right-click the pill and choose **Remove this PC**, or choose **Remove** in **Settings → Remote access**. This only removes the PC from this Meguri. It does **not** remove this PC from the other PC's **Paired devices**; revoke it there too. **Rename**, next to **Remove**, changes the name this PC shows for the other PC.

## Troubleshooting {#other-pcs-troubleshooting}

### Statuses {#other-pcs-statuses}

The dot on the pill shows the PC's status. **Settings → Remote access** shows the same status in words under **Paired PCs**, and the phone shows it next to the PC's name. While **Connect to other PCs** is off, the list says **Not connecting**, with when the PC last connected.

| Dot                 | State                                            | What to do                                                                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Green               | Online                                           | Nothing.                                                                                                                                                                                                                                                                                               |
| Warning-colour ring | Offline                                          | Check that the other PC is on with Meguri running, and that both PCs are on the same network or Tailscale. Meguri tries again every 30 seconds and opens the workspace by itself once the PC answers. **Try again** on the screen, or **Check again** in **Settings → Remote access**, checks at once. |
| Red                 | Access was removed, or the PC's identity changed | Show a new code on the other PC and choose **Pair again**. Access is removed when the PC is revoked under **Paired devices** there; the identity changes after Meguri is reinstalled there.                                                                                                            |
| Accent colour       | Update needed                                    | Update Meguri on the PC the screen names. If it is this PC, **Check for updates** opens the update settings.                                                                                                                                                                                           |
| Grey                | Checking                                         | Wait a moment.                                                                                                                                                                                                                                                                                         |

Only an offline PC is tried again by itself; the other states wait for you.

![The screen shown in place of the library while the other PC cannot be reached, with Try again and Pair again](../docs/assets/other-pcs-offline.png)

When the other PC stops sharing the workspace you have open, Meguri says so in place of the library and offers the workspaces that PC still shares.

A workspace or collection the other PC starts to share appears the next time this PC checks it: when Meguri starts, after **Check again** or **Try again**, or after turning **Connect to other PCs** off and on.

### Give the host a fixed address on the home network {#other-pcs-fixed-address}

A pairing remembers the addresses the other PC had the last time it answered. A PC that reaches the host only over the home network stops connecting when that address changes, for example after the host moved to another network; the offline screen mentions this too. Give the host a fixed address: a DHCP reservation in your router, or a static IP address on the host. If the address did change, show a new code on the host and choose **Pair again**.

### Tailscale

With both PCs on Tailscale, they connect from anywhere, and the Tailscale address stays the same, so nothing more is needed. The pairing code carries the host's addresses, the Tailscale one included. **Use Tailscale's HTTPS certificate** (see [No certificate warning over Tailscale](./remote#remote-tailscale)) is for phones only: a PC checks the other PC by the certificate Meguri made, which it remembers when pairing, so it never warns.

### Firewall

The PC that holds the library must let Meguri accept connections. Windows asks once. Linux firewalls may silently drop connections from the home network, so allow the port (47823 unless changed under **Advanced → Port** in **Remote access**). When **Add a PC** says it could not connect, check this, and that remote access is on there.

### Versions

The two PCs must run versions of Meguri that understand each other. Pairing works across versions, but when the versions do not match, the PC gets the accent-colour dot and says which PC to update (see [Statuses](#other-pcs-statuses)). Update Meguri on the PC the message names, or on both.
