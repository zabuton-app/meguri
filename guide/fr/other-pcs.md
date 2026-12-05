# Parcourir les bibliothèques d'un autre PC

Meguri peut ouvrir les espaces de travail partagés d'un autre PC qui exécute Meguri, pour que vous parcouriez, recherchiez et lisiez sa bibliothèque depuis celui-ci. Tout est en lecture seule : les notes s'affichent, mais rien ne peut être modifié, et les fichiers peuvent être téléchargés. C'est **désactivé par défaut**.

## Qui voit quoi {#other-pcs-overview}

Trois sortes d'appareils interviennent : ce PC, les autres PC auxquels il est connecté, et les téléphones et tablettes associés à chaque PC. **Paramètres → Accès à distance** a une partie pour chaque sens. Sous **Partager ce PC**, **Espaces de travail partagés** décide de ce que peut voir chaque appareil associé à ce PC, téléphone comme PC. Sous **Parcourir d'autres PC**, **Se connecter à d'autres PC** permet à ce PC d'ouvrir les bibliothèques des PC qu'il a ajoutés.

![Un schéma : studio-pc partage Videos et Pictures avec un portable grâce à un code d'association, en lecture seule et dans un seul sens ; un téléphone associé à studio-pc les voit par l'accès à distance, et une tablette associée au portable les voit relayés par lui, le tout sur le réseau domestique ou Tailscale](../../docs/assets/other-pcs-overview.png)

Prenons studio-pc, qui contient la bibliothèque et partage deux espaces de travail, Videos et Pictures, et un portable, laptop, qui a ajouté studio-pc :

```text
studio-pc (contient la bibliothèque, partage Videos et Pictures)
├── un téléphone associé à studio-pc
│     voit Videos et Pictures
└── laptop (a ajouté studio-pc avec Ajouter un PC)
      voit Videos et Pictures, et les collections et À regarder plus tard qui contiennent leurs fichiers
      └── un téléphone associé à laptop
            voit la bibliothèque de laptop, et ce que laptop lui relaie de studio-pc
```

- Tout ce qui est vu depuis un autre PC, ou à travers lui, est en lecture seule. Rien ne change sur studio-pc, et lire un fichier ne l'ajoute à l'historique de lecture d'aucun des deux.
- Cela va dans un seul sens. Ajouter studio-pc sur le portable ne permet pas à studio-pc de voir la bibliothèque du portable ; pour cela, associez-les aussi dans l'autre sens.
- Pour les PC, cela ne va qu'à un pas. Un autre PC qui ajoute le portable voit la bibliothèque du portable, pas celle de studio-pc. Seuls les téléphones et les tablettes voient au-delà de leur PC, et seulement dans la limite du réglage de partage de ce PC (voir [Les téléphones et les autres PC](#other-pcs-phones)).

## Connecter deux PC

### Sur le PC qui contient la bibliothèque

1.  Ouvrez **Paramètres → Accès à distance** et, sous **Partager ce PC**, activez l'accès à distance, puis cochez sous **Espaces de travail partagés** ceux que l'autre PC peut voir (voir [Accès à distance depuis votre téléphone](./remote)). Windows peut vous demander s'il faut laisser passer Meguri à travers le pare-feu.
2.  Dans le même onglet, sous **Associer un autre Meguri**, choisissez **Afficher le code d'association** et copiez le code avec **Copier**. Le code ne fonctionne qu'une fois et expire au bout de cinq minutes. **Nouveau code** en crée un autre.

