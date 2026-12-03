# Mémos de fichier

![Ajout d'un mémo à une photo : les titres du modèle de mémo apparaissent, et la source, la licence et l'endroit où la photo a servi sont remplis dessous](../../docs/assets/notes.gif)

Certaines choses à garder sur un fichier ne sont pas des tags : sa provenance, sa licence, l'endroit où vous l'avez utilisé. Chaque fichier peut porter un **mémo** libre pour cela, écrit en Markdown dans sa vue détaillée.

- Cliquez sur **Ajouter un mémo** sous les tags et commencez à écrire. La barre d'outils au-dessus du mémo ajoute des titres, du gras, de l'italique, du barré, du code en ligne, des listes à puces et numérotées, des listes de tâches, des citations et des liens, et le Markdown tapé à la main fonctionne aussi. Un lien s'ouvre dans votre navigateur.
- Le mémo s'enregistre pendant que vous tapez ; il n'y a pas de bouton d'enregistrement, et l'indication à côté de **Mémo** dit quand il est enregistré. Appuyez sur <kbd>Esc</kbd> pour terminer la modification (la vue détaillée reste ouverte), et sur **Modifier** pour le changer plus tard.
- Un long mémo est replié ; **Tout afficher** ouvre la suite. Un mémo peut contenir jusqu'à 10 000 caractères.
- Comme les tags, un mémo reste attaché au contenu du fichier : il le suit quand vous le renommez ou le déplacez.

Le Markdown qu'un mémo conserve, et ce qu'il laisse de côté (comme les tableaux et les images), est détaillé dans [Note Markdown](https://github.com/zabuton-app/meguri/blob/main/docs/note-markdown.md) (en anglais).

![Un mémo terminé dans la vue détaillée d'une photo, avec sa source, sa licence et les endroits où elle a servi sous trois titres](../../docs/assets/note.png)

Si vos mémos suivent toujours la même forme, écrivez-la une fois pour toutes comme **modèle de mémo** dans **Paramètres → Bibliothèque → Modèle de mémo**. **Ajouter un mémo** fait alors partir chaque nouveau mémo du modèle, avec le curseur sur sa première ligne vide. Un modèle laissé tel quel n'est pas un mémo : fermez-le sans modification et rien n'est enregistré. Changer le modèle ne change pas les mémos déjà écrits.

Pour trouver des fichiers par leur mémo, recherchez `note:` suivi d'un texte qu'il contient (`note:pexels`), ou `has:note` pour lister tous les fichiers qui en ont un ; voir [Directives de recherche](./search#search-directives).
