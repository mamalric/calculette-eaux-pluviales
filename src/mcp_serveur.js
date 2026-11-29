#!/usr/bin/env node
/* Calculette Eaux pluviales : serveur MCP local (transport stdio), sans dépendance.
   Il expose les outils de src/api_ia.js qui tournent partout (catalogue, exemple, calcul) ; la
   note de calcul, elle, se produit dans la page (outil eaux_pluviales_note en WebMCP ou
   window.B27.note()). La boucle du serveur (MCP 2026-07-28 et 2025-11-25) est la partie commune
   des outils B27 (src/pilotage_ia.js).
   Usage :
     node src/mcp_serveur.js                 serveur MCP
     node src/mcp_serveur.js --description   écrit la description publiée (b27-outil.json) */
"use strict";
const IA = require("./api_ia.js");
require("./pilotage_ia.js").serveurMCP({
  outil: IA.OUTIL,
  outils: IA.outils(),
  description: IA.description,
  etiquette: "eaux-pluviales",
  instructions: `${IA.OUTIL.description} Commencer par eaux_pluviales_catalogue et eaux_pluviales_exemple pour le format ; eaux_pluviales_calculer rend, pour chaque sortie, le débit et les surfaces par revêtement à transmettre au lot VRD. Chaque résumé dit s'il est conforme, cite le texte dans ses alertes et liste les valeurs prises par défaut (completions) : les rapporter à l'utilisateur. La note de calcul se produit dans la page ${IA.OUTIL.url} (outils WebMCP ou window.B27.note()). ${IA.OUTIL.avertissement}`
});
