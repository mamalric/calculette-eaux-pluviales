/* Calculette Eaux pluviales : la page. Relie le synoptique (src/synoptique.js, repris de la
   Calculette Eau froide), le moteur (src/dtu6011p3.js) et les panneaux. Le calcul se refait à
   chaque modification.
   Sur le synoptique, la racine est la sortie vers le VRD (nœud "source", lettre S) et les
   feuilles sont les entrées d'eau (nœuds "groupe"). Un tronçon va de son nœud "de" (côté
   sortie) à son nœud "vers" (côté toiture) : pour le moteur, "vers" est l'amont et "de" l'aval.
   Un tronçon vertical est une descente, un tronçon horizontal un collecteur ; celui qui part
   d'une entrée d'eau est toujours sa descente. */
(function () {
  "use strict";
  const D = window.DTU6011P3;
  const CLE = "calculette_ep";
  const $ = id => document.getElementById(id);
  const message = CHARTE.message, esc = CHARTE.esc;
  const H = Synoptique.HAUTEUR_NIVEAU;
  const yNiv = i => -(i * H + H / 2);
  const fmt = (x, d = 2) => x == null || !isFinite(x) ? "-" : Number(x).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtv = (x, d = 2) => x == null || !isFinite(x) ? "-" : Number(x).toLocaleString("fr-FR", { maximumFractionDigits: d });

  const OUVRAGES = { eep: "EEP de terrasse", gouttiere: "Gouttière", cheneau: "Chéneau" };
  const REVETEMENTS = { toiture: "Toiture", toiture_veg: "Toiture végétalisée", toiture_gravier: "Toiture gravillonnée" };
  const ACCES = { inaccessible: "Inaccessible", accessible: "Accessible", dalles_plots: "Accessible, dalles sur plots" };

  /* ---------------- modèle */
  function vierge() {
    return {
      projet: "",
      parametres: { zone: "metropole", r: null, vent: false, penteDefaut: 10,
        etages: [{ nom: "RDC", altitude: 0 }, { nom: "R+1", altitude: 3 }, { nom: "Toiture", altitude: 6 }] },
      toitures: [{ id: "T1", nom: "Toiture 1", type: "terrasse", accessibilite: "inaccessible", maconnerie: false, revetement: "toiture", tropPlein: false }],
      // cas minimal de la carte : une terrasse, une descente, une sortie ; la surface reste à saisir
      noeuds: [{ id: "S", nom: "Sortie", type: "source", etage: 0, hauteur: 0, x: 0, y: yNiv(0), limite: "" },
        { id: "N1", nom: "", type: "noeud", etage: 0, hauteur: 0, x: 200, y: yNiv(0) },
        { id: "N2", nom: "EEP 1", type: "groupe", etage: 2, hauteur: 0, x: 200, y: yNiv(2), toiture: "T1", ouvrage: "eep", formeEEP: "cylindrique" }],
      troncons: [{ id: "T1", de: "S", vers: "N1", longueur: 5 }, { id: "T2", de: "N1", vers: "N2", longueur: 6 }],
      trace: Synoptique.VERSION_TRACE
    };
  }
  function exemple() {
    const r = vierge();
    r.projet = "Exemple, petit bâtiment R+2";
    r.parametres.etages = [{ nom: "RDC", altitude: 0 }, { nom: "R+1", altitude: 3 }, { nom: "R+2", altitude: 6 }, { nom: "Toiture", altitude: 9 }];
    r.toitures = [
      { id: "T1", nom: "Terrasse", type: "terrasse", accessibilite: "inaccessible", maconnerie: false, revetement: "toiture_gravier", tropPlein: false, distanceMax: 18 },
      { id: "T2", nom: "Couverture", type: "couverture", revetement: "toiture" }
    ];
    r.noeuds = [
      { id: "S", nom: "Regard de façade", type: "source", etage: 0, hauteur: 0, x: 0, y: yNiv(0), filEau: -0.8, limite: "regard en pied de façade" },
      { id: "N1", nom: "", type: "noeud", etage: 0, hauteur: 0, x: 200, y: yNiv(0) },
      { id: "N2", nom: "", type: "noeud", etage: 0, hauteur: 0, x: 400, y: yNiv(0) },
      { id: "N3", nom: "", type: "noeud", etage: 0, hauteur: 0, x: 560, y: yNiv(0) },
      { id: "N4", nom: "EEP 1", type: "groupe", etage: 3, hauteur: 0, x: 400, y: yNiv(3), toiture: "T1", surface: 225, ouvrage: "eep", formeEEP: "cylindrique" },
      { id: "N5", nom: "EEP 2", type: "groupe", etage: 3, hauteur: 0, x: 560, y: yNiv(3), toiture: "T1", surface: 225, ouvrage: "eep", formeEEP: "cylindrique" },
      { id: "N6", nom: "Gouttière", type: "groupe", etage: 3, hauteur: 0, x: 200, y: yNiv(3), toiture: "T2", surface: 120, ouvrage: "gouttiere", modele: "anglaise_65", pente: 5, naissance: "cylindrique" }
    ];
    r.troncons = [
      { id: "T1", de: "S", vers: "N1", longueur: 3, pente: 15 },
      { id: "T2", de: "N1", vers: "N2", longueur: 8, pente: 10 },
      { id: "T3", de: "N2", vers: "N3", longueur: 6, pente: 10 },
      { id: "T4", de: "N2", vers: "N4", longueur: 9 },
      { id: "T5", de: "N3", vers: "N5", longueur: 9 },
      { id: "T6", de: "N1", vers: "N6", longueur: 9 }
    ];
    return r;
  }

  let reseau = charger() || vierge();
  let resultat = null, aCompleter = [], penteDefautUtilisee = 0;
  const parTroncon = {};   // résultat du moteur par id de tronçon du synoptique
  function charger() {
    try { const s = localStorage.getItem(CLE); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function memoriser() {
    try { localStorage.setItem(CLE, JSON.stringify(reseau)); } catch (e) { /* stockage indisponible */ }
  }
  const noeud = id => reseau.noeuds.find(x => x.id === id);
  const toiture = id => reseau.toitures.find(x => x.id === id);
  const sorties = () => reseau.noeuds.filter(n => n.type === "source");
  const nomNoeud = id => { const n = noeud(id); return n ? (n.nom || (n.type === "noeud" ? "regard " + n.id : n.id)) : id; };

  /* Type d'un tronçon et passage au moteur : ceux du module des outils (src/api_ia.js), pour
     qu'un agent et la page calculent le même réseau de la même façon. */
  const IA = window.B27_IA;
  const typeTroncon = t => IA.typeTroncon(reseau, t);
  function versMoteur() {
    const x = IA.versMoteur(reseau);
    aCompleter = x.aCompleter.map(noeud);
    penteDefautUtilisee = x.penteDefaut;
    return x.moteur;
  }

  /* ---------------- synoptique */
  const syn = new Synoptique($("synoptique"), {
    reseau: () => reseau,
    modifie: () => { recalculer(); },
    selection: () => { panneau(); recalculer(false); },
    barre: document.querySelector(".outils"),
    coloration: () => colorer(),
    aide: $("aideMode"),
    nomGroupe: "entrée d'eau",
    lettreSource: "S",
    message,
    resume: n => `${OUVRAGES[n.ouvrage || "eep"]}${Number(n.surface) > 0 ? " · " + fmtv(n.surface, 1) + " m²" : " · surface ?"}`,
    nouveauGroupe: n => {
      const k = reseau.noeuds.filter(x => x.type === "groupe").length;
      const t = reseau.toitures[0];
      Object.assign(n, { nom: n.nom || "Entrée " + k, toiture: n.toiture || (t && t.id), ouvrage: n.ouvrage || (t && t.type === "couverture" ? "gouttiere" : "eep") });
      defautsOuvrage(n);
    },
    nouveauTroncon: (t, a, b) => {
      const dz = Math.abs(altitude(b) - altitude(a));
      t.longueur = dz > 0 ? Math.round(dz * 10) / 10 : 5;
    },
    etiquette: t => {
      const x = parTroncon[t.id];
      if (!x) return { lignes: [t.id], niveau: null };
      const coll = x.type === "collecteur";
      const l1 = `${coll ? "Coll." : "DEP"} DN ${x.dn}${coll && x.pente ? "  " + fmtv(x.pente, 1) + " mm/m" : ""}`;
      return { lignes: [l1, `${fmt(x.q, 2)} l/s`], niveau: niveauTroncon(t) || "ok" };
    },
    etatNoeud: n => {
      if (n.type === "groupe") {
        if (!(Number(n.surface) > 0)) return { niveau: "moyenne", texte: "surface à saisir" };
        const e = resultat && resultat.entrees && resultat.entrees[n.id];
        return e ? { niveau: niveauNoeud(n.id), texte: `${fmt(e.q, 2)} l/s` } : null;
      }
      if (n.type === "source") {
        const s = resultat && resultat.sorties && resultat.sorties.find(x => x.id === n.id);
        return s && s.q > 0 ? { niveau: niveauNoeud(n.id), texte: `${fmt(s.q, 2)} l/s` } : null;
      }
      return null;
    }
  });
  const altitude = n => { const e = (reseau.parametres.etages || [])[n.etage || 0]; return (e ? Number(e.altitude) || 0 : 0) + (Number(n.hauteur) || 0); };

  /* Niveau d'alerte d'un élément : "haute" (non conforme), "moyenne" (point d'attention). */
  function niveauNoeud(id) {
    if (!resultat || !resultat.alertes) return null;
    const a = resultat.alertes.filter(x => x.objet === id && !/^(Descente|Collecteur) /.test(x.texte));
    const e = resultat.entrees && resultat.entrees[id];
    if (a.some(x => x.niveau === "non_conforme") || (e && e.controles.some(c => !c.ok))) return "haute";
    return a.length ? "moyenne" : null;
  }
  function niveauTroncon(t) {
    const x = parTroncon[t.id];
    if (!x) return null;
    const a = resultat.alertes.filter(y => y.objet === t.vers && y.texte.startsWith(x.lib));
    if (x.controles.some(c => !c.ok) || a.some(y => y.niveau === "non_conforme")) return "haute";
    return a.length ? "moyenne" : null;
  }

  /* ---------------- calcul et affichage */
  function recalculer(sauver = true) {
    resultat = D.calculer(versMoteur());
    for (const k of Object.keys(parTroncon)) delete parTroncon[k];
    if (resultat.troncons) {
      const ids = {};
      for (const t of reseau.troncons) ids[t.vers] = t.id;
      for (const x of resultat.troncons) parTroncon[ids[x.amont]] = x;
    }
    syn.dessiner();
    resultats();
    resultatSelection();
    if (sauver) memoriser();
  }

  function chiffre(val, lib) { return `<div class="chiffre"><div class="val">${val}</div><div class="lib">${lib}</div></div>`; }
  const libNiveau = { non_conforme: "haute", attention: "moyenne", info: "moyenne" };

  function listeAlertes() {
    const r = resultat;
    return [...(r.erreurs || []).map(t => ({ niveau: "haute", texte: t, source: "" })),
      ...aCompleter.map(n => ({ niveau: "moyenne", texte: `${n.nom || n.id} : surface en plan à saisir, l'entrée n'est pas encore comptée`, source: "" })),
      ...(r.alertes || []).map(a => ({ niveau: libNiveau[a.niveau] || "moyenne", texte: a.texte, source: a.source }))];
  }

  function resultats() {
    const r = resultat;
    const ok = !(r.erreurs && r.erreurs.length);
    const ss = ok ? r.sorties.filter(s => s.entrees > 0) : [];
    const qTot = ss.reduce((t, s) => t + s.q, 0), sTot = ss.reduce((t, s) => t + s.surface, 0);
    const nE = ok ? Object.keys(r.entrees).length : 0;
    $("chiffres").innerHTML = (ss.length > 1 ? ss.map(s => chiffre(`${fmt(s.q, 2)} l/s`, esc(s.nom))).join("") : chiffre(ss.length ? `${fmt(qTot, 2)} l/s` : "-", ss.length ? `à la sortie : ${esc(ss[0].nom)}` : "débit à la sortie")) +
      chiffre(sTot ? `${fmtv(sTot, 1)} m²` : "-", "surface collectée") +
      chiffre(String(nE), `entrée${nE > 1 ? "s" : ""} d'eau`) +
      chiffre(`${fmtv(ok ? r.r : D.INTENSITE[reseau.parametres.zone] || 0.05, 3)}`, "l/s/m², pluie de calcul");

    const al = listeAlertes();
    $("alertes").innerHTML = al.length ? al.map(a => `<li class="${a.niveau}">${esc(a.texte)}${a.source ? ` <span class="source">(${esc(a.source)})</span>` : ""}</li>`).join("")
      : (nE ? `<li class="ok">Aucune alerte : entrées d'eau, descentes, collecteurs et implantation conformes aux textes appliqués.</li>` : "");

    // Sorties vers le VRD
    let h = `<thead><tr><th class="g">Sortie</th><th>Débit (l/s)</th><th>Toitures (m²)</th><th>Végétalisées (m²)</th><th>Gravillonnées (m²)</th><th>DN</th><th>Pente (mm/m)</th><th>Fil d'eau (m)</th><th class="g">Limite du lot</th></tr></thead><tbody>`;
    for (const s of (ok ? r.sorties : [])) h += `<tr class="clic" data-n="${esc(s.id)}"><td class="g">${esc(s.nom)}</td><td><b>${fmt(s.q, 2)}</b></td><td>${fmtv(s.surfaces.toiture, 1)}</td><td>${fmtv(s.surfaces.toiture_veg, 1)}</td><td>${fmtv(s.surfaces.toiture_gravier, 1)}</td><td>${s.dn || "-"}</td><td>${s.pente != null ? fmtv(s.pente, 1) : "-"}</td><td>${s.filEau != null ? fmt(s.filEau, 2) : "-"}</td><td class="g">${esc(s.limite || "")}</td></tr>`;
    $("tabSorties").innerHTML = h + "</tbody>";
    $("transmission").textContent = `Débits du bâtiment à ${fmtv(ok ? r.r : 0.05, 3)} l/s/m² et C = 1 (NF DTU 60.11 P3, § 5.1). La Gestion des eaux pluviales reprend les surfaces par revêtement avec ses propres pluies (Montana, Caquot) et ses coefficients d'apport : le débit du bâtiment ne remplace pas son calcul.`;

    // Entrées
    h = `<thead><tr><th class="g">Entrée</th><th class="g">Toiture</th><th class="g">Ouvrage</th><th>Surface (m²)</th><th>Débit (l/s)</th><th class="g">Contrôle</th></tr></thead><tbody>`;
    for (const n of reseau.noeuds.filter(x => x.type === "groupe")) {
      const e = ok && r.entrees[n.id], tt = toiture(n.toiture);
      const ctl = !e ? "surface à saisir" : resumeControle(e);
      const cl = !e ? "moyenne" : niveauNoeud(n.id) || "";
      h += `<tr class="clic" data-n="${esc(n.id)}"><td class="g">${esc(n.nom || n.id)}</td><td class="g">${esc(tt ? tt.nom : "-")}</td><td class="g">${esc(OUVRAGES[n.ouvrage || "eep"])}</td><td>${e ? fmtv(e.surface, 1) : "-"}</td><td>${e ? fmt(e.q, 2) : "-"}</td><td class="g ${cl}">${esc(ctl)}</td></tr>`;
    }
    $("tabEntrees").innerHTML = reseau.noeuds.some(x => x.type === "groupe") ? h + "</tbody>" : `<tbody><tr><td class="vide">Aucune entrée d'eau : tracez le réseau depuis la sortie jusqu'aux toitures, puis transformez les bouts de ligne en entrées d'eau.</td></tr></tbody>`;

    // Tronçons
    h = `<thead><tr><th>Tronçon</th><th class="g">De</th><th class="g">Vers</th><th class="g">Type</th><th>Débit (l/s)</th><th>DN</th><th>di (mm)</th><th>Pente (mm/m)</th><th>Admis</th><th>Charge</th><th>v (m/s)</th><th class="g">Méthode</th></tr></thead><tbody>`;
    let nT = 0;
    for (const t of reseau.troncons) {
      const x = parTroncon[t.id];
      if (!x) continue;
      nT++;
      const cl = niveauTroncon(t) || "";
      const choisi = syn.sel && syn.sel.type === "troncon" && syn.sel.id === t.id;
      h += `<tr class="clic ${choisi ? "choisi" : ""}" data-t="${esc(t.id)}"><td>${esc(t.id)}</td><td class="g">${esc(nomNoeud(t.vers))}</td><td class="g">${esc(nomNoeud(t.de))}</td><td class="g">${x.type === "descente" ? "Descente" : "Collecteur"}</td>
        <td><b>${fmt(x.q, 2)}</b></td><td class="${cl}">${x.dn}${x.choisi ? "" : " (imposé)"}</td><td>${fmtv(x.di, 1)}</td><td>${x.pente != null ? fmtv(x.pente, 1) : "-"}</td>
        <td>${x.capacite != null ? fmtv(x.capacite, x.uniteCapacite === "m²" ? 0 : 2) + " " + x.uniteCapacite : "-"}</td><td class="${cl}">${x.taux != null ? fmtv(x.taux * 100, 0) + " %" : "-"}</td><td>${x.vitesse != null ? fmt(x.vitesse, 2) : "-"}</td><td class="g">${esc(x.methode)}</td></tr>`;
    }
    $("tabTroncons").innerHTML = nT ? h + "</tbody>" : `<tbody><tr><td class="vide">Pas encore de tronçon relié à une entrée d'eau.</td></tr></tbody>`;

    // Toitures
    h = `<thead><tr><th class="g">Toiture</th><th class="g">Type</th><th>Surface (m²)</th><th>Entrées</th><th class="g">Contrôles (DTU 43.1, § 8.6.1)</th></tr></thead><tbody>`;
    for (const t of reseau.toitures) {
      const x = ok && r.toitures[t.id];
      const ctl = x && x.controles.length ? controlesUniques(x.controles).map(c => `${c.ok ? "✓" : "✗"} ${c.controle}`).join(" ; ") : t.type === "terrasse" ? "-" : "sans objet (couverture)";
      const ko = x && x.controles.some(c => !c.ok);
      h += `<tr><td class="g">${esc(t.nom)}</td><td class="g">${t.type === "terrasse" ? "Terrasse" : "Couverture"}</td><td>${x ? fmtv(x.surface, 1) : "-"}</td><td>${x ? x.entrees : 0}</td><td class="g ${ko ? "haute" : ""}">${esc(ctl)}</td></tr>`;
    }
    $("tabToitures").innerHTML = h + "</tbody>";
    $("hypotheses").innerHTML = [...(r.hypotheses || []),
      ...(penteDefautUtilisee ? [`Pente non saisie sur ${penteDefautUtilisee} collecteur${penteDefautUtilisee > 1 ? "s" : ""} : ${fmtv(reseau.parametres.penteDefaut, 1)} mm/m, pente par défaut de l'onglet Projet et toitures.`] : []),
      ...completionsUtiles(r)].map(t => `<li>${esc(t)}</li>`).join("");
    resumer(al, qTot);
  }
  /* Les compléments "DN choisi par l'outil" se lisent déjà dans le tableau des tronçons. */
  const completionsUtiles = r => (r.completions || []).filter(t => !/choisi par l'outil$/.test(t));
  /* Un contrôle répété pour chaque entrée d'une toiture ne s'affiche qu'une fois, en défaut si l'une l'est. */
  function controlesUniques(cs) {
    const m = new Map();
    for (const c of cs) { const k = c.controle, a = m.get(k); m.set(k, { controle: k, ok: (a ? a.ok : true) && c.ok }); }
    return [...m.values()];
  }
  function resumeControle(e) {
    if (e.ouvrage === "eep") {
      const d = resultat && resultat.troncons && resultat.troncons.find(x => x.amont === e.id);
      return `${e.forme === "tronconique" ? "EEP tronconique" : "EEP cylindrique"}${e.majore ? ", diamètre majoré" : ""}${d ? `, DEP DN ${d.dn} (${fmtv(d.capacite, 0)} m² admis)` : ""}`;
    }
    if (e.gouttiere) return e.gouttiere.modele ? `${e.gouttiere.modele} (tableau 2)` : `section ${fmtv(e.gouttiere.section, 0)} cm², requise ${fmtv(e.gouttiere.sectionRequise, 0)} cm²`;
    if (e.cheneau && e.cheneau.capacite != null) return `${fmt(e.cheneau.capacite, 2)} l/s admis pour ${fmt(e.cheneau.qCalcul, 2)} l/s${e.cheneau.coefSecurite > 1 ? " (sécurité " + fmtv(e.cheneau.coefSecurite, 2) + ")" : ""}`;
    if (e.cheneau && e.cheneau.sectionRequise != null) return `section ${fmtv(e.cheneau.section / 100, 0)} cm², requise ${fmtv(e.cheneau.sectionRequise / 100, 0)} cm²`;
    return "";
  }

  /* ---------------- couleurs du synoptique */
  let affichage = "conformite";
  try { affichage = localStorage.getItem("calculette_ep_affichage") || "conformite"; } catch (e) { /* rien */ }
  $("affichage").value = affichage;
  if ($("affichage").value !== affichage) { affichage = "conformite"; $("affichage").value = affichage; }
  $("affichage").addEventListener("change", () => {
    affichage = $("affichage").value;
    try { localStorage.setItem("calculette_ep_affichage", affichage); } catch (e) { /* rien */ }
    syn.dessiner();
  });
  function colorer() {
    const leg = $("legendeSyn");
    if (affichage === "conformite") {
      leg.innerHTML = `<span class="item-leg"><span class="pastille-leg" style="background:var(--froid)"></span>conforme</span><span class="item-leg"><span class="pastille-leg" style="background:var(--moyenne)"></span>point d'attention</span><span class="item-leg"><span class="pastille-leg" style="background:var(--haute)"></span>non conforme (pointillé)</span>`;
      return null;
    }
    const vt = {};
    let c;
    if (affichage === "diametre") {
      const dn = {};
      for (const t of reseau.troncons) { const x = parTroncon[t.id]; if (x) { vt[t.id] = "DN " + x.dn; dn["DN " + x.dn] = x.dn; } }
      c = Synoptique.gradue(vt, (a, b) => dn[a] - dn[b]);
    } else if (affichage === "taux") {
      for (const t of reseau.troncons) { const x = parTroncon[t.id]; if (x && x.taux != null) vt[t.id] = x.taux * 100; }
      c = Synoptique.degrade(vt, v => fmtv(v, 0) + " %");
    } else {
      for (const t of reseau.troncons) vt[t.id] = typeTroncon(t) === "descente" ? "Descente" : "Collecteur";
      c = Synoptique.categories(vt);
    }
    leg.innerHTML = c.barre ? `<span class="item-leg">${esc(c.barre[0])}<span class="barre-degrade" style="background:${Synoptique.DEGRADE}"></span>${esc(c.barre[1])}</span><span class="vide">charge : débit ou surface rapporté à ce qu'admet le diamètre</span>`
      : c.legende.map(([coul, lib]) => `<span class="item-leg"><span class="pastille-leg" style="background:${coul}"></span>${esc(String(lib))}</span>`).join("") || `<span class="vide">Pas encore de résultat à afficher.</span>`;
    return { troncons: c.couleurs, noeuds: {} };
  }

  /* ---------------- panneau de sélection */
  function champ(lib, html, aide, pleine) {
    html = html.replace(/^<(input|select)/, `<$1 aria-label="${esc(lib)}"`);
    return `<div class="fld${pleine ? " pleine" : ""}"><span class="intitule"${aide ? ` data-aide="${aide}"` : ""}>${lib}</span>${html}</div>`;
  }
  const opt = (v, lib, val) => `<option value="${esc(v)}" ${String(val) === String(v) ? "selected" : ""}>${esc(lib)}</option>`;
  const num = (k, val, step, attrs) => `<input type="number" step="${step || "any"}" min="0" data-n="${k}" value="${val ?? ""}"${attrs || ""}>`;
  const caseN = (k, val, lib, aide) => `<label class="case pleine" style="margin:0"><input type="checkbox" data-n="${k}" ${val ? "checked" : ""}> <span${aide ? ` data-aide="${aide}"` : ""}>${lib}</span></label>`;

  /* Valeurs de départ d'un ouvrage neuf : visibles et modifiables dans le panneau. */
  function defautsOuvrage(n) {
    if (n.ouvrage === "gouttiere") { if (!n.modele && !n.section) n.modele = "demi_ronde_33"; if (n.pente == null) n.pente = 5; n.naissance = n.naissance || "cylindrique"; }
    if (n.ouvrage === "cheneau") {
      n.position = n.position || "exterieur"; n.profil = n.profil || "rectangulaire";
      if (n.largeur == null) n.largeur = 200; if (n.hauteurCh == null) n.hauteurCh = 120; if (n.longueurCh == null) n.longueurCh = 10;
      if (n.pente == null) n.pente = 0; n.naissance = n.naissance || "cylindrique";
    }
    if (n.ouvrage === "eep") n.formeEEP = n.formeEEP || "cylindrique";
  }

  function blocEntree(n) {
    const toits = reseau.toitures.map(t => opt(t.id, t.nom, n.toiture)).join("");
    let h = `<section class="sel-bloc"><h3>Entrée d'eau <span class="sel-de">${esc((reseau.parametres.etages[n.etage] || {}).nom || "")}</span></h3><div class="grid2">` +
      champ("Nom", `<input type="text" data-n="nom" value="${esc(n.nom || "")}">`, null, true) +
      champ("Toiture", `<select data-n="toiture">${toits}</select>`, "toitureEntree") +
      champ("Surface en plan (m²)", num("surface", n.surface, "1", n.surface > 0 ? "" : ' class="erreur" placeholder="à saisir"'), "surface") +
      champ("Ouvrage", `<select data-n="ouvrage">${Object.entries(OUVRAGES).map(([k, v]) => opt(k, v, n.ouvrage || "eep")).join("")}</select>`, "ouvrage", true);
    const ouv = n.ouvrage || "eep";
    if (ouv === "eep") {
      h += champ("Forme de l'EEP", `<select data-n="formeEEP">${opt("cylindrique", "Cylindrique", n.formeEEP)}${opt("tronconique", "Tronconique", n.formeEEP)}</select>`, "formeEEP") +
        `<div class="fld"><span class="intitule">&nbsp;</span>${caseN("majore", n.majore, "Diamètre majoré", "majore")}</div>`;
    } else if (ouv === "gouttiere") {
      h += champ("Gouttière", `<select data-n="modele">${D.GOUTTIERES.map(g => opt(g.id, `${g.nom} (${g.section} cm²)`, n.modele)).join("")}${opt("", "Autre section", n.modele || "")}</select>`, "modele", true);
      if (!n.modele) h += champ("Forme", `<select data-n="formeGouttiere">${opt("demi_ronde", "Demi-ronde", n.formeGouttiere)}${opt("rectangulaire", "Carrée ou rectangulaire (+10 %)", n.formeGouttiere)}${opt("triangulaire", "Triangulaire (+20 %)", n.formeGouttiere)}</select>`) +
        champ("Section (cm²)", num("section", n.section, "1"));
      h += champ("Pente (mm/m)", num("pente", n.pente, "0.5"), "penteGouttiere") +
        champ("Naissance", `<select data-n="naissance">${opt("cylindrique", "Cylindrique", n.naissance)}${opt("tronconique", "Tronconique", n.naissance)}</select>`, "naissance");
    } else {
      h += champ("Position", `<select data-n="position">${opt("exterieur", "Extérieur", n.position)}${opt("interieur", "Intérieur ou encaissé", n.position)}</select>`, "position") +
        champ("Profil", `<select data-n="profil">${opt("rectangulaire", "Rectangulaire", n.profil)}${opt("trapezoidal", "Trapézoïdal", n.profil)}${opt("semi_circulaire", "Semi-circulaire", n.profil)}</select>`);
      if (n.profil === "semi_circulaire") h += champ("Diamètre (mm)", num("diametre", n.diametre, "1"));
      else if (n.profil === "trapezoidal") h += champ("Largeur du fond (mm)", num("fond", n.fond, "1")) + champ("Largeur en haut (mm)", num("largeurHaut", n.largeurHaut, "1")) + champ("Hauteur totale (mm)", num("hauteurCh", n.hauteurCh, "1"), "hauteurCh");
      else h += champ("Largeur (mm)", num("largeur", n.largeur, "1")) + champ("Hauteur totale (mm)", num("hauteurCh", n.hauteurCh, "1"), "hauteurCh");
      h += champ("Longueur d'évacuation (m)", num("longueurCh", n.longueurCh, "0.5"), "longueurCh") +
        champ("Pente (mm/m)", num("pente", n.pente, "0.5"), "penteCheneau") +
        champ("Naissance", `<select data-n="naissance">${opt("cylindrique", "Cylindrique", n.naissance)}${opt("tronconique", "Tronconique", n.naissance)}</select>`, "naissance") +
        caseN("equerre", n.equerre, "Changement de direction de plus de 10°", "equerre") +
        (n.position === "interieur" ? "" : caseN("contreMur", n.contreMur, "Chéneau contre mur") + caseN("entreVersants", n.entreVersants, "Chéneau entre deux versants")) +
        caseN("penteIrreguliere", n.penteIrreguliere, "Pente irrégulière ou plusieurs exutoires", "penteIrreguliere");
    }
    h += caseN("tropPlein", n.tropPlein, "Trop-plein", "tropPlein");
    if (n.tropPlein) h += champ("Section du trop-plein (cm²)", num("tropPleinSection", n.tropPleinSection, "1"));
    if (reseau.parametres.vent) {
      const v = n.vent || {};
      h += `<div class="pleine hint" style="margin:4px 0 0">Vent (NF EN 12056-3, tableau 3 et § 4.3.4)</div>` +
        champ("Longueur LR (m)", `<input type="number" step="0.1" min="0" data-vent="LR" value="${v.LR ?? ""}">`, "vent") +
        champ("Hauteur HR (m)", `<input type="number" step="0.1" min="0" data-vent="HR" value="${v.HR ?? ""}">`) +
        champ("Murs exposés (m²)", `<input type="number" step="1" min="0" data-vent="mur" value="${v.mur ?? ""}">`);
    }
    return h + `</div><div id="selEntree"></div></section>`;
  }

  function blocTroncon(t) {
    const type = typeTroncon(t), b = noeud(t.vers);
    const sousEEP = b && b.type === "groupe" && (b.ouvrage || "eep") === "eep";
    const e = sousEEP && resultat && resultat.entrees && resultat.entrees[b.id];
    let cat;
    if (type === "collecteur") cat = Object.keys(D.DN_TABLEAU8).map(Number);
    else if (sousEEP && e && e.tableau6) cat = D.TABLEAU6.map(l => l[0]);
    else if (sousEEP) { const c = (b.formeEEP === "tronconique" ? 3 : 1) + (b.majore ? 1 : 0); cat = D.TABLEAU7.filter(l => l[c] != null).map(l => l[0] * 10); }
    else cat = D.DI_TABLEAU3;
    const dns = `<option value="">Automatique</option>` + cat.map(d => opt(d, "DN " + d, t.dn || "")).join("") + (t.dn && !cat.includes(Number(t.dn)) ? opt(t.dn, "DN " + t.dn, t.dn) : "");
    let h = `<section class="sel-bloc"><h3>${type === "descente" ? "Descente" : "Collecteur"} ${esc(t.id)} <span class="sel-de">${esc(nomNoeud(t.vers))} vers ${esc(nomNoeud(t.de))}</span></h3><div class="grid2">` +
      champ("Type", `<div class="valeur-fixe">${type === "descente" ? (b && b.type === "groupe" ? "Descente de l'entrée d'eau" : "Descente (tracé vertical)") : "Collecteur (tracé horizontal)"}</div>`, "typeTroncon") +
      champ("Longueur (m)", `<input type="number" min="0" step="0.5" data-t="longueur" value="${t.longueur ?? ""}">`) +
      champ("Diamètre", `<select data-t="dn">${dns}</select>`, "dn") +
      champ("Diamètre intérieur réel (mm)", `<input type="number" min="0" step="0.1" data-t="di" value="${t.di ?? ""}" placeholder="${type === "collecteur" ? "déduit du tableau 8" : "= DN"}">`, "di");
    if (type === "collecteur") h += champ("Pente (mm/m)", `<input type="number" min="0" step="0.5" data-t="pente" value="${t.pente ?? ""}" placeholder="${fmtv(reseau.parametres.penteDefaut, 1)} (défaut)">`, "pente");
    else h += champ("Section", `<select data-t="section">${opt("ronde", "Ronde", t.section || "ronde")}${opt("rectangulaire", "Rectangulaire a × b", t.section)}</select>`) +
      (t.section === "rectangulaire" ? champ("a (mm)", `<input type="number" min="0" step="1" data-t="a" value="${t.a ?? ""}">`) + champ("b (mm)", `<input type="number" min="0" step="1" data-t="b" value="${t.b ?? ""}">`) : "");
    return h + `</div><div id="selRes"></div></section>`;
  }

  function panneau() {
    const el = $("panneau"), sel = syn.sel;
    if (!sel) {
      el.innerHTML = `<p class="vide" style="margin-top:0">Cliquez un élément du synoptique pour le modifier.</p>
        <p class="vide">Pour saisir : outil Tracer, puis partez de la sortie (S) et tracez de nœud en nœud, à angle droit : un trait horizontal est un collecteur, un trait vertical une descente. Montez jusqu'au niveau de la toiture, puis transformez le bout de ligne en entrée d'eau par le bouton "Entrée d'eau" et saisissez sa surface. Un clic sur un tronçon y pose un piquage. Le bouton "Sortie" ajoute un autre point de rejet. Suppr efface l'élément, Échap arrête un tracé.</p>`;
      return;
    }
    const ALERTES = `<ul class="alertes sel-alertes" id="selAlertes"></ul>`;
    if (sel.type === "troncon") {
      const t = reseau.troncons.find(x => x.id === sel.id);
      if (!t) { syn.sel = null; return panneau(); }
      el.innerHTML = ALERTES + blocTroncon(t) + `<button type="button" class="btn sec petit danger" data-action="supprimer" data-ico="corbeille">Supprimer le tronçon</button>`;
      lierTroncon(el, t);
    } else {
      const n = noeud(sel.id);
      if (!n) { syn.sel = null; return panneau(); }
      let h = ALERTES;
      if (n.type === "groupe") h += blocEntree(n);
      else if (n.type === "source") h += `<section class="sel-bloc"><h3>Sortie vers le VRD <span class="sel-de">${esc((reseau.parametres.etages[n.etage] || {}).nom || "")}</span></h3><div class="grid2">` +
        champ("Nom", `<input type="text" data-n="nom" value="${esc(n.nom || "")}">`, null, true) +
        champ("Fil d'eau (m)", `<input type="number" step="0.01" data-n="filEau" value="${n.filEau ?? ""}">`, "filEau") +
        champ("Limite du lot", `<input type="text" data-n="limite" value="${esc(n.limite || "")}" placeholder="ex. regard en pied de façade">`, "limite") +
        `</div><p class="hint">Point de rejet vers le lot VRD, à poser à la limite fixée par le marché. Ses surfaces par revêtement et son débit partent au VRD (onglet Résultats).</p>`;
      else h += `<section class="sel-bloc"><h3>Nœud ou regard <span class="sel-de">${esc((reseau.parametres.etages[n.etage] || {}).nom || "")}</span></h3><div class="grid2">` +
        champ("Nom", `<input type="text" data-n="nom" value="${esc(n.nom || "")}" placeholder="facultatif">`, null, true) + `</div>`;
      h += `</section>`;
      const t = reseau.troncons.find(x => x.vers === n.id);
      if (t) h += blocTroncon(t);
      if (n.type !== "source" || sorties().length > 1) h += `<button type="button" class="btn sec petit danger" data-action="supprimer" data-ico="corbeille">Supprimer</button>`;
      el.innerHTML = h;
      lierNoeud(el, n);
      if (t) lierTroncon(el, t);
    }
    const b = el.querySelector("[data-action=supprimer]");
    if (b) b.addEventListener("click", () => syn.supprimer(sel));
    CHARTE.poserIcones(el); CHARTE.poserAides(el);
    if (resultat) resultatSelection();
  }
  function panneauGarde() { const el = $("panneau"), y = el.scrollTop; panneau(); el.scrollTop = y; }

  /* Champs qui changent la forme du panneau : il se redessine. */
  const STRUCTURE = new Set(["ouvrage", "modele", "profil", "position", "tropPlein", "toiture", "formeEEP", "majore"]);
  function lierNoeud(el, n) {
    el.querySelectorAll("[data-n]").forEach(inp => inp.addEventListener(inp.type === "checkbox" || inp.tagName === "SELECT" ? "change" : "input", () => {
      const k = inp.dataset.n;
      if (inp.type === "checkbox") n[k] = inp.checked;
      else if (inp.type === "number") { if (inp.value === "") delete n[k]; else n[k] = Number(inp.value); }
      else n[k] = inp.value;
      if (k === "ouvrage") defautsOuvrage(n);
      if (k === "modele" && !n.modele) { n.formeGouttiere = n.formeGouttiere || "demi_ronde"; if (!n.section) n.section = 100; }
      if (k === "surface") inp.classList.toggle("erreur", !(n.surface > 0));
      recalculer();
      if (STRUCTURE.has(k)) panneauGarde();
    }));
    el.querySelectorAll("[data-vent]").forEach(inp => inp.addEventListener("input", () => {
      n.vent = n.vent || {};
      if (inp.value === "") delete n.vent[inp.dataset.vent]; else n.vent[inp.dataset.vent] = Number(inp.value);
      recalculer();
    }));
  }
  function lierTroncon(el, t) {
    el.querySelectorAll("[data-t]").forEach(inp => inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
      const k = inp.dataset.t;
      if (inp.tagName === "SELECT") { if (inp.value === "" || (k === "section" && inp.value === "ronde")) delete t[k]; else t[k] = k === "dn" ? Number(inp.value) : inp.value; }
      else if (inp.value === "") delete t[k]; else t[k] = Math.max(0, Number(inp.value) || 0);
      recalculer();
      if (k === "section") panneauGarde();
    }));
  }

  function resultatSelection() {
    if (!syn.sel) return;
    const t = syn.sel.type === "troncon" ? reseau.troncons.find(x => x.id === syn.sel.id) : reseau.troncons.find(x => x.vers === syn.sel.id);
    const ul = $("selAlertes");
    if (ul && resultat) {
      const ids = new Set([syn.sel.type === "noeud" ? syn.sel.id : null, t && t.vers].filter(Boolean));
      const al = (resultat.alertes || []).filter(a => ids.has(a.objet));
      const extra = syn.sel.type === "noeud" ? aCompleter.filter(n => n.id === syn.sel.id).map(() => ({ niveau: "attention", texte: "Surface en plan à saisir : l'entrée n'est pas encore comptée." })) : [];
      const tout = [...(resultat.erreurs || []).map(x => ({ niveau: "non_conforme", texte: x })), ...extra, ...al];
      ul.innerHTML = tout.map(a => `<li class="${libNiveau[a.niveau] || "moyenne"}">${esc(a.texte)}${a.source ? ` <span class="source">(${esc(a.source)})</span>` : ""}</li>`).join("");
      ul.hidden = !tout.length;
    }
    const de = $("selEntree");
    if (de && syn.sel.type === "noeud") {
      const e = resultat.entrees && resultat.entrees[syn.sel.id];
      if (!e) de.innerHTML = "";
      else {
        const L = [["Surface de calcul", `${fmtv(e.surface, 1)} m²${e.surface !== e.surfacePlan ? " (vent compris)" : ""}`], ["Débit Q = r × A × C", `<b>${fmt(e.q, 2)} l/s</b>`]];
        if (e.surfaceTableaux !== e.surface) L.push(["Surface lue dans les tableaux", `${fmtv(e.surfaceTableaux, 1)} m²`]);
        if (e.gouttiere) L.push(["Gouttière", e.gouttiere.modele ? `${esc(e.gouttiere.modele)}, ${e.gouttiere.section} cm²` : `${fmtv(e.gouttiere.section, 0)} cm², ${fmtv(e.gouttiere.sectionRequise, 0)} cm² requis (Bazin à ${fmtv(e.gouttiere.penteCalcul, 1)} mm/m)`]);
        if (e.cheneau) {
          const c = e.cheneau;
          L.push(["Section utile", `${fmtv(c.section / 100, 0)} cm² (W = ${fmtv(c.W, 0)} mm${c.francBord ? ", franc-bord " + fmtv(c.francBord, 0) + " mm" : ""})`]);
          if (c.FL != null) L.push(["L/W et FL", `${fmtv(c.LW, 0)} ; FL = ${fmtv(c.FL, 2)}`]);
          if (c.coefSecurite != null) L.push(["Coefficient de sécurité", `${fmtv(c.coefSecurite, 2)}${c.ligneA2 ? " (ligne " + c.ligneA2 + " m² du tableau A.2)" : ""}`]);
          if (c.capacite != null) L.push(["Débit admis", `${fmt(c.capacite, 2)} l/s pour ${fmt(c.qCalcul, 2)} l/s`]);
          if (c.sectionRequise != null) L.push(["Section requise", `${fmtv(c.sectionRequise / 100, 0)} cm² (Bazin)`]);
          L.push(["Méthode", esc(c.methode)]);
        }
        if (e.tropPlein && e.tropPlein.sectionMin) L.push(["Trop-plein", `${fmtv(e.tropPlein.section, 0)} cm², au moins ${fmtv(e.tropPlein.sectionMin, 0)} cm² (section de la descente)`]);
        de.innerHTML = `<dl class="det">${L.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
      }
    }
    const div = $("selRes");
    if (!div) return;
    const x = t && parTroncon[t.id];
    if (!x) { div.innerHTML = `<p class="vide">Pas encore d'entrée d'eau renseignée en amont.</p>`; return; }
    const L = [["Débit", `<b>${fmt(x.q, 2)} l/s</b> (${fmtv(x.surface, 1)} m², ${x.entrees.length} entrée${x.entrees.length > 1 ? "s" : ""})`],
      ["Diamètre retenu", `<b>DN ${x.dn}</b>, di ${fmtv(x.di, 1)} mm${x.choisi ? ", choisi par l'outil" : ""}`],
      ["Admis", x.capacite != null ? `${fmtv(x.capacite, x.uniteCapacite === "m²" ? 0 : 2)} ${x.uniteCapacite}${x.taux != null ? ", charge " + fmtv(x.taux * 100, 0) + " %" : ""}` : "hors tableau"]];
    if (x.surfaceNaissance != null) L.push(["Naissance", `${x.surfaceNaissance} m² admis (tableaux 4 et 5)`]);
    if (x.vitesse != null) L.push(["Vitesse", `${fmt(x.vitesse, 2)} m/s`]);
    L.push(["Méthode", esc(x.methode)]);
    div.innerHTML = `<dl class="det">${L.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
  }

  /* ---------------- projet, niveaux et toitures */
  function parametres() {
    const p = reseau.parametres;
    initAffaire();
    $("pZone").value = p.zone || "metropole";
    $("pR").value = p.r > 0 ? p.r : "";
    $("pPente").value = p.penteDefaut;
    $("pVent").checked = !!p.vent;
    niveaux(); toitures();
  }
  $("pZone").addEventListener("change", e => { reseau.parametres.zone = e.target.value; recalculer(); });
  $("pR").addEventListener("input", e => { reseau.parametres.r = e.target.value === "" ? null : Number(e.target.value); recalculer(); });
  $("pPente").addEventListener("input", e => { reseau.parametres.penteDefaut = Math.max(0.5, Number(e.target.value) || 10); recalculer(); });
  $("pVent").addEventListener("change", e => { reseau.parametres.vent = e.target.checked; recalculer(); panneau(); });

  function niveaux() {
    const et = reseau.parametres.etages;
    $("listeEtages").innerHTML = et.map((e, i) => `<tr><td><input type="text" data-e="${i}" data-k="nom" value="${esc(e.nom)}" aria-label="Nom du niveau"></td>
      <td><input type="number" step="0.1" data-e="${i}" data-k="altitude" value="${e.altitude}" aria-label="Altitude"></td></tr>`).reverse().join("");
    $("listeEtages").querySelectorAll("input").forEach(inp => inp.addEventListener("input", () => {
      const e = et[Number(inp.dataset.e)];
      e[inp.dataset.k] = inp.dataset.k === "altitude" ? Number(inp.value) || 0 : inp.value;
      recalculer();
    }));
  }
  $("bAjoutEtage").addEventListener("click", () => {
    const et = reseau.parametres.etages, der = et[et.length - 1];
    et.push({ nom: "R+" + et.length, altitude: Math.round(((der ? der.altitude : 0) + 3) * 10) / 10 });
    niveaux(); recalculer(); syn.cadrer();
  });
  $("bRetireEtage").addEventListener("click", () => {
    const et = reseau.parametres.etages;
    if (et.length <= 1) return;
    const i = et.length - 1;
    if (reseau.noeuds.some(n => (n.etage || 0) === i)) { message("Ce niveau porte encore des éléments : les déplacer d'abord."); return; }
    et.pop(); niveaux(); recalculer(); syn.cadrer();
  });

  function toitures() {
    const el = $("listeToitures");
    el.innerHTML = reseau.toitures.map(t => {
      const nb = reseau.noeuds.filter(n => n.type === "groupe" && n.toiture === t.id).length;
      const terrasse = t.type === "terrasse";
      return `<section class="sel-bloc toiture" data-toit="${esc(t.id)}" style="padding:12px 0"><div class="grid2">` +
        `<div class="fld"><span class="intitule">Nom</span><input type="text" data-k="nom" value="${esc(t.nom)}" aria-label="Nom de la toiture"></div>` +
        `<div class="fld"><span class="intitule" data-aide="typeToiture">Type</span><select data-k="type" aria-label="Type de toiture">${opt("terrasse", "Terrasse étanchée (DTU série 43)", t.type)}${opt("couverture", "Couverture en pente (DTU série 40)", t.type)}</select></div>` +
        `<div class="fld"><span class="intitule" data-aide="revetement">Revêtement pour le VRD</span><select data-k="revetement" aria-label="Revêtement">${Object.entries(REVETEMENTS).map(([k, v]) => opt(k, v, t.revetement || "toiture")).join("")}</select></div>` +
        (terrasse ? `<div class="fld"><span class="intitule" data-aide="accessibilite">Accessibilité</span><select data-k="accessibilite" aria-label="Accessibilité">${Object.entries(ACCES).map(([k, v]) => opt(k, v, t.accessibilite || "inaccessible")).join("")}</select></div>` +
          `<div class="fld"><span class="intitule" data-aide="distanceMax">Point le plus éloigné d'une évacuation (m)</span><input type="number" min="0" step="0.5" data-k="distanceMax" value="${t.distanceMax ?? ""}" aria-label="Distance au point le plus éloigné"></div>` +
          `<div class="fld"><span class="intitule" data-aide="ecart">Écart entre descentes d'un chéneau (m)</span><input type="number" min="0" step="0.5" data-k="ecartDescentes" value="${t.ecartDescentes ?? ""}" placeholder="sans chéneau" aria-label="Écart entre descentes"></div>` +
          `<label class="case" style="margin:0"><input type="checkbox" data-k="tropPlein" ${t.tropPlein ? "checked" : ""}> <span data-aide="tropPleinToiture">Trop-plein sur la terrasse</span></label>` +
          ((t.accessibilite || "inaccessible") === "inaccessible" ? `<label class="case" style="margin:0"><input type="checkbox" data-k="maconnerie" ${t.maconnerie ? "checked" : ""}> <span data-aide="maconnerie">Porteur maçonnerie (NF DTU 20.12)</span></label>` : "")
          : "") +
        `</div><p class="hint" style="margin:8px 0 0">${nb} entrée${nb > 1 ? "s" : ""} d'eau sur cette toiture.${reseau.toitures.length > 1 ? ` <button type="button" class="btn sec petit danger" data-suppr-toit="${esc(t.id)}" data-ico="corbeille">Supprimer</button>` : ""}</p></section>`;
    }).join("");
    el.querySelectorAll("[data-toit]").forEach(sec => {
      const t = toiture(sec.dataset.toit);
      sec.querySelectorAll("[data-k]").forEach(inp => inp.addEventListener(inp.type === "checkbox" || inp.tagName === "SELECT" ? "change" : "input", () => {
        const k = inp.dataset.k;
        if (inp.type === "checkbox") t[k] = inp.checked;
        else if (inp.type === "number") { if (inp.value === "") delete t[k]; else t[k] = Number(inp.value); }
        else t[k] = inp.value;
        recalculer();
        if (k === "type" || k === "accessibilite") toitures();
        if (k === "nom" || k === "type") panneau();
      }));
    });
    el.querySelectorAll("[data-suppr-toit]").forEach(b => b.addEventListener("click", () => {
      const id = b.dataset.supprToit, autre = reseau.toitures.find(x => x.id !== id);
      const nb = reseau.noeuds.filter(n => n.toiture === id).length;
      if (nb && !confirm(`Supprimer cette toiture ? Ses ${nb} entrée${nb > 1 ? "s" : ""} d'eau passent sur ${autre.nom}.`)) return;
      for (const n of reseau.noeuds) if (n.toiture === id) n.toiture = autre.id;
      reseau.toitures = reseau.toitures.filter(x => x.id !== id);
      toitures(); recalculer(); panneau();
    }));
    CHARTE.poserIcones(el); CHARTE.poserAides(el);
  }
  $("bAjoutToiture").addEventListener("click", () => {
    let k = reseau.toitures.length + 1;
    while (toiture("T" + k)) k++;
    reseau.toitures.push({ id: "T" + k, nom: "Toiture " + k, type: "terrasse", accessibilite: "inaccessible", maconnerie: false, revetement: "toiture", tropPlein: false });
    toitures(); recalculer(); panneau();
  });

  /* ---------------- sorties */
  document.querySelector('.outils [data-action="compteur"]').addEventListener("click", () => {
    const ss = sorties();
    if (ss.length === 1 && (ss[0].nom || "Sortie") === "Sortie") ss[0].nom = "Sortie A";
    let x = 0;
    for (const n of reseau.noeuds) x = Math.max(x, syn.emprise(n).x1);
    const lettre = String.fromCharCode(65 + Math.min(25, ss.length));
    const n = { id: syn.nouvelId("N", reseau.noeuds), nom: "Sortie " + lettre, type: "source", etage: 0, hauteur: 0, x: Math.round((x + 160) / 10) * 10, y: syn.yNiveau(0), limite: "" };
    reseau.noeuds.push(n);
    syn.sel = { type: "noeud", id: n.id };
    recalculer(); panneau(); syn.cadrer();
    message(`${n.nom} ajoutée à droite du réseau : tracez depuis elle le réseau qu'elle évacue.`);
  });

  /* ---------------- fichiers, synthèse, VRD */
  $("bCadrer").addEventListener("click", () => syn.cadrer());
  function remplacer(r) {
    reseau = r;
    reseau.toitures = reseau.toitures && reseau.toitures.length ? reseau.toitures : vierge().toitures;
    syn.normaliser(); syn.sel = null;
    const s = sorties()[0]; if (s) syn.sel = { type: "noeud", id: s.id };
    parametres(); recalculer(); panneau();
    if (!$("onglet-reseau").hidden) syn.cadrer(); else cadre = false;
  }
  $("bNouveau").addEventListener("click", () => { if (confirm("Effacer le réseau en cours ?")) remplacer(vierge()); });
  $("bExemple").addEventListener("click", () => { if (!reseau.troncons.length || confirm("Remplacer le réseau en cours par l'exemple ?")) remplacer(exemple()); });
  $("bEnregistrer").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ format: "calculette-eaux-pluviales 1", ...reseau }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (reseau.projet || "reseau").replace(/[\\/:*?"<>|]+/g, "_") + " - eaux pluviales.json";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("bOuvrir").addEventListener("click", () => $("fichier").click());
  $("fichier").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try {
      const r = JSON.parse(await f.text());
      if (!r.parametres || !Array.isArray(r.noeuds) || !Array.isArray(r.troncons)) throw new Error();
      delete r.format; remplacer(r);
    } catch (err) { message("Ce fichier n'est pas un réseau de la calculette."); }
  });

  function texteVRD() {
    const r = resultat;
    if (!r || (r.erreurs && r.erreurs.length)) return null;
    const ss = r.sorties.filter(s => s.entrees > 0);
    if (!ss.length) return null;
    const L = [`${reseau.projet ? reseau.projet + " : " : ""}eaux pluviales du bâtiment, sorties vers le lot VRD (NF DTU 60.11 P3, août 2013 ; ${fmtv(r.r, 3)} l/s/m², C = 1).`];
    for (const s of ss) {
      const surf = Object.entries(s.surfaces).filter(([, v]) => v > 0).map(([k, v]) => `${REVETEMENTS[k].toLowerCase()} ${fmtv(v, 1)} m²`).join(", ");
      L.push(`- ${s.nom}${s.limite ? " (" + s.limite + ")" : ""} : ${fmt(s.q, 2)} l/s ; ${surf || "aucune surface"}${s.dn ? " ; DN " + s.dn : ""}${s.pente != null ? " à " + fmtv(s.pente, 1) + " mm/m" : ""}${s.filEau != null ? " ; fil d'eau " + fmt(s.filEau, 2) + " m" : ""}.`);
    }
    L.push("Débits établis pour le dimensionnement des ouvrages du bâtiment ; la rétention et le débit de pointe du VRD se calculent avec les pluies locales et les coefficients d'apport de chaque revêtement.");
    return L.join("\n");
  }
  $("bCopierVRD").addEventListener("click", async () => {
    const t = texteVRD();
    if (!t) { message("Pas encore d'entrée d'eau reliée à une sortie."); return; }
    try { await navigator.clipboard.writeText(t); message("Sorties copiées : à transmettre au chargé d'affaires VRD."); }
    catch (e) { prompt("Copier ce texte :", t); }
  });

  function synthese() {
    const r = resultat, p = reseau.parametres, L = [];
    L.push(`Eaux pluviales du bâtiment${reseau.projet ? " : " + reseau.projet : ""}`);
    L.push(`NF DTU 60.11 P3 (août 2013) et NF EN 12056-3 (novembre 2000) ; pluie de calcul ${fmtv(r.r || D.INTENSITE[p.zone], 3)} l/s/m², C = 1${p.vent ? ", vent pris en compte" : ""}.`);
    L.push("");
    if (r.erreurs && r.erreurs.length) { L.push("Erreurs de saisie :"); r.erreurs.forEach(t => L.push("- " + t)); return L.join("\n"); }
    const v = texteVRD();
    if (!v) { L.push("Pas encore d'entrée d'eau reliée à une sortie."); return L.join("\n"); }
    L.push(...v.split("\n").slice(1, -1).map(x => x.replace(/^- /, "- Sortie ")));
    L.push("");
    L.push("Entrées d'eau :");
    for (const e of Object.values(r.entrees)) L.push(`- ${e.nom} (${{ eep: "EEP de terrasse", gouttiere: "gouttière", cheneau: "chéneau" }[e.ouvrage]}) : ${fmtv(e.surface, 1)} m², ${fmt(e.q, 2)} l/s${resumeControle(e) ? " ; " + resumeControle(e) : ""}`);
    L.push("");
    L.push("Descentes et collecteurs :");
    for (const t of reseau.troncons) {
      const x = parTroncon[t.id];
      if (x) L.push(`- ${t.id}, ${nomNoeud(t.vers)} vers ${nomNoeud(t.de)} : ${x.type}, ${fmt(x.q, 2)} l/s, DN ${x.dn}${x.pente != null ? " à " + fmtv(x.pente, 1) + " mm/m" : ""}${x.taux != null ? ", charge " + fmtv(x.taux * 100, 0) + " %" : ""}`);
    }
    const al = listeAlertes();
    if (al.length) { L.push(""); L.push("Points d'attention :"); al.forEach(a => L.push(`- ${a.texte}${a.source ? " (" + a.source + ")" : ""}`)); }
    return L.join("\n");
  }

  /* ---------------- note de calcul à la charte B27 (src/note_b27.js, repris de l'Eau froide) */
  const NB = window.NOTE_B27;
  function initAffaire() {
    reseau.affaire = NB.affaireParDefaut(reseau.affaire);
    if (!reseau.affaire.projet && reseau.projet) reseau.affaire.projet = reseau.projet;
    const change = k => { if (k === "projet") reseau.projet = reseau.affaire.projet; memoriser(); };
    NB.formulaireAffaire($("formAffaire"), reseau.affaire, change, ["projet", "lieu", "etabli", "indice"]);
    NB.formulaireAffaire($("formNote"), reseau.affaire, change, ["phase", "numero", "reference", "date", "moa", "moaAdresse", "archi", "archiAdresse", "verifie"]);
  }
  const OUVRAGE_MIN = { eep: "EEP de terrasse", gouttiere: "gouttière", cheneau: "chéneau" };
  const PROFIL = { rectangulaire: "rectangulaire", trapezoidal: "trapézoïdal", semi_circulaire: "semi-circulaire" };

  function noteEP() {
    const r = resultat, p = reseau.parametres, a = reseau.affaire;
    const n = new NoteB27(a, "Évacuation des eaux pluviales", "eaux pluviales");
    const ss = r.sorties.filter(s => s.entrees > 0);
    const qTot = ss.reduce((t, s) => t + s.q, 0), sTot = ss.reduce((t, s) => t + s.surface, 0);
    const ents = Object.values(r.entrees);
    const alertes = listeAlertes();
    const nonConforme = alertes.some(x => x.niveau === "haute");

    n.titre1("Objet");
    n.para("La présente note dimensionne l'évacuation des eaux pluviales du bâtiment, des toitures jusqu'aux sorties vers le lot VRD : débits, entrées d'eaux pluviales, gouttières et chéneaux, descentes, collecteurs et trop-pleins. Elle donne, pour chaque sortie, le débit et les surfaces par revêtement transmis au lot VRD.");
    n.chiffresCles([[fmt(qTot, 2), "l/s", ss.length > 1 ? `débit aux ${ss.length} sorties` : "débit à la sortie"], [fmtv(sTot, 1), "m²", "surface collectée"],
      [String(ents.length), "", `entrée${ents.length > 1 ? "s" : ""} d'eau`], [fmtv(r.r, 3), "l/s/m²", "intensité pluviométrique"]]);

    n.titre1("Hypothèses et méthode");
    n.titre2("Textes de référence");
    n.puces([
      "NF DTU 60.11 P3 (août 2013), règles de calcul des installations de plomberie sanitaire et d'eaux pluviales, partie 3 : évacuation des eaux pluviales.",
      "NF EN 12056-3 (novembre 2000), réseaux d'évacuation gravitaire à l'intérieur des bâtiments, partie 3 : systèmes d'évacuation des eaux pluviales, conception et calculs.",
      "DTU 43.1 P1-1 (novembre 2004, amendement A1 de septembre 2007), étanchéité des toitures-terrasses et toitures inclinées avec éléments porteurs en maçonnerie en climat de plaine, § 8.6.1 : implantation des évacuations.",
      "DTU 40.5 (novembre 1993, amendement A1 de décembre 1997), travaux d'évacuation des eaux pluviales, § 5.1 : pente des gouttières.",
      "NF DTU 60.1 P1-1-2 (décembre 2012), plomberie sanitaire pour bâtiments, réseaux d'évacuation, § 4.1 : eaux pluviales séparées des eaux usées à l'intérieur du bâtiment."
    ]);
    n.note("Les systèmes siphoïdes ne relèvent pas du NF DTU 60.11 P3 (§ 1) ; ils ne sont pas traités ici.");
    n.titre2("Données d'entrée");
    const rImpose = p.r > 0 && r.r > (D.INTENSITE[p.zone] || 0.05) + 1e-9;
    n.tableau(["Donnée", "Valeur", "Origine"], [
      ["Intensité pluviométrique de calcul r", `${fmtv(r.r, 3)} l/s/m²`, rImpose ? "pièces du marché" : `minimum du NF DTU 60.11 P3, § 5.1 (${p.zone === "dom" ? "DOM" : "France métropolitaine"})`],
      ["Coefficient de retardement C", "1", "NF DTU 60.11 P3, § 5.1 ; NF EN 12056-3, § 4.1"],
      ["Vent", p.vent ? "pris en compte" : "non pris en compte", p.vent ? "pièces du marché ; NF EN 12056-3, tableau 3 et § 4.3.4" : "NF DTU 60.11 P3, § 5.1, note 2"],
      ...(penteDefautUtilisee ? [["Pente des collecteurs non précisée", `${fmtv(p.penteDefaut, 1)} mm/m`, "hypothèse du projet"]] : [])
    ], { largeurs: [40, 22, 38] });
    n.tableau(["Niveau", "Altitude du plancher (m)"], p.etages.map(e => [e.nom, fmt(e.altitude, 2)]).reverse(), { droite: [1], largeurs: [50, 50] });
    n.titre2("Toitures");
    n.tableau(["Toiture", "Type", "Revêtement (VRD)", "Accessibilité", "Surface (m²)", "Entrées"], reseau.toitures.map(t => {
      const x = r.toitures[t.id], acc = t.accessibilite || "inaccessible";
      return [t.nom, t.type === "terrasse" ? "terrasse étanchée" : "couverture en pente", (REVETEMENTS[t.revetement || "toiture"] || "").toLowerCase(),
        t.type === "terrasse" ? ACCES[acc].toLowerCase() + (t.maconnerie && acc === "inaccessible" ? ", porteur maçonnerie" : "") : "-",
        x ? fmtv(x.surface, 1) : "0", x ? String(x.entrees) : "0"];
    }), { droite: [4, 5], largeurs: [20, 18, 19, 21, 12, 10], legende: "Revêtement : seulement pour les surfaces transmises au lot VRD, qui leur applique ses coefficients d'apport ; le dimensionnement du bâtiment garde C = 1." });
    n.titre2("Méthode");
    n.puces([
      "Débit de chaque entrée : Q = r × A × C, A étant la surface en plan collectée (NF EN 12056-3, § 4.1 ; NF DTU 60.11 P3, § 5.1)" + (p.vent ? ", majorée pour le vent de la moitié de la hauteur du versant et de 50 % des murs exposés (NF EN 12056-3, tableau 3 et § 4.3.4)." : "."),
      "Gouttières et chéneaux extérieurs avec pente (plus de 3 mm/m) : tableau 2 pour les gouttières courantes, sinon section par la formule de Bazin du § 5.2.1, majorée de 10 % en section rectangulaire et de 20 % en triangulaire.",
      "Chéneaux extérieurs sans pente : QL = 0,9 QN, coefficient FL des chéneaux longs (annexe A) et facteur 0,85 en cas de changement de direction de plus de 10° (§ 5.2.2 ; NF EN 12056-3, § 5.1.8).",
      "Chéneaux intérieurs et encaissés : § 5.3, hauteur d'eau réduite du franc-bord du tableau 5 de la NF EN 12056-3, coefficient de sécurité du tableau A.2 jusqu'à 4 mm/m de pente.",
      "Terrasses étanchées : surface admise par entrée d'eaux pluviales et diamètre de la descente lus au tableau 7, ou au tableau 6 pour une toiture inaccessible sur porteur en maçonnerie (§ 5.5).",
      "Couvertures : débit admis par la descente au tableau 3 (taux de remplissage 0,20) et surface admise par la naissance aux tableaux 4 et 5 (§ 5.4) ; regroupement de descentes : débits additionnés, tableau 3.",
      "Collecteurs : formule de Prandtl-Colebrook, rugosité 1 mm, remplissage 70 % (§ 5.7, tableau 8) ; diamètre jamais inférieur à celui de la descente raccordée ni réduit vers l'aval (§ 4.2 et § 5.7).",
      "Trop-pleins : section au moins égale à celle de la descente (§ 5.6) ; trop-plein de sécurité des chéneaux intérieurs (NF EN 12056-3, § 7.4).",
      "Implantation des terrasses : 700 m² au plus par entrée (200 m² sur dalles sur plots), tout point à 30 m au plus d'une évacuation (20 m sur dalles sur plots), deux descentes ou une descente et un trop-plein (DTU 43.1 P1-1, § 8.6.1).",
      "Entre deux lignes d'un tableau, la valeur la moins favorable est retenue."
    ]);
    const hyp = [...(r.hypotheses || []), ...completionsUtiles(r)].map(NB.remis);
    if (hyp.length) { n.titre2("Hypothèses de calcul"); n.puces(hyp); }

    n.titre1("Synoptique", true);
    syn.cadrer();
    n.figureSvg(NB.copieSynoptique($("synoptique")), "Synoptique du réseau, de la sortie vers le VRD (en bas) aux entrées d'eau des toitures (en haut) : diamètre, pente des collecteurs et débit de calcul de chaque tronçon.");

    n.titre1("Résultats", true);
    n.titre2("Entrées d'eau");
    n.tableau(["Entrée", "Toiture", "Ouvrage", "Surface (m²)", "Q (l/s)", "Contrôle"], reseau.noeuds.filter(x => x.type === "groupe" && r.entrees[x.id]).map(x => {
      const e = r.entrees[x.id], t = toiture(e.toiture);
      return [e.nom, t ? t.nom : "-", OUVRAGE_MIN[e.ouvrage], fmtv(e.surface, 1), fmt(e.q, 2), (e.controles.some(c => !c.ok) ? "**non conforme** : " : "") + resumeControle(e)];
    }), { droite: [3, 4], largeurs: [14, 13, 14, 11, 9, 39], legende: "Surface : surface de calcul, en plan" + (p.vent ? ", vent compris" : "") + " ; Q : débit de calcul de l'entrée." });
    const ouv = ents.filter(e => e.gouttiere || e.cheneau);
    if (ouv.length) {
      n.titre2("Gouttières et chéneaux");
      n.tableau(["Entrée", "Ouvrage", "Section (cm²)", "Pente (mm/m)", "Méthode", "Résultat"], ouv.map(e => {
        if (e.gouttiere) {
          const g = e.gouttiere, tab2 = g.modele && e.pente >= 5;
          return [e.nom, g.modele || `gouttière ${g.forme === "demi_ronde" ? "demi-ronde" : g.forme}`, fmtv(g.section, 0), fmtv(e.pente, 1),
            tab2 ? "tableau 2 (§ 5.2.1)" : `Bazin à ${fmtv(g.penteCalcul, 1)} mm/m (§ 5.2.1)`, tab2 ? (e.controles[0] ? e.controles[0].controle : "") : `${fmtv(g.sectionRequise, 0)} cm² requis`];
        }
        const c = e.cheneau;
        const res = c.capacite != null ? `${fmt(c.capacite, 2)} l/s admis pour ${fmt(c.qCalcul, 2)} l/s` + (c.coefSecurite > 1 ? ` (sécurité ${fmtv(c.coefSecurite, 2)})` : "")
          : c.sectionRequise != null ? `${fmtv(c.sectionRequise / 100, 0)} cm² requis` : "";
        return [e.nom, `chéneau ${c.position === "interieur" ? "intérieur" : "extérieur"} ${PROFIL[c.profil]}, W = ${fmtv(c.W, 0)} mm${c.FL != null ? `, L/W ${fmtv(c.LW, 0)}, FL ${fmtv(c.FL, 2)}` : ""}`,
          fmtv(c.section / 100, 0), fmtv(c.pente, 1), c.methode || "", res];
      }), { droite: [2, 3], largeurs: [13, 27, 10, 9, 21, 20], legende: ouv.some(e => e.cheneau) ? "W : hauteur d'eau, jusqu'au débordement pour un chéneau extérieur, réduite du franc-bord pour un chéneau intérieur (NF EN 12056-3, § 5.1.6 et tableau 5) ; FL : coefficient des chéneaux longs (annexe A)." : "" });
    }
    n.titre2("Descentes et collecteurs");
    n.tableau(["Tronçon", "De, vers", "Type", "Q (l/s)", "DN", "di (mm)", "Pente (mm/m)", "Admis", "Charge", "v (m/s)"],
      reseau.troncons.filter(t => parTroncon[t.id]).map(t => {
        const x = parTroncon[t.id];
        return [t.id, `${nomNoeud(t.vers)} vers ${nomNoeud(t.de)}`, x.type, fmt(x.q, 2), String(x.dn) + (x.choisi ? "" : " (imposé)"), fmtv(x.di, 1), x.pente != null ? fmtv(x.pente, 1) : "-",
          x.capacite != null ? `${fmtv(x.capacite, x.uniteCapacite === "m²" ? 0 : 2)} ${x.uniteCapacite}` : "-", x.taux != null ? fmtv(x.taux * 100, 0) + " %" : "-", x.vitesse != null ? fmt(x.vitesse, 2) : "-"];
      }), { droite: [3, 4, 5, 6, 7, 8, 9], largeurs: [8, 24, 10, 7, 8, 7, 8, 11, 8, 9],
        legende: "Admis : débit admis par le diamètre (tableaux 3 et 8), ou surface admise par l'entrée et sa descente (tableau 7) ; charge : débit ou surface rapporté à ce qu'admet le diamètre ; v : vitesse dans un collecteur rempli à 70 %." });
    const terr = reseau.toitures.filter(t => t.type === "terrasse" && r.toitures[t.id] && r.toitures[t.id].controles.length);
    if (terr.length) {
      n.titre2("Implantation des terrasses");
      n.tableau(["Toiture", "Contrôle (DTU 43.1 P1-1, § 8.6.1)", "Résultat"],
        terr.flatMap(t => controlesUniques(r.toitures[t.id].controles).map((c, i) => [i ? "" : t.nom, c.controle, c.ok ? "conforme" : "**non conforme**"])), { largeurs: [20, 60, 20] });
    }
    n.titre2("Sorties vers le lot VRD");
    n.tableau(["Sortie", "Q (l/s)", "Toitures (m²)", "Végétalisées (m²)", "Gravillonnées (m²)", "DN", "Pente (mm/m)", "Fil d'eau (m)", "Limite du lot"], ss.map(s => [s.nom, fmt(s.q, 2),
      fmtv(s.surfaces.toiture, 1), fmtv(s.surfaces.toiture_veg, 1), fmtv(s.surfaces.toiture_gravier, 1), s.dn ? String(s.dn) : "-", s.pente != null ? fmtv(s.pente, 1) : "-", s.filEau != null ? fmt(s.filEau, 2) : "-", s.limite || ""]),
      { droite: [1, 2, 3, 4, 5, 6, 7], largeurs: [15, 8, 10, 12, 13, 7, 9, 10, 16], legende: `Débits du bâtiment à ${fmtv(r.r, 3)} l/s/m² et C = 1. Le lot VRD reprend les surfaces par revêtement avec ses propres pluies et coefficients d'apport pour la rétention et le réseau extérieur.` });
    if (alertes.length) n.encadre(alertes.map(x => x.texte + (x.source ? ` (${x.source})` : "") + ".").join(" "), "Points d'attention", "info");

    n.titre1("Conclusion");
    n.encadre(`${ss.length > 1 ? "débits d'eaux pluviales, un par sortie : " : "débit d'eaux pluviales à la sortie : "}${ss.map(s => `${s.nom} **${fmt(s.q, 2)} l/s** pour ${fmtv(s.surface, 1)} m²${s.dn ? `, DN ${s.dn}` : ""}`).join(" ; ")}, transmis au lot VRD avec les surfaces par revêtement.` +
      (nonConforme ? " Les points non conformes signalés plus haut sont à reprendre." : " Entrées d'eau, gouttières, chéneaux, descentes et collecteurs respectent le NF DTU 60.11 P3."), "Retenu", nonConforme ? "info" : "ok");
    return n;
  }
  $("bNote").addEventListener("click", () => {
    if (!resultat || (resultat.erreurs && resultat.erreurs.length)) { message("Erreurs de saisie à corriger avant la note (onglet Résultats)."); return; }
    if (!resultat.sorties.some(s => s.entrees > 0)) { message("Rien à mettre dans la note : reliez d'abord une entrée d'eau à une sortie."); return; }
    noteEP().ouvrir();
  });

  function resumer(al, qTot) {
    const nH = al.filter(a => a.niveau === "haute").length, nM = al.filter(a => a.niveau === "moyenne").length;
    const p = [];
    p.push(qTot > 0 ? { etat: "ok", ico: "pluie", texte: `${fmt(qTot, 2)} l/s`, titre: "Débit total aux sorties" } : { etat: "attente", ico: "pluie", texte: "Débit aux sorties", titre: "Pas encore d'entrée d'eau reliée à une sortie", onglet: "reseau" });
    if (reseau.troncons.length) p.push(nH ? { etat: "ko", ico: "echec", texte: `${nH} alerte${nH > 1 ? "s" : ""}` } : nM ? { etat: "ambre", ico: "attention", texte: `${nM} point${nM > 1 ? "s" : ""} d'attention` } : { etat: "ok", ico: "succes", texte: "Aucune alerte" });
    CHARTE.resume(p);
  }

  /* Sélection depuis les tableaux de résultats */
  for (const tab of ["tabSorties", "tabEntrees", "tabTroncons"]) $(tab).addEventListener("click", e => {
    const tr = e.target.closest("tr[data-t], tr[data-n]");
    if (!tr) return;
    syn.selectionner(tr.dataset.t ? { type: "troncon", id: tr.dataset.t } : { type: "noeud", id: tr.dataset.n });
    CHARTE.montrerOnglet("reseau");
  });

  const APROPOS = {
    versions: [
      { v: "v3", date: "2026-12-14", titre: "Passage jour / nuit animé",
        texte: "Le passage du thème clair au thème sombre s'ouvre en cercle depuis le bouton et le soleil et la lune se remplacent, comme dans la Bible technique. Le choix est désormais commun à tous les outils." },
      { v: "v2", date: "2026-12-14", titre: "Boutons en icônes",
        texte: "En haut de la page, Ouvrir, Enregistrer, Synthèse et Note de calcul ne montrent plus que leur icône (le nom s'affiche au survol), le pilotage par une IA a sa propre icône, dont la couleur et la pastille disent l'état, et les boutons ne tournent plus au survol." },
      { v: "v1", date: "2026-11-29", titre: "Première version",
        texte: "Eaux pluviales du bâtiment saisies sur un synoptique par niveaux, de la sortie vers le VRD aux entrées d'eau des toitures : EEP de terrasse, gouttières, chéneaux extérieurs et intérieurs, descentes, collecteurs, trop-pleins. Débits, diamètres choisis ou contrôlés selon le NF DTU 60.11 P3 et la NF EN 12056-3, implantation des terrasses (DTU 43.1), sorties à transmettre au VRD, synthèse à copier et enregistrement du réseau." }
    ],
    outil: [["Domaine", "évacuation gravitaire des eaux pluviales des bâtiments, France métropolitaine et DOM (NF DTU 60.11 P3, § 1) ; systèmes siphoïdes exclus"],
      ["Contrôle du moteur", "node tests/test_dtu6011p3.js"]],
    methode: `<p><b>Débit.</b> Q = r × A × C (NF EN 12056-3, § 4.1), avec r = 0,05 l/s/m² en France métropolitaine et 0,075 dans les DOM (NF DTU 60.11 P3, § 5.1), C = 1, A la surface en plan. Le vent ne compte que si les pièces du marché le demandent (§ 5.1, note 2) : A = LR × (BR + HR/2) et 50 % des murs exposés (NF EN 12056-3, tableau 3 et § 4.3.4).</p>
      <p><b>Gouttières et chéneaux.</b> Avec pente (plus de 3 mm/m) : tableau 2 pour les gouttières courantes, sinon formule de Bazin du § 5.2.1, +10 % en section rectangulaire, +20 % en triangulaire. Sans pente : QL = 0,9 QN, coefficient FL des chéneaux longs (annexe A) et 0,85 en cas de changement de direction (NF EN 12056-3, § 5.1.8). Chéneaux intérieurs : § 5.3, franc-bord du tableau 5 de la NF EN 12056-3 et coefficient de sécurité du tableau A.2.</p>
      <p><b>Entrées et descentes.</b> Terrasses étanchées : surface par EEP et DEP du tableau 7 (tableau 6 pour les toitures inaccessibles sur maçonnerie). Couvertures : débit de la descente (tableau 3, taux de remplissage 0,20) et surface de la naissance (tableaux 4 et 5). Regroupement de descentes : débits additionnés, tableau 3.</p>
      <p><b>Collecteurs.</b> Prandtl-Colebrook, rugosité 1 mm, remplissage 70 % (tableau 8) ; diamètre jamais inférieur à la descente ni réduit vers l'aval (§ 5.7 et § 4.2).</p>
      <p><b>Contrôles.</b> Trop-pleins (§ 5.6 ; NF EN 12056-3, § 7.4), implantation des terrasses (DTU 43.1 P1-1, § 8.6.1), pente des gouttières (DTU 40.5, § 5.1). Entre deux lignes d'un tableau, l'outil lit la valeur la moins favorable.</p>`,
    sources: [
      ["Débits et pluie", "NF DTU 60.11 P3 (août 2013), § 5.1 ; NF EN 12056-3 (novembre 2000), § 4"],
      ["Gouttières et chéneaux", "NF DTU 60.11 P3, § 5.2, 5.3, tableaux 1, 2, A.1 et A.2 ; NF EN 12056-3, § 5.1 et 5.2, tableau 5"],
      ["Descentes et naissances", "NF DTU 60.11 P3, § 5.4 et 5.5, tableaux 3 à 7 ; NF EN 12056-3, tableau 8 (Wyly-Eaton)"],
      ["Collecteurs", "NF DTU 60.11 P3, § 5.7, tableau 8 (= NF EN 12056-3, annexe C)"],
      ["Implantation des terrasses", "DTU 43.1 P1-1 (novembre 2004), § 8.6.1"],
      ["Pente des gouttières", "DTU 40.5 (novembre 1993), § 5.1 : au moins 5 mm/m"],
      ["Séparatif", "NF DTU 60.1 P1-1-2 (décembre 2012), § 4.1"]
    ]
  };
  const AIDES_PAGE = {
    zone: { titre: "Pluie de calcul", texte: "<p>Intensité pluviométrique minimale du NF DTU 60.11 P3 (§ 5.1) : 0,05 l/s/m² (3 l/m²/min) en France européenne, 0,075 l/s/m² (4,5 l/m²/min) dans les DOM. Les chéneaux intérieurs reçoivent en plus un coefficient de sécurité (§ 5.3).</p>" },
    intensite: { titre: "Intensité imposée", texte: "<p>Une intensité plus forte imposée par les pièces du marché. Sous le minimum du DTU, elle est refusée et le minimum est retenu.</p>" },
    pente: { titre: "Pente des collecteurs", texte: "<p>Pente prise pour un collecteur dont la pente n'est pas saisie. Le tableau 8 du DTU va de 5 à 50 mm/m ; au-delà, le calcul suit la même formule et le signale.</p>" },
    vent: { titre: "Vent", texte: "<p>Les pièces du marché disent s'il faut tenir compte du vent (NF DTU 60.11 P3, § 5.1, note 2). Coché, chaque entrée d'eau demande la longueur LR et la hauteur HR du versant, et la surface des murs dont la pluie rabattue tombe sur le toit (NF EN 12056-3, tableau 3 et § 4.3.4).</p>" },
    surface: { titre: "Surface en plan", texte: "<p>Projection horizontale de la surface vidée par cette entrée d'eau (NF EN 12056-3, § 4.3.2). Une terrasse à deux EEP se partage entre elles ; une gouttière à deux naissances aussi.</p>" },
    toitureEntree: { titre: "Toiture", texte: "<p>La toiture dont fait partie la surface : elle porte le contrôle d'implantation des terrasses et le revêtement transmis au VRD. Les toitures se règlent dans l'onglet Projet et toitures.</p>" },
    ouvrage: { titre: "Ouvrage de collecte", texte: "<p><b>EEP de terrasse</b> : entrée d'eaux pluviales d'une toiture avec revêtement d'étanchéité (§ 5.5).</p><p><b>Gouttière</b> : gouttière de couverture avec pente (§ 5.2.1).</p><p><b>Chéneau</b> : extérieur sans pente (§ 5.2.2), avec pente (§ 5.2.1), ou intérieur et encaissé (§ 5.3).</p>" },
    formeEEP: { titre: "Forme de l'EEP", texte: "<p>Cylindrique : 1 cm² de section par m² de toiture ; tronconique : 0,70 cm² par m² (tableau 7 et ses notes). Le diamètre de la DEP est celui de l'EEP.</p>" },
    majore: { titre: "Diamètre majoré", texte: "<p>Colonne du tableau 7 à prendre quand un NF DTU de la série 43 minore la surface collectée par EEP. Le DTU 43.1 ne précise pas ces cas : à cocher selon le DTU d'étanchéité de l'ouvrage.</p>" },
    modele: { titre: "Gouttière", texte: "<p>Les gouttières courantes du tableau 2 ont une surface maximale desservie, pour 3 l/m²/min et au moins 5 mm/m. Pour une autre section, l'outil calcule la section nécessaire par la formule de Bazin (§ 5.2.1).</p>" },
    penteGouttiere: { titre: "Pente de la gouttière", texte: "<p>Au moins 5 mm/m (DTU 40.5, § 5.1). À 3 mm/m ou moins, elle se calcule comme un chéneau sans pente (§ 5.2.1).</p>" },
    naissance: { titre: "Naissance", texte: "<p>Jusqu'à 160 mm, la forme ne compte pas (tableau 4) ; au-delà, une naissance tronconique admet plus de surface (tableau 5).</p>" },
    position: { titre: "Position du chéneau", texte: "<p>Extérieur : l'eau qui déborde tombe à l'extérieur du bâtiment. Intérieur ou encaissé : franc-bord, coefficient de sécurité sur la pluie et trop-plein de sécurité (§ 5.3 ; NF EN 12056-3, § 7.4).</p>" },
    hauteurCh: { titre: "Hauteur totale", texte: "<p>Jusqu'au niveau de débordement. À l'intérieur, le franc-bord minimal du tableau 5 de la NF EN 12056-3 en est retiré pour obtenir la hauteur d'eau W.</p>" },
    longueurCh: { titre: "Longueur d'évacuation", texte: "<p>Du début du chéneau à l'exutoire, ou la moitié de la distance entre deux exutoires (NF EN 12056-3, § 3.1.3). Au-delà de 50 fois la hauteur d'eau, le chéneau est long et son débit est multiplié par FL (annexe A).</p>" },
    penteCheneau: { titre: "Pente du chéneau", texte: "<p>3 mm/m ou moins : chéneau sans pente. Au-delà de 4 mm/m, le coefficient de sécurité d'un chéneau intérieur vaut 1 (§ 5.3) ; entre 3 et 4 mm/m, le texte ne dit rien et l'outil applique le tableau A.2.</p>" },
    equerre: { titre: "Changement de direction", texte: "<p>Un chéneau extérieur sans pente qui change de direction de plus de 10° voit son débit multiplié par 0,85 (NF EN 12056-3, § 5.1.8).</p>" },
    penteIrreguliere: { titre: "Pente irrégulière", texte: "<p>Le coefficient FL d'un chéneau avec pente ne vaut que si toute sa longueur descend régulièrement vers l'exutoire ; sinon, ou avec plusieurs exutoires, il se calcule sans pente (NF EN 12056-3, § 5.1.7 et 5.2.6).</p>" },
    tropPlein: { titre: "Trop-plein", texte: "<p>Nécessaire pour un chéneau contre mur ou entre deux versants, avec une section au moins égale à celle de la descente (§ 5.6), et pour les chéneaux intérieurs (NF EN 12056-3, § 7.4).</p>" },
    typeTroncon: { titre: "Type du tronçon", texte: "<p>Déduit du tracé : un trait vertical est une descente, un trait horizontal un collecteur. Le tronçon qui part d'une entrée d'eau est toujours sa descente.</p>" },
    dn: { titre: "Diamètre", texte: "<p>Automatique : le plus petit diamètre du tableau qui convient, jamais plus petit qu'un tronçon en amont. Imposé : l'outil le contrôle.</p>" },
    di: { titre: "Diamètre intérieur réel", texte: "<p>Diamètre intérieur du tube posé. Vide : égal au DN pour une descente ; pour un collecteur, déduit du tableau 8 du DTU, qui ne le donne pas.</p>" },
    filEau: { titre: "Fil d'eau", texte: "<p>Cote du fil d'eau à la sortie, transmise au VRD avec le débit. Facultatif.</p>" },
    limite: { titre: "Limite du lot", texte: "<p>Où s'arrête le lot CVC selon le marché : regard en pied de façade, tampon, distance après la façade.</p>" },
    typeToiture: { titre: "Type de toiture", texte: "<p>Terrasse étanchée : entrées d'eaux pluviales et contrôles d'implantation du DTU 43.1. Couverture en pente : gouttières, chéneaux et descentes (DTU série 40).</p>" },
    revetement: { titre: "Revêtement pour le VRD", texte: "<p>Seulement pour les surfaces transmises à la Gestion des eaux pluviales, qui leur applique ses coefficients d'apport. Le dimensionnement du bâtiment garde C = 1.</p>" },
    accessibilite: { titre: "Accessibilité", texte: "<p>Sur dalles sur plots, 200 m² au plus par entrée et 20 m au plus jusqu'à une évacuation, au lieu de 700 m² et 30 m (DTU 43.1 P1-1, § 8.6.1).</p>" },
    distanceMax: { titre: "Point le plus éloigné", texte: "<p>Distance du point de la terrasse le plus éloigné d'un dispositif de collecte (entrée d'eau, chéneau, caniveau) : 30 m au plus, 20 m sur dalles sur plots (DTU 43.1 P1-1, § 8.6.1).</p>" },
    ecart: { titre: "Écart entre descentes", texte: "<p>Dans un chéneau ou un caniveau de terrasse, 30 m au plus entre deux descentes (DTU 43.1 P1-1, § 8.6.1).</p>" },
    tropPleinToiture: { titre: "Trop-plein de terrasse", texte: "<p>Chaque terrasse, ou partie de terrasse séparée par un relief, a au moins deux descentes, ou une descente et un trop-plein (DTU 43.1 P1-1, § 8.6.1).</p>" },
    maconnerie: { titre: "Porteur en maçonnerie", texte: "<p>Toiture inaccessible sur élément porteur en maçonnerie conforme au NF DTU 20.12 : pour une DEP qui collecte 287 m² au plus, le tableau 6 donne des sections plus faibles que le tableau 7 (§ 5.5).</p>" }
  };

  /* ---------------- démarrage */
  CHARTE.poserIcones();
  CHARTE.initTheme();
  CHARTE.initAide(AIDES_PAGE);
  CHARTE.initModales({ apropos: APROPOS, synthese });
  if (!reseau.toitures || !reseau.toitures.length) reseau.toitures = vierge().toitures;
  parametres();
  syn.normaliser();
  if (!syn.sel) { const s = sorties()[0]; if (s) syn.sel = { type: "noeud", id: s.id }; }
  recalculer(false);
  panneau();
  let cadre = false;
  CHARTE.initOnglets("calculette_ep_onglet", id => { if (id === "reseau" && !cadre) { cadre = true; requestAnimationFrame(() => syn.cadrer()); } });

  /* ---------------- pilotage par une IA : window.B27 et outils WebMCP (src/api_ia.js, convention
     b27-outil 1 de la Calculette Eau froide). Un agent lit, charge ou calcule un réseau et
     produit la note. */
  function affaireIA(champs) {
    reseau.affaire = NB.affaireParDefaut(reseau.affaire);
    for (const [k] of NB.CHAMPS_AFFAIRE) if (champs[k] != null) reseau.affaire[k] = String(champs[k]);
    if (champs.projet != null) reseau.projet = reseau.affaire.projet;
    memoriser(); initAffaire();
  }
  IA.brancherPage({
    cle: CLE, versionTrace: Synoptique.VERSION_TRACE,
    reseau: () => reseau, resultat: () => resultat,
    installer: (r, disposer) => { reseau = r; const k = disposer ? syn.disposer() : 0; remplacer(r); return k; },
    pret: () => !!(resultat && !(resultat.erreurs && resultat.erreurs.length) && resultat.sorties.some(s => s.entrees > 0)),
    affaire: affaireIA,
    note: () => noteEP()
  });
})();
