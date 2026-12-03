# Vue graphe

![La vue graphe — choisir un tag depuis la recherche pour mettre ses fichiers en évidence, puis faire tourner le même graphe en 3D](../../docs/assets/graph.gif)

La cinquième disposition de l'en-tête dessine votre bibliothèque sous forme de **réseau** : les fichiers et les tags sont des points, et un trait relie un fichier à chacun de ses tags. Les fichiers qui partagent des tags se regroupent autour d'eux, si bien que les groupes et les cas isolés sautent aux yeux. La vue suit la même recherche et les mêmes filtres que la liste, et elle a besoin de tags pour avoir quelque chose à relier. Jusqu'à 5 000 fichiers sont dessinés à la fois ; affinez la liste pour voir les autres.

- **Survolez** un point pour mettre en évidence ce qui lui est relié (un fichier affiche aussi sa miniature à côté du pointeur), et **faites-le glisser** pour tirer le graphe. Cliquer sur un fichier ouvre sa vue détaillée ; cliquer sur un tag filtre la bibliothèque par ce tag.
- Le **champ de recherche** au-dessus du graphe (<kbd>G</kbd>) trouve un fichier ou un tag par son nom : <kbd>Enter</kbd> met la correspondance en évidence et <kbd>Shift</kbd>+<kbd>Enter</kbd> l'ouvre. Cliquez sur le fond pour effacer la mise en évidence. <kbd>F</kbd> fait tenir tout le graphe à l'écran.
- **2D / 3D** bascule entre une carte plate et une carte que vous faites tourner en faisant glisser le fond.
- **Tags automatiques** et **Nœuds orphelins** affichent ou masquent les tags générés automatiquement et les fichiers sans lien. **Réorganiser** redispose le graphe à neuf.
- Le bouton des réglages ouvre un panneau pour l'apparence et la physique : dimensionnez les points selon leur nombre de liens ou selon le nombre de lectures d'un fichier, choisissez quand les libellés apparaissent en fondu, et ajustez les forces qui poussent et tirent le graphe.
- Quand seuls quelques fichiers sont affichés, les points des fichiers deviennent leurs **miniatures**, pour les distinguer d'un coup d'œil ; chacune garde un anneau de la couleur de son type, comme dans la légende. **Miniatures** dans le panneau des réglages active ou désactive cet affichage, et **Limite des miniatures** fixe combien de fichiers peuvent être affichés avant que le graphe revienne aux points (150 par défaut) ; au-delà de la limite, le panneau indique combien de fichiers sont affichés. Les miniatures ne sont dessinées qu'en 2D.
