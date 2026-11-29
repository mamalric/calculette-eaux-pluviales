---
id: 2026-11-29-calculette-eaux-pluviales    # AAAA-MM-JJ-slug, écrit une fois, jamais modifié (même si le dossier bouge)
nom: Calculette Eaux pluviales
type: application
statut: actif
pitch: Eaux pluviales du bâtiment : gouttières, EEP, descentes et collecteurs jusqu'à la sortie VRD (NF DTU 60.11 P3).
cree: 2026-11-29
maj: 2026-11-29
tags: [plomberie, eaux-pluviales, calculette, dtu-60.11]
stack: HTML + CSS + JS vanilla, une seule page, sans build (comme la Calculette Eau froide)
lancer: start.bat (sert le dossier sur http://localhost:8784) ; tests : node tests/test_dtu6011p3.js et node tests/test_ia.js
site: https://mamalric.github.io/calculette-eaux-pluviales/
depot: https://github.com/mamalric/calculette-eaux-pluviales
---

# Calculette Eaux pluviales

## Objectif
Donner à l'équipe CVC de B27 une calculette web, sur la carte "Dimensionnement Eaux pluviales" déjà réservée sur le Hub B27 (rubrique plomberie), pour dimensionner les eaux pluviales dans le bâtiment, des toitures jusqu'à la sortie vers le lot VRD : surfaces réceptrices, gouttières et chéneaux, entrées d'eaux pluviales, descentes, trop-pleins et collecteurs, selon le NF DTU 60.11 P3 (août 2013) et la NF EN 12056-3 (novembre 2000), avec les contrôles d'implantation du DTU 43.1. Chaque sortie transmet ses surfaces par revêtement et son débit à la Gestion des eaux pluviales (`2026-11-17_Calculette AS`), qui calcule la rétention et le débit de Caquot côté VRD. L'interface part de la Calculette Eau froide (synoptique, note de calcul à la charte B27, pilotage par une IA).

## État actuel
Carte du parcours en version 1, validée par Marius le 2026-11-29, avec les décisions du même jour : sortie posée par l'utilisateur à la limite du lot fixée par le marché, texte "Copier pour le VRD" (outil VRD inchangé), version 1 complète avec gouttières et chéneaux (avec ou sans pente, intérieurs compris), relevage et récupération des eaux de pluie de côté. Le moteur de calcul (`src/dtu6011p3.js`, 20 tests dans `tests/test_dtu6011p3.js`) retrouve les tableaux 1, 3, 7, 8 et B.1 du NF DTU 60.11 P3. La page (`index.html`, `src/ep.js`) le relie au synoptique de l'Eau froide retourné : sortie en bas, toitures en haut, tracé vertical pour une descente, horizontal pour un collecteur, panneaux de saisie des entrées d'eau (EEP, gouttière, chéneau) et des tronçons, onglet des toitures, résultats, alertes citées, texte "Copier pour le VRD", synthèse, enregistrement en .json, et la note de calcul à la charte B27 (`src/note_b27.js` et `src/charte_b27.js`, repris de l'Eau froide), ouverte dans un onglet et enregistrée en PDF par le navigateur. Pilotable par une IA selon la convention b27-outil 1 de l'Eau froide : module `src/api_ia.js` (format du réseau, passage au moteur commun à la page, résumé pour un agent), `window.B27` et WebMCP dans la page, `llms.txt`, `b27-outil.json`, serveur MCP `src/mcp_serveur.js`, 10 tests (`tests/test_ia.js`). Essayées dans le navigateur le 2026-11-29 (exemple, tracé à la souris, chéneau intérieur, deuxième sortie, note imprimée en PDF, réseau chargé par `window.B27` et disposé seul), pas encore par Marius. Publiée le 2026-11-29 à la demande de Marius : dépôt public `mamalric/calculette-eaux-pluviales` (branches `main`, servie par GitHub Pages, et `dev`), favicons et image d'aperçu au modèle de l'Eau froide. La carte "Dimensionnement Eaux pluviales" du Hub B27 est en bêta et ouvre l'adresse publiée depuis le 2026-11-29.

## Prochaine étape
Faire essayer la page et la note à Marius et relire les choix du moteur signalés au journal du 2026-11-29 (diamètres intérieurs du tableau 8, lectures côté sécurité, écarts du tableau B.1). Ensuite, sur sa demande : décider de la mise en commun de la partie générique du pilotage par une IA avec les autres calculettes, et retirer la mention bêta une fois l'outil confronté à une affaire déjà calculée.

## Utilisation
Double-clic sur `start.bat`, ou `python -m http.server 8784` dans le dossier, puis http://localhost:8784. Onglet Projet et toitures : pluie, niveaux, toitures. Onglet Synoptique : outil Tracer depuis la sortie S, bouton "Entrée d'eau" sur un bout de ligne, surface et ouvrage dans le panneau. Onglet Résultats : sorties, entrées, tronçons, implantation, "Copier pour le VRD". Bouton "Note de calcul" : la note s'ouvre dans un nouvel onglet, Ctrl + P pour le PDF ; son cartouche se remplit dans l'onglet Projet et toitures. Pour un agent : `llms.txt` (mode d'emploi), `window.B27` dans la page, `require("./src/api_ia.js").calculer(reseau)` dans Node, ou le serveur MCP (`claude mcp add eaux-pluviales -- node <dossier>/src/mcp_serveur.js`).
