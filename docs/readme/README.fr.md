<div align="center">

<img src="../../logo/app-512.png" width="160" alt="Logo de Meguri">

# Meguri

Une médiathèque locale pour vos vidéos, vos photos et votre audio :
analysez, parcourez, cherchez et lisez. Sans cloud, sans compte.

[English](../../README.md) |
[日本語](./README.ja.md) |
[简体中文](./README.zh-CN.md) |
[한국어](./README.ko.md) |
Français |
[Español](./README.es.md)

[![Release](https://img.shields.io/github/v/release/zabuton-app/meguri?include_prereleases)](https://github.com/zabuton-app/meguri/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-8a9a7b)

</div>

> Cette page est une version abrégée. Le [README en anglais](../../README.md) contient tous les détails, et le [guide de l'utilisateur](https://zabuton-app.github.io/meguri/guide/fr/) explique comment utiliser l'application.

Vous avez déjà des milliers de vidéos, de photos et de morceaux sur votre disque, et vous ne reverrez sans doute jamais la plupart d'entre eux. Ils ne sont pas perdus, seulement hors de vue. Meguri est une application de bureau conçue pour les faire revenir : indiquez un dossier, flânez dans son contenu, gardez ce que vous trouvez et revenez-y plus tard, depuis ce PC, votre téléphone ou un autre de vos PC.

Le nom **Meguri** vient du mot japonais _巡り_, « faire le tour, puis revenir », avec l'idée de flâner dans ses souvenirs et de les redécouvrir.

https://github.com/user-attachments/assets/4f8890ff-a869-4a1d-864a-23fb45df1e51

[La présentation en deux minutes](https://zabuton-app.github.io/meguri/#overview) (sous-titres en anglais, sans son). [Crédits des médias](../overview-video.md#credits)

## Pourquoi Meguri

- **Rien à importer.** Indiquez n'importe quel dossier et il devient une bibliothèque tel quel : pas de copie, pas de déplacement, pas d'arborescence imposée. Vos fichiers sont seulement lus, jamais modifiés.
- **Fait pour retrouver, pas seulement pour chercher.** La recherche est là quand vous savez ce que vous voulez. Découverte, les listes de lecture et la chronologie sont là quand vous ne le savez pas, et elles penchent vers ce que vous avez oublié.
- **À vous, et à vous seul.** Votre bibliothèque reste sur votre disque : pas de compte, pas de cloud, pas d'abonnement, aucune donnée d'utilisation envoyée. Toutes les fonctions sont gratuites, pour toujours.

## Comment ça marche

![Démo de Meguri : flâner dans Découverte, garder une trouvaille et y revenir](../assets/demo.gif)

### 1. Indiquer un dossier

Chaque dossier ajouté est analysé avec ses sous-dossiers, puis seuls les changements sont traités aux lancements suivants. Les déplacements et les renommages sont suivis d'après le contenu : les tags et les notes accompagnent le fichier. Vidéos, images et audio reçoivent tous une miniature, et l'[étiquetage automatique](https://zabuton-app.github.io/meguri/guide/fr/auto-tag) transforme les noms de fichiers et de dossiers en tags.

### 2. Flâner

[Découverte](https://zabuton-app.github.io/meguri/guide/fr/discovery) tire quelques fichiers de votre bibliothèque et les présente un par un en plein écran. Ceux que vous n'avez pas ouverts depuis longtemps sortent plus souvent, et chaque carte indique pourquoi elle a été choisie.

![Démo de Découverte : des choix en plein écran, avec un rail d'aperçus de scènes et un nouveau mélange](../assets/discover.gif)

Collection, dossier ou résultat de recherche : n'importe quelle liste peut défiler toute seule comme [liste de lecture](https://zabuton-app.github.io/meguri/guide/fr/playlist). Vous pouvez aussi parcourir votre bibliothèque avec la [chronologie](https://zabuton-app.github.io/meguri/guide/fr/timeline), la [pellicule](https://zabuton-app.github.io/meguri/guide/fr/filmstrip), le [graphe](https://zabuton-app.github.io/meguri/guide/fr/graph) ou les [dossiers](https://zabuton-app.github.io/meguri/guide/fr/folders).

### 3. Garder

Quand quelque chose vous plaît, laissez-y une marque : vous le retrouverez facilement la prochaine fois.

- Des [tags, notes et favoris](https://zabuton-app.github.io/meguri/guide/fr/tags), et des [mémos](https://zabuton-app.github.io/meguri/guide/fr/notes) en Markdown
- Des [marque-pages de scène et un historique](https://zabuton-app.github.io/meguri/guide/fr/bookmarks) pour retrouver un moment d'une vidéo
- Des [collections](https://zabuton-app.github.io/meguri/guide/fr/collections), la liste « À regarder plus tard » et des collections intelligentes créées à partir d'une recherche
- La [modification groupée](https://zabuton-app.github.io/meguri/guide/fr/bulk-edit) des fichiers sélectionnés et une [recherche](https://zabuton-app.github.io/meguri/guide/fr/search) qui combine plusieurs critères

### 4. De partout

Activez l'[accès à distance](https://zabuton-app.github.io/meguri/guide/fr/remote), scannez un code QR avec votre téléphone, et les espaces de travail que vous partagez s'ouvrent dans son navigateur, sur le même Wi-Fi ou hors de chez vous avec [Tailscale](https://tailscale.com/download). Meguri peut aussi ouvrir les [bibliothèques d'un autre PC](https://zabuton-app.github.io/meguri/guide/fr/other-pcs). Si vous l'activez dans les paramètres, le téléphone peut aussi servir de [télécommande pour la lecture de ce PC](https://zabuton-app.github.io/meguri/guide/fr/remote#remote-playback).

<p align="center">
  <img src="../assets/phone.gif" alt="Accès à distance sur un téléphone : ouvrir une vidéo, avancer avec un aperçu des images et balayer vers le fichier suivant" width="260">
</p>

Et aussi : la comparaison d'images, l'exécution de commandes et plus encore. L'interface est disponible en français, anglais, japonais, espagnol, coréen et chinois simplifié.

## À votre goût

Changez toute l'apparence de Meguri, pas seulement ses couleurs. Choisissez l'un des thèmes intégrés (gruvbox, solarized, nord, catppuccin et d'autres) ou un thème CSS : un ciel nocturne, un bureau des années 1990 ou le fond de la mer. Tous existent en variantes sombre et claire, et le téléphone associé suit l'ordinateur.

|                                                                 Candy                                                                  |                                                              Aurora                                                               |                                                                Cyberpunk                                                                |
| :------------------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------------------: |
|    [![Meguri avec le thème Candy, variante sombre](../assets/themes/candy-dark.png)](https://zabuton-app.github.io/meguri-themes/)     | [![Meguri avec le thème Aurora, variante sombre](../assets/themes/aurora-dark.png)](https://zabuton-app.github.io/meguri-themes/) | [![Meguri avec le thème Cyberpunk, variante sombre](../assets/themes/cyberpunk-dark.png)](https://zabuton-app.github.io/meguri-themes/) |
|                                                              **Retro OS**                                                              |                                                             **Fuji**                                                              |                                                              **Aquarium**                                                               |
| [![Meguri avec le thème Retro OS, variante claire](../assets/themes/retro-os-light.png)](https://zabuton-app.github.io/meguri-themes/) |  [![Meguri avec le thème Fuji, variante claire](../assets/themes/fuji-light.png)](https://zabuton-app.github.io/meguri-themes/)   | [![Meguri avec le thème Aquarium, variante claire](../assets/themes/aquarium-light.png)](https://zabuton-app.github.io/meguri-themes/)  |

Ces thèmes et d'autres se téléchargent gratuitement dans la [galerie de thèmes](https://zabuton-app.github.io/meguri-themes/). Vous pouvez aussi créer le vôtre : voir [Theming Meguri with CSS](../theming.md) (en anglais).

## Télécharger

| Plateforme       | Installation                                                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows          | [Microsoft Store](https://apps.microsoft.com/detail/9NRSM11RRH8Z), ou installateur et version portable sur [GitHub Releases](https://github.com/zabuton-app/meguri/releases) |
| macOS            | dmg / zip sur [GitHub Releases](https://github.com/zabuton-app/meguri/releases) (puce Apple, macOS 13 ou ultérieur)                                                          |
| Debian, Ubuntu   | [Dépôt APT](https://zabuton-app.github.io/meguri/guide/fr/getting-started#apt), ou deb                                                                                       |
| Fedora, openSUSE | [Dépôt RPM](https://zabuton-app.github.io/meguri/guide/fr/getting-started#rpm), ou rpm                                                                                       |
| Arch Linux       | [meguri-bin](https://aur.archlinux.org/packages/meguri-bin) sur l'AUR                                                                                                        |
| Autres Linux     | AppImage sur [GitHub Releases](https://github.com/zabuton-app/meguri/releases) (glibc 2.28 ou ultérieure)                                                                    |

Meguri est notarisée par Apple depuis la version 0.18.0. Pour les versions antérieures, voir le [premier lancement sur macOS](https://zabuton-app.github.io/meguri/guide/fr/getting-started#macos-first-launch).

## Confidentialité

- **Ni télémétrie, ni statistiques d'utilisation.** Noms de fichiers, tags, recherches, historique de lecture : rien de ce qui concerne votre bibliothèque n'est envoyé au projet Meguri ni à un tiers.
- **La seule requête externe automatique est la vérification des mises à jour.** Meguri demande à GitHub quelle est la dernière version. Elle n'envoie que le nom et la version de l'application, mais GitHub voit votre adresse IP. Pour l'arrêter, désactivez **Vérifier automatiquement** dans **Paramètres → Application → Mises à jour**.
- **L'accès à distance et la connexion à d'autres PC sont désactivés tant que vous ne les activez pas.** Ensuite, Meguri ne communique qu'avec les appareils que vous avez associés, sans passer par un serveur à nous.

Pour savoir précisément ce que voit un appareil associé, consultez la [section Privacy du README en anglais](../../README.md#privacy).

## Gratuit, pour toujours

Meguri est un logiciel libre et gratuit, et le restera. Pas de version payante, pas de publicité.

Toutes les contributions sont les bienvenues : signalements de bugs, idées, améliorations des traductions. Partagez vos idées et vos avis dans les [Discussions](https://github.com/zabuton-app/meguri/discussions), et signalez les bugs dans les [Issues](https://github.com/zabuton-app/meguri/issues). Pour participer au développement, lisez [CONTRIBUTING.md](../../CONTRIBUTING.md) (en anglais).

## Licence

[MIT](../../LICENSE). Meguri est fournie telle quelle, sans aucune garantie : voir la [section Disclaimer du README en anglais](../../README.md#disclaimer).
