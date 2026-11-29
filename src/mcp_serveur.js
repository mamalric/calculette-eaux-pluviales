#!/usr/bin/env node
/* Calculette Eaux pluviales : serveur MCP local (transport stdio), sans dépendance.
   Il expose les outils de src/api_ia.js qui tournent partout (catalogue, exemple, calcul) ;
   la note de calcul, elle, se produit dans la page (outil eaux_pluviales_note en WebMCP ou
   window.B27.note()). Repris du serveur de la Calculette Eau froide (convention b27-outil 1).
   Protocole : MCP 2026-07-28 (sans état : server/discover, puis chaque requête porte
   params._meta["io.modelcontextprotocol/protocolVersion"]) et, pour les clients actuels,
   l'ancienne poignée de main initialize (2025-11-25 et avant). Un message JSON par ligne sur
   stdin et stdout ; rien d'autre sur stdout ; journal sur stderr ; fin à la fermeture de stdin.
   Usage :
     node src/mcp_serveur.js                 serveur MCP
     node src/mcp_serveur.js --description   écrit la description publiée (b27-outil.json) */
"use strict";
const IA = require("./api_ia.js");

const NOUVELLE = "2026-07-28";
const ANCIENNES = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const CLE_VERSION = "io.modelcontextprotocol/protocolVersion";
const INFO = { name: IA.OUTIL.id, title: IA.OUTIL.nom, version: IA.OUTIL.version };
const INSTRUCTIONS = `${IA.OUTIL.description} Commencer par eaux_pluviales_catalogue et eaux_pluviales_exemple pour le format ; eaux_pluviales_calculer rend, pour chaque sortie, le débit et les surfaces par revêtement à transmettre au lot VRD. Chaque résumé dit s'il est conforme, cite le texte dans ses alertes et liste les valeurs prises par défaut (completions) : les rapporter à l'utilisateur. La note de calcul se produit dans la page ${IA.OUTIL.url} (outils WebMCP ou window.B27.note()). ${IA.OUTIL.avertissement}`;

if (process.argv.includes("--description")) {
  process.stdout.write(JSON.stringify(IA.description(), null, 1) + "\n");
  process.exit(0);
}

const OUTILS = IA.outils().filter(o => o.lieu === "partout");
const PAR_NOM = Object.fromEntries(OUTILS.map(o => [o.name, o]));
const journal = (...m) => process.stderr.write("[eaux-pluviales] " + m.join(" ") + "\n");
const envoyer = m => process.stdout.write(JSON.stringify(m) + "\n");
const erreur = (id, code, message, data) => envoyer({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });

function traiter(m) {
  if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
    if (m && m.id != null) erreur(m.id, -32600, "Requête JSON-RPC invalide.");
    return;
  }
  const notification = m.id === undefined;
  if (notification) return;   // notifications/initialized, notifications/cancelled... : rien à répondre
  const p = m.params || {}, meta = p._meta || {};
  const ere = meta[CLE_VERSION] ? "nouvelle" : "ancienne";
  if (ere === "nouvelle" && meta[CLE_VERSION] !== NOUVELLE && m.method !== "server/discover")
    return erreur(m.id, -32022, `Version du protocole non prise en charge : ${meta[CLE_VERSION]}.`, { supported: [NOUVELLE], requested: meta[CLE_VERSION] });
  const repondre = r => envoyer({ jsonrpc: "2.0", id: m.id, result: ere === "nouvelle" ? { resultType: "complete", ...r, _meta: { "io.modelcontextprotocol/serverInfo": INFO } } : r });

  switch (m.method) {
    case "initialize": {
      const v = ANCIENNES.includes(p.protocolVersion) ? p.protocolVersion : ANCIENNES[0];
      return envoyer({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: INFO, instructions: INSTRUCTIONS } });
    }
    case "server/discover":
      return envoyer({ jsonrpc: "2.0", id: m.id, result: { resultType: "complete", supportedVersions: [NOUVELLE], capabilities: { tools: {} }, instructions: INSTRUCTIONS,
        ttlMs: 3600000, cacheScope: "global", _meta: { "io.modelcontextprotocol/serverInfo": INFO } } });
    case "ping":
      return repondre({});
    case "tools/list": {
      const tools = OUTILS.map(o => { const x = IA.publie(o); delete x.lieu; return x; });
      return repondre(ere === "nouvelle" ? { tools, ttlMs: 3600000, cacheScope: "global" } : { tools });
    }
    case "tools/call": {
      const o = PAR_NOM[p.name];
      if (!o) return erreur(m.id, -32602, `Outil inconnu : ${p.name}. Outils : ${OUTILS.map(x => x.name).join(", ")}.`);
      try {
        const r = o.executer(p.arguments || {});
        const invalide = r && Array.isArray(r.erreurs) && r.erreurs.length > 0 && r.conforme === false && /invalide/.test(r.verdict || "");
        return repondre({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: invalide });
      } catch (e) {
        journal("erreur", p.name, e.stack || e.message);
        return repondre({ content: [{ type: "text", text: `Échec de ${p.name} : ${e.message}` }], isError: true });
      }
    }
    default:
      return erreur(m.id, -32601, `Méthode inconnue : ${m.method}.`);
  }
}

let tampon = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", morceau => {
  tampon += morceau;
  let i;
  while ((i = tampon.indexOf("\n")) >= 0) {
    const ligne = tampon.slice(0, i).trim(); tampon = tampon.slice(i + 1);
    if (!ligne) continue;
    let m;
    try { m = JSON.parse(ligne); } catch (e) { erreur(null, -32700, "JSON illisible."); continue; }
    try { traiter(m); } catch (e) { journal("erreur", e.stack || e.message); if (m && m.id != null) erreur(m.id, -32603, "Erreur interne."); }
  }
});
process.stdin.on("end", () => process.exit(0));
journal(`prêt (${OUTILS.length} outils, MCP ${NOUVELLE} et ${ANCIENNES[0]})`);
