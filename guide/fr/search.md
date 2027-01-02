# Recherche et filtres

La barre de recherche au milieu de la barre de titre filtre toute votre bibliothèque. Cliquez dessus, ou appuyez sur <kbd>/</kbd> ou <kbd>Ctrl</kbd>+<kbd>F</kbd> : le menu des commandes s'ouvre par-dessus, avec la recherche en cours dans son champ ; modifiez-la là et appuyez sur Entrée. Vous pouvez combiner :

- **Recherche de texte** — porte sur les noms de fichiers, les chemins et les tags (recherche plein texte : les mots partiels fonctionnent). Les mots séparés par des espaces doivent tous correspondre ; écrivez des alternatives séparées par `|`, comme `yoga|stretch`, pour trouver l'une ou l'autre. Une alternative qui contient une espace demande des guillemets autour de tout le groupe : `"morning yoga|harbor walk"`. Pour chercher un `|` qui fait partie d'un nom de fichier, écrivez `\|`.
- **Type** — seulement les vidéos, les images ou l'audio.
- **Tags** — un ou plusieurs tags.
- **Note** — note ★ minimale.
- **Favoris** — seulement les fichiers que vous avez marqués.
- **Date/heure de prise de vue** — le moment où le média a été enregistré.

Chaque condition active apparaît comme un **badge** sous la barre de recherche. Cliquez sur le × d'un badge pour retirer seulement cette condition. L'ordre de tri (nom, date, taille, note, …) se choisit à côté de la barre de recherche.

::: tip
Cliquer sur un tag n'importe où — sur une miniature ou dans la vue détaillée — lance aussitôt une recherche sur ce tag. Une recherche qui vous plaît peut être enregistrée comme [collection intelligente](./collections).
:::

## Directives de recherche {#search-directives}

![Saisie de ext:mp4 et choix parmi les extensions présentes dans la bibliothèque, puis choix de rating: à partir des lettres ra et de la condition 4 étoiles ou plus, ce qui laisse deux vidéos](../../docs/assets/search-directives.gif)

En plus des mots, le champ de recherche accepte des **directives** : un nom, deux-points et une valeur, qui filtrent la liste selon autre chose que le nom du fichier. Chacune devient un badge comme les filtres, et toutes les conditions doivent correspondre.

| Directive                                                          | Trouve                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tag:beach`                                                        | Les fichiers qui ont ce tag, que vous l'ayez ajouté ou que l'analyse l'ait fait (`tag:4k`). Mettez entre guillemets une valeur avec des espaces : `tag:"beach house"`.                                                                                         |
| `ext:mp4`                                                          | Les fichiers qui ont cette extension, avec ou sans le point.                                                                                                                                                                                                   |
| `rating:>=4`                                                       | Les fichiers selon leur note : `>=`, `>`, `<=`, `<`, ou un nombre seul pour exactement cette note. Un fichier sans note compte comme 0 : `rating:0` trouve donc ceux qui ne sont pas notés.                                                                    |
| `is:fav`                                                           | Les favoris.                                                                                                                                                                                                                                                   |
| `size:>1gb`                                                        | Les fichiers selon leur taille, en `b`, `kb`, `mb`, `gb` ou `tb`.                                                                                                                                                                                              |
| `duration:<30s`                                                    | Les vidéos et l'audio selon leur durée, en `s`, `m` ou `h`, ou sous forme d'heure (`duration:>1:30`).                                                                                                                                                          |
| `width:>=1920`, `height:>=1080`                                    | Les fichiers selon leur largeur ou leur hauteur en pixels.                                                                                                                                                                                                     |
| `samplerate:>=96khz`, `bitdepth:24`, `channels:2`, `bitrate:>=320` | Les fichiers audio selon leur fréquence d'échantillonnage (`hz` ou `khz`), leur profondeur de bits, leurs canaux ou leur débit binaire (kbps). Un fichier qui n'indique pas la valeur, comme la profondeur de bits d'un fichier avec perte, ne correspond pas. |
| `note:pexels`                                                      | Les fichiers dont le [mémo](./notes) contient le texte. Mettez-le entre guillemets s'il contient des espaces : `note:"cc0 licence"`.                                                                                                                           |
| `has:note`                                                         | Les fichiers qui ont un mémo.                                                                                                                                                                                                                                  |
| `has:bookmark`                                                     | Les fichiers qui ont au moins un marque-page de scène.                                                                                                                                                                                                         |
| `hash:3fa9c1d2`                                                    | Les fichiers dont le hachage du contenu commence par ces caractères (au moins quatre), comme les copies d'un doublon.                                                                                                                                          |

`size:`, `duration:`, `width:`, `height:` et les quatre directives audio comparent avec `>`, `>=`, `<` et `<=` comme le fait `rating:`, et deux d'entre elles forment un intervalle : `size:>100mb size:<1gb`. Placez un `-` devant une directive ou un mot pour exclure ce qui y correspond : `-tag:screenshot`, `-ext:gif`, `-has:note`, `-draft`.

Inutile de les retenir : le menu des commandes les propose pendant la saisie.

- Tapez le début de l'une d'elles, comme `ra`, et `rating:` est proposée sous **Conditions de recherche**. Elle se trouve sous la ligne qui recherche ce que vous avez tapé, si bien que <kbd>Enter</kbd> lance toujours la recherche ; choisissez-la avec les touches fléchées et <kbd>Enter</kbd>, ou cliquez dessus, puis tapez sa valeur.
- Après les deux-points, le menu propose des valeurs, en premier pour qu'<kbd>Enter</kbd> prenne celle du haut : `ext:` liste les extensions de votre bibliothèque avec le nombre de fichiers pour chacune ; `rating:` propose des conditions en toutes lettres, comme _4 étoiles ou plus_ ou _Aucune note_ ; `size:`, `duration:`, `width:` et `height:` proposent quelques conditions courantes, et dès que vous tapez un nombre, `size:` et `duration:` le proposent avec chaque unité ; `is:` propose `fav`, et `has:` propose `note` et `bookmark`.
- `ws:` et `col:`, tapés seuls, passent à un espace de travail ou ouvrent une collection.
