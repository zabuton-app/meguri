# Comparer deux images

Cette fonction est expérimentale, signalée par un bécher : elle peut changer ou disparaître dans une version future.

Sélectionnez exactement deux images et cliquez sur **Comparer** dans la barre de sélection pour voir ce qui les différencie : une copie retouchée, un nouvel export, deux prises à la suite. La première image sélectionnée est **A**, la seconde **B** ; **Inverser A et B** (<kbd>S</kbd>) les échange.

Meguri cherche où B se situe dans A : une copie recadrée ou décalée s'aligne au lieu d'apparaître comme modifiée partout. Il se fie aux contours des images, si bien qu'une copie plus claire, plus sombre ou dans un autre thème s'aligne quand même, et à des points caractéristiques qu'il trouve dans les deux, si bien qu'un grand décalage s'aligne aussi. Une copie à une autre taille (une miniature, un recadrage agrandi, jusqu'à quatre fois dans un sens comme dans l'autre) est dessinée à la taille qui l'aligne, et le coin inférieur droit indique l'échelle ; elle ne peut pas être tournée. Le coin inférieur droit indique le décalage trouvé et le degré de correspondance des deux, en pourcentage. La correspondance compare uniquement les contours, pas les couleurs : elle dit à quel point les formes s'alignent, pas si les pixels sont identiques. Une correspondance faible est signalée et la vue s'ouvre avec **Aligner** désactivé, les deux images posées dans le coin supérieur gauche : il se peut que ce ne soit pas la même image, ou que l'une soit tournée, ce que la recherche ne gère pas. **Aligner** active ou désactive le décalage dans tous les cas.

Les vues comparent les deux images là où elles se chevauchent. Ce qui se trouve hors du chevauchement, dans l'une ou l'autre image, est affiché atténué.

Quatre façons de regarder la paire (<kbd>1</kbd>–<kbd>4</kbd>) :

- **Curseur** : A à gauche de la poignée, B à droite. Faites glisser la poignée pour déplacer la séparation.
- **Différence** : les pixels identiques deviennent noirs, seuls les changements apparaissent.
- **Superposition** : B par-dessus A, avec l'opacité réglée par le curseur de la barre d'outils.
- **Clignotement** : A et B s'affichent tour à tour. Quand la réduction des animations est activée, appuyez sur <kbd>Space</kbd> pour basculer.

Faites défiler pour zoomer et glissez pour vous déplacer ; les deux images bougent ensemble. <kbd>0</kbd> ou un double-clic réajuste la paire dans la fenêtre, et <kbd>Esc</kbd> ferme la vue. Le bouton à côté du bouton de fermeture réduit la vue en un panneau centré et inversement, comme dans Découverte. Les vidéos ne peuvent pas être comparées.
