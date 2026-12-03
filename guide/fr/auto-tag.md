# Étiquetage automatique

![L'écran d'étiquetage automatique avec la règle de préfixe de code ouverte, qui liste les fichiers qu'elle étiquetterait](../../docs/assets/auto-tag.png)

Le nom d'un fichier dit souvent déjà ce qu'il est. Le bouton **Étiquetage automatique** (les étincelles dans l'en-tête) ouvre un écran de conditions qui transforment les noms et les dossiers en tags. Les conditions sont communes à tous les espaces de travail ; une règle de dossier appartient à l'espace de travail qui contient ce dossier. Chaque onglet modifie un type de condition :

- **Regex** — des règles de motif appliquées au nom du fichier. Les règles intégrées prennent le préfixe d'un code (`ABCD` dans `ABCD-123`) ou ce qui se trouve entre crochets ; elles sont livrées désactivées. Ajoutez les vôtres avec une expression régulière, où `$1` est la première capture. Chaque règle liste des valeurs à exclure, fixe la casse et se teste sur vos noms de fichiers pendant que vous tapez.
- **Mots-clés** — des termes à trouver dans un nom, et les tags que reçoit un fichier qui contient l'un d'eux. Un terme correspond comme mot entier ou n'importe où dans le nom.
- **Dossiers** — des tags pour tout ce qui se trouve dans un dossier, sous-dossiers compris.
- **Suggestions** — des mots qui reviennent sans cesse dans vos noms de fichiers et qu'aucune condition ne couvre encore. Appliquez-en un à ses fichiers tout de suite, ajoutez-le aux mots-clés pour que les analyses suivantes l'appliquent aussi, ou ignorez-le.

![L'onglet Mots-clés avec un mot-clé ouvert, qui liste les fichiers dont le nom contient son terme](../../docs/assets/auto-tag-keywords.png)

![L'onglet Suggestions qui liste des mots tirés des noms de fichiers qu'aucune condition ne couvre encore](../../docs/assets/auto-tag-suggest.png)

Avec **Appliquer lors de l’analyse** activé, les conditions s'appliquent aux fichiers que chaque analyse ajoute ou modifie. **Appliquer aux fichiers existants** les applique une fois à toute la bibliothèque ; c'est irréversible. Dans les deux cas, elles ne font qu'ajouter des tags ordinaires, sans jamais en retirer. Renommer, fusionner ou supprimer un tag dans l'écran Tags met à jour les mots-clés et les règles de dossier qui le citent.

Pour étiqueter un seul fichier à partir de son nom, ouvrez-le : sous ses tags, la vue détaillée découpe le nom en morceaux, et cliquer sur l'un d'eux l'ajoute comme tag.
