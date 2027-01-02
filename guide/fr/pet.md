# La mascotte

![La mascotte zabuton en pixel art soulevée puis lâchée, nourrie d'un fichier, puis en rapportant un](../../docs/assets/pet.gif)

Un petit _zabuton_ (un coussin de sol japonais) en pixel art se promène en bas de la fenêtre. Il est là pour vous tenir compagnie, et sert aussi de raccourci :

- **Déposez un fichier dessus** et il le mange — le fichier est ajouté à **À regarder plus tard**.
- **Double-cliquez** dessus pour ouvrir [Découverte](./discovery).
- **Faites un clic droit** dessus pour plus d'options : lire la liste actuelle, lire À regarder plus tard, ou **Apporte-moi quelque chose**, qui lui fait rapporter un fichier qui mérite un nouveau coup d'œil — un fichier mis de côté, arrêté en cours de route, aimé, ou pas encore lu.
- Vous pouvez le soulever et le lâcher n'importe où ; il retombe sur le sol.
- Il **explique les fonctions** : choisissez-en une depuis le **?** de la barre latérale gauche, ou appuyez sur le **?** en haut de [Découverte](./discovery) ou de l'[étiquetage automatique](./auto-tag).

**Ranger**, dans son menu, le cache. Faites-le revenir, ou changez sa taille, sous **Paramètres → Général**.

## Choisir un personnage {#character}

Le zabuton peut céder sa place à un autre personnage, sous **Paramètres → Général → Personnage**. Meguri lit les personnages au format des mascottes de [Codex](https://github.com/openai/codex) et ne fournit que le zabuton.

Pour en ajouter un, cliquez sur **Ouvrir le dossier** et placez-y le dossier du personnage. Il apparaît dans la liste quand vous revenez dans Meguri. Les personnages installés pour Codex (dans `~/.codex/pets/`, ou `pets` sous `CODEX_HOME`) apparaissent aussi, sans les copier ; Meguri ne fait que lire ce dossier.

Un personnage est un dossier contenant deux fichiers :

- `pet.json` — son nom et son image :

  ```json
  {
    "displayName": "Robot",
    "spritesheetPath": "spritesheet.webp"
  }
  ```

- L'image, un PNG ou WebP à fond transparent, de 20 Mo au plus. Elle fait 1536 pixels de large et 1872 ou 2288 de haut, en cellules de 192 × 208 : huit par ligne, une ligne par animation.

Si le personnage est supprimé ou si son image est inutilisable, le zabuton le remplace jusqu'à son retour. N'utilisez que des images que vous avez créées ou que vous avez le droit d'utiliser.
