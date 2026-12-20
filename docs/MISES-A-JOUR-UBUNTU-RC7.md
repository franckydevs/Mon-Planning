# Mon Planning — mise à jour Ubuntu 1.0.0-rc.7

## Architecture et comportement

- La PWA Android / Cloudflare reste sur `main` / `1.0.0-rc.6`. Les modifications RC7
  sont réalisées sur `develop/rc7-ubuntu-auto-update` sans fusion automatique.
- GitHub Actions sur les tags `v1.0.*` compile une AppImage, exécute les tests,
  vérifie la somme SHA-512 du manifeste d'update et publie sur GitHub Releases.
  Les versions `-rc.N` sont des **préversions**.
- `electron-updater` 6.8.11, configuré avec GitHub `franckydevs/Mon-Planning`,
  vérifie les mises à jour 12 secondes après le lancement puis toutes les 4 h.
  Une vérification hors ligne échoue sans empêcher l'utilisation du logiciel.
- Le paquet se télécharge automatiquement. La mise à jour s'installe à la
  **fermeture normale** de l'application, jamais par fermeture imposée.
- Avant d'autoriser l'installation, la version AppImage actuelle est copiée
  dans `~/Applications/Mon-Planning.AppImage.previous`. Cette copie concerne
  **l'exécutable**, et non les données personnelles.
- Le programme d'installation initial `INSTALLER-UBUNTU-RC7.sh` place l'AppImage
  dans `~/Applications/Mon-Planning.AppImage` (nom stable) et installe une entrée
  du menu et l'icône officielle. Le *premier passage depuis RC6 reste manuel*.
- Le stockage de l'application, le protocole `monplanning://app`, son `appId`
  et les paramètres de sécurité Electron restent inchangés.

## Points de contrôle indispensables

1. Exécution de `APPLIQUER-RC7.ps1` et de tous ses tests, sur Windows.
2. GitHub Actions « Publier Mon Planning Ubuntu » vert sur le tag RC7 et
   présence de l'AppImage, de `rc-linux.yml` ou `latest-linux.yml`, et de
   `SHA256SUMS.txt` dans la Release **préversion**.
3. Faire une sauvegarde JSON dans l'application Ubuntu RC6 en dehors du dépôt,
   puis fermer l'application.
4. Installer RC7 une seule fois depuis la Release RC7, via le script Ubuntu.
   Vérifier ouverture via l'icône, données, pointage, hors ligne, sauvegarde.
5. Publier **ensuite** une version plus récente (RC8) depuis le même pipeline :
   sur la RC7 ouverte, vérifier détection/téléchargement, fermer puis rouvrir ;
   vérifier RC8, données inchangées, raccourci et hors ligne.
6. Si un point échoue, ne pas annoncer 1.0.0 stable. Conserver la RC6 et le
   fichier `.previous`. La copie locale de secours se restaure à la main
   uniquement lorsque Mon Planning est fermé.

## Récupération manuelle (si nécessaire)

    test -f "$HOME/Applications/Mon-Planning.AppImage.previous"
    cp "$HOME/Applications/Mon-Planning.AppImage.previous" "$HOME/Applications/Mon-Planning.AppImage"
    chmod +x "$HOME/Applications/Mon-Planning.AppImage"

Ne jamais effacer `~/.config`, le profil Electron, les données IndexedDB, ni
supprimer l'application avant d'avoir fait une sauvegarde JSON.

## Limites honnêtes

- L'AppImage est distribuée via HTTPS GitHub et contrôlée par le SHA-512 du
  manifeste. Il n'y a **pas** de signature applicative Linux indépendante.
- Le système doit être réellement validé sur le PC Ubuntu et par une
  transition RC7→RC8. Une vérification sur un autre système ne suffit pas.
- L'installation sur l'AppImage exige que le compte Ubuntu puisse écrire dans
  `~/Applications` et qu'il y ait suffisamment d'espace disque pour la copie.
- Cette préversion ne publie pas la version finale Android ou Ubuntu `1.0.0`.
