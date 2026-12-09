# Premiers pas

Installez Meguri depuis la [page de téléchargement](https://zabuton-app.github.io/meguri/),
puis lancez-le. Au premier lancement, la bibliothèque est vide et un écran vous
invite à ajouter un dossier.

## Debian et Ubuntu : installer avec APT {#apt}

Sous Debian, Ubuntu et leurs dérivées (x86-64), vous pouvez aussi installer
Meguri depuis son dépôt APT. Ajoutez le dépôt une seule fois :

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

Les nouvelles versions arrivent ensuite avec
`sudo apt update && sudo apt upgrade`. Consultez
[zabuton-app/packages](https://github.com/zabuton-app/packages) pour l'empreinte de la clé
de signature et la façon de retirer le dépôt. Une nouvelle version peut mettre
jusqu'à une heure après sa publication pour arriver dans le dépôt.

## Fedora et openSUSE : installer avec dnf ou zypper {#rpm}

Sur Fedora et openSUSE (x86-64), vous pouvez aussi installer Meguri depuis son
dépôt RPM. Sur Fedora, ajoutez le dépôt une seule fois :

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

Sur openSUSE :

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnf et zypper demandent une seule fois de faire confiance à la clé de
signature. Les nouvelles versions arrivent ensuite avec `sudo dnf upgrade` ou
`sudo zypper update`. À l'ajout du dépôt, zypper avertit que la vérification
GPG est désactivée : les paquets eux-mêmes ne sont pas signés, mais les
métadonnées du dépôt le sont, et elles contiennent la somme de contrôle de
chaque paquet. Consultez
[zabuton-app/packages](https://github.com/zabuton-app/packages) pour l'empreinte
de la clé de signature et la façon de retirer le dépôt. Une nouvelle version
peut mettre jusqu'à une heure après sa publication pour arriver dans le dépôt.

## macOS : autoriser le premier lancement {#macos-first-launch}

Meguri n'est pas notarié par Apple (cela demande un compte développeur payant) :
macOS bloque donc le premier lancement avec une fenêtre « Apple n'a pas pu
vérifier… ». Fermez-la, ouvrez **Réglages Système → Confidentialité et
sécurité**, faites défiler vers le bas et cliquez sur **Ouvrir quand même** à
côté de l'entrée Meguri. Il suffit de le faire une seule fois. Si macOS indique
plutôt que l'app _« est endommagée et ne peut pas être ouverte »_, vous avez une
version 0.1.0 ou antérieure : téléchargez la dernière version et réessayez.

## Ajouter votre premier dossier

1. Cliquez sur le bouton **+** de la barre latérale gauche (ou sur l'invite de
   l'écran vide) et choisissez un dossier qui contient vos vidéos ou vos photos.
2. Meguri analyse le dossier et tous ses sous-dossiers, et commence à générer
   les miniatures en arrière-plan. La progression s'affiche pendant ce temps :
   vous pouvez commencer à parcourir dès que les éléments apparaissent.
3. C'est tout. Le dossier est mémorisé, et à chaque lancement suivant Meguri le
   revérifie automatiquement pour trouver les fichiers nouveaux, modifiés,
   déplacés ou supprimés.

Au premier lancement, la mascotte propose aussi une courte visite de l'écran
principal, qui commence par le choix de la langue. Passez-la avec <kbd>Esc</kbd>,
ou relancez-la quand vous voulez depuis **Paramètres → Application → Tutoriel**.

::: tip Vos fichiers ne risquent rien
Meguri _lit_ les dossiers que vous ajoutez. Il ne modifie, ne déplace et ne
supprime jamais vos fichiers multimédias ; la seule chose qu'il écrit est le
nouveau fichier produit par une commande quand vous en exécutez une (par exemple
une conversion pour un logiciel de montage), à côté de l'original ou dans le
dossier indiqué par la commande ; voir [Exécuter des commandes](./commands).
Tout ce qu'il crée (miniatures, tags, sa base de données) est rangé à part, dans
son propre dossier de données — voir [Où sont vos données](./data).
:::
