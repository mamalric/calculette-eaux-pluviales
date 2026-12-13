/* Pilotage par une IA des outils B27, convention "b27-outil 1" : partie commune à toutes les
   calculettes. Copie maîtresse dans _modele/_outils/pilotage-ia/ ; chaque calculette en porte une
   copie identique, src/pilotage_ia.js (python copier.py <dossier de la calculette>), que ses tests
   comparent à la copie maîtresse. Ne pas modifier une copie : modifier la maîtresse, puis recopier.
   Sans dépendance ni accès au DOM hors de la page : chargé par la page (script classique, global
   PILOTAGE_IA, avant src/api_ia.js) et par Node (require).
   Ce qui est propre à une calculette reste dans son src/api_ia.js : schémas, completer, résumé,
   outils, description. Ici : forme publiée d'un outil, actions de la page (lire, charger,
   restaurer, note), window.B27 et déclaration WebMCP, serveur MCP en stdio, client MCP de test. */
(function (racine) {
  "use strict";
  const CONVENTION = "b27-outil 1";
  const VERSION = "1";
  const copie = x => JSON.parse(JSON.stringify(x == null ? {} : x));
  const num = x => x != null && x !== "" && isFinite(Number(x));

  /* Forme publiée d'un outil (b27-outil.json, tools/list) : sans la fonction executer. Un outil
     déclare name, title, description, inputSchema, lieu ("partout" : page, serveur MCP, Node ;
     "page" : il agit sur la page ouverte) et lecture (lecture seule ou non). */
  const publie = o => ({ name: o.name, title: o.title, description: o.description, inputSchema: o.inputSchema, lieu: o.lieu,
    annotations: { readOnlyHint: o.lecture, ...(o.lecture ? {} : { destructiveHint: false }), idempotentHint: true, openWorldHint: false } });

  /* ------------------------------------------------------------------ actions de la page
     o.page : ce que fournit la page :
       donnees() (ou reseau() / projet()) : l'objet saisi, tel que la page l'enregistre ;
       resultat() : le résultat du calcul affiché ; pret() : la note peut être produite ;
       installer(d, disposer) : remplace l'objet affiché (le dispose si demandé) et rend le nombre
       de coudes ajoutés ; affaire(champs) ; note() : la NoteB27 ; cle : clé du stockage local ;
       versionTrace : version du tracé du synoptique.
     o.completer(d) rend { [cle]: objet complété, erreurs, ajouts } ; o.resumer(objet, resultat,
     complement) rend le résumé. o.cle : "reseau" (défaut) ou "projet". o.disposer : l'objet est un
     réseau à coordonnées x, y, disposé par la page quand elles manquent (défaut : cle "reseau").
     o.messages : coudes(n) (remarque sur les coudes ajoutés), noteVide(page) (erreurs rendues quand
     la note ne peut pas être produite), aucun (rien à restaurer). */
  function actionsPage(o) {
    const page = o.page, cle = o.cle || "reseau", nom = cle === "reseau" ? "réseau" : cle;
    const disposer = o.disposer != null ? o.disposer : cle === "reseau";
    const M = o.messages || {};
    const donnees = () => (page.donnees ? page.donnees() : page[cle]());
    const AVANT = page.cle + "_avant_ia";
    const vide = { erreurs: [], ajouts: [] };
    const courant = c => { const res = page.resultat(); return res ? o.resumer(donnees(), res, c || vide) : null; };
    const sansXY = d => Array.isArray(d.noeuds) && d.noeuds.some(n => !num(n.x) || !num(n.y));
    const valide = o.valide || (d => !!d && typeof d === "object" && (!disposer || Array.isArray(d.noeuds)));
    const garder = () => { try { localStorage.setItem(AVANT, JSON.stringify(donnees())); } catch (e) { /* stockage indisponible */ } };
    const coudes = n => (M.coudes ? M.coudes(n) : `${n} coude${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""} au tracé : tronçon${n > 1 ? "s" : ""} de longueur nulle, sans effet sur le calcul.`);
    return {
      lire: () => ({ [cle]: copie(donnees()), resume: courant() }),
      charger: (entree = {}) => {
        const d = entree[cle];
        if (!d || typeof d !== "object") return { ok: false, erreurs: [`${cle} manquant.`] };
        const c = o.completer(d);
        const r = c[cle];
        if (!r || c.erreurs.length) return { ok: false, erreurs: c.erreurs, completions: c.ajouts };
        const aDisposer = disposer && sansXY(r);
        if (disposer && !aDisposer && r.trace == null && page.versionTrace != null) r.trace = page.versionTrace;
        garder();
        const k = page.installer(r, aDisposer) || 0;
        return { ok: true, ...(aDisposer ? { disposition: "automatique" } : {}), ...(k ? { coudes_ajoutes: k, remarque: coudes(k) } : {}), resume: courant(c) };
      },
      restaurer: () => {
        let r = null;
        try { r = JSON.parse(localStorage.getItem(AVANT) || "null"); } catch (e) { r = null; }
        if (!valide(r)) return { ok: false, erreurs: [M.aucun || `Aucun ${nom} à restaurer.`] };
        garder();   // l'objet remplacé devient à son tour récupérable
        page.installer(r, false);
        return { ok: true, resume: courant() };
      },
      note: (opt = {}) => {
        if (!page.pret()) return { ok: false, erreurs: M.noteVide ? M.noteVide(page) : [`Rien à mettre dans la note : chargez d'abord un ${nom} qui se calcule.`] };
        if (opt.affaire && typeof opt.affaire === "object") page.affaire(opt.affaire);
        const n = page.note(), html = n.html(), sortie = opt.sortie || "ouvrir";
        const fichier = ((n.numero ? "NDC " + n.numero + " - " : "") + n.titre + " - IND " + ((n.a && n.a.indice) || "0") + ".html").replace(/[\\/:*?"<>|]+/g, "_");
        if (sortie === "ouvrir") n.ouvrir();
        else if (sortie === "telecharger") {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([html], { type: "text/html" })); a.download = fichier;
          a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }
        return { ok: true, sortie, titre: n.titre, fichier, octets: html.length, sommaire: (n.toc || []).map(t => t[2]), ...(sortie === "html" ? { html } : {}) };
      }
    };
  }

  /* ------------------------------------------------------------------ dans la page
     Pose window.B27 (même interface sur toutes les calculettes B27) et déclare les outils en
     WebMCP quand le navigateur le propose (document.modelContext, ou navigator.modelContext des
     premières versions de Chrome et Edge). o : outil (OUTIL de la calculette), prefixe des outils
     de la page (eaux_pluviales_, eau_froide_cvc_...), outils (ceux qui tournent partout, avec
     executer), outilsPage (ceux de la page, sans executer), actions (actionsPage), cle, volet,
     aide, decrire, raccourcis (catalogue, exemple, calculer et ce que la calculette ajoute). */
  function brancherPage(o) {
    const cle = o.cle || "reseau", A = o.actions;
    const liste = [...o.outils, ...o.outilsPage.map(x => ({ ...x, executer: A[x.name.slice(o.prefixe.length)] }))];
    const parNom = Object.fromEntries(liste.map(x => [x.name, x]));
    const appeler = async (nom, entree) => {
      const x = parNom[nom];
      if (!x) throw new Error(`Outil ${nom} inconnu ici. Outils de la page : ${liste.map(y => y.name).join(", ")}.`);
      return x.executer(entree || {});
    };
    racine.B27 = {
      convention: CONVENTION, outil: o.outil, ...(o.volet ? { volet: o.volet } : {}),
      aide: o.aide, decrire: o.decrire,
      outils: () => liste.map(publie),
      appeler,
      ...(o.raccourcis || {}),
      lire: () => A.lire({}),
      charger: d => A.charger({ [cle]: d }),
      restaurer: () => A.restaurer({}),
      note: options => A.note(options || {})
    };
    const mc = (typeof document !== "undefined" && document.modelContext) || (typeof navigator !== "undefined" && navigator.modelContext);
    let declares = 0;
    if (mc && typeof mc.registerTool === "function") for (const x of liste) {
      try {
        mc.registerTool({ name: x.name, title: x.title, description: x.description, inputSchema: x.inputSchema,
          annotations: { readOnlyHint: x.lecture }, execute: async entree => appeler(x.name, entree) });
        declares++;
      } catch (e) { /* outil déjà déclaré, ou interface différente : window.B27 reste disponible */ }
    }
    racine.B27.webmcp = declares;
    return racine.B27;
  }

  /* ------------------------------------------------------------------ serveur MCP (Node)
     Transport stdio, sans dépendance. Protocole MCP 2026-07-28 (sans état : server/discover, puis
     chaque requête porte params._meta["io.modelcontextprotocol/protocolVersion"]) et, pour les
     clients actuels, l'ancienne poignée de main initialize (2025-11-25 et avant). Un message JSON
     par ligne sur stdin et stdout ; rien d'autre sur stdout ; journal sur stderr ; fin à la
     fermeture de stdin. "--description" écrit la description publiée (b27-outil.json).
     o : outil (OUTIL), outils (tous : seuls ceux de lieu "partout" sont servis ; leur executer peut
     rendre une promesse, attendue avant de répondre), instructions, description (fonction),
     etiquette du journal. */
  const MCP_NOUVELLE = "2026-07-28";
  const MCP_ANCIENNES = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
  const CLE_VERSION = "io.modelcontextprotocol/protocolVersion";
  function serveurMCP(o) {
    if (process.argv.includes("--description")) {
      process.stdout.write(JSON.stringify(o.description(), null, 1) + "\n");
      process.exit(0);
    }
    const INFO = { name: o.outil.id, title: o.outil.nom, version: o.outil.version };
    const OUTILS = o.outils.filter(x => x.lieu === "partout");
    const PAR_NOM = Object.fromEntries(OUTILS.map(x => [x.name, x]));
    const journal = (...m) => process.stderr.write(`[${o.etiquette || o.outil.id}] ` + m.join(" ") + "\n");
    const envoyer = m => process.stdout.write(JSON.stringify(m) + "\n");
    const erreur = (id, code, message, data) => envoyer({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });
    /* Appels d'outils asynchrones en cours. Leur réponse part quand la promesse est tenue, sans
       retenir les requêtes suivantes (le client retrouve chaque réponse par son id) ; tout le reste,
       outils synchrones compris, répond aussitôt, dans l'ordre des requêtes. La fermeture de stdin
       attend ces réponses avant de finir. */
    const enCours = new Set();
    const attendre = (m, promesse) => {
      const suivi = promesse
        .catch(e => { journal("erreur", (e && (e.stack || e.message)) || String(e)); erreur(m.id, -32603, "Erreur interne."); })
        .finally(() => enCours.delete(suivi));
      enCours.add(suivi);
    };

    function traiter(m) {
      if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
        if (m && m.id != null) erreur(m.id, -32600, "Requête JSON-RPC invalide.");
        return;
      }
      if (m.id === undefined) return;   // notifications/initialized, notifications/cancelled... : rien à répondre
      const p = m.params || {}, meta = p._meta || {};
      const ere = meta[CLE_VERSION] ? "nouvelle" : "ancienne";
      if (ere === "nouvelle" && meta[CLE_VERSION] !== MCP_NOUVELLE && m.method !== "server/discover")
        return erreur(m.id, -32022, `Version du protocole non prise en charge : ${meta[CLE_VERSION]}.`, { supported: [MCP_NOUVELLE], requested: meta[CLE_VERSION] });
      const repondre = r => envoyer({ jsonrpc: "2.0", id: m.id, result: ere === "nouvelle" ? { resultType: "complete", ...r, _meta: { "io.modelcontextprotocol/serverInfo": INFO } } : r });
      switch (m.method) {
        case "initialize": {
          const v = MCP_ANCIENNES.includes(p.protocolVersion) ? p.protocolVersion : MCP_ANCIENNES[0];
          return envoyer({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: INFO, instructions: o.instructions } });
        }
        case "server/discover":
          return envoyer({ jsonrpc: "2.0", id: m.id, result: { resultType: "complete", supportedVersions: [MCP_NOUVELLE], capabilities: { tools: {} }, instructions: o.instructions,
            ttlMs: 3600000, cacheScope: "global", _meta: { "io.modelcontextprotocol/serverInfo": INFO } } });
        case "ping":
          return repondre({});
        case "tools/list": {
          const tools = OUTILS.map(x => { const y = publie(x); delete y.lieu; return y; });
          return repondre(ere === "nouvelle" ? { tools, ttlMs: 3600000, cacheScope: "global" } : { tools });
        }
        case "tools/call": {
          const x = PAR_NOM[p.name];
          if (!x) return erreur(m.id, -32602, `Outil inconnu : ${p.name}. Outils : ${OUTILS.map(y => y.name).join(", ")}.`);
          const rendre = r => {
            const invalide = r && Array.isArray(r.erreurs) && r.erreurs.length > 0 && r.conforme === false && /invalide/.test(r.verdict || "");
            return repondre({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: invalide });
          };
          const echouer = e => {
            journal("erreur", p.name, (e && (e.stack || e.message)) || String(e));
            return repondre({ content: [{ type: "text", text: `Échec de ${p.name} : ${(e && e.message) || String(e)}` }], isError: true });
          };
          try {
            const r = x.executer(p.arguments || {});
            // outil asynchrone (il rend une promesse) : réponse envoyée quand elle est tenue
            if (r && typeof r.then === "function") return attendre(m, (async () => { try { return rendre(await r); } catch (e) { return echouer(e); } })());
            return rendre(r);
          } catch (e) {
            return echouer(e);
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
    process.stdin.on("end", () => {
      if (!enCours.size) return process.exit(0);
      // réponses d'outils asynchrones encore attendues : les envoyer, puis finir une fois stdout vidé
      Promise.allSettled([...enCours]).then(() => process.stdout.write("", () => process.exit(0)));
    });
    journal(`prêt (${OUTILS.length} outils, MCP ${MCP_NOUVELLE} et ${MCP_ANCIENNES[0]})`);
  }

  /* Client MCP minimal pour les tests (Node) : lance le serveur, un message JSON par ligne,
     réponse retrouvée par son id. */
  function clientMCP(cheminServeur) {
    const { spawn } = require("child_process");
    const p = spawn(process.execPath, [cheminServeur], { stdio: ["pipe", "pipe", "pipe"] });
    let tampon = "", id = 0;
    const attente = {}, recus = [];
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", d => {
      tampon += d; let i;
      while ((i = tampon.indexOf("\n")) >= 0) {
        const m = JSON.parse(tampon.slice(0, i)); tampon = tampon.slice(i + 1); recus.push(m);
        if (attente[m.id]) { attente[m.id](m); delete attente[m.id]; }
      }
    });
    return {
      demander: (method, params) => new Promise(ok => { const k = ++id; attente[k] = ok; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: k, method, ...(params ? { params } : {}) }) + "\n"); }),
      notifier: method => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"),
      fermer: () => new Promise(ok => { p.on("exit", code => ok({ code, recus })); p.stdin.end(); })
    };
  }
  const META_MCP = { [CLE_VERSION]: MCP_NOUVELLE, "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } };

  /* Chemin de la copie maîtresse, pour que les tests d'une calculette vérifient leur copie
     (null hors du poste de Marius : clone du dépôt, autre machine). */
  function copieMaitresse() {
    try {
      const path = require("path"), fs = require("fs");
      const bases = [process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial, path.join(require("os").homedir(), "OneDrive")].filter(Boolean);
      for (const b of bases) { const f = path.join(b, "_code", "_modele", "_outils", "pilotage-ia", "pilotage_ia.js"); if (fs.existsSync(f)) return f; }
    } catch (e) { /* hors de Node */ }
    return null;
  }
  /* La copie d'une calculette est-elle celle de la copie maîtresse ? true, false, ou null quand la
     maîtresse n'est pas sur le poste. Fins de ligne ignorées (git les convertit sous Windows). */
  function copieAJour(cheminCopie) {
    const m = copieMaitresse();
    if (!m) return null;
    const fs = require("fs"), lf = f => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    return lf(m) === lf(cheminCopie);
  }

  const API = { CONVENTION, VERSION, copie, publie, actionsPage, brancherPage, serveurMCP, clientMCP, META_MCP, MCP_NOUVELLE, MCP_ANCIENNES, copieMaitresse, copieAJour };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else racine.PILOTAGE_IA = API;
})(typeof window !== "undefined" ? window : this);
