# Mon Planning — recette de livraison (1.0.0-rc.5)

**Le lot n’effectue aucune publication et ne crée aucun dépôt distant.** Le point Git
`fa95579` / `candidat-1.0.0-rc.4` demeure disponible. Une sauvegarde de données
JSON doit être conservée dans `02-SAUVEGARDES`, en dehors du dépôt source.

## Après installation du lot sur Windows

1. Contrôler `npm test`, `node --test scripts/pwa-offline.check.mjs`,
   `npm run build`, `node scripts/check-production.mjs`, `npm audit`.
2. Démarrer `npm run preview -- --port 4173 --strictPort` dans le projet.
3. Vérifier la version `1.0.0-rc.5`, l’indicateur « Prêt hors ligne », et
   l’accès aux emplois, pointeuse, compteurs et sauvegardes. Contrôler
   la mise à jour par une version suivante sur le **même domaine**, sans
   utiliser DevTools : le message « Installer la mise à jour » doit apparaître
   et la mise à jour doit préserver toutes les données après rechargement.
   Pour la première transition depuis RC4, une actualisation peut rester nécessaire.
4. Fermer le serveur, désactiver Internet et rouvrir l’application PWA
   installée. Les tests hors ligne doivent réussir.
5. Enregistrer un nouveau commit et un tag **uniquement après ces tests**.

## GitHub indépendant

- Créer un dépôt **distinct** pour Mon Planning et vérifier le dépôt cible.
- Contrôler que `.gitignore` exclut `node_modules`, `dist`, `release-ubuntu`,
  les sauvegardes `.json`, `.env`, secrets et données personnelles.
- Ajouter un remote `origin` *uniquement pour ce dépôt*, puis pousser après
  vérification manuelle de l’URL. Ne jamais utiliser un remote de Scrapbooking Universe.
- Lancer manuellement `Construire Mon Planning Ubuntu (manuel)` via GitHub Actions.
  Le workflow ne publie pas de release. Télécharger l’artefact AppImage et sa somme SHA256.
- Le build distant ne prouve **pas** que l’application fonctionne sur Ubuntu.

## Essais Ubuntu

- Sur la vraie machine Ubuntu, vérifier l’architecture x86-64.
- Télécharger AppImage et SHA256SUMS.txt ; exécuter `sha256sum -c SHA256SUMS.txt`
  dans leur dossier, puis `chmod +x Mon-Planning-*.AppImage` et lancer l’AppImage.
- Tester création d’emploi, planning, pointeuse, pause rémunérée et non rémunérée,
  jours coupant minuit, rapport, thème, export JSON, restauration dans un profil de
  test, persistance après fermeture, hors ligne, et fermeture de l’application.
- Si Ubuntu bloque l’exécution, relever le message : ne pas désactiver
  aveuglément le bac à sable Chromium pour le contourner.
- La **mise à jour automatique de l’AppImage** n’est pas encore activée : il faut
  d’abord créer le dépôt GitHub dédié, puis configurer `electron-updater`, le
  provider et valider une montée de version réelle avec `latest-linux.yml`.

## Essais Android

- Construire le dossier `dist` avec `npm run build`. Aucun fichier privé ne doit
  s’y trouver. Créer un **nouveau** projet Cloudflare Pages Mon Planning :
  site statique, commande `npm run build`, sortie `dist`, ou téléversement manuel
  de `dist` (notamment `_headers` et `sw.js`). Ne jamais cibler le projet de
  Scrapbooking Universe.
- Dans Chrome Android, ouvrir l’URL HTTPS, attendre « Prêt hors ligne », installer
  la PWA, tester les cinq rubriques, pointage, sauvegarde, mode avion, redémarrage.
- Vérifier les futures mises à jour publiées sur **ce même domaine**.
  L’indicateur peut afficher « Mise à jour disponible » jusqu’au rechargement.
- Aucune synchronisation automatique entre Android et Ubuntu : transfert manuel
  de sauvegardes JSON uniquement.

## Publication stable

Ne marquer `1.0.0` stable qu’après un build reproductible, tests Android et Ubuntu
sur appareils réels, validation de la restauration et d’une vraie mise à jour
PWA / AppImage, plus audit de sécurité incluant Electron et electron-builder.
Le pack actuel est **une préparation**, pas une certification de publication.