![Paramètres → Accès à distance sur le PC qui contient la bibliothèque, avec un code d'association sous Associer un autre Meguri](../../docs/assets/other-pcs-pair.png)

### Sur le PC depuis lequel vous parcourez

1.  Ouvrez **Paramètres → Accès à distance** et, sous **Parcourir d'autres PC**, activez **Se connecter à d'autres PC**.
2.  Choisissez **Ajouter un PC** et collez le code dans **Code d'association**. La fenêtre indique le nom de l'autre PC et le nombre de minutes qu'il reste au code.
3.  Dans **Nom de ce PC**, saisissez le nom sous lequel l'autre PC affichera celui-ci dans **Appareils associés**, puis choisissez **Ajouter**.

![La fenêtre Ajouter un PC avec un code collé : elle affiche le nom de l'autre PC, ses adresses et le temps restant](../../docs/assets/other-pcs-add.png)

Le PC depuis lequel vous parcourez n'a pas besoin de son propre accès à distance, sauf si ses téléphones doivent voir l'autre PC eux aussi.

## Ce que le partage avec un autre PC implique pour votre bibliothèque {#other-pcs-sharing}

Un PC à qui vous donnez un code voit les mêmes espaces de travail que vos téléphones : ceux cochés sous **Espaces de travail partagés**, ou tous si **Partager tous les espaces de travail** est activé. Il n'y a pas de liste distincte par appareil. Il voit de leurs fichiers ce qu'un téléphone en voit (voir [Accès à distance depuis votre téléphone](./remote)) et, quand deux ou plus sont partagés, une vue **Tout sur** qui les réunit.

Il voit aussi votre **À regarder plus tard** et chacune de vos collections qui contient des fichiers d'un espace de travail partagé. Elles n'affichent que ces fichiers, et leur nombre est celui de ces fichiers. Une collection sans aucun fichier dans un espace de travail partagé n'apparaît pas ; **À regarder plus tard** apparaît même vide.

Les téléphones et tablettes associés à ce PC voient eux aussi vos espaces de travail partagés, à travers lui, dans la limite du réglage de partage de ce PC (voir [Les téléphones et les autres PC](#other-pcs-phones)). Ils ne sont pas associés à votre PC, et n'apparaissent donc pas dans vos **Appareils associés**. Gardez-le en tête quand vous partagez.

Pour ne plus partager un espace de travail, décochez-le : l'autre PC indique alors, à la place de cet espace de travail, qu'il n'est plus partagé. **Révoquer** le PC dans **Appareils associés** lui retire l'accès, et désactiver l'accès à distance arrête tout aussitôt.

## La barre latérale

Chaque PC associé a un groupe dans la barre latérale, après vos propres espaces de travail : une pastille avec les initiales du PC et un point d'état, puis les entrées du PC. Cliquez sur la pastille pour replier ou déplier le groupe ; déplier le groupe d'un PC hors ligne le vérifie de nouveau tout de suite. L'en-tête nomme le PC avant l'espace de travail et l'indique en **Lecture seule**, et le champ de recherche précise sur quel PC il cherche.

![L'espace de travail Videos d'un autre PC ouvert dans Meguri : son groupe dans la barre latérale avec Tout sur, À regarder plus tard et une collection au-dessus d'un séparateur et ses deux espaces de travail en dessous, et son nom dans l'en-tête, en lecture seule](../../docs/assets/other-pcs-browse.png)

### Collections et À regarder plus tard d'un autre PC {#other-pcs-collections}

Les entrées d'un PC suivent le même ordre que les vôtres :

1.  **Tout sur**, suivi du nom du PC, qui recherche dans ses espaces de travail partagés à la fois. Elle est là quand le PC en partage deux ou plus.
2.  **À regarder plus tard**.
3.  Chaque collection du PC qui contient des fichiers d'un espace de travail partagé, dans l'ordre défini sur ce PC. Survolez-en une pour voir son nombre de fichiers.
4.  Un séparateur.
5.  Les espaces de travail que le PC partage.

**À regarder plus tard** et les collections n'affichent que les fichiers des espaces de travail partagés du PC. Triée par **Ordre manuel**, une collection suit l'ordre défini sur ce PC. Comme les espaces de travail, elles sont en lecture seule.

## Lire et télécharger {#other-pcs-playing}

Les fichiers d'un autre PC se lisent dans le lecteur habituel ; l'autre PC les lit et les convertit comme il le ferait pour lui-même. **Télécharger**, dans les détails d'un fichier ou son menu contextuel, enregistre le fichier d'origine sur ce PC.

Ce PC reçoit le fichier directement de l'autre PC : la lecture dépend donc de la connexion entre les deux. Un téléphone qui ouvre un fichier d'un autre PC passe par son propre PC : le fichier va de ce PC au PC du téléphone, puis au téléphone. Sa vitesse dépend des deux connexions, et les deux PC doivent rester allumés.

## Les téléphones et les autres PC {#other-pcs-phones}

Un téléphone ou une tablette associé à ce PC voit aussi, en lecture seule, les bibliothèques des autres PC auxquels ce PC est connecté. Ce PC les relaie, donc le téléphone n'a pas à être associé à ces PC. Seuls les téléphones en bénéficient : un autre PC associé à celui-ci, non.

Sur le téléphone, **Choisir un espace de travail** liste d'abord les entrées de ce PC, puis une section par PC, avec son nom et son état en titre, ses entrées dans l'ordre de la barre latérale et le nombre de fichiers de chaque collection.

![La liste Choisir un espace de travail du téléphone : À regarder plus tard et Music de ce PC, puis studio-pc, En ligne, avec Tout, À regarder plus tard, une collection et deux espaces de travail](../../docs/assets/other-pcs-phone.png)

Sur une tablette, la barre latérale montre chaque PC sous forme de groupe après les vignettes de ce PC, comme sur l'ordinateur : une pastille avec ses initiales et son point d'état, qui replie le groupe. La tablette retient quels groupes sont repliés ; ceux de l'ordinateur ne changent pas.

![Une tablette avec Videos de studio-pc ouvert depuis le groupe de studio-pc dans la barre latérale](../../docs/assets/other-pcs-tablet.png)

### Choisir ce que voient les téléphones {#other-pcs-phone-share}

Sous **Partager ce PC → Espaces de travail partagés** :

- Avec **Partager tous les espaces de travail** activé, les téléphones voient les espaces de travail de tous les PC connectés, avec le **Tout**, **À regarder plus tard** et les collections de chaque PC.
- Sinon, la liste montre aussi les espaces de travail de chaque PC connecté sous un titre portant son nom, et les téléphones ne voient que ceux que vous cochez. Le **Tout**, **À regarder plus tard** et les collections d'un PC n'apparaissent que si tous ses espaces de travail sont cochés, puisqu'ils les couvrent tous.

La liste ne montre un PC que tant que **Se connecter à d'autres PC** est activé et que ce PC partage au moins un espace de travail avec celui-ci. Un téléphone ne voit jamais plus que ce que l'autre PC partage avec celui-ci. Tant que **Se connecter à d'autres PC** est désactivé, rien n'est relayé et les téléphones ne voient que les espaces de travail de ce PC. Retirer un PC le retire aussi de la sélection.

### Quand un PC est injoignable

Le téléphone continue de lister un PC injoignable, avec son état, par exemple **Hors ligne**. Ouvrir l'une de ses entrées affiche un court message avec le nom et l'état du PC, et **Réessayer**. Meguri, sur ce PC, continue d'essayer de joindre l'autre PC ; les [états](#other-pcs-statuses) disent quoi faire. Quand le téléphone ne peut pas joindre ce PC lui-même, il l'indique à la place.

## Retirer un PC

Faites un clic droit sur la pastille et choisissez **Retirer ce PC**, ou choisissez **Supprimer** dans **Paramètres → Accès à distance**. Cela ne retire le PC que de ce Meguri. Cela ne retire **pas** ce PC des **Appareils associés** de l'autre ; révoquez-le là-bas aussi. **Renommer**, à côté de **Supprimer**, change le nom sous lequel ce PC affiche l'autre.

## Dépannage {#other-pcs-troubleshooting}

### États {#other-pcs-statuses}

Le point de la pastille montre l'état du PC. **Paramètres → Accès à distance** affiche le même état en toutes lettres sous **PC associés**, et le téléphone l'affiche à côté du nom du PC. Tant que **Se connecter à d'autres PC** est désactivé, la liste indique **Pas de connexion**, avec la date de la dernière connexion du PC.

| Point                          | État                                               | Que faire                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vert                           | En ligne                                           | Rien.                                                                                                                                                                                                                                                                                                                                         |
| Anneau couleur d'avertissement | Hors ligne                                         | Vérifiez que l'autre PC est allumé avec Meguri en marche, et que les deux PC sont sur le même réseau ou sur Tailscale. Meguri réessaie toutes les 30 secondes et ouvre l'espace de travail tout seul dès que le PC répond. **Réessayer** à l'écran, ou **Vérifier de nouveau** dans **Paramètres → Accès à distance**, vérifie tout de suite. |
| Rouge                          | L'accès a été retiré, ou l'identité du PC a changé | Affichez un nouveau code sur l'autre PC et choisissez **Associer de nouveau**. L'accès est retiré quand le PC est révoqué dans **Appareils associés** là-bas ; l'identité change après une réinstallation de Meguri là-bas.                                                                                                                   |
| Couleur d'accent du thème      | Mise à jour nécessaire                             | Mettez à jour Meguri sur le PC que l'écran nomme. S'il s'agit de ce PC, **Rechercher des mises à jour** ouvre les réglages de mise à jour.                                                                                                                                                                                                    |
| Gris                           | Vérification                                       | Patientez un instant.                                                                                                                                                                                                                                                                                                                         |

Seul un PC hors ligne est réessayé tout seul ; les autres états attendent votre intervention.

![L'écran affiché à la place de la bibliothèque tant que l'autre PC est injoignable, avec Réessayer et Associer de nouveau](../../docs/assets/other-pcs-offline.png)

Si l'autre PC cesse de partager l'espace de travail ouvert, Meguri l'indique à la place de la bibliothèque et propose les espaces de travail que ce PC partage encore.

Un espace de travail ou une collection que l'autre PC se met à partager apparaît la prochaine fois que ce PC le vérifie : au démarrage de Meguri, après **Vérifier de nouveau** ou **Réessayer**, ou après avoir désactivé puis réactivé **Se connecter à d'autres PC**.

### Donnez à l'hôte une adresse fixe sur le réseau domestique {#other-pcs-fixed-address}

L'association mémorise les adresses que l'autre PC avait la dernière fois qu'il a répondu. Un PC qui n'atteint l'hôte que par le réseau domestique cesse de se connecter quand cette adresse change, par exemple après que l'hôte est passé sur un autre réseau ; l'écran « hors ligne » le signale aussi. Donnez à l'hôte une adresse fixe : une réservation DHCP dans votre routeur, ou une adresse IP statique sur l'hôte. Si l'adresse a déjà changé, affichez un nouveau code sur l'hôte et choisissez **Associer de nouveau**.

### Tailscale

Quand les deux PC sont sur Tailscale, ils se connectent de n'importe où, et l'adresse Tailscale ne change pas : rien d'autre n'est à faire. Le code d'association contient les adresses de l'hôte, celle de Tailscale comprise. **Utiliser le certificat HTTPS de Tailscale** (voir [Pas d'avertissement de certificat via Tailscale](./remote#remote-tailscale)) ne concerne que les téléphones : un PC vérifie l'autre PC grâce au certificat créé par Meguri, qu'il mémorise lors de l'association, donc il n'avertit jamais.

### Pare-feu

Le PC qui contient la bibliothèque doit laisser Meguri accepter les connexions. Windows demande une fois. Les pare-feu Linux peuvent abandonner en silence les connexions du réseau domestique : autorisez le port (47823, sauf si vous l'avez changé dans **Avancé → Port** de **Accès à distance**). Si **Ajouter un PC** indique que la connexion a échoué, vérifiez ce point, et que l'accès à distance est activé là-bas.

### Versions

Les deux PC doivent exécuter des versions de Meguri qui se comprennent. L'association fonctionne entre versions différentes, mais quand les versions ne correspondent pas, le PC reçoit le point couleur d'accent et indique quel PC mettre à jour (voir [États](#other-pcs-statuses)). Mettez à jour Meguri sur le PC que le message nomme, ou sur les deux.
