# Exclure des fichiers et des dossiers des analyses

Certains dossiers ne valent pas la peine d'être listés : les caches de miniatures qu'écrit un NAS, les proxys, les dossiers privés. Les exclure masque aussitôt leurs fichiers dans la bibliothèque et les écarte de toutes les analyses suivantes. Rien n'est supprimé de votre disque, et si vous retirez une exclusion, les fichiers reviennent à la prochaine analyse avec leurs tags, leurs notes et leur historique.

Il y a deux façons d'exclure quelque chose.

## Un dossier, dans un espace de travail

![La confirmation pour exclure le dossier cache, qui montre où il se trouve sur le disque et que ses trois fichiers seront masqués](../../docs/assets/scan-exclusions-confirm.png)

- Dans l'affichage par dossier, faites un clic droit sur un dossier et choisissez **Exclure des analyses**. Meguri montre où se trouve le dossier sur le disque et combien de fichiers il masquera avant de vous demander de confirmer.
- Ou cliquez sur le crayon à côté du dossier de l'espace de travail dans l'en-tête (**Modifier l'espace de travail**) et utilisez **Ajouter un dossier** sous **Exclus des analyses**, qui ouvre le sélecteur de dossiers de votre système.
- Seul ce dossier est exclu. Un dossier du même nom ailleurs est toujours analysé.
- Pour l'inclure de nouveau, ouvrez **Modifier l'espace de travail** et cliquez sur **Inclure** à côté de lui. La modification, comme un dossier ajouté, prend effet quand vous cliquez sur **Enregistrer** ; d'ici là, **Annuler** la reprend.

![La fenêtre Modifier l'espace de travail qui liste deux dossiers exclus, dont un marqué pour être de nouveau inclus à l'enregistrement](../../docs/assets/scan-exclusions-workspace.png)

## Un motif, dans tous les espaces de travail

Les motifs se trouvent dans **Paramètres → Analyse**, sous **Exclure par motif** (marqué **Global**), et s'appliquent à tous les espaces de travail. Choisissez comment le motif s'écrit, puis tapez-le :

![Paramètres, onglet Analyse : saisie du motif de nom private, avec en dessous la liste des deux fichiers qu'il masquerait](../../docs/assets/scan-exclusions-patterns.png)

| Type                     | Exemple                         | Ce qu'il exclut                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nom** (par défaut)     | `private`, `*.tmp`, `Thumbs.db` | Les fichiers et les dossiers qui portent ce nom, à n'importe quelle profondeur. Un dossier emporte tout ce qu'il contient. `*` remplace n'importe quel texte à l'intérieur d'un nom ; tout autre caractère, comme `.` ou `(`, se représente lui-même. |
| Nom avec un `/`          | `work/private`, `/private`      | Ce chemin, compté à partir du dossier de l'espace de travail. `/private` désigne seulement le dossier `private` au premier niveau, pas un dossier plus profond.                                                                                       |
| Nom terminé par `/`      | `private/`                      | Seulement les dossiers qui portent ce nom, pas les fichiers.                                                                                                                                                                                          |
| **Contient**             | `temp`                          | Tout ce dont le chemin contient le texte, même au milieu d'un nom : `temp` exclut aussi `attempt.mp4`.                                                                                                                                                |
| **Expression régulière** | `(^\|/)private/`                | Une expression régulière, quand les autres ne suffisent pas. Elle est comparée au chemin depuis le dossier de l'espace de travail, où le chemin d'un dossier se termine par `/`.                                                                      |

- La casse ne compte pas : `private` exclut aussi `Private`.
- Pendant la saisie, Meguri liste les fichiers que le motif masquerait, pour que vous puissiez le vérifier avant de cliquer sur **Ajouter**. Rien ne change tant que vous n'avez pas cliqué sur **Enregistrer**. Un motif trop long à exécuter ne peut pas être ajouté, car il bloquerait chaque analyse.
- Les boutons sous le champ remplissent des exclusions courantes : **Synology @eaDir** (les dossiers de miniatures qu'un NAS Synology écrit partout), **#recycle** (le dossier de la corbeille sur certains partages NAS), **.DS\_Store** (les fichiers que macOS laisse dans chaque dossier qu'il ouvre) et **Thumbs.db** (les caches de miniatures qu'écrit Windows).
- Pour ne plus exclure quelque chose, supprimez son motif et enregistrez.

Sous les motifs, **Exclure par dossier** liste chaque espace de travail avec le nombre de dossiers qu'il exclut ; **Gérer** ouvre la liste de cet espace de travail.
