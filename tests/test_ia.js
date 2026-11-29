// Tests du pilotage par une IA : node tests/test_ia.js
// Module des outils (src/api_ia.js), description publiée (b27-outil.json) et serveur MCP
// (src/mcp_serveur.js) piloté comme le ferait un client : ancienne poignée de main initialize,
// puis MCP 2026-07-28 sans état. Repris des tests de la Calculette Eau froide.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const IA = require("../src/api_ia.js");
const D = require("../src/dtu6011p3.js");
let n = 0;
async function test(nom, f) { await f(); n++; console.log("ok -", nom); }
const proche = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ""} ${a} attendu ${b}`);

// Client MCP minimal : un message JSON par ligne, réponse retrouvée par son id.
function client() {
  const p = spawn(process.execPath, [path.join(__dirname, "..", "src", "mcp_serveur.js")], { stdio: ["pipe", "pipe", "pipe"] });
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
const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } };
const OUTILS_PARTOUT = ["eaux_pluviales_catalogue", "eaux_pluviales_exemple", "eaux_pluviales_calculer"];

(async () => {
  await test("exemple : même résultat que le réseau d'exemple du moteur et de la page", () => {
    const r = IA.calculer(IA.exemple()).resume;
    assert.strictEqual(r.conforme, true, r.verdict);
    assert.strictEqual(r.sorties_vrd.length, 1);
    const s = r.sorties_vrd[0];
    proche(s.q_ls, 28.5, 1e-9, "débit à la sortie");
    assert.deepStrictEqual(s.surfaces_par_revetement_m2, { toiture: 120, toiture_veg: 0, toiture_gravier: 450 });
    assert.strictEqual(s.dn, 200); assert.strictEqual(s.fil_eau_m, -0.8);
    const t = id => r.troncons.find(x => x.id === id);
    assert.strictEqual(t("T4").type, "descente"); assert.strictEqual(t("T4").dn, 170);
    assert.strictEqual(t("T6").type, "descente"); assert.strictEqual(t("T6").dn, 110);
    for (const id of ["T1", "T2", "T3"]) { assert.strictEqual(t(id).type, "collecteur"); assert.strictEqual(t(id).dn, 200); }
    assert.strictEqual(t("T6").de_nom, "regard N1", "nom des regards sans nom");
  });
  await test("page et agent : même passage au moteur, coordonnées ou niveaux", () => {
    // l'exemple de la page porte des coordonnées : trait vertical = descente
    const page = IA.exemple();
    const X = { S: 0, N1: 200, N2: 400, N3: 560, N4: 400, N5: 560, N6: 200 };
    for (const x of page.noeuds) { x.x = X[x.id]; x.y = x.etage === 0 ? -75 : -525; }
    const a = D.calculer(IA.versMoteur(page).moteur), b = IA.calculer(IA.exemple()).resultat;
    assert.deepStrictEqual(a.troncons.map(t => [t.amont, t.type, t.dn]), b.troncons.map(t => [t.amont, t.type, t.dn]));
    assert.strictEqual(a.sorties[0].q, b.sorties[0].q);
    // un trait vertical dans un même niveau reste une descente dans la page
    const r = { noeuds: [{ id: "A", type: "noeud", etage: 0, x: 0, y: 0 }, { id: "B", type: "noeud", etage: 0, x: 0, y: -40 }, { id: "C", type: "noeud", etage: 0, x: 100, y: 0 }] };
    assert.strictEqual(IA.typeTroncon(r, { de: "A", vers: "B" }), "descente");
    assert.strictEqual(IA.typeTroncon(r, { de: "A", vers: "C" }), "collecteur");
    delete r.noeuds[1].x;
    assert.strictEqual(IA.typeTroncon(r, { de: "A", vers: "B" }), "collecteur", "sans coordonnées : même niveau = collecteur");
  });
  await test("réseau incomplet : erreurs lisibles, rien n'est inventé", () => {
    const r = IA.calculer({ noeuds: [{ id: "S", type: "source" }, { id: "E", type: "groupe", ouvrage: "gargouille", toiture: "T9" }, { id: "G", type: "groupe", surface: 50, ouvrage: "gouttiere", modele: "zinc_16" }],
      troncons: [{ de: "S", vers: "X" }, { de: "S", vers: "G" }, { de: "E", vers: "G" }] }).resume;
    assert.strictEqual(r.conforme, false);
    assert.ok(/invalide/.test(r.verdict));
    assert.ok(r.erreurs.some(e => /surface en plan/.test(e)));
    assert.ok(r.erreurs.some(e => /gargouille/.test(e) && /eep, gouttiere, cheneau/.test(e)), "ouvrage inconnu, avec la liste");
    assert.ok(r.erreurs.some(e => /T9/.test(e)), "toiture introuvable");
    assert.ok(r.erreurs.some(e => /zinc_16/.test(e) && /demi_ronde_25/.test(e)), "gouttière inconnue, avec la liste");
    assert.ok(r.erreurs.some(e => /pente de la gouttière/.test(e)));
    assert.ok(r.erreurs.some(e => /X introuvable/.test(e)));
    assert.ok(r.erreurs.some(e => /deux tronçons y arrivent/.test(e)), "arbre");
    assert.deepStrictEqual(r.sorties_vrd, []);
    assert.ok(IA.calculer({ noeuds: [{ id: "E", type: "groupe", surface: 10 }], troncons: [] }).resume.erreurs.some(e => /Aucune sortie/.test(e)));
  });
  await test("valeurs par défaut signalées dans completions", () => {
    const r = IA.calculer({ noeuds: [{ id: "S", type: "source" }, { id: "E", type: "groupe", etage: 1, surface: 300 }], troncons: [{ de: "S", vers: "E" }] }).resume;
    assert.strictEqual(r.erreurs.length, 0);
    for (const m of [/zone = "metropole"/, /niveaux par défaut/, /toiture terrasse inaccessible T1/, /ouvrage eep/, /EEP cylindrique/, /descentes T1/])
      assert.ok(r.completions.some(c => m.test(c)), m);
    proche(r.debit_total_ls, 15, 1e-9);
    assert.strictEqual(r.conforme, false, "une seule descente sans trop-plein");
    assert.ok(r.alertes.some(a => a.niveau === "non_conforme" && /8\.6\.1/.test(a.source)));
  });
  await test("diamètre imposé trop petit : non conforme, alerte citée", () => {
    const e = IA.exemple(); e.troncons.find(t => t.id === "T1").dn = 150;
    const r = IA.calculer(e).resume;
    assert.strictEqual(r.conforme, false);
    const t1 = r.troncons.find(t => t.id === "T1");
    assert.strictEqual(t1.impose, true);
    assert.ok(r.alertes.some(a => a.niveau === "non_conforme" && a.source && /60\.11 P3/.test(a.source)));
  });
  await test("schémas : l'exemple n'emploie que des valeurs admises", () => {
    const s = IA.schema(), pn = s.properties.noeuds.items.properties, pt = s.properties.toitures.items.properties;
    for (const x of IA.exemple().noeuds) {
      assert.ok(pn.type.enum.includes(x.type));
      if (x.ouvrage) assert.ok(pn.ouvrage.enum.includes(x.ouvrage));
      if (x.modele) assert.ok(pn.modele.enum.includes(x.modele));
    }
    for (const t of IA.exemple().toitures) { assert.ok(pt.type.enum.includes(t.type)); assert.ok(pt.revetement.enum.includes(t.revetement)); }
    assert.deepStrictEqual(pt.revetement.enum, D.REVETEMENTS_VRD, "revêtements de l'outil VRD");
    for (const o of IA.description().outils) assert.ok(/^eaux_pluviales_[a-z_]+$/.test(o.name) && o.description && o.inputSchema.type === "object", o.name);
    const c = IA.catalogue();
    assert.strictEqual(c.gouttieres_tableau2.length, D.GOUTTIERES.length);
    assert.strictEqual(c.intensite_ls_m2.metropole, 0.05);
  });
  await test("b27-outil.json à jour (node src/mcp_serveur.js --description > b27-outil.json)", () => {
    const publie = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "b27-outil.json"), "utf8"));
    assert.deepStrictEqual(publie, JSON.parse(JSON.stringify(IA.description())));
  });
  await test("serveur MCP, ancienne poignée de main (clients 2025-11-25)", async () => {
    const c = client();
    const ini = await c.demander("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.strictEqual(ini.result.protocolVersion, "2025-11-25");
    assert.ok(ini.result.capabilities.tools && ini.result.serverInfo.name === "calculette-eaux-pluviales" && ini.result.instructions);
    c.notifier("notifications/initialized");
    const l = await c.demander("tools/list");
    assert.deepStrictEqual(l.result.tools.map(t => t.name), OUTILS_PARTOUT);
    assert.ok(l.result.tools.every(t => t.annotations.readOnlyHint === true && !("lieu" in t)));
    const ex = await c.demander("tools/call", { name: "eaux_pluviales_exemple", arguments: {} });
    const r = await c.demander("tools/call", { name: "eaux_pluviales_calculer", arguments: { reseau: ex.result.structuredContent } });
    assert.strictEqual(r.result.isError, false);
    assert.deepStrictEqual(JSON.parse(r.result.content[0].text), r.result.structuredContent, "texte = JSON du contenu structuré");
    proche(r.result.structuredContent.debit_total_ls, 28.5, 1e-9);
    const mauvais = await c.demander("tools/call", { name: "eaux_pluviales_calculer", arguments: { reseau: { noeuds: [], troncons: [{ de: "A", vers: "B" }] } } });
    assert.strictEqual(mauvais.result.isError, true, "réseau invalide signalé à l'agent");
    const inconnu = await c.demander("tools/call", { name: "eau_froide_cvc_calculer", arguments: {} });
    assert.strictEqual(inconnu.error.code, -32602);
    const methode = await c.demander("resources/list");
    assert.strictEqual(methode.error.code, -32601);
    const fin = await c.fermer();
    assert.strictEqual(fin.code, 0, "fin propre à la fermeture de stdin");
    assert.ok(!fin.recus.some(m => m.id === undefined), "aucune réponse à une notification");
  });
  await test("serveur MCP 2026-07-28 : server/discover, _meta à chaque requête", async () => {
    const c = client();
    const d = await c.demander("server/discover", {});
    assert.deepStrictEqual(d.result.supportedVersions, ["2026-07-28"]);
    assert.strictEqual(d.result.resultType, "complete");
    assert.ok(d.result._meta["io.modelcontextprotocol/serverInfo"].name === "calculette-eaux-pluviales");
    const l = await c.demander("tools/list", { _meta: META });
    assert.strictEqual(l.result.resultType, "complete");
    assert.strictEqual(l.result.tools.length, 3);
    const r = await c.demander("tools/call", { name: "eaux_pluviales_calculer", arguments: { reseau: IA.exemple() }, _meta: META });
    assert.strictEqual(r.result.resultType, "complete");
    assert.strictEqual(r.result.structuredContent.conforme, true);
    const v = await c.demander("tools/list", { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "2099-01-01" } });
    assert.strictEqual(v.error.code, -32022);
    assert.deepStrictEqual(v.error.data, { supported: ["2026-07-28"], requested: "2099-01-01" });
    await c.fermer();
  });
  await test("WebMCP : outils déclarés par registerTool et exécutés comme window.B27", async () => {
    // navigateur simulé : document.modelContext (brouillon W3C) et une page minimale
    const declares = [];
    global.document = { modelContext: { registerTool: o => { declares.push(o); } } };
    const stock = {};
    global.localStorage = { getItem: k => (k in stock ? stock[k] : null), setItem: (k, v) => { stock[k] = String(v); } };
    let reseau = { parametres: {}, toitures: [], noeuds: [{ id: "S", type: "source", x: 0, y: -75 }], troncons: [] }, resultat = null;
    const page = { cle: "essai", versionTrace: 3, reseau: () => reseau, resultat: () => resultat,
      pret: () => !!(resultat && resultat.sorties && resultat.sorties.some(s => s.entrees > 0)),
      installer: (r) => { reseau = r; resultat = D.calculer(IA.versMoteur(r).moteur); return 0; },
      affaire: () => {}, note: () => { throw new Error("pas de note hors navigateur"); } };
    const B27 = IA.brancherPage(page);
    try {
      assert.deepStrictEqual(declares.map(o => o.name), [...OUTILS_PARTOUT, "eaux_pluviales_lire", "eaux_pluviales_charger", "eaux_pluviales_restaurer", "eaux_pluviales_note"]);
      assert.strictEqual(B27.webmcp, 7);
      assert.ok(declares.every(o => typeof o.execute === "function" && o.inputSchema && typeof o.annotations.readOnlyHint === "boolean"));
      assert.strictEqual(declares.find(o => o.name === "eaux_pluviales_charger").annotations.readOnlyHint, false);
      const vide = await B27.appeler("eaux_pluviales_note", {});
      assert.strictEqual(vide.ok, false, "pas de note sans réseau");
      const ch = await declares.find(o => o.name === "eaux_pluviales_charger").execute({ reseau: IA.exemple() });
      assert.strictEqual(ch.ok, true); assert.strictEqual(ch.disposition, "automatique");
      proche(ch.resume.debit_total_ls, 28.5, 1e-9);
      assert.ok(JSON.parse(stock.essai_avant_ia).noeuds.length === 1, "réseau remplacé gardé");
      const refus = await B27.appeler("eaux_pluviales_charger", { reseau: { noeuds: [{ id: "S", type: "source" }], troncons: [{ de: "S", vers: "Z" }] } });
      assert.strictEqual(refus.ok, false); assert.ok(refus.erreurs.some(e => /Z introuvable/.test(e)));
      assert.strictEqual(reseau.noeuds.length, 7, "un réseau refusé ne remplace rien");
      const re = await B27.appeler("eaux_pluviales_restaurer", {});
      assert.strictEqual(re.ok, true); assert.strictEqual(reseau.noeuds.length, 1, "réseau d'avant remis");
      assert.strictEqual(B27.lire().reseau.noeuds.length, 1);
      await assert.rejects(B27.appeler("eau_froide_cvc_calculer", {}), /inconnu ici/);
    } finally { delete global.document; delete global.localStorage; }
  });
  console.log(`${n} tests passés`);
})().catch(e => { console.error(e); process.exit(1); });
