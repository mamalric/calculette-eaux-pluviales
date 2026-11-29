/* Calculette Eaux pluviales : pilotage par une IA, convention "b27-outil 1" de la Calculette
   Eau froide (docs/pilotage-ia.md de ce projet-là). Module sans dépendance ni accès au DOM,
   chargé par la page (script classique, global B27_IA) et par Node (require).
   Il décrit le réseau tel que la page l'enregistre, le complète, le passe au moteur
   (src/dtu6011p3.js, seule source des résultats), rend un résumé fait pour un agent, déclare les
   outils (window.B27, WebMCP, serveur MCP src/mcp_serveur.js).
   Le passage du réseau de la page au format du moteur (versMoteur) est aussi celui de la page :
   un agent et l'utilisateur obtiennent le même calcul. */
(function (racine) {
  "use strict";
  const enNode = typeof module !== "undefined" && module.exports;
  const D = (racine && racine.DTU6011P3) || (enNode ? require("./dtu6011p3.js") : null);

  const CONVENTION = "b27-outil 1";
  const OUTIL = {
    id: "calculette-eaux-pluviales",
    nom: "Calculette Eaux pluviales",
    version: "1",
    url: "https://mamalric.github.io/calculette-eaux-pluviales/",
    description: "Évacuation des eaux pluviales du bâtiment, lot CVC, selon le NF DTU 60.11 P3 (août 2013) et la NF EN 12056-3 (novembre 2000) : débits, entrées d'eaux pluviales de terrasse, gouttières, chéneaux, descentes, collecteurs et trop-pleins, des toitures jusqu'aux sorties vers le lot VRD, avec l'implantation des terrasses du DTU 43.1. Chaque sortie transmet son débit et ses surfaces par revêtement à la Gestion des eaux pluviales (lot VRD).",
    avertissement: "Outil d'aide au dimensionnement à usage professionnel : il ne remplace pas le jugement de l'ingénieur, qui vérifie les hypothèses et signe la note. Les systèmes siphoïdes sont hors du NF DTU 60.11 P3 (§ 1) et hors de l'outil."
  };
  const P = "eaux_pluviales_";

  const arr = (x, d = 3) => x == null || !isFinite(x) ? null : Math.round(x * Math.pow(10, d)) / Math.pow(10, d);
  const copie = x => JSON.parse(JSON.stringify(x == null ? {} : x));
  const num = x => x != null && x !== "" && isFinite(Number(x));

  const OUVRAGES = ["eep", "gouttiere", "cheneau"];
  const REVETEMENTS = { toiture: "toiture", toiture_veg: "toiture végétalisée", toiture_gravier: "toiture gravillonnée" };
  const ACCES = ["inaccessible", "accessible", "dalles_plots"];
  const DEF = { zone: "metropole", r: null, vent: false, penteDefaut: 10 };
  const TOITURE_DEF = { id: "T1", nom: "Toiture 1", type: "terrasse", accessibilite: "inaccessible", maconnerie: false, revetement: "toiture", tropPlein: false };

  /* ------------------------------------------------------------------ format du réseau
     Celui que la page enregistre (bouton Enregistrer) : niveaux, toitures, nœuds (sortie vers le
     VRD = "source", regard ou nœud = "noeud", entrée d'eau = "groupe") et tronçons de la sortie
     vers les toitures ("de" côté sortie, "vers" côté toiture). */
  function schema() {
    const G = D ? D.GOUTTIERES.map(g => g.id) : [];
    return {
      type: "object",
      description: "Réseau d'eaux pluviales en arbre, de chaque sortie vers le VRD (type source) jusqu'aux entrées d'eau des toitures (type groupe), par des regards ou nœuds (type noeud). Un tronçon va de son nœud \"de\" (côté sortie, aval) à son nœud \"vers\" (côté toiture, amont). Le tronçon qui part d'une entrée d'eau est sa descente ; les autres sont des descentes s'ils changent de niveau, des collecteurs s'ils restent sur un niveau (dans la page : trait vertical ou horizontal). Les coordonnées x et y sont facultatives : la page dispose le synoptique elle-même.",
      required: ["noeuds", "troncons"],
      properties: {
        projet: { type: "string", description: "Nom de l'affaire." },
        parametres: {
          type: "object", description: "Paramètres du projet ; chaque valeur absente prend sa valeur par défaut.",
          properties: {
            zone: { type: "string", enum: ["metropole", "dom"], default: "metropole", description: "Intensité pluviométrique minimale du NF DTU 60.11 P3, § 5.1 : 0,05 l/s/m² en France métropolitaine, 0,075 dans les DOM." },
            r: { type: ["number", "null"], default: null, description: "Intensité imposée par les pièces du marché, en l/s/m² ; refusée sous le minimum du DTU." },
            vent: { type: "boolean", default: false, description: "Vent pris en compte, seulement si les pièces du marché le demandent (§ 5.1, note 2) : chaque entrée donne alors vent { LR, HR, mur } (NF EN 12056-3, tableau 3 et § 4.3.4)." },
            penteDefaut: { type: "number", default: 10, description: "Pente des collecteurs dont la pente n'est pas donnée, en mm/m (tableau 8 : 5 à 50 mm/m)." },
            etages: { type: "array", description: "Niveaux du bas vers le haut ; l'indice sert de champ etage aux nœuds. La sortie est en général au niveau 0, les entrées d'eau au niveau de leur toiture.",
              items: { type: "object", required: ["nom", "altitude"], properties: { nom: { type: "string" }, altitude: { type: "number", description: "Altitude du plancher en m (affichage seulement)." } } } }
          }
        },
        toitures: {
          type: "array", description: "Toitures : chaque entrée d'eau en vide une. Elles portent le contrôle d'implantation des terrasses (DTU 43.1 P1-1, § 8.6.1) et le revêtement transmis au VRD. Une toiture terrasse par défaut.",
          items: { type: "object", required: ["id"], properties: {
            id: { type: "string" }, nom: { type: "string" },
            type: { type: "string", enum: ["terrasse", "couverture"], default: "terrasse", description: "terrasse : toiture étanchée (DTU série 43), entrées d'eaux pluviales ; couverture : toiture en pente (DTU série 40), gouttières et chéneaux." },
            revetement: { type: "string", enum: Object.keys(REVETEMENTS), default: "toiture", description: "Revêtement transmis au VRD, qui lui applique son coefficient d'apport ; le calcul du bâtiment garde C = 1." },
            accessibilite: { type: "string", enum: ACCES, default: "inaccessible", description: "Terrasse : dalles_plots ramène les limites à 200 m² par entrée et 20 m (DTU 43.1 P1-1, § 8.6.1)." },
            maconnerie: { type: "boolean", default: false, description: "Terrasse inaccessible sur porteur en maçonnerie (NF DTU 20.12) : tableau 6 pour les DEP jusqu'à 287 m²." },
            distanceMax: { type: "number", description: "Terrasse : distance du point le plus éloigné à une évacuation, en m (30 m au plus, 20 m sur dalles sur plots)." },
            ecartDescentes: { type: "number", description: "Terrasse : écart entre deux descentes d'un chéneau ou caniveau, en m (30 m au plus)." },
            tropPlein: { type: "boolean", default: false, description: "Terrasse : trop-plein (2 descentes, ou 1 descente et un trop-plein)." }
          } }
        },
        noeuds: {
          type: "array",
          items: { type: "object", required: ["id", "type"], properties: {
            id: { type: "string" }, nom: { type: "string" },
            type: { type: "string", enum: ["source", "noeud", "groupe"], description: "source : sortie vers le VRD, à la limite du lot fixée par le marché ; noeud : regard ou jonction ; groupe : entrée d'eau (EEP, naissance de gouttière ou de chéneau)." },
            etage: { type: "integer", minimum: 0, default: 0, description: "Indice du niveau dans parametres.etages." },
            filEau: { type: "number", description: "Sortie : cote du fil d'eau en m, transmise au VRD." },
            limite: { type: "string", description: "Sortie : limite du lot (regard en pied de façade...)." },
            toiture: { type: "string", description: "Entrée : id de la toiture vidée (la première par défaut)." },
            surface: { type: "number", exclusiveMinimum: 0, description: "Entrée : surface en plan collectée, en m² (NF EN 12056-3, § 4.3.2)." },
            ouvrage: { type: "string", enum: OUVRAGES, default: "eep", description: "Entrée : eep (entrée d'eaux pluviales de terrasse, § 5.5), gouttiere (§ 5.2.1), cheneau (§ 5.2.2 et 5.3)." },
            formeEEP: { type: "string", enum: ["cylindrique", "tronconique"], default: "cylindrique", description: "EEP : tableau 7, 1 cm² par m² en cylindrique, 0,70 en tronconique." },
            majore: { type: "boolean", default: false, description: "EEP : colonne \"diamètre majoré\" du tableau 7, quand un DTU de la série 43 minore la surface par EEP." },
            modele: { type: "string", enum: G, description: "Gouttière : modèle courant du tableau 2 (voir eaux_pluviales_catalogue). Sinon formeGouttiere et section." },
            formeGouttiere: { type: "string", enum: ["demi_ronde", "rectangulaire", "triangulaire"], description: "Gouttière hors tableau 2 : forme (Bazin, +10 % en rectangulaire, +20 % en triangulaire)." },
            section: { type: "number", description: "Gouttière hors tableau 2 : section en cm²." },
            pente: { type: "number", description: "Gouttière ou chéneau : pente en mm/m (gouttière : plus de 3 mm/m, au moins 5 selon le DTU 40.5 ; chéneau : 3 ou moins = sans pente). 0 par défaut pour un chéneau." },
            naissance: { type: "string", enum: ["cylindrique", "tronconique"], default: "cylindrique", description: "Gouttière ou chéneau : forme de la naissance (tableaux 4 et 5)." },
            position: { type: "string", enum: ["exterieur", "interieur"], default: "exterieur", description: "Chéneau : interieur pour un chéneau intérieur ou encaissé (§ 5.3 : franc-bord, coefficient de sécurité, trop-plein)." },
            profil: { type: "string", enum: ["rectangulaire", "trapezoidal", "semi_circulaire"], default: "rectangulaire", description: "Chéneau : profil." },
            largeur: { type: "number", description: "Chéneau rectangulaire : largeur en mm." },
            hauteurCh: { type: "number", description: "Chéneau rectangulaire ou trapézoïdal : hauteur totale jusqu'au débordement, en mm." },
            fond: { type: "number", description: "Chéneau trapézoïdal : largeur du fond en mm." },
            largeurHaut: { type: "number", description: "Chéneau trapézoïdal : largeur en haut en mm." },
            diametre: { type: "number", description: "Chéneau semi-circulaire : diamètre en mm." },
            longueurCh: { type: "number", description: "Chéneau : longueur d'évacuation en m (NF EN 12056-3, § 3.1.3)." },
            equerre: { type: "boolean", description: "Chéneau extérieur sans pente : changement de direction de plus de 10° (× 0,85, NF EN 12056-3, § 5.1.8)." },
            contreMur: { type: "boolean", description: "Chéneau contre mur : trop-plein exigé (§ 5.6)." },
            entreVersants: { type: "boolean", description: "Chéneau entre deux versants : trop-plein exigé (§ 5.6)." },
            penteIrreguliere: { type: "boolean", description: "Chéneau à pente irrégulière ou à plusieurs exutoires : FL sans pente." },
            tropPlein: { type: "boolean", description: "Entrée : trop-plein prévu." },
            tropPleinSection: { type: "number", description: "Entrée : section du trop-plein en cm² (au moins celle de la descente, § 5.6)." },
            vent: { type: "object", description: "Entrée, si parametres.vent : LR longueur et HR hauteur du versant en m, mur surface des murs exposés en m².", properties: { LR: { type: "number" }, HR: { type: "number" }, mur: { type: "number" } } },
            x: { type: "number" }, y: { type: "number" }
          } }
        },
        troncons: {
          type: "array",
          items: { type: "object", required: ["de", "vers"], properties: {
            id: { type: "string", description: "Identifiant ; T1, T2... par défaut." },
            de: { type: "string", description: "Nœud côté sortie (aval)." },
            vers: { type: "string", description: "Nœud côté toiture (amont)." },
            longueur: { type: "number", minimum: 0, description: "Longueur en m (affichage et note)." },
            pente: { type: "number", description: "Collecteur : pente en mm/m (sinon parametres.penteDefaut)." },
            dn: { type: "number", description: "Diamètre imposé (DN) ; absent, le plus petit qui convient, jamais plus petit qu'un tronçon en amont." },
            di: { type: "number", description: "Diamètre intérieur réel en mm ; absent : le DN pour une descente, la valeur déduite du tableau 8 pour un collecteur." },
            section: { type: "string", enum: ["ronde", "rectangulaire"], default: "ronde", description: "Descente : section ; rectangulaire avec a et b en mm (diamètre équivalent)." },
            a: { type: "number" }, b: { type: "number" }
          } }
        }
      }
    };
  }

  /* Niveaux par défaut quand l'agent n'en donne pas : RDC, R+1..., le dernier nommé Toiture. */
  function niveauxDefaut(n) {
    const e = [];
    for (let i = 0; i < n; i++) e.push({ nom: i === 0 ? "RDC" : i === n - 1 ? "Toiture" : "R+" + i, altitude: 3 * i });
    return e;
  }

  function completer(entree) {
    const r = copie(entree), erreurs = [], ajouts = [];
    delete r.format;
    const p0 = (entree && entree.parametres) || {};
    const p = r.parametres = Object.assign({}, DEF, r.parametres || {});
    for (const k of Object.keys(DEF)) if (p0[k] == null && k !== "r") ajouts.push(`parametres.${k} = ${JSON.stringify(DEF[k])} (valeur par défaut)`);
    if (!["metropole", "dom"].includes(p.zone)) erreurs.push(`parametres.zone "${p.zone}" inconnue : metropole ou dom.`);
    if (!Array.isArray(r.noeuds)) { erreurs.push("noeuds doit être une liste."); r.noeuds = []; }
    if (!Array.isArray(r.troncons)) { erreurs.push("troncons doit être une liste."); r.troncons = []; }
    const nEt = Math.max(1, ...r.noeuds.map(n => Number.isInteger(Number(n.etage)) ? Number(n.etage) + 1 : 1));
    if (!Array.isArray(p.etages) || !p.etages.length) { p.etages = niveauxDefaut(nEt); ajouts.push(`parametres.etages : ${p.etages.map(e => e.nom).join(", ")} (niveaux par défaut, 3 m d'écart)`); }

    if (!Array.isArray(r.toitures) || !r.toitures.length) { r.toitures = [copie(TOITURE_DEF)]; ajouts.push("toitures : une toiture terrasse inaccessible T1 (par défaut)"); }
    const tids = new Set();
    r.toitures.forEach((t, i) => {
      if (t.id == null || t.id === "") t.id = "T" + (i + 1);
      t.id = String(t.id);
      if (tids.has(t.id)) erreurs.push(`Deux toitures portent l'id ${t.id}.`); tids.add(t.id);
      if (!t.nom) t.nom = t.id;
      if (t.type == null) { t.type = "terrasse"; ajouts.push(`toiture ${t.id} : type terrasse (par défaut)`); }
      if (!["terrasse", "couverture"].includes(t.type)) erreurs.push(`Toiture ${t.id} : type "${t.type}" inconnu (terrasse ou couverture).`);
      if (t.revetement == null) t.revetement = "toiture";
      if (!REVETEMENTS[t.revetement]) erreurs.push(`Toiture ${t.id} : revêtement "${t.revetement}" inconnu (${Object.keys(REVETEMENTS).join(", ")}).`);
      if (t.type === "terrasse") {
        if (t.accessibilite == null) t.accessibilite = "inaccessible";
        if (!ACCES.includes(t.accessibilite)) erreurs.push(`Toiture ${t.id} : accessibilité "${t.accessibilite}" inconnue (${ACCES.join(", ")}).`);
      }
    });

    const ids = new Set();
    r.noeuds.forEach((n, i) => {
      if (n.id == null || n.id === "") { n.id = "N" + (i + 1); ajouts.push(`nœud ${i + 1} sans id : ${n.id}`); }
      n.id = String(n.id);
      if (ids.has(n.id)) erreurs.push(`Deux nœuds portent l'id ${n.id}.`); ids.add(n.id);
      if (!["source", "noeud", "groupe"].includes(n.type)) erreurs.push(`Nœud ${n.id} : type "${n.type}" inconnu (source, noeud ou groupe).`);
      n.etage = Number.isInteger(Number(n.etage)) ? Number(n.etage) : 0;
      if (n.etage < 0 || n.etage >= p.etages.length) erreurs.push(`Nœud ${n.id} : etage ${n.etage} hors des ${p.etages.length} niveaux de parametres.etages.`);
      n.hauteur = Number(n.hauteur) || 0;
      if (n.nom == null) n.nom = n.type === "source" ? "Sortie" : n.type === "groupe" ? n.id : "";
      if (n.type !== "groupe") return;
      if (n.toiture == null) { n.toiture = r.toitures[0].id; ajouts.push(`entrée ${n.id} : toiture ${n.toiture} (la première)`); }
      else if (!tids.has(String(n.toiture))) erreurs.push(`Entrée ${n.id} : toiture "${n.toiture}" introuvable (${[...tids].join(", ")}).`);
      if (!(Number(n.surface) > 0)) erreurs.push(`Entrée ${n.id} : surface en plan (m²) manquante.`);
      if (n.ouvrage == null) { n.ouvrage = "eep"; ajouts.push(`entrée ${n.id} : ouvrage eep, entrée d'eaux pluviales de terrasse (par défaut)`); }
      if (!OUVRAGES.includes(n.ouvrage)) erreurs.push(`Entrée ${n.id} : ouvrage "${n.ouvrage}" inconnu (${OUVRAGES.join(", ")}).`);
      if (n.ouvrage === "eep" && n.formeEEP == null) { n.formeEEP = "cylindrique"; ajouts.push(`entrée ${n.id} : EEP cylindrique (par défaut)`); }
      if (n.ouvrage === "gouttiere") {
        if (n.modele != null && D && !D.GOUTTIERES.some(g => g.id === n.modele)) erreurs.push(`Entrée ${n.id} : gouttière "${n.modele}" inconnue (${D.GOUTTIERES.map(g => g.id).join(", ")}).`);
        if (n.modele == null && !(Number(n.section) > 0)) erreurs.push(`Entrée ${n.id} : gouttière sans modele ni section (cm²).`);
        if (n.modele == null && n.formeGouttiere == null) { n.formeGouttiere = "demi_ronde"; ajouts.push(`entrée ${n.id} : gouttière demi-ronde (par défaut)`); }
        if (!num(n.pente)) erreurs.push(`Entrée ${n.id} : pente de la gouttière (mm/m) manquante.`);
      }
      if (n.ouvrage === "cheneau") {
        if (n.position == null) { n.position = "exterieur"; ajouts.push(`entrée ${n.id} : chéneau extérieur (par défaut)`); }
        if (n.profil == null) { n.profil = "rectangulaire"; ajouts.push(`entrée ${n.id} : chéneau rectangulaire (par défaut)`); }
        if (!num(n.pente)) { n.pente = 0; ajouts.push(`entrée ${n.id} : chéneau sans pente (par défaut)`); }
      }
      if ((n.ouvrage === "gouttiere" || n.ouvrage === "cheneau") && n.naissance == null) n.naissance = "cylindrique";
    });
    if (!r.noeuds.some(n => n.type === "source")) erreurs.push("Aucune sortie (nœud de type source) : poser la sortie vers le VRD à la limite du lot.");

    const tr = new Set(), parent = {};
    r.troncons.forEach((t, i) => {
      if (t.id == null || t.id === "") { let k = i + 1; while (r.troncons.some(u => u.id === "T" + k) || tr.has("T" + k)) k++; t.id = "T" + k; }
      t.id = String(t.id);
      if (tr.has(t.id)) erreurs.push(`Deux tronçons portent l'id ${t.id}.`); tr.add(t.id);
      t.de = String(t.de); t.vers = String(t.vers);
      if (!ids.has(t.de) || !ids.has(t.vers)) erreurs.push(`Tronçon ${t.id} : nœud ${!ids.has(t.de) ? t.de : t.vers} introuvable.`);
      if (parent[t.vers]) erreurs.push(`Nœud ${t.vers} : deux tronçons y arrivent (${parent[t.vers]} et ${t.id}) ; le réseau est un arbre, de la sortie vers les toitures.`);
      parent[t.vers] = t.id;
      if (t.longueur != null && !(Number(t.longueur) >= 0)) erreurs.push(`Tronçon ${t.id} : longueur invalide (m).`);
    });
    for (const n of r.noeuds) if (n.type === "source" && parent[n.id]) erreurs.push(`Sortie ${n.id} : elle est au bout du réseau, aucun tronçon n'y arrive par "vers".`);
    const types = r.troncons.map(t => [t.id, typeTroncon(r, t)]);
    const liste = k => types.filter(x => x[1] === k).map(x => x[0]).join(", ") || "aucun";
    if (types.length) ajouts.push(`type des tronçons déduit du tracé : descentes ${liste("descente")} ; collecteurs ${liste("collecteur")}`);
    return { reseau: r, erreurs, ajouts };
  }

  /* Type d'un tronçon : sous une entrée d'eau, toujours sa descente ; sinon, dans la page, un
     trait vertical est une descente et un trait horizontal un collecteur ; sans coordonnées, un
     tronçon qui change de niveau est une descente. */
  function typeTroncon(r, t) {
    const a = r.noeuds.find(n => n.id === t.de), b = r.noeuds.find(n => n.id === t.vers);
    if (b && b.type === "groupe") return "descente";
    if (!a || !b) return "collecteur";
    if (num(a.x) && num(b.x) && num(a.y) && num(b.y)) return Number(a.x) === Number(b.x) ? "descente" : "collecteur";
    return (a.etage || 0) !== (b.etage || 0) ? "descente" : "collecteur";
  }

  /* ------------------------------------------------------------------ passage au moteur
     Commun à la page et aux agents. Les entrées sans surface et les nœuds qui ne mènent à aucune
     entrée renseignée sont laissés de côté (la page les signale "à saisir"). */
  function entreeMoteur(n) {
    const e = { id: n.id, type: "entree", nom: n.nom || n.id, toiture: n.toiture || undefined, surface: Number(n.surface), ouvrage: n.ouvrage || "eep" };
    if (e.ouvrage === "eep") { e.forme = n.formeEEP || "cylindrique"; e.majore = !!n.majore; }
    else if (e.ouvrage === "gouttiere") {
      if (n.modele) e.modele = n.modele; else { e.forme = n.formeGouttiere || "demi_ronde"; e.section = Number(n.section); }
      e.pente = n.pente; e.naissance = n.naissance;
    } else Object.assign(e, { position: n.position || "exterieur", profil: n.profil || "rectangulaire", diametre: Number(n.diametre), largeur: Number(n.largeur),
      hauteur: Number(n.hauteurCh), fond: Number(n.fond), largeurHaut: Number(n.largeurHaut), longueur: Number(n.longueurCh), pente: n.pente,
      penteReguliere: n.penteIrreguliere ? false : undefined, equerre: !!n.equerre, contreMur: !!n.contreMur, entreVersants: !!n.entreVersants, naissance: n.naissance });
    if (n.tropPlein) e.tropPlein = { section: Number(n.tropPleinSection) || 0 };
    if (n.vent) e.vent = n.vent;
    return e;
  }
  function versMoteur(r) {
    const p = r.parametres || {}, parId = Object.fromEntries(r.noeuds.map(n => [n.id, n]));
    const enfants = {};
    for (const t of r.troncons) (enfants[t.de] = enfants[t.de] || []).push(t);
    const memo = {};
    const utile = id => {
      if (id in memo) return memo[id];
      memo[id] = false;
      const n = parId[id];
      let u = !!(n && n.type === "groupe" && Number(n.surface) > 0);
      for (const t of enfants[id] || []) if (utile(t.vers)) u = true;
      return (memo[id] = u);
    };
    const nomRegard = n => n.nom || "regard " + n.id;
    const noeuds = [], troncons = [];
    let penteDefaut = 0;
    for (const n of r.noeuds) {
      if (n.type === "source") noeuds.push({ id: n.id, type: "sortie", nom: n.nom || "Sortie", filEau: num(n.filEau) ? Number(n.filEau) : null, limite: n.limite || "" });
      else if (!utile(n.id)) continue;
      else if (n.type === "groupe") noeuds.push(entreeMoteur(n));
      else noeuds.push({ id: n.id, type: "regard", nom: nomRegard(n) });
    }
    for (const t of r.troncons) {
      if (!utile(t.vers) || !parId[t.de]) continue;
      const type = typeTroncon(r, t);
      const o = { id: t.id, amont: t.vers, aval: t.de, type, longueur: t.longueur };
      if (t.dn) o.dn = Number(t.dn);
      if (t.di) o.di = Number(t.di);
      if (type === "collecteur") { const ok = num(t.pente); o.pente = ok ? Number(t.pente) : (p.penteDefaut || DEF.penteDefaut); if (!ok) penteDefaut++; }
      if (type === "descente" && t.section === "rectangulaire" && t.a > 0 && t.b > 0) Object.assign(o, { section: "rectangulaire", a: Number(t.a), b: Number(t.b) });
      troncons.push(o);
    }
    return {
      moteur: { parametres: { zone: p.zone || "metropole", r: p.r > 0 ? Number(p.r) : undefined, vent: !!p.vent }, toitures: r.toitures || [], noeuds, troncons },
      aCompleter: r.noeuds.filter(n => n.type === "groupe" && !(Number(n.surface) > 0)).map(n => n.id),
      penteDefaut
    };
  }

  /* ------------------------------------------------------------------ résumé pour un agent */
  function resume(r, res, complement) {
    const parId = Object.fromEntries(r.noeuds.map(n => [n.id, n]));
    const nomDe = id => (parId[id] && (parId[id].nom || (parId[id].type === "noeud" ? "regard " + id : id))) || id;
    const erreurs = [...(complement.erreurs || []), ...(res.erreurs || [])];
    const alertes = (res.alertes || []).map(a => ({ niveau: a.niveau, texte: a.texte, source: a.source || null, ...(a.objet ? { cible: a.objet } : {}) }));
    const nc = alertes.filter(a => a.niveau === "non_conforme");
    const sorties = erreurs.length ? [] : (res.sorties || []).filter(s => s.entrees > 0);
    const conforme = !erreurs.length && !nc.length && sorties.length > 0;
    const qTot = sorties.reduce((t, s) => t + s.q, 0);
    const ctl = cs => (cs || []).map(c => `${c.controle} : ${c.ok ? "respecté" : "non respecté"}`);
    const uniques = cs => { const m = new Map(); for (const c of cs || []) m.set(c.controle, { controle: c.controle, ok: (m.has(c.controle) ? m.get(c.controle).ok : true) && c.ok }); return [...m.values()]; };
    const tronconPage = {};
    for (const t of r.troncons) tronconPage[t.vers] = t;
    return {
      outil: P.slice(0, -1),
      textes_reference: D ? Object.values(D.SOURCES) : [],
      conforme,
      verdict: erreurs.length ? `Réseau incomplet ou invalide : ${erreurs.length} erreur${erreurs.length > 1 ? "s" : ""} à corriger.`
        : !sorties.length ? "Aucune entrée d'eau reliée à une sortie : pas de débit."
        : nc.length ? `Non conforme : ${nc.length} point${nc.length > 1 ? "s" : ""} non conforme${nc.length > 1 ? "s" : ""} (entrées, descentes, collecteurs ou implantation).`
        : `Conforme au NF DTU 60.11 P3 et au DTU 43.1 P1-1, § 8.6.1${alertes.length ? `, avec ${alertes.length} point${alertes.length > 1 ? "s" : ""} d'attention` : ""}.`,
      intensite_ls_m2: arr(res.r, 4),
      debit_total_ls: arr(qTot),
      sorties_vrd: sorties.map(s => ({ id: s.id, nom: s.nom, q_ls: arr(s.q), surface_m2: arr(s.surface, 2),
        surfaces_par_revetement_m2: Object.fromEntries(Object.entries(s.surfaces).map(([k, v]) => [k, arr(v, 2)])), entrees: s.entrees,
        dn: s.dn || null, pente_mm_m: arr(s.pente, 2), fil_eau_m: arr(s.filEau, 2), limite: s.limite || "" })),
      entrees: erreurs.length ? [] : Object.values(res.entrees || {}).map(e => ({ id: e.id, nom: e.nom, toiture: e.toiture, ouvrage: e.ouvrage,
        surface_plan_m2: arr(e.surfacePlan, 2), surface_calcul_m2: arr(e.surface, 2), q_ls: arr(e.q),
        ...(e.ouvrage === "eep" ? { forme: e.forme, diametre_majore: !!e.majore, ...(e.tableau6 ? { tableau6: true } : {}) } : {}),
        ...(e.gouttiere ? { gouttiere: { modele: e.gouttiere.modele, forme: e.gouttiere.forme, section_cm2: arr(e.gouttiere.section, 1), section_requise_cm2: arr(e.gouttiere.sectionRequise, 1), pente_mm_m: arr(e.pente, 2) } } : {}),
        ...(e.cheneau ? { cheneau: { position: e.cheneau.position, profil: e.cheneau.profil, section_cm2: arr(e.cheneau.section / 100, 1), w_mm: arr(e.cheneau.W, 1), franc_bord_mm: arr(e.cheneau.francBord, 1),
          l_sur_w: arr(e.cheneau.LW, 1), fl: arr(e.cheneau.FL, 3), coefficient_securite: arr(e.cheneau.coefSecurite, 3), q_calcul_ls: arr(e.cheneau.qCalcul), capacite_ls: arr(e.cheneau.capacite),
          section_requise_cm2: e.cheneau.sectionRequise != null ? arr(e.cheneau.sectionRequise / 100, 1) : null, methode: e.cheneau.methode || null } } : {}),
        ...(e.tropPleinRequis ? { trop_plein_requis: e.tropPleinRequis.motif } : {}),
        controles: ctl(e.controles) })),
      troncons: erreurs.length ? [] : (res.troncons || []).map(x => {
        const t = tronconPage[x.amont] || {};
        return { id: t.id || null, de: x.aval, vers: x.amont, de_nom: nomDe(x.aval), vers_nom: nomDe(x.amont), type: x.type, q_ls: arr(x.q), surface_m2: arr(x.surface, 2),
          dn: x.dn, di_mm: arr(x.di, 1), impose: !x.choisi, pente_mm_m: arr(x.pente, 2), longueur_m: arr(x.longueur, 2),
          admis: x.capacite != null ? arr(x.capacite, 2) : null, unite_admis: x.uniteCapacite || null, charge_pct: x.taux != null ? arr(x.taux * 100, 1) : null,
          v_ms: arr(x.vitesse, 2), ...(x.surfaceNaissance != null ? { naissance_admis_m2: x.surfaceNaissance } : {}), methode: x.methode, controles: ctl(x.controles) };
      }),
      toitures: erreurs.length ? [] : Object.values(res.toitures || {}).map(t => ({ id: t.id, nom: t.nom, type: t.type, revetement: t.revetement, surface_m2: arr(t.surface, 2), entrees: t.entrees,
        controles: uniques(t.controles).map(c => `${c.controle} : ${c.ok ? "respecté" : "non respecté"}`) })),
      alertes,
      erreurs,
      hypotheses: res.hypotheses || [],
      completions: [...(complement.ajouts || []), ...(res.completions || []).filter(t => !/choisi par l'outil$/.test(t))]
    };
  }

  function calculer(entree) {
    if (!D) throw new Error("Moteur du NF DTU 60.11 P3 absent (src/dtu6011p3.js).");
    const c = completer(entree);
    if (c.erreurs.length) return { reseau: c.reseau, resultat: null, resume: resume(c.reseau, { erreurs: [] }, c) };
    const v = versMoteur(c.reseau);
    if (v.penteDefaut) c.ajouts.push(`pente non donnée sur ${v.penteDefaut} collecteur${v.penteDefaut > 1 ? "s" : ""} : ${c.reseau.parametres.penteDefaut} mm/m (parametres.penteDefaut)`);
    const res = D.calculer(v.moteur);
    return { reseau: c.reseau, resultat: res, resume: resume(c.reseau, res, c) };
  }

  /* Le petit bâtiment R+2 de l'exemple de la page, sans coordonnées. */
  function exemple() {
    return {
      projet: "Exemple, petit bâtiment R+2",
      parametres: { zone: "metropole", r: null, vent: false, penteDefaut: 10,
        etages: [{ nom: "RDC", altitude: 0 }, { nom: "R+1", altitude: 3 }, { nom: "R+2", altitude: 6 }, { nom: "Toiture", altitude: 9 }] },
      toitures: [
        { id: "T1", nom: "Terrasse", type: "terrasse", accessibilite: "inaccessible", maconnerie: false, revetement: "toiture_gravier", tropPlein: false, distanceMax: 18 },
        { id: "T2", nom: "Couverture", type: "couverture", revetement: "toiture" }
      ],
      noeuds: [
        { id: "S", nom: "Regard de façade", type: "source", etage: 0, filEau: -0.8, limite: "regard en pied de façade" },
        { id: "N1", nom: "", type: "noeud", etage: 0 }, { id: "N2", nom: "", type: "noeud", etage: 0 }, { id: "N3", nom: "", type: "noeud", etage: 0 },
        { id: "N4", nom: "EEP 1", type: "groupe", etage: 3, toiture: "T1", surface: 225, ouvrage: "eep", formeEEP: "cylindrique" },
        { id: "N5", nom: "EEP 2", type: "groupe", etage: 3, toiture: "T1", surface: 225, ouvrage: "eep", formeEEP: "cylindrique" },
        { id: "N6", nom: "Gouttière", type: "groupe", etage: 3, toiture: "T2", surface: 120, ouvrage: "gouttiere", modele: "anglaise_65", pente: 5, naissance: "cylindrique" }
      ],
      troncons: [
        { id: "T1", de: "S", vers: "N1", longueur: 3, pente: 15 }, { id: "T2", de: "N1", vers: "N2", longueur: 8, pente: 10 }, { id: "T3", de: "N2", vers: "N3", longueur: 6, pente: 10 },
        { id: "T4", de: "N2", vers: "N4", longueur: 9 }, { id: "T5", de: "N3", vers: "N5", longueur: 9 }, { id: "T6", de: "N1", vers: "N6", longueur: 9 }
      ]
    };
  }

  /* ------------------------------------------------------------------ catalogue */
  function catalogue() {
    return {
      textes_reference: Object.values(D.SOURCES),
      intensite_ls_m2: { metropole: D.INTENSITE.metropole, dom: D.INTENSITE.dom, source: "NF DTU 60.11 P3, § 5.1" },
      coefficient_retardement: D.C_RETARDEMENT,
      ouvrages: [
        { id: "eep", nom: "entrée d'eaux pluviales de terrasse", regle: "tableau 7 (ou 6), § 5.5", champs: ["formeEEP", "majore"] },
        { id: "gouttiere", nom: "gouttière avec pente", regle: "tableau 2 ou Bazin, § 5.2.1 ; naissance tableaux 4 et 5", champs: ["modele", "formeGouttiere", "section", "pente", "naissance"] },
        { id: "cheneau", nom: "chéneau extérieur (avec ou sans pente) ou intérieur", regle: "§ 5.2.1, 5.2.2 et 5.3, annexe A ; NF EN 12056-3, § 5", champs: ["position", "profil", "largeur", "hauteurCh", "fond", "largeurHaut", "diametre", "longueurCh", "pente", "equerre", "contreMur", "entreVersants", "penteIrreguliere", "naissance"] }
      ],
      gouttieres_tableau2: D.GOUTTIERES.map(g => ({ id: g.id, nom: g.nom, section_cm2: g.section, surface_max_m2: g.surface, forme: g.forme })),
      eep_tableau7: D.TABLEAU7.map(l => ({ diametre_mm: l[0] * 10, cylindrique_m2: l[1], cylindrique_majore_m2: l[2], tronconique_m2: l[3], tronconique_majore_m2: l[4] })),
      descentes_tableau3_di_mm: D.DI_TABLEAU3,
      collecteurs_tableau8: Object.entries(D.DN_TABLEAU8).map(([dn, di]) => ({ dn: Number(dn), di_mm_deduit: di })),
      revetements_vrd: Object.entries(REVETEMENTS).map(([id, nom]) => ({ id, nom })),
      implantation_terrasses: { surface_max_par_entree_m2: D.IMPLANTATION.surfaceMax, surface_max_dalles_plots_m2: D.IMPLANTATION.surfaceMaxDalles, distance_max_m: D.IMPLANTATION.distanceMax,
        distance_max_dalles_plots_m: D.IMPLANTATION.distanceMaxDalles, ecart_descentes_max_m: D.IMPLANTATION.ecartDescentes, source: "DTU 43.1 P1-1, § 8.6.1" }
    };
  }

  /* ------------------------------------------------------------------ outils
     Chaque outil : nom (préfixe de la calculette, puis un verbe), titre, rôle, schéma JSON de
     l'entrée, lecture seule ou non, et où il tourne : "partout" (page, serveur MCP, Node) ou
     "page" (il agit sur la page ouverte : synoptique, note). */
  const sansEntree = { type: "object", properties: {}, additionalProperties: false };
  function outils() {
    return [
      { name: P + "catalogue", title: "Catalogue des ouvrages et des diamètres", lieu: "partout", lecture: true,
        description: "Rend les ouvrages de collecte (EEP, gouttière, chéneau) et leurs champs, les gouttières courantes du tableau 2, les surfaces du tableau 7, les diamètres des tableaux 3 et 8, les intensités pluviométriques, les revêtements transmis au VRD et les limites d'implantation des terrasses. À lire avant de saisir un réseau.",
        inputSchema: sansEntree, executer: () => catalogue() },
      { name: P + "exemple", title: "Exemple de réseau", lieu: "partout", lecture: true,
        description: "Rend un réseau complet (petit bâtiment R+2 : terrasse à deux EEP, couverture à gouttière, collecteurs vers une sortie) au format attendu par eaux_pluviales_calculer : modèle à recopier.",
        inputSchema: sansEntree, executer: () => exemple() },
      { name: P + "calculer", title: "Calculer les eaux pluviales (NF DTU 60.11 P3)", lieu: "partout", lecture: true,
        description: "Dimensionne l'évacuation des eaux pluviales du bâtiment selon le NF DTU 60.11 P3 (août 2013) et la NF EN 12056-3 : débit de chaque entrée (Q = r × A × C), gouttières et chéneaux, diamètres des descentes et des collecteurs (imposés ou choisis), trop-pleins, implantation des terrasses (DTU 43.1 P1-1, § 8.6.1), et pour chaque sortie le débit et les surfaces par revêtement à transmettre au VRD. Rend conforme, verdict, alertes citées et hypothèses. Ne modifie rien.",
        inputSchema: { type: "object", required: ["reseau"], properties: { reseau: schema() } }, executer: a => calculer(a && a.reseau).resume }
    ];
  }
  function outilsPage() {
    return [
      { name: P + "lire", title: "Lire le réseau de la page", lieu: "page", lecture: true,
        description: "Rend le réseau affiché dans la page (celui que l'utilisateur a saisi) et le résumé de son calcul.", inputSchema: sansEntree },
      { name: P + "charger", title: "Charger un réseau dans la page", lieu: "page", lecture: false,
        description: "Remplace le réseau de la page par celui donné, dispose le synoptique s'il n'a pas de coordonnées, recalcule et rend le résumé. Le réseau remplacé reste récupérable par eaux_pluviales_restaurer.",
        inputSchema: { type: "object", required: ["reseau"], properties: { reseau: schema() } } },
      { name: P + "restaurer", title: "Restaurer le réseau d'avant", lieu: "page", lecture: false,
        description: "Remet dans la page le réseau qu'avait remplacé le dernier eaux_pluviales_charger.", inputSchema: sansEntree },
      { name: P + "note", title: "Note de calcul", lieu: "page", lecture: true,
        description: "Produit la note de calcul à la charte B27 (page de garde, hypothèses, synoptique, tableaux, conclusion) pour le réseau de la page, à imprimer en PDF depuis le navigateur. Option affaire : champs de la page de garde (projet, lieu, phase, numero, reference, date, indice, moa, moaAdresse, archi, archiAdresse, etabli, verifie). L'indice ne change qu'à une nouvelle diffusion.",
        inputSchema: { type: "object", properties: {
          affaire: { type: "object", additionalProperties: { type: "string" }, description: "Champs de la page de garde à reprendre (ils restent enregistrés dans la page)." },
          sortie: { type: "string", enum: ["ouvrir", "telecharger", "html", "resume"], default: "ouvrir", description: "ouvrir : la note s'ouvre dans un nouvel onglet (enregistrée en fichier si le navigateur bloque la fenêtre) ; telecharger : fichier .html ; html : rend le HTML complet ; resume : titre, nom de fichier et sommaire seulement." } } } }
    ];
  }

  // Forme publiée (b27-outil.json, tools/list) : sans la fonction executer.
  const publie = o => ({ name: o.name, title: o.title, description: o.description, inputSchema: o.inputSchema, lieu: o.lieu, annotations: { readOnlyHint: o.lecture, ...(o.lecture ? {} : { destructiveHint: false }), idempotentHint: true, openWorldHint: false } });

  function description() {
    return {
      convention: CONVENTION, ...OUTIL,
      pages: [{ url: OUTIL.url + "index.html", volet: "cvc", titre: "Dimensionnement Eaux pluviales", api: "window.B27", webmcp: true }],
      moteurs: [
        { fichier: "src/api_ia.js", global: "B27_IA", node: "require('./src/api_ia.js')", role: "outils, schémas, passage au moteur, calcul et résumé" },
        { fichier: "src/dtu6011p3.js", global: "DTU6011P3", node: "require('./src/dtu6011p3.js')", role: "moteur NF DTU 60.11 P3 et NF EN 12056-3" }
      ],
      mcp: { transport: "stdio", commande: "node src/mcp_serveur.js", versions: ["2026-07-28", "2025-11-25"] },
      outils: [...outils().map(publie), ...outilsPage().map(publie)]
    };
  }

  /* ------------------------------------------------------------------ actions de la page
     À partir de ce que la page fournit : reseau(), resultat(), installer(r, disposer) qui
     remplace le réseau affiché (et le dispose) et rend le nombre de coudes ajoutés, pret(),
     affaire(champs), note() qui rend la NoteB27, cle (stockage local), versionTrace. */
  function actionsPage(page) {
    const AVANT = page.cle + "_avant_ia";
    const courant = c => page.resultat() ? calculerPage(page.reseau(), c) : null;
    const sansXY = r => r.noeuds.some(n => !num(n.x) || !num(n.y));
    const garder = () => { try { localStorage.setItem(AVANT, JSON.stringify(page.reseau())); } catch (e) { /* stockage indisponible */ } };
    return {
      lire: () => ({ reseau: copie(page.reseau()), resume: courant() }),
      charger: ({ reseau } = {}) => {
        if (!reseau || typeof reseau !== "object") return { ok: false, erreurs: ["reseau manquant."] };
        const c = completer(reseau);
        if (c.erreurs.length) return { ok: false, erreurs: c.erreurs, completions: c.ajouts };
        const r = c.reseau, disposer = sansXY(r);
        if (!disposer && r.trace == null) r.trace = page.versionTrace;
        garder();
        const coudes = page.installer(r, disposer) || 0;
        return { ok: true, ...(disposer ? { disposition: "automatique" } : {}),
          ...(coudes ? { coudes_ajoutes: coudes, remarque: `${coudes} coude${coudes > 1 ? "s" : ""} ajouté${coudes > 1 ? "s" : ""} au tracé : tronçon${coudes > 1 ? "s" : ""} horizonta${coudes > 1 ? "ux" : "l"} de longueur nulle au pied de la descente, compté${coudes > 1 ? "s" : ""} en collecteur.` } : {}),
          resume: courant(c) };
      },
      restaurer: () => {
        let r = null;
        try { r = JSON.parse(localStorage.getItem(AVANT) || "null"); } catch (e) { r = null; }
        if (!r || !Array.isArray(r.noeuds)) return { ok: false, erreurs: ["Aucun réseau à restaurer."] };
        garder();   // le réseau remplacé devient à son tour récupérable
        page.installer(r, false);
        return { ok: true, resume: courant() };
      },
      note: (o = {}) => {
        if (!page.pret()) return { ok: false, erreurs: ["Rien à mettre dans la note : chargez d'abord un réseau sans erreur, avec une entrée d'eau reliée à une sortie."] };
        if (o.affaire && typeof o.affaire === "object") page.affaire(o.affaire);
        const n = page.note(), html = n.html(), sortie = o.sortie || "ouvrir";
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
  // Résumé du réseau de la page : même calcul qu'un agent (completer, puis versMoteur).
  function calculerPage(reseau, c) {
    const x = calculer(reseau);
    if (c && c.ajouts) x.resume.completions = [...new Set([...c.ajouts, ...x.resume.completions])];
    return x.resume;
  }

  /* ------------------------------------------------------------------ dans la page
     Pose window.B27 (même interface sur toutes les calculettes B27) et déclare les outils en
     WebMCP quand le navigateur le propose (document.modelContext, ou navigator.modelContext des
     premières versions de Chrome et Edge). */
  function brancherPage(page) {
    const actions = actionsPage(page);
    const liste = [...outils(), ...outilsPage().map(o => ({ ...o, executer: actions[o.name.slice(P.length)] }))];
    const parNom = Object.fromEntries(liste.map(o => [o.name, o]));
    const appeler = async (nom, entree) => {
      const o = parNom[nom];
      if (!o) throw new Error(`Outil ${nom} inconnu ici. Outils de la page : ${liste.map(x => x.name).join(", ")}.`);
      return o.executer(entree || {});
    };
    racine.B27 = {
      convention: CONVENTION, outil: OUTIL, volet: "cvc",
      aide: "Calculette Eaux pluviales pilotable : B27.outils() liste les outils, B27.appeler(nom, entree) en lance un ; raccourcis B27.exemple(), B27.calculer(reseau), B27.charger(reseau), B27.lire(), B27.restaurer(), B27.note(). Description complète : B27.decrire() ou b27-outil.json à la racine du site.",
      decrire: description,
      outils: () => liste.map(publie),
      appeler,
      catalogue,
      exemple,
      calculer: reseau => calculer(reseau).resume,
      lire: () => actions.lire({}),
      charger: reseau => actions.charger({ reseau }),
      restaurer: () => actions.restaurer({}),
      note: options => actions.note(options || {})
    };
    const mc = (typeof document !== "undefined" && document.modelContext) || (typeof navigator !== "undefined" && navigator.modelContext);
    let declares = 0;
    if (mc && typeof mc.registerTool === "function") for (const o of liste) {
      try {
        mc.registerTool({ name: o.name, title: o.title, description: o.description, inputSchema: o.inputSchema,
          annotations: { readOnlyHint: o.lecture }, execute: async entree => appeler(o.name, entree) });
        declares++;
      } catch (e) { /* outil déjà déclaré, ou interface différente : window.B27 reste disponible */ }
    }
    racine.B27.webmcp = declares;
    return racine.B27;
  }

  const API = { CONVENTION, OUTIL, schema, completer, typeTroncon, entreeMoteur, versMoteur, resume, calculer, exemple, catalogue,
    outils, outilsPage, publie, description, actionsPage, brancherPage };
  if (enNode) module.exports = API;
  else racine.B27_IA = API;
})(typeof window !== "undefined" ? window : this);
