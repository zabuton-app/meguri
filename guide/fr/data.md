# Où sont vos données

Tout ce que crée Meguri est rangé au même endroit, à l'écart de vos médias (emplacements indiqués pour Linux ; sous Windows, c'est sous `%APPDATA%`, sous macOS sous `~/Library/Application Support`) :

- `~/.config/meguri/library.sqlite` — vos espaces de travail enregistrés et vos paramètres, ainsi que tout ce que vous ajoutez à vos fichiers : tags, notes, favoris, mémos, signets de scène et historique. Tous les espaces de travail le partagent.
- `~/.config/meguri/library-backups/` — des copies datées de `library.sqlite`.
- `~/.config/meguri/roots/<id>/db.sqlite` — la liste des fichiers d'un espace de travail, et ce qu'une analyse y a lu.
- `~/.config/meguri/roots/<id>/thumbs/` — les miniatures générées.

**Version du Microsoft Store :** Windows range à part les données des applications du Store ; le dossier `meguri` se trouve donc en général dans `%LOCALAPPDATA%\Packages\amgsk.meguri_*\LocalCache\Roaming\meguri` (la partie notée `*` est une suite de lettres et de chiffres). Désinstaller la version du Store supprime ce dossier : [sauvegardez d'abord votre bibliothèque](#backup).

**Confidentialité :** Meguri fonctionne hors ligne, et vos médias comme les données de votre bibliothèque restent sur votre appareil. Il n'y a ni télémétrie, ni statistiques d'utilisation, ni compte. La seule requête vers Internet est la vérification des mises à jour, qui demande à GitHub la dernière version ; pour désactiver les vérifications automatiques, ouvrez **Paramètres → Application → Mises à jour** et désactivez **Vérifier automatiquement**. Vos fichiers sont envoyés à la fenêtre de l'app par un serveur local, sur votre propre machine. Si vous activez l'[accès à distance](./remote), vos téléphones associés peuvent aussi atteindre les espaces de travail que vous partagez ; rien n'est envoyé au projet Meguri ni à qui que ce soit.

## Comment vos tags et vos notes sont conservés {#metadata}

Ce que vous ajoutez à un fichier est lié à son contenu, pas à son nom ni à son dossier : tout le suit donc quand vous le déplacez ou le renommez. Quand une nouvelle version de Meguri enregistre les données autrement, elle convertit votre bibliothèque à son premier démarrage.

Meguri veille aussi sur la bibliothèque elle-même. À son démarrage, il vérifie `library.sqlite` et, si la copie la plus récente date d'un jour ou plus, en crée une nouvelle dans `library-backups/`. Il garde les cinq plus récentes. Si la bibliothèque est endommagée, Meguri la remplace par la copie saine la plus récente et vous indique sa date. Ce que vous avez modifié après cette date est perdu. L'accès à distance est aussi désactivé, et ses téléphones et PC doivent être associés de nouveau.

Ces copies sont sur le même disque que la bibliothèque : elles ne servent à rien si le disque tombe en panne. Pour cela, gardez une copie ailleurs.

## Sauvegarder votre bibliothèque {#backup}

1. Quittez Meguri depuis le menu de l'icône de la zone de notification. Fermer la fenêtre ne suffit pas : tant que Meguri tourne, vos derniers changements ne sont peut-être pas encore dans les fichiers.
2. Copiez tout le dossier `meguri` sur un autre disque.

Pour revenir à une copie, quittez Meguri et mettez le dossier copié à la place du dossier `meguri`. Copiez le dossier entier, pas seulement `library.sqlite` : ses fichiers vont ensemble et, sans le reste, les collections peuvent afficher de mauvais fichiers.

Une copie rétablit aussi les paramètres du moment où elle a été faite, y compris les appareils associés pour l'accès à distance : vérifiez **Paramètres → Accès à distance** si vous en avez retiré un depuis.

Vos fichiers multimédias ne sont pas compris dans cette sauvegarde. Copiez-les à part.

## Passer à un autre PC {#move}

Installez sur le nouveau PC la même version de Meguri ou une version plus récente, et quittez Meguri sur les deux. Ce que Meguri contient déjà sur le nouveau PC est remplacé.

1. Copiez vos fichiers multimédias sur le nouveau PC.
2. Mettez une copie de tout le dossier `meguri` à la place de celui du nouveau PC.
3. Démarrez Meguri. Si vos médias sont exactement au même chemin qu'avant, c'est terminé.
4. S'ils sont ailleurs, ajoutez le dossier où ils se trouvent maintenant. Une fois l'analyse terminée, vos fichiers retrouvent leurs tags, notes, favoris, mémos, signets de scène et historique.

Si vous parcouriez les bibliothèques d'autres PC, il faudra peut-être leur associer de nouveau le nouveau PC : l'accès enregistré peut être lié à l'ancien. Affichez un nouveau code sur l'autre PC et choisissez **Associer de nouveau**. Voir [États](./other-pcs.md#other-pcs-statuses).

::: warning Collections
Les **collections** et **À regarder plus tard** retiennent les fichiers par espace de travail : si le chemin change, leurs fichiers ne suivent pas. Ajoutez-les de nouveau depuis le nouvel espace de travail, puis retirez l'ancien.
:::
