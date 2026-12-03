# Où sont vos données

Tout ce que crée Meguri est rangé au même endroit, à l'écart de vos médias (emplacements indiqués pour Linux ; sous Windows, c'est sous `%APPDATA%`, sous macOS sous `~/Library/Application Support`) :

- `~/.config/Meguri/library.sqlite` — vos espaces de travail enregistrés et vos paramètres, ainsi que les métadonnées partagées par tous les espaces de travail.
- `~/.config/Meguri/roots/<id>/db.sqlite` — la base de données de la bibliothèque d'un espace de travail (tags, notes, historique, métadonnées).
- `~/.config/Meguri/roots/<id>/thumbs/` — les miniatures générées.

**Confidentialité :** Meguri fonctionne hors ligne, et vos médias comme les données de votre bibliothèque restent sur votre appareil. Il n'y a ni télémétrie, ni statistiques d'utilisation, ni compte. La seule requête vers Internet est la vérification des mises à jour, qui demande à GitHub la dernière version ; pour désactiver les vérifications automatiques, ouvrez **Paramètres → Application → Mises à jour** et désactivez **Vérifier automatiquement**. Vos fichiers sont envoyés à la fenêtre de l'app par un serveur local, sur votre propre machine. Si vous activez l'[accès à distance](./remote), vos téléphones associés peuvent aussi atteindre les espaces de travail que vous partagez ; rien n'est envoyé au projet Meguri ni à qui que ce soit.

::: info Remarque
Les tags, les notes et l'historique stockés dans la base de données peuvent être perdus quand le format interne des données de Meguri change d'une version à l'autre. Vos fichiers multimédias eux-mêmes ne courent jamais aucun risque.
:::
