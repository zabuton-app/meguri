# Getting started

Install Meguri from the [download page](https://zabuton-app.github.io/meguri/),
then launch it. On first launch the library is empty, and a screen prompts you
to add a folder.

## Debian and Ubuntu: install with APT {#apt}

On Debian, Ubuntu and their derivatives (x86-64), you can install Meguri from
its APT repository instead. Add the repository once:

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

New versions then come with `sudo apt update && sudo apt upgrade`. See
[zabuton-app/packages](https://github.com/zabuton-app/packages) for the signing key's
fingerprint and how to remove the repository. A new version can take up to an
hour after its release to reach the repository.

## Fedora and openSUSE: install with dnf or zypper {#rpm}

On Fedora and openSUSE (x86-64), you can install Meguri from its RPM
repository instead. On Fedora, add the repository once:

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

On openSUSE:

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnf and zypper ask once to trust the signing key. New versions then come with
`sudo dnf upgrade` or `sudo zypper update`. zypper warns that GPG checking is
disabled when you add the repository: the packages themselves are not signed,
but the repository metadata is, and it holds each package's checksum. See
[zabuton-app/packages](https://github.com/zabuton-app/packages) for the signing
key's fingerprint and how to remove the repository. A new version can take up
to an hour after its release to reach the repository.

## macOS: allow the first launch {#macos-first-launch}

Meguri is not notarized by Apple (that requires a paid developer account), so
macOS blocks the first launch with an "Apple could not verify…" dialog. Dismiss
it, open **System Settings → Privacy & Security**, scroll down, and click
**Open Anyway** next to the Meguri entry. This is only needed once. If macOS
instead says the app _"is damaged and can't be opened"_, you have a build from
v0.1.0 or earlier — download the latest release and try again.

## Adding your first folder

1. Click the **+** button in the left sidebar (or the prompt on the empty
   screen) and pick a folder that contains your videos or photos.
2. Meguri scans the folder recursively and starts generating thumbnails in the
   background. Progress is shown while it works — you can start browsing right
   away as items appear.
3. That's it. The folder is remembered, and every later launch re-checks it
   automatically for new, changed, moved, or deleted files.

On first launch the pet also offers a short tour of the main screen, starting
with a choice of language. Skip it with <kbd>Esc</kbd>, or replay it any time
from **Settings → App → Tutorial**.

::: tip Your files are safe
Meguri _reads_ the folders you add. It never modifies, moves, or deletes your
media files; the one thing it writes is the new file a command makes when you
run one (such as a conversion for editing software), next to the original or in
the folder the command names; see [Running commands](./commands). Everything it
creates (thumbnails, tags, its database) is stored separately in its own
app-data folder — see [Where your data lives](./data).
:::
