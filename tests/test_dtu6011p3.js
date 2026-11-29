// Tests du moteur eaux pluviales : node tests/test_dtu6011p3.js
// Les valeurs attendues sont relevées dans le NF DTU 60.11 P3 (août 2013) le 2026-11-29.
const assert = require("assert");
const D = require("../src/dtu6011p3.js");
let n = 0;
function test(nom, f) { f(); n++; console.log("ok -", nom); }
const proche = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ""} ${a} attendu ${b} (tolérance ${tol})`);

/* ---------- Les formules retrouvent les tableaux du DTU ---------- */

test("tableau 3 : Wyly-Eaton, remplissage 0,20, à l'arrondi près", () => {
  const T3 = { 60: 1.2, 65: 1.5, 70: 1.8, 75: 2.2, 80: 2.6, 85: 3.0, 90: 3.5, 95: 4.0, 100: 4.6, 110: 6.0, 120: 7.6, 130: 9.4,
    140: 11.4, 150: 13.7, 160: 16.3, 170: 19.1, 180: 22.3, 190: 25.7, 200: 29.5, 220: 38.1, 240: 48.0, 260: 59.4, 280: 72.4, 300: 87.1 };
  for (const [di, q] of Object.entries(T3)) {
    proche(D.qWylyEaton(Number(di)), q, di === "95" ? 0.055 : 0.05 + 1e-9, `di ${di}`); // 95 mm : 4,054 imprimé 4,0
    assert.strictEqual(D.qDescente(Number(di)), q);   // valeur imprimée pour un diamètre du tableau
  }
  assert.deepStrictEqual(D.DI_TABLEAU3, Object.keys(T3).map(Number));
  proche(D.qDescente(105), D.qWylyEaton(105), 1e-12);  // entre deux lignes : la formule
});

test("tableau 8 : Prandtl-Colebrook en remplissage partiel, à 1,5 % près", () => {
  const PENTES = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  const T8 = {
    100: [2.9, 4.2, 5.1, 5.9, 6.7, 7.3, 7.9, 8.4, 8.9, 9.4], 125: [4.8, 6.8, 8.3, 9.6, 10.8, 11.8, 12.8, 13.7, 14.5, 15.3],
    150: [9.0, 12.8, 15.7, 18.2, 20.3, 22.3, 24.1, 25.8, 27.3, 28.8], 200: [16.7, 23.7, 29.1, 33.6, 37.6, 41.2, 44.5, 47.6, 50.5, 53.3],
    225: [26.5, 37.6, 46.2, 53.3, 59.7, 65.4, 70.6, 75.5, 80.1, 84.5], 250: [31.6, 44.9, 55.0, 63.6, 71.1, 77.9, 84.2, 90.0, 95.5, 100.7],
    300: [56.8, 80.6, 98.8, 114.2, 127.7, 140.0, 151.2, 161.7, 171.5, 180.8] };
  const V8 = {
    100: [.5, .8, 1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 1.7], 150: [.7, 1.0, 1.3, 1.5, 1.6, 1.8, 1.9, 2.1, 2.2, 2.3],
    300: [1.1, 1.6, 2.0, 2.3, 2.6, 2.8, 3.0, 3.2, 3.4, 3.6] };
  for (const [dn, qs] of Object.entries(T8)) {
    PENTES.forEach((i, k) => {
      const c = D.collecteur(D.DN_TABLEAU8[dn], i);
      proche(c.q / qs[k], 1, 0.015, `DN ${dn}, ${i} mm/m`);
      if (V8[dn]) proche(c.v, V8[dn][k], 0.08, `vitesse DN ${dn}, ${i} mm/m`);
    });
  }
});

test("tableau 1 : Bazin, section semi-circulaire à 5 mm/m, à 4,5 % près", () => {
  const T1 = { 20: 35, 30: 50, 40: 60, 50: 70, 60: 80, 70: 90, 80: 95, 90: 100, 100: 115, 110: 120, 120: 130, 130: 135, 140: 145,
    150: 150, 160: 160, 170: 165, 180: 170, 200: 185, 250: 215, 300: 245, 350: 275, 400: 305, 450: 330, 500: 355, 600: 405,
    700: 450, 800: 495, 900: 540, 1000: 585 };
  for (const [A, S] of Object.entries(T1)) proche(D.sectionBazin(0.05 * A, 5) / S, 1, 0.045, `${A} m²`);
});

test("tableau 7 : notes 1 et 2 (1 cm² et 0,70 cm² par m²), lecture côté sécurité", () => {
  // valeurs imprimées arrondies vers le bas, jusqu'à 1,5 % sous la section (30 cm : 706,9 imprimé 700)
  const sous = (imprime, calcule, m) => assert.ok(imprime <= calcule + 0.5 && imprime >= 0.985 * calcule, `${m} : ${imprime} pour ${calcule}`);
  for (const [d, cyl, , tro] of D.TABLEAU7) {
    sous(cyl, Math.PI * d * d / 4, `cylindrique ${d} cm`);
    if (tro != null) assert.strictEqual(tro, Math.round(cyl / 0.7), `tronconique ${d} cm`); // colonne cylindrique / 0,70
  }
  assert.strictEqual(D.surfaceEEP(170, "cylindrique", false), 227);
  assert.strictEqual(D.surfaceEEP(175, "cylindrique", false), 227); // entre deux lignes : la plus petite
  assert.strictEqual(D.surfaceEEP(100, "tronconique", false), 113);
  assert.strictEqual(D.surfaceEEP(100, "cylindrique", true), 53);
  assert.strictEqual(D.surfaceEEP(280, "cylindrique", false), 615); // ligne imprimée "27" en double
  assert.strictEqual(D.surfaceEEP(260, "tronconique", false), null);
  assert.strictEqual(D.surfaceEEP(70, "cylindrique", false), null);
});

test("tableaux 4, 5 et 6 : naissances et DEP de terrasses inaccessibles", () => {
  assert.strictEqual(D.surfaceNaissance(100, "cylindrique"), 113);
  assert.strictEqual(D.surfaceNaissance(100, "tronconique"), 113); // forme sans importance jusqu'à 160 mm
  assert.strictEqual(D.surfaceNaissance(165, "cylindrique"), 287);
  assert.strictEqual(D.surfaceNaissance(200, "cylindrique"), 314);
  assert.strictEqual(D.surfaceNaissance(200, "tronconique"), 449);
  assert.strictEqual(D.surfaceNaissance(310, "tronconique"), null);
  assert.strictEqual(D.surfaceNaissance(50, "cylindrique"), null);
  assert.strictEqual(D.surfaceTableau6(160), 287);
  assert.strictEqual(D.surfaceTableau6(70), null);
});

test("tableau A.1 : coefficient FL", () => {
  assert.strictEqual(D.coefficientFL(40, 0), 1);
  assert.strictEqual(D.coefficientFL(50, 0), 1);
  assert.strictEqual(D.coefficientFL(60, 0), 0.97);   // entre 50 et 75 : la plus défavorable
  assert.strictEqual(D.coefficientFL(500, 0), 0.60);
  assert.strictEqual(D.coefficientFL(510, 0), null);
  assert.strictEqual(D.coefficientFL(200, 5), 1.10);  // colonne 4 mm/m
  assert.strictEqual(D.coefficientFL(120, 10), 1.18); // entre 100 et 125 : la plus défavorable
  assert.strictEqual(D.coefficientFL(200, 3.5), 0.80); // pas de colonne entre 3 et 4 mm/m : sans pente
  assert.strictEqual(D.coefficientFL(200, 8, false), 0.80); // pente irrégulière : sans pente
});

test("tableau A.2 : cellules relevées", () => {
  const c = (s, lw) => D.TABLEAU_A2[s][D.LW_A1.indexOf(lw)];
  assert.strictEqual(D.SURFACES_A2.length, 30);
  assert.strictEqual(c(20, 500), 1.5); assert.strictEqual(c(20, 300), 1.5); assert.strictEqual(c(20, 275), 2);
  assert.strictEqual(c(40, 175), 2); assert.strictEqual(c(50, 175), 1.5); assert.strictEqual(c(90, 500), 1);
  assert.strictEqual(c(130, 475), 1); assert.strictEqual(c(130, 100), 1.5); assert.strictEqual(c(130, 75), 2);
  assert.strictEqual(c(250, 425), 1); assert.strictEqual(c(250, 400), 1.5); assert.strictEqual(c(250, 75), 1.5);
  assert.strictEqual(c(250, 50), 2); assert.strictEqual(c(300, 50), 1.5); assert.strictEqual(c(700, 300), 1);
  assert.strictEqual(c(700, 275), 1.5); assert.strictEqual(c(1000, 275), 1); assert.strictEqual(c(1000, 250), 1.5);
});

test("tableau B.1 : sections de chéneaux intérieurs retrouvées hors zones de transition", () => {
  // section (cm²) d'un chéneau intérieur sans pente, France métropolitaine : r × coef × A = 0,9 × 3,89e-5 × AW^1,25 × FL
  const section = (A, lw) => {
    const k = D.LW_A1.indexOf(lw), FL = D.SANS_PENTE_A1[k];
    const q = 0.05 * D.surfacePondereeA2(A, lw).produit;
    return Math.pow(q / (0.9 * 3.89e-5 * FL), 0.8) / 100;
  };
  const B1 = [[20, 500, 76], [30, 500, 106], [40, 500, 133], [50, 500, 159], [60, 500, 184], [100, 500, 200], [110, 500, 216],
    [120, 500, 232], [70, 475, 203], [80, 475, 226], [20, 400, 70], [120, 425, 300]];
  for (const [A, lw, s] of B1) proche(section(A, lw), s, 0.6, `${A} m², L/W ${lw}`);
  // Zones de transition : le tableau B.1 lisse le passage d'un coefficient à l'autre, l'outil
  // applique le tableau A.2 et sa note (section d'une surface supérieure si elle est plus faible).
  proche(section(70, 500), 184, 0.6, "70 m² : section des 90 m² (B.1 : 186)");
  proche(section(90, 500), 184, 0.6, "90 m² : coefficient 1 (B.1 : 199)");
});

test("franc-bord, tableau 5 de la NF EN 12056-3", () => {
  assert.strictEqual(D.francBord(60), 25);
  proche(D.francBord(100), 30, 1e-9);
  assert.strictEqual(D.francBord(300), 75);
});

/* ---------- Réseaux ---------- */

const exemple = () => ({
  parametres: { zone: "metropole" },
  toitures: [
    { id: "T1", nom: "Terrasse", type: "terrasse", accessibilite: "inaccessible", revetement: "toiture_gravier", distanceMax: 18 },
    { id: "C1", nom: "Couverture", type: "couverture", revetement: "toiture" }
  ],
  noeuds: [
    { id: "S", type: "sortie", nom: "Regard de façade", filEau: -0.8 },
    { id: "R1", type: "regard" }, { id: "R2", type: "regard" },
    { id: "E1", type: "entree", toiture: "T1", surface: 225, ouvrage: "eep", forme: "cylindrique" },
    { id: "E2", type: "entree", toiture: "T1", surface: 225, ouvrage: "eep", forme: "cylindrique" },
    { id: "E3", type: "entree", toiture: "C1", surface: 120, ouvrage: "gouttiere", modele: "anglaise_65", pente: 5, naissance: "cylindrique" }
  ],
  troncons: [
    { amont: "E1", aval: "R1", type: "descente" }, { amont: "E2", aval: "R1", type: "descente" },
    { amont: "R1", aval: "R2", type: "collecteur", pente: 10 },
    { amont: "E3", aval: "R2", type: "descente" },
    { amont: "R2", aval: "S", type: "collecteur", pente: 15 }
  ]
});
const parAmont = (res, amont) => res.troncons.find(t => t.amont === amont);

test("réseau : débits, diamètres choisis, sortie vers le VRD", () => {
  const res = D.calculer(exemple());
  assert.deepStrictEqual(res.erreurs, []);
  proche(res.entrees.E1.q, 11.25, 1e-9);
  assert.strictEqual(parAmont(res, "E1").dn, 170);        // tableau 7 : 227 m² ≥ 225 m²
  assert.strictEqual(parAmont(res, "E3").dn, 110);        // tableau 3 : 6,0 l/s ; tableau 4 : 136 m²
  assert.strictEqual(parAmont(res, "R1").dn, 200);        // 22,5 l/s à 10 mm/m, et DN ≥ 170
  assert.strictEqual(parAmont(res, "R2").dn, 200);        // 28,5 l/s à 15 mm/m : 29,1 l/s
  proche(parAmont(res, "R2").q, 28.5, 1e-9);
  const s = res.sorties[0];
  proche(s.q, 28.5, 1e-9);
  assert.deepStrictEqual(s.surfaces, { toiture: 120, toiture_veg: 0, toiture_gravier: 450 });
  assert.strictEqual(s.dn, 200); assert.strictEqual(s.pente, 15); assert.strictEqual(s.filEau, -0.8);
  assert.strictEqual(res.conforme, true, JSON.stringify(res.alertes));
});

test("diamètre imposé trop petit, réduction vers l'aval", () => {
  const r = exemple();
  r.troncons[0].dn = 150;          // 177 m² < 225 m²
  r.troncons[4].dn = 150;          // après un DN 200 choisi en amont
  const res = D.calculer(r);
  assert.strictEqual(res.conforme, false);
  assert.ok(res.alertes.some(a => /insuffisant/.test(a.texte) && /§ 5\.5/.test(a.source)));
  assert.ok(res.alertes.some(a => /plus petit qu'un tronçon amont/.test(a.texte) && /§ 5\.7/.test(a.source)));
});

test("implantation des terrasses, DTU 43.1 § 8.6.1", () => {
  const r = exemple();
  r.toitures[0].accessibilite = "dalles_plots";      // 200 m² et 20 m
  r.toitures[0].distanceMax = 22;
  const res = D.calculer(r);
  assert.strictEqual(res.alertes.filter(a => /plus que 200 m²/.test(a.texte)).length, 2);
  assert.ok(res.alertes.some(a => /plus que 20 m/.test(a.texte)));
  const r2 = exemple();
  r2.noeuds = r2.noeuds.filter(x => x.id !== "E2");
  r2.troncons = r2.troncons.filter(t => t.amont !== "E2");
  const res2 = D.calculer(r2);
  assert.ok(res2.alertes.some(a => /il faut 2 descentes/.test(a.texte)));
  r2.toitures[0].tropPlein = true;
  assert.ok(!D.calculer(r2).alertes.some(a => /il faut 2 descentes/.test(a.texte)));
});

test("gouttière : tableau 2, pente sous 5 mm/m (DTU 40.5)", () => {
  const r = exemple();
  r.noeuds[5].surface = 130;   // > 95 m² d'une demi-ronde de 33
  r.noeuds[5].modele = "demi_ronde_33";
  let res = D.calculer(r);
  assert.ok(res.alertes.some(a => /tableau 2/.test(a.source)));
  r.noeuds[5].pente = 4;
  res = D.calculer(r);
  assert.ok(res.alertes.some(a => /DTU 40\.5/.test(a.source)));
  r.noeuds[5].pente = 2;
  res = D.calculer(r);
  assert.ok(res.erreurs.some(e => /chéneau sans pente/.test(e)));
});

test("chéneau extérieur sans pente : QL = 0,9 QN × FL × 0,85", () => {
  const r = exemple();
  Object.assign(r.noeuds[5], { ouvrage: "cheneau", position: "exterieur", profil: "rectangulaire", largeur: 150, hauteur: 100, longueur: 6, pente: 0, equerre: true });
  const res = D.calculer(r);
  const e = res.entrees.E3;
  const attendu = 0.9 * 3.48e-5 * Math.pow(15000, 1.25) * 0.97 * 0.85; // L/W = 60 : FL entre 1 et 0,97
  proche(e.cheneau.capacite, attendu, 1e-3);
  assert.strictEqual(e.cheneau.FL, 0.97);
});

test("chéneau intérieur : franc-bord, coefficient de sécurité, trop-plein", () => {
  const r = exemple();
  Object.assign(r.noeuds[5], { ouvrage: "cheneau", position: "interieur", profil: "rectangulaire", largeur: 300, hauteur: 200, longueur: 20, pente: 0 });
  let res = D.calculer(r);
  const e = res.entrees.E3;
  // Z = 200 : franc-bord 60, W = 140, AW = 300 × 140 ; L/W = 142,9 : FL = 0,86 ; ligne 120 m², colonnes 125 et 150 : coefficient 1,5
  assert.strictEqual(e.cheneau.francBord, 60);
  assert.strictEqual(e.cheneau.FL, 0.86);
  assert.strictEqual(e.cheneau.coefSecurite, 1.5);
  proche(e.cheneau.capacite, 0.9 * 3.89e-5 * Math.pow(42000, 1.25) * 0.86, 1e-3);
  assert.ok(res.alertes.some(a => /trop-plein nécessaire/.test(a.texte) && /7\.4/.test(a.source)));
  r.noeuds[5].tropPlein = { section: 50 };   // descente DN 110 : 95 cm²
  res = D.calculer(r);
  assert.ok(res.alertes.some(a => /moins que la section de la descente/.test(a.texte)));
  r.noeuds[5].pente = 5;                     // au-delà de 4 mm/m : coefficient 1
  res = D.calculer(r);
  assert.strictEqual(res.entrees.E3.cheneau.coefSecurite, 1);
  r.noeuds[5].pente = 3.5;                   // entre 3 et 4 mm/m : non traité par le texte
  res = D.calculer(r);
  assert.ok(res.alertes.some(a => /pas entre les deux/.test(a.texte)));
});

test("chéneau intérieur entre deux colonnes : FL et coefficient lus dans la même colonne", () => {
  const r = exemple();
  Object.assign(r.noeuds[5], { ouvrage: "cheneau", position: "interieur", profil: "trapezoidal", fond: 250, largeurHaut: 350, hauteur: 180, longueur: 12, pente: 0, surface: 180, tropPlein: { section: 200 } });
  const e = D.calculer(r).entrees.E3;
  // W = 126 mm, L/W = 95,2 : colonne 75 (FL 0,97, coefficient 2) moins favorable que 100 (0,93 et 1,5)
  assert.strictEqual(e.cheneau.W, 126);
  assert.strictEqual(e.cheneau.FL, 0.97);
  assert.strictEqual(e.cheneau.coefSecurite, 2);
  proche(e.cheneau.qCalcul, 0.05 * 2 * 180, 1e-9);
});

test("réseaux tirés au hasard : débits conservés, DN jamais réduits vers l'aval", () => {
  let graine = 7;
  const alea = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) {
    const r = { parametres: {}, toitures: [{ id: "T", type: "terrasse", distanceMax: 10 }], noeuds: [{ id: "S", type: "sortie" }], troncons: [] };
    const regards = ["S"];
    const nR = 1 + Math.floor(alea() * 4);
    for (let i = 0; i < nR; i++) {
      const id = "R" + i, aval = regards[Math.floor(alea() * regards.length)];
      r.noeuds.push({ id, type: "regard" });
      r.troncons.push({ amont: id, aval, type: "collecteur", pente: 5 + Math.floor(alea() * 30) });
      regards.push(id);
    }
    let total = 0;
    const nE = 2 + Math.floor(alea() * 6);
    for (let i = 0; i < nE; i++) {
      const id = "E" + i, s = 10 + Math.floor(alea() * 400);
      total += s;
      r.noeuds.push({ id, type: "entree", toiture: "T", surface: s, ouvrage: "eep" });
      r.troncons.push({ amont: id, aval: regards[1 + Math.floor(alea() * (regards.length - 1))], type: "descente" });
    }
    const res = D.calculer(r);
    assert.deepStrictEqual(res.erreurs, []);
    proche(res.sorties[0].q, 0.05 * total, 1e-6, "débit à la sortie");
    for (const t of res.troncons) {
      for (const a of res.troncons.filter(u => u.aval === t.amont)) assert.ok(t.dn >= a.dn, `DN ${t.dn} sous un amont DN ${a.dn}`);
      if (t.type === "collecteur") assert.ok(t.capacite >= t.q - 1e-9 || t.dn === 300, `collecteur DN ${t.dn} : ${t.capacite} < ${t.q}`);
    }
  }
});

test("DOM : 0,075 l/s/m², surfaces des tableaux majorées", () => {
  const r = exemple();
  r.parametres.zone = "dom";
  const res = D.calculer(r);
  proche(res.entrees.E1.q, 16.875, 1e-9);
  proche(res.entrees.E1.surfaceTableaux, 337.5, 1e-9);
  assert.strictEqual(parAmont(res, "E1").dn, 210);   // 346 m² ≥ 337,5 m²
});

test("vent : A = LR × (BR + HR/2) et 50 % des murs", () => {
  const r = exemple();
  r.parametres.vent = true;
  r.noeuds[5].vent = { LR: 20, HR: 3, mur: 10 };
  const res = D.calculer(r);
  proche(res.entrees.E3.surface, 120 + 30 + 5, 1e-9);
  assert.ok(res.completions.some(c => /pour le vent/.test(c)));  // E1 et E2 sans dimensions
});

test("erreurs de saisie", () => {
  assert.ok(D.calculer({ noeuds: [], troncons: [] }).erreurs.some(e => /aucune sortie/.test(e)));
  const r = exemple();
  r.troncons.push({ amont: "S", aval: "R1", type: "collecteur", pente: 10 });
  assert.ok(D.calculer(r).erreurs.some(e => /sortie "S"/.test(e)));
  const r2 = exemple();
  r2.noeuds.push({ id: "X", type: "puits" });
  assert.ok(D.calculer(r2).erreurs.some(e => /type "puits" inconnu/.test(e)));
  const r3 = exemple();
  r3.noeuds[3].surface = 0;
  assert.ok(D.calculer(r3).erreurs.some(e => /surface en plan/.test(e)));
  const r4 = exemple();
  r4.troncons[2].aval = "Z";
  assert.ok(D.calculer(r4).erreurs.some(e => /inconnu/.test(e)));
});

console.log(`\n${n} tests passés`);
