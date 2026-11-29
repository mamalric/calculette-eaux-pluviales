# Calculette Eaux pluviales

Calculette web autonome, sans serveur ni build, en ligne sur https://mamalric.github.io/calculette-eaux-pluviales/ : évacuation des eaux pluviales du bâtiment selon le NF DTU 60.11 P3 (août 2013) et la NF EN 12056-3, des toitures jusqu'aux sorties vers le lot VRD (gouttières, chéneaux, entrées d'eaux pluviales, descentes, collecteurs, trop-pleins), saisie sur un synoptique. Elle produit sa note de calcul à la charte B27 et, pour chaque sortie, le débit et les surfaces par revêtement à transmettre à la Gestion des eaux pluviales.

Tests : `node tests/test_dtu6011p3.js` et `node tests/test_ia.js`. Pilotage par une IA : `llms.txt` et `b27-outil.json`. En local : `start.bat`. La fiche du projet est `FICHE.md`.
