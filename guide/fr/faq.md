# FAQ

## Une vidéo ne se lit pas — que faire ?

La plupart des formats se lisent dans l'app, mais quelques codecs ne sont pas pris en charge par le lecteur intégré. Utilisez **Ouvrir avec une application externe** dans la vue détaillée pour lire le fichier avec le lecteur par défaut de votre système.

## J'ai ajouté des fichiers à mon dossier, mais ils n'apparaissent pas.

Cliquez sur **Analyser** dans l'en-tête pour relancer l'analyse de l'espace de travail. Les nouveaux fichiers sont aussi pris en compte automatiquement au prochain démarrage de l'app.

## J'ai déplacé ou renommé des fichiers — ai-je perdu mes tags ?

Non. Meguri identifie les fichiers par leur contenu : les tags, les notes, les favoris et l'historique suivent un fichier quand il est renommé ou déplacé, même vers un autre espace de travail. Lancez simplement une analyse après avoir réorganisé.

## Meguri modifie-t-il mes fichiers d'une façon ou d'une autre ?

Non. Meguri lit seulement les dossiers que vous ajoutez. Les miniatures et les métadonnées sont stockées dans son propre dossier de données, jamais à côté de vos médias. L'exception est une commande que vous exécutez sur un fichier, comme **Convertir l’audio en PCM (MOV)** : elle écrit un nouveau fichier à côté de l'original (ou dans le dossier indiqué par la commande), laisse l'original tel quel et n'écrase jamais un fichier existant. Une commande que vous ajoutez vous-même lance le programme que vous indiquez, qui peut faire tout ce que fait ce programme.

## Comment essayer une version avant sa sortie ?

Certaines versions sont précédées d'une version candidate, une version de test publiée sur la [page des versions](https://github.com/zabuton-app/meguri/releases). L'app ne la propose jamais comme mise à jour. Pour être informé des nouvelles, abonnez-vous au [flux des versions](https://github.com/zabuton-app/meguri/releases.atom) ou, sur GitHub, choisissez **Watch → Custom → Releases** dans le dépôt. Une version candidate utilise les mêmes données que l'app installée : pour ne pas toucher à votre bibliothèque, lancez-la avec `--user-data-dir=<un dossier vide>` et ajoutez une copie de vos médias. L'app ne vous signalera pas non plus la version stable qui suit : installez-la depuis la page des versions.

## Comment désinstaller proprement ?

Désinstallez l'app comme d'habitude sur votre système, puis supprimez le dossier de données de Meguri (voir [Où sont vos données](./data)) si vous voulez aussi effacer les miniatures, les tags et les paramètres. Vos fichiers multimédias ne sont pas touchés.
