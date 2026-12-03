# Infos de la photo

![La vue détaillée d'une photo avec ses tags d'appareil et d'objectif, ses pastilles de date de prise de vue et d'exposition, et la section Infos de la photo qui liste les réglages de l'appareil](../../docs/assets/photo-details.png)

Les appareils photo et les téléphones notent quand et comment chaque photo a été prise, dans ses données EXIF. Meguri les lit quand il analyse une photo : les photos ont ainsi une **date de prise de vue**. Elles trouvent leur jour dans la [chronologie](./timeline) et dans le graphique de contributions réglés sur **Prise de vue**, et le filtre et le tri par date de prise de vue les prennent en compte. Les photos déjà présentes dans votre bibliothèque sont lues à la prochaine analyse.

Ouvrez une photo pour voir ce que disent ses données EXIF :

- Sous le mémo, des pastilles indiquent quand le fichier a été pris, dans le fuseau horaire de cet ordinateur, ainsi que l'appareil, l'objectif, l'exposition (`f/5.6 · 1/250s · ISO 200`) et la focale — chacune seulement si la photo la fournit. La pastille **Prise de vue** s'affiche aussi pour les vidéos qui ont une date d'enregistrement.
- La section **Infos de la photo** liste le reste, comme les propriétés d'un fichier dans votre gestionnaire de fichiers : l'heure locale à l'endroit où la photo a été prise (avec son fuseau horaire), l'appareil, l'objectif, l'ouverture, le temps de pose, l'ISO, la correction d'exposition, la focale, le mode de mesure, le flash, la balance des blancs, le programme d'exposition, les dimensions, le logiciel, l'auteur et le copyright. Seuls les champs présents dans la photo sont listés. Son emplacement n'est pas affiché.

L'analyse donne aussi à chaque photo un tag `camera:` et un tag `lens:` : l'écran Tags compte ainsi vos photos par appareil et par objectif. Cliquez sur l'un d'eux sur une photo pour trouver toutes les photos prises avec.
