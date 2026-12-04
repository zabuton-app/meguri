# Browsing another PC's libraries

Meguri can open the shared workspaces of another PC that runs Meguri, so you can browse, search, and play its library from this one. Everything is read-only: ratings are shown but nothing can be edited, and files can be downloaded. It is **off by default**.

## On the PC that holds the library

1.  Open **Settings → Remote access** and turn it on, then share the workspaces the other PC may see under **Shared workspaces** (see [Remote access from your phone](./remote)). Windows may ask whether to allow Meguri through the firewall.
2.  In the same tab, under **Pair another Meguri**, choose **Show pairing code** and copy the code with **Copy**. The code works once and expires after five minutes. **New code** makes another one.

![Settings → Remote access on the PC that holds the library, with a pairing code under Pair another Meguri](../docs/assets/other-pcs-pair.png)

Phones paired with this PC can see the libraries of the PCs this PC is connected to, so a PC that shares workspaces with this one is visible to those phones too, within what this PC shares with them (see [Remote access from your phone](./remote)). Keep that in mind when you share.

## On the PC you browse from

1.  Open **Settings → Remote access** and turn on **Connect to other PCs**.
2.  Choose **Add a PC** and paste the code under **Pairing code**. The dialog shows the name of the other PC and how many minutes the code has left.
3.  Under **This PC's name**, enter the name the other PC lists this PC under in **Paired devices**, then choose **Add**.

![The Add a PC dialog with a code pasted, showing the other PC's name, its addresses and the time left](../docs/assets/other-pcs-add.png)

## Give the host a fixed address on the home network {#other-pcs-fixed-address}

A pairing remembers the addresses the other PC had when you paired. A PC that reaches the host only over the home network stops connecting when that address changes. Give the host a fixed address: a DHCP reservation in your router, or a static IP address on the host. Over Tailscale the address stays the same, so nothing is needed. If the address did change, show a new code on the host and choose **Pair again**.

## The rail

Each paired PC gets a group in the rail, after your own workspaces: a pill with the PC's initials and a status dot, and a tile for each workspace it shares. When it shares two or more workspaces, the group also has an **All on** tile, labelled with the PC's name, that searches them together. Click the pill to collapse or expand the group.

Before the workspaces, after the **All on** tile, come a **Watch Later** tile and a tile for each of the PC's collections that holds files from a shared workspace, with a divider below them, in the same order as your own entries. They show only those files; **Manual order** follows the order set on that PC. Like the workspaces, they are read-only.

![Another PC's Videos workspace open in Meguri: its group in the rail and its name in the header, marked read-only](../docs/assets/other-pcs-browse.png)

| Dot                 | State                                            | What to do                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Green               | Online                                           | Nothing.                                                                                                                                                                                                                            |
| Warning-colour ring | Offline                                          | Check that the other PC is on with Meguri running, and that both PCs are on the same network or Tailscale. Meguri tries again every 30 seconds and opens the workspace by itself once the PC answers. **Try again** checks at once. |
| Red                 | Access was removed, or the PC's identity changed | Show a new code on the other PC and choose **Pair again**. Access is removed when the PC is revoked under **Paired devices** there; the identity changes after Meguri is reinstalled there.                                         |
| Accent colour       | Update needed                                    | Update Meguri on the PC the screen names. If it is this PC, **Check for updates** opens the update settings.                                                                                                                        |
| Grey                | Checking                                         | Wait a moment.                                                                                                                                                                                                                      |

The offline screen also says that the PC's address may have changed, for example because it moved to another network; **Pair again** with a new code fixes it.

![The screen shown in place of the library while the other PC cannot be reached, with Try again and Pair again](../docs/assets/other-pcs-offline.png)

When the other PC stops sharing the workspace you have open, Meguri says so in place of the library and offers the workspaces that PC still shares.

## Removing a PC

Right-click the pill and choose **Remove this PC**, or choose **Remove** in **Settings → Remote access**. This only removes the PC from this Meguri. It does **not** remove this PC from the other PC's **Paired devices**; revoke it there too.

## Firewall

The PC that holds the library must let Meguri accept connections. Windows asks once. Linux firewalls may silently drop connections from the home network, so allow the port (47823 unless changed under **Advanced → Port** in **Remote access**).
