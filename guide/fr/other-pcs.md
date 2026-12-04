# Parcourir les bibliothèques d'un autre PC

Meguri peut ouvrir les espaces de travail partagés d'un autre PC qui exécute Meguri, pour que vous parcouriez, recherchiez et lisiez sa bibliothèque depuis celui-ci. Tout est en lecture seule : les notes s'affichent, mais rien ne peut être modifié, et les fichiers peuvent être téléchargés. C'est **désactivé par défaut**.

## Sur le PC qui contient la bibliothèque

1.  Ouvrez **Paramètres → Accès à distance** et activez-le, puis cochez sous **Espaces de travail partagés** ceux que l'autre PC peut voir (voir [Accès à distance depuis votre téléphone](./remote)). Windows peut vous demander s'il faut laisser passer Meguri à travers le pare-feu.
2.  Dans le même onglet, sous **Associer un autre Meguri**, choisissez **Afficher le code d'association** et copiez le code avec **Copier**. Le code ne fonctionne qu'une fois et expire au bout de cinq minutes. **Nouveau code** en crée un autre.

![Paramètres → Accès à distance sur le PC qui contient la bibliothèque, avec un code d'association sous Associer un autre Meguri](../../docs/assets/other-pcs-pair.png)

Les téléphones associés à ce PC peuvent voir les bibliothèques des PC auxquels ce PC est connecté : un PC qui partage des espaces de travail avec celui-ci est donc aussi visible de ces téléphones, dans la limite de ce que ce PC partage avec eux (voir [Accès à distance depuis votre téléphone](./remote)). Gardez-le en tête quand vous partagez.

## Sur le PC depuis lequel vous parcourez

1.  Ouvrez **Paramètres → Accès à distance** et activez **Se connecter à d'autres PC**.
2.  Choisissez **Ajouter un PC** et collez le code dans **Code d'association**. La fenêtre indique le nom de l'autre PC et le nombre de minutes qu'il reste au code.
3.  Dans **Nom de ce PC**, saisissez le nom sous lequel l'autre PC affichera celui-ci dans **Appareils associés**, puis choisissez **Ajouter**.

![La fenêtre Ajouter un PC avec un code collé : elle affiche le nom de l'autre PC, ses adresses et le temps restant](../../docs/assets/other-pcs-add.png)

## Donnez à l'hôte une adresse fixe sur le réseau domestique {#other-pcs-fixed-address}

L'association mémorise les adresses que l'autre PC avait à ce moment-là. Un PC qui n'atteint l'hôte que par le réseau domestique cesse de se connecter quand cette adresse change. Donnez à l'hôte une adresse fixe : une réservation DHCP dans votre routeur, ou une adresse IP statique sur l'hôte. Avec Tailscale, l'adresse ne change pas, donc rien n'est à faire. Si l'adresse a déjà changé, affichez un nouveau code sur l'hôte et choisissez **Associer de nouveau**.

## La barre latérale

Chaque PC associé a un groupe dans la barre latérale, après vos propres espaces de travail : une pastille avec les initiales du PC et un point d'état, et une vignette par espace de travail partagé. Quand il en partage deux ou plus, le groupe a aussi une vignette **Tout sur** suivie du nom du PC, qui les recherche tous à la fois. Cliquez sur la pastille pour replier ou déplier le groupe.

Avant les espaces de travail, après la vignette **Tout sur**, viennent une vignette **À regarder plus tard** et une vignette par collection du PC qui contient des fichiers d'un espace de travail partagé, avec un séparateur en dessous, dans le même ordre que vos propres entrées. Elles n'affichent que ces fichiers ; **Ordre manuel** suit l'ordre défini sur ce PC. Comme les espaces de travail, elles sont en lecture seule.

![L'espace de travail Videos d'un autre PC ouvert dans Meguri : son groupe dans le rail et son nom dans l'en-tête, en lecture seule](../../docs/assets/other-pcs-browse.png)

| Point                          | État                                               | Que faire                                                                                                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vert                           | En ligne                                           | Rien.                                                                                                                                                                                                                                                           |
| Anneau couleur d'avertissement | Hors ligne                                         | Vérifiez que l'autre PC est allumé avec Meguri en marche, et que les deux PC sont sur le même réseau ou sur Tailscale. Meguri réessaie toutes les 30 secondes et ouvre l'espace de travail tout seul dès que le PC répond. **Réessayer** vérifie tout de suite. |
| Rouge                          | L'accès a été retiré, ou l'identité du PC a changé | Affichez un nouveau code sur l'autre PC et choisissez **Associer de nouveau**. L'accès est retiré quand le PC est révoqué dans **Appareils associés** là-bas ; l'identité change après une réinstallation de Meguri là-bas.                                     |
| Couleur d'accent du thème      | Mise à jour nécessaire                             | Mettez à jour Meguri sur le PC que l'écran nomme. S'il s'agit de ce PC, **Rechercher des mises à jour** ouvre les réglages de mise à jour.                                                                                                                      |
| Gris                           | Vérification                                       | Patientez un instant.                                                                                                                                                                                                                                           |

L'écran « hors ligne » précise aussi que l'adresse du PC a peut-être changé, par exemple parce qu'il est passé sur un autre réseau ; **Associer de nouveau** avec un nouveau code règle le problème.

![L'écran affiché à la place de la bibliothèque tant que l'autre PC est injoignable, avec Réessayer et Associer de nouveau](../../docs/assets/other-pcs-offline.png)

Si l'autre PC cesse de partager l'espace de travail ouvert, Meguri l'indique à la place de la bibliothèque et propose les espaces de travail que ce PC partage encore.

## Retirer un PC

Faites un clic droit sur la pastille et choisissez **Retirer ce PC**, ou choisissez **Supprimer** dans **Paramètres → Accès à distance**. Cela ne retire le PC que de ce Meguri. Cela ne retire **pas** ce PC des **Appareils associés** de l'autre ; révoquez-le là-bas aussi.

## Pare-feu

Le PC qui contient la bibliothèque doit laisser Meguri accepter les connexions. Windows demande une fois. Les pare-feu Linux peuvent abandonner en silence les connexions du réseau domestique : autorisez le port (47823, sauf si vous l'avez changé dans **Avancé → Port** de **Accès à distance**).
