/* Calculette Eaux pluviales : moteur de calcul des eaux pluviales du bâtiment, des toitures
   jusqu'à la sortie vers le lot VRD.
   Textes : NF DTU 60.11 P3 (août 2013), NF EN 12056-3 (novembre 2000) à laquelle il renvoie,
   DTU 43.1 P1-1 (novembre 2004) pour l'implantation des entrées d'eaux pluviales en terrasse,
   DTU 40.5 (novembre 1993) pour la pente des gouttières, NF DTU 60.1 P1-1-2 (décembre 2012)
   pour le séparatif. Tableaux et figures lus page par page le 2026-11-29 dans la bibliothèque
   (NF-DTU-60.11-P3_2013_AESS-1, NF-EN-12056-3_2000_KAF-1) : la source est rappelée sur chaque
   valeur. Aucune dépendance, aucun accès au DOM : le même fichier sert à la page (script
   classique) et aux tests (Node, via module.exports). */
(function (racine) {
  "use strict";

  const DTU = "NF DTU 60.11 P3 (août 2013)";
  const EN = "NF EN 12056-3 (novembre 2000)";
  const D431 = "DTU 43.1 P1-1 (novembre 2004)";
  const D405 = "DTU 40.5 (novembre 1993)";
  const D601 = "NF DTU 60.1 P1-1-2 (décembre 2012)";

  /* Intensités pluviométriques minimales, en l/s par m² (NF DTU 60.11 P3, § 5.1).
     Coefficient de retardement C = 1 (§ 5.2.2.1, § 5.3, tableau 3 ; NF EN 12056-3, § 4.1). */
  const INTENSITE = { metropole: 0.05, dom: 0.075 };
  const C_RETARDEMENT = 1;
  /* Les tableaux qui donnent une surface admissible (tableaux 2, 4, 5, 6 et 7) sont établis pour
     3 l/m²/min, soit 0,05 l/s/m² : le tableau 2 le dit, les autres ne le disent pas (hypothèse).
     Pour une autre intensité, l'outil compare la surface multipliée par r / 0,05. */
  const R_TABLEAUX = 0.05;

  const g = 9.81;
  const PI = Math.PI;

  /* ---------- Descentes ---------- */

  /* Tableau 3 du DTU (§ 5.4.1) : débit d'évacuation d'une descente, taux de remplissage 0,20,
     C = 1. Il reprend la colonne f = 0,20 du tableau 8 de la NF EN 12056-3, établi par
     l'équation de Wyly-Eaton (note du tableau 8) : Q = 2,5e-4 × kb^-0,167 × di^2,667 × f^1,667,
     kb = 0,25 mm, di en mm, Q en l/s. La formule retrouve le tableau 3 à l'arrondi près, sauf
     à 95 mm (4,05 l/s calculés, 4,0 imprimés, comme dans la NF EN 12056-3). Pour un diamètre du
     tableau, l'outil prend la valeur imprimée ; entre deux diamètres, la formule. */
  const F_DESCENTE = 0.20;
  const KB_DESCENTE = 0.25;
  function qWylyEaton(di, f) {
    if (!(di > 0)) return 0;
    return 2.5e-4 * Math.pow(KB_DESCENTE, -0.167) * Math.pow(di, 2.667) * Math.pow(f || F_DESCENTE, 1.667);
  }
  const TABLEAU3 = { 60: 1.2, 65: 1.5, 70: 1.8, 75: 2.2, 80: 2.6, 85: 3.0, 90: 3.5, 95: 4.0, 100: 4.6, 110: 6.0, 120: 7.6,
    130: 9.4, 140: 11.4, 150: 13.7, 160: 16.3, 170: 19.1, 180: 22.3, 190: 25.7, 200: 29.5, 220: 38.1, 240: 48.0, 260: 59.4,
    280: 72.4, 300: 87.1 };
  function qDescente(di) { return TABLEAU3[di] != null ? TABLEAU3[di] : qWylyEaton(di); }
  /* Diamètres intérieurs du tableau 3, en mm : catalogue des descentes proposées. */
  const DI_TABLEAU3 = Object.keys(TABLEAU3).map(Number);
  /* Descente de section a × b : diamètre circulaire équivalent 2ab / (a + b) (§ 5.4.1 et § 5.5). */
  function diEquivalent(a, b) { return 2 * a * b / (a + b); }

  /* ---------- Naissances (couvertures) ---------- */

  /* Tableau 4 (§ 5.4.2) : jusqu'à 160 mm, surface en plan desservie selon le diamètre intérieur
     de la descente, quelle que soit la forme de la naissance. */
  const TABLEAU4 = [[60, 40], [70, 55], [80, 70], [90, 91], [100, 113], [110, 136], [120, 161], [130, 190], [140, 220], [150, 253], [160, 287]];
  /* Tableau 5 (§ 5.4.2) : au-delà de 160 mm, [di, naissance cylindrique, naissance tronconique]
     (null : tiret du tableau). */
  const TABLEAU5 = [[170, 287, 324], [180, 287, 363], [190, 287, 406], [200, 314, 449], [210, 346, 494], [220, 380, 543],
    [230, 415, 593], [240, 452, 646], [250, 490, 700], [260, 530, 758], [270, 570, 815], [280, 615, 880], [290, 660, 945],
    [300, 700, 1000], [310, 755, null], [320, 805, null], [330, 855, null], [340, 908, null], [350, 960, null], [360, 1000, null]];
  /* Surface admissible d'une naissance de diamètre di (mm) : ligne du plus grand diamètre du
     tableau inférieur ou égal à di (lecture du côté de la sécurité). null hors tableau. */
  function surfaceNaissance(di, forme) {
    if (!(di >= 60)) return null;
    if (di < 170) {
      let s = null;
      for (const [d, a] of TABLEAU4) if (d <= di) s = a;
      return s;
    }
    let s = null;
    for (const [d, cyl, tro] of TABLEAU5) if (d <= di) s = forme === "tronconique" ? tro : cyl;
    return s;
  }

  /* ---------- Entrées d'eaux pluviales des terrasses ---------- */

  /* Tableau 7 (§ 5.5) : surface en plan collectée par EEP et DEP selon le diamètre du moignon d
     (cm) : [d, cylindrique normal, cylindrique majoré, tronconique normal, tronconique majoré].
     Notes du tableau : 1 cm² de section évacue 1 m² (cylindrique) ; 0,70 cm² évacue 1 m²
     (tronconique) ; diamètre majoré quand un NF DTU de la série 43 minore la surface par EEP.
     Le tableau imprime deux fois 27 cm : la seconde ligne (615 m²) vaut 28 cm, d'après la note 1
     (π × 14² = 615,8 cm²). */
  const TABLEAU7 = [[8, 50, 33, 71, 47], [9, 64, 43, 91, 61], [10, 79, 53, 113, 75], [11, 95, 63, 136, 91],
    [12, 113, 75, 161, 107], [13, 133, 88, 190, 127], [14, 154, 103, 220, 147], [15, 177, 118, 253, 168],
    [16, 201, 134, 287, 191], [17, 227, 151, 324, 216], [18, 254, 169, 363, 242], [19, 284, 189, 406, 270],
    [20, 314, 209, 449, 300], [21, 346, 230, 494, 329], [22, 380, 253, 543, 362], [23, 415, 277, 593, 394],
    [24, 452, 302, 646, 430], [25, 490, 327, 700, 466], [26, 530, 400, null, 570], [27, 570, 472, null, 680],
    [28, 615, 550, null, null], [29, 660, 625, null, null], [30, 700, 700, null, null]];
  function colonneT7(forme, majore) { return (forme === "tronconique" ? 3 : 1) + (majore ? 1 : 0); }
  /* Surface admissible pour un moignon de d mm (lecture sur le plus grand d du tableau ≤ d). */
  function surfaceEEP(dMm, forme, majore) {
    const c = colonneT7(forme, majore);
    let s = null;
    for (const l of TABLEAU7) if (l[0] * 10 <= dMm + 1e-9) s = l[c];
    return s;
  }
  /* Tableau 6 (§ 5.5) : toitures inaccessibles sur élément porteur en maçonnerie conforme au
     NF DTU 20.12, DEP collectant au plus 287 m². */
  const TABLEAU6 = [[80, 70], [90, 91], [100, 113], [110, 136], [120, 161], [130, 190], [140, 220], [150, 253], [160, 287]];
  function surfaceTableau6(di) {
    let s = null;
    for (const [d, a] of TABLEAU6) if (d <= di) s = a;
    return s;
  }

  /* ---------- Gouttières et chéneaux extérieurs avec pente (§ 5.2.1) ---------- */

  /* Formule de Bazin du § 5.2.1 : Q = 87 RH √i / (γ + √RH) × SM, γ = 0,38, RH en m, i en m/m,
     SM en m². Le tableau 1 en est tiré pour une section semi-circulaire pleine, 3 l/m²/min et
     5 mm/m ; le calcul le retrouve à 4 % près (le tableau arrondit à 5 cm²). */
  const GAMMA_BAZIN = 0.38;
  function qBazinDemiRonde(sCm2, penteMmM) {
    const S = sCm2 / 1e4, rayon = Math.sqrt(2 * S / PI), RH = S / (PI * rayon);
    return 87 * RH * Math.sqrt(penteMmM / 1000) / (GAMMA_BAZIN + Math.sqrt(RH)) * S * 1000;
  }
  /* Section semi-circulaire (cm²) qui évacue q (l/s) à la pente donnée, par dichotomie. */
  function sectionBazin(qLs, penteMmM) {
    let lo = 0, hi = 20000;
    for (let k = 0; k < 80; k++) {
      const m = (lo + hi) / 2;
      if (qBazinDemiRonde(m, penteMmM) >= qLs) hi = m; else lo = m;
    }
    return hi;
  }
  /* § 5.2.1 : +10 % pour une section carrée ou rectangulaire, +20 % pour un profil triangulaire. */
  const MAJORATION_FORME = { demi_ronde: 1, rectangulaire: 1.10, triangulaire: 1.20 };
  /* Tableau 2 (§ 5.2.1) : gouttières courantes, section (cm²) et surface en plan maximale (m²),
     pour 3 l/m²/min en France métropolitaine et une pente d'au moins 5 mm/m. */
  const GOUTTIERES = [
    { id: "demi_ronde_25", nom: "Gouttière demi-ronde de 25", section: 57, surface: 35, forme: "demi_ronde" },
    { id: "demi_ronde_33", nom: "Gouttière demi-ronde de 33", section: 113, surface: 95, forme: "demi_ronde" },
    { id: "demi_ronde_40", nom: "Gouttière demi-ronde de 40", section: 174, surface: 180, forme: "demi_ronde" },
    { id: "lyonnaise_25", nom: "Gouttière lyonnaise ou flamande de 25", section: 43, surface: 25, forme: "demi_ronde" },
    { id: "lyonnaise_33", nom: "Gouttière lyonnaise ou flamande de 33", section: 100, surface: 85, forme: "demi_ronde" },
    { id: "anglaise_65", nom: "Gouttière à l'anglaise de 65", section: 357, surface: 505, forme: "rectangulaire" },
    { id: "carree_33", nom: "Gouttière carrée de 33", section: 104, surface: 80, forme: "rectangulaire" },
    { id: "carree_40", nom: "Gouttière carrée de 40", section: 157, surface: 140, forme: "rectangulaire" }
  ];
  const GOUT = Object.fromEntries(GOUTTIERES.map(x => [x.id, x]));

  /* ---------- Chéneaux sans pente et chéneaux intérieurs ---------- */

  /* Chéneaux extérieurs sans pente (§ 5.2.2 ; NF EN 12056-3, § 5.1.2 et 5.1.4) :
     QL = 0,9 QN, QN = 2,78e-5 AE^1,25 (semi-circulaire) ou 3,48e-5 AE^1,25 (autres), AE en mm². */
  function qlCheneauExterieur(profil, aeMm2) {
    return 0.9 * (profil === "semi_circulaire" ? 2.78e-5 : 3.48e-5) * Math.pow(aeMm2, 1.25);
  }
  /* Chéneaux intérieurs ou encaissés (§ 5.3) : QL = 0,9 QN, QN = 3,89e-5 AW^1,25, Fd = Fs = 1,
     AW = section sous le franc-bord en mm². */
  function qlCheneauInterieur(awMm2) { return 0.9 * 3.89e-5 * Math.pow(awMm2, 1.25); }
  /* Franc-bord minimal des chéneaux intérieurs et encaissés (NF EN 12056-3, tableau 5), Z en mm. */
  function francBord(z) {
    if (z < 85) return 25;
    if (z <= 250) return 0.3 * z;
    return 75;
  }
  /* Tableau A.1 du DTU (= tableau 6 de la NF EN 12056-3) : coefficient d'évacuation FL selon
     L/W, colonnes [sans pente 0 à 3 mm/m, 4, 6, 8, 10 mm/m]. */
  const LW_A1 = [50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 425, 450, 475, 500];
  const SANS_PENTE_A1 = [1, 0.97, 0.93, 0.90, 0.86, 0.83, 0.80, 0.78, 0.77, 0.75, 0.73, 0.72, 0.70, 0.68, 0.67, 0.65, 0.63, 0.62, 0.60];
  const PENTES_A1 = [4, 6, 8, 10];
  const AVEC_PENTE_A1 = [
    [1, 1, 1, 1], [1.02, 1.04, 1.07, 1.09], [1.03, 1.08, 1.13, 1.18], [1.05, 1.12, 1.20, 1.27], [1.07, 1.17, 1.27, 1.37],
    [1.08, 1.21, 1.33, 1.46]].concat(Array(13).fill([1.10, 1.25, 1.40, 1.55]));
  /* Colonne de pente : sans pente jusqu'à 3 mm/m ; au-delà, la plus forte pente du tableau qui
     ne dépasse pas celle du chéneau. Entre 3 et 4 mm/m le tableau n'a pas de colonne : l'outil
     prend la colonne sans pente (côté sécurité) et le signale. */
  function colonneFL(pente, penteReguliere) {
    if (!(pente > 3) || penteReguliere === false) return -1;
    let c = -1;
    PENTES_A1.forEach((p, k) => { if (pente >= p) c = k; });
    return c;
  }
  /* FL pour un rapport L/W : 1 jusqu'à 50 (chéneau court, § 3.1.9) ; entre deux lignes, la plus
     défavorable des deux ; null au-delà de 500 (hors tableau). */
  function coefficientFL(lw, pente, penteReguliere) {
    if (lw <= 50) return 1;
    if (lw > 500) return null;
    const c = colonneFL(pente, penteReguliere);
    const val = k => c < 0 ? SANS_PENTE_A1[k] : AVEC_PENTE_A1[k][c];
    let k = 0;
    while (LW_A1[k + 1] !== undefined && LW_A1[k + 1] <= lw) k++;
    if (LW_A1[k] === lw || k === LW_A1.length - 1) return val(k);
    return Math.min(val(k), val(k + 1));
  }

  /* Tableau A.2 du DTU (§ 5.3) : coefficient de sécurité sur la pluviométrie des chéneaux
     intérieurs ou encaissés de pente inférieure ou égale à 3 mm/m, selon la surface réceptrice
     AR et L/W. Chaque ligne est écrite comme dans le tableau, de L/W = 500 à L/W = 50, en
     suites "valeur×nombre". */
  const LIGNES_A2 = {
    20: "1.5x9 2x10", 30: "1.5x12 2x7", 40: "1.5x13 2x6", 50: "1.5x14 2x5", 60: "1.5x14 2x5",
    70: "1.5x15 2x4", 80: "1.5x15 2x4", 90: "1x1 1.5x14 2x4", 100: "1x1 1.5x15 2x3", 110: "1x1 1.5x15 2x3",
    120: "1x1 1.5x15 2x3", 130: "1x2 1.5x15 2x2", 140: "1x2 1.5x15 2x2", 150: "1x3 1.5x14 2x2",
    160: "1x3 1.5x14 2x2", 170: "1x3 1.5x14 2x2", 180: "1x3 1.5x14 2x2", 190: "1x3 1.5x14 2x2",
    200: "1x3 1.5x14 2x2", 250: "1x4 1.5x14 2x1", 300: "1x5 1.5x14", 350: "1x6 1.5x13", 400: "1x6 1.5x13",
    450: "1x7 1.5x12", 500: "1x7 1.5x12", 600: "1x8 1.5x11", 700: "1x9 1.5x10", 800: "1x9 1.5x10",
    900: "1x10 1.5x9", 1000: "1x10 1.5x9"
  };
  const SURFACES_A2 = Object.keys(LIGNES_A2).map(Number).sort((a, b) => a - b);
  /* Colonnes rangées de L/W = 50 à 500, comme LW_A1. */
  const TABLEAU_A2 = {};
  for (const s of SURFACES_A2) {
    const v = [];
    for (const suite of LIGNES_A2[s].split(" ")) {
      const [x, n] = suite.split("x");
      for (let k = 0; k < Number(n); k++) v.push(Number(x));
    }
    if (v.length !== 19) throw new Error("tableau A.2, ligne " + s + " : " + v.length + " valeurs");
    TABLEAU_A2[s] = v.reverse();
  }
  /* Colonnes de L/W qui encadrent lw (une seule si lw est dans le tableau ou sous 50). */
  function colonnesA2(lw) {
    if (lw <= 50) return [0];
    let k = 0;
    while (LW_A1[k + 1] !== undefined && LW_A1[k + 1] <= lw) k++;
    return (LW_A1[k] === lw || k === LW_A1.length - 1) ? [k] : [k, k + 1];
  }
  /* Ligne d'une surface : la plus grande surface du tableau qui ne dépasse pas AR (côté sécurité :
     le coefficient baisse quand la surface augmente) ; 20 m² en dessous. */
  function ligneA2(ar) {
    let s = SURFACES_A2[0];
    for (const x of SURFACES_A2) if (x <= ar) s = x;
    return s;
  }
  /* Produit coefficient × surface à retenir dans la colonne k pour le débit de calcul, avec la
     note du tableau A.2 : dans une même colonne, il est admis de prendre la section d'une
     surface supérieure quand elle est plus faible (le changement de coefficient peut la faire
     baisser). */
  function surfacePondereeColonne(ar, k) {
    let ligne = ligneA2(ar), best = TABLEAU_A2[ligne][k] * ar;
    for (const s of SURFACES_A2) if (s > ar && TABLEAU_A2[s][k] * s < best) { best = TABLEAU_A2[s][k] * s; ligne = s; }
    return { produit: best, coef: best / ar, ligne, colonne: LW_A1[k] };
  }
  /* Même produit pour un rapport L/W : entre deux colonnes, la plus défavorable. */
  function surfacePondereeA2(ar, lw) {
    return colonnesA2(lw).map(k => surfacePondereeColonne(ar, k)).reduce((a, b) => b.produit > a.produit ? b : a);
  }
  function coefSecuriteA2(ar, lw) { return Math.max(...colonnesA2(lw).map(k => TABLEAU_A2[ligneA2(ar)][k])); }

  /* Géométrie d'un chéneau (mm). profil : semi_circulaire { diametre }, rectangulaire
     { largeur, hauteur }, trapezoidal { fond, largeurHaut, hauteur }. Rend la section et la
     hauteur d'eau W : jusqu'au débordement pour un chéneau extérieur (NF EN 12056-3, § 5.1.6),
     sous le franc-bord pour un chéneau intérieur (§ 5.2.2, 5.2.5, tableau 5). */
  function geometrieCheneau(ch) {
    const interieur = ch.position === "interieur";
    if (ch.profil === "semi_circulaire") {
      const D = ch.diametre, R = D / 2;
      if (!(D > 0)) return null;
      if (!interieur) return { section: PI * R * R / 2, W: R, Z: R, francBord: 0 };
      const fb = francBord(R), W = R - fb;
      // segment circulaire de hauteur W au fond d'un demi-cercle de rayon R
      const th = 2 * Math.acos((R - W) / R);
      return { section: R * R / 2 * (th - Math.sin(th)), W, Z: R, francBord: fb };
    }
    const Z = ch.hauteur, S = ch.profil === "trapezoidal" ? ch.fond : ch.largeur;
    const T = ch.profil === "trapezoidal" ? ch.largeurHaut : ch.largeur;
    if (!(Z > 0 && S > 0 && T > 0)) return null;
    const fb = interieur ? francBord(Z) : 0, W = Z - fb;
    const largeurW = S + (T - S) * W / Z;
    return { section: (S + largeurW) / 2 * W, W, Z, francBord: fb };
  }

  /* ---------- Collecteurs (§ 5.7) ---------- */

  /* Tableau 8 (§ 5.7, = tableau C.1 de la NF EN 12056-3) : Prandtl-Colebrook, kb = 1 mm,
     remplissage h/d = 0,7, ν = 1,31e-6 m²/s. Le calcul sur la section mouillée (diamètre
     hydraulique 4 RH) retrouve le tableau à 1,4 % près avec les diamètres intérieurs ci-dessous,
     que le texte ne donne pas : ils sont déduits du tableau par calage le 2026-11-29. */
  const KB_COLLECTEUR = 1e-3, NU = 1.31e-6, REMPLISSAGE = 0.7;
  const DN_TABLEAU8 = { 100: 95.9, 125: 115.0, 150: 146.0, 200: 184.0, 225: 219.0, 250: 234.0, 300: 292.0 };
  const DN_COLLECTEURS = Object.keys(DN_TABLEAU8).map(Number);
  function sectionPartielle(dM, hd) {
    const th = 2 * Math.acos(1 - 2 * hd);
    return { aire: dM * dM / 8 * (th - Math.sin(th)), perimetre: dM * th / 2 };
  }
  /* Débit maximal (l/s) et vitesse (m/s) d'un collecteur de diamètre intérieur di (mm) posé à
     la pente donnée (mm/m), rempli à 70 %. */
  function collecteur(di, penteMmM) {
    if (!(di > 0 && penteMmM > 0)) return { q: 0, v: 0 };
    const { aire, perimetre } = sectionPartielle(di / 1000, REMPLISSAGE);
    const Dh = 4 * aire / perimetre, J = penteMmM / 1000;
    const s = Math.sqrt(2 * g * Dh * J);
    const v = -2 * s * Math.log10(KB_COLLECTEUR / (3.71 * Dh) + 2.51 * NU / (Dh * s));
    return { q: v * aire * 1000, v };
  }

  /* ---------- Implantation des terrasses (DTU 43.1 P1-1, § 8.6.1) ---------- */
  /* Rappel du DTU 20.12 : au plus 700 m² par entrée (200 m² sur dalles sur plots), tout point à
     moins de 30 m d'une évacuation (20 m sur dalles sur plots), 30 m au plus entre deux descentes
     d'un chéneau ou caniveau, au moins 2 descentes ou 1 descente et un trop-plein. */
  const IMPLANTATION = { surfaceMax: 700, surfaceMaxDalles: 200, distanceMax: 30, distanceMaxDalles: 20, ecartDescentes: 30 };

  /* ---------- Calcul d'un réseau ---------- */

  const REVETEMENTS_VRD = ["toiture", "toiture_veg", "toiture_gravier"];
  const arr = (x, d) => Math.round(x * Math.pow(10, d)) / Math.pow(10, d);
  const fr = (x, d) => String(arr(x, d == null ? 2 : d)).replace(".", ",");

  /* Le réseau est un arbre par sortie : chaque tronçon va de son nœud amont (côté toiture) à
     son nœud aval (côté sortie). Nœuds : "sortie" (racine, point de rejet vers le VRD),
     "regard" (jonction), "entree" (feuille : entrée d'eaux pluviales, naissance d'une gouttière
     ou d'un chéneau). Voir calculer() pour le détail des champs. */
  function calculer(reseau) {
    const erreurs = [], alertes = [], hypotheses = [], completions = [];
    const alerte = (niveau, texte, source, objet) => alertes.push({ niveau, texte, source, objet });
    const p = reseau.parametres || {};
    const zone = p.zone === "dom" ? "dom" : "metropole";
    if (p.zone && p.zone !== "dom" && p.zone !== "metropole") erreurs.push(`zone inconnue "${p.zone}" : metropole ou dom`);
    if (!p.zone) completions.push("zone : France métropolitaine par défaut");
    const rMin = INTENSITE[zone];
    let r = rMin;
    if (p.r != null) {
      if (!(p.r > 0)) erreurs.push("intensité pluviométrique r invalide");
      else if (p.r < rMin) { alerte("non_conforme", `Intensité de ${fr(p.r, 3)} l/s/m² inférieure au minimum de ${fr(rMin, 3)} l/s/m² : le minimum est retenu`, `${DTU}, § 5.1`); }
      else r = p.r;
    }
    const vent = !!p.vent;
    hypotheses.push(`Intensité pluviométrique ${fr(r, 3)} l/s/m² (${zone === "dom" ? "DOM" : "France métropolitaine"}), coefficient de retardement C = 1 (${DTU}, § 5.1 et 5.3 ; ${EN}, § 4.1).`);
    hypotheses.push(vent
      ? `Vent pris en compte à la demande des pièces du marché : surface A = LR × (BR + HR/2), plus 50 % des murs exposés (${EN}, tableau 3 et § 4.3.4).`
      : `Vent non pris en compte, faute de demande des pièces du marché (${DTU}, § 5.1, note 2) : surfaces en plan.`);
    if (r !== R_TABLEAUX) hypotheses.push(`Tableaux en surface (2, 4 à 7) établis pour 0,05 l/s/m² : surfaces multipliées par ${fr(r / R_TABLEAUX, 3)} avant lecture (le tableau 2 le dit, pas les autres).`);
    hypotheses.push(`Eaux pluviales séparées des eaux usées jusqu'à la sortie du bâtiment (${D601}, § 4.1).`);

    const toitures = Object.fromEntries((reseau.toitures || []).map(t => [t.id, t]));
    const noeuds = {};
    for (const n of reseau.noeuds || []) {
      if (!n.id) { erreurs.push("nœud sans identifiant"); continue; }
      if (noeuds[n.id]) erreurs.push(`nœud "${n.id}" en double`);
      if (!["sortie", "regard", "entree"].includes(n.type)) erreurs.push(`nœud "${n.id}" : type "${n.type}" inconnu (sortie, regard, entree)`);
      noeuds[n.id] = n;
    }
    const troncons = (reseau.troncons || []).map((t, i) => Object.assign({ index: i }, t));
    const avalDe = {}, amontsDe = {};
    for (const t of troncons) {
      if (!noeuds[t.amont] || !noeuds[t.aval]) { erreurs.push(`tronçon ${t.index + 1} : nœud amont "${t.amont}" ou aval "${t.aval}" inconnu`); continue; }
      if (!["descente", "collecteur"].includes(t.type)) erreurs.push(`tronçon ${t.amont} → ${t.aval} : type "${t.type}" inconnu (descente, collecteur)`);
      if (avalDe[t.amont]) erreurs.push(`nœud "${t.amont}" : deux tronçons vers l'aval (le réseau doit être un arbre)`);
      avalDe[t.amont] = t;
      (amontsDe[t.aval] = amontsDe[t.aval] || []).push(t);
    }
    for (const n of Object.values(noeuds)) {
      if (n.type === "sortie" && avalDe[n.id]) erreurs.push(`sortie "${n.id}" : elle ne peut pas avoir de tronçon vers l'aval`);
      if (n.type !== "sortie" && !avalDe[n.id]) erreurs.push(`nœud "${n.id}" : aucun tronçon vers une sortie`);
      if (n.type === "entree" && amontsDe[n.id]) erreurs.push(`entrée "${n.id}" : elle ne peut rien recevoir de l'amont`);
      if (n.type === "regard" && !amontsDe[n.id]) alerte("attention", `Regard "${n.nom || n.id}" sans arrivée`, "", n.id);
    }
    const sortiesIds = Object.values(noeuds).filter(n => n.type === "sortie").map(n => n.id);
    if (!sortiesIds.length) erreurs.push("aucune sortie : le réseau doit aboutir à au moins une sortie vers le VRD");
    if (erreurs.length) return { erreurs, alertes, hypotheses, completions, conforme: false };

    /* 1. Les entrées : surface, débit, ouvrage de collecte. */
    const entrees = {};
    for (const n of Object.values(noeuds)) if (n.type === "entree") entrees[n.id] = calculerEntree(n, toitures[n.toiture], r, vent, alerte, erreurs, completions);
    if (erreurs.length) return { erreurs, alertes, hypotheses, completions, conforme: false };

    /* 2. Cumul de l'amont vers l'aval, puis diamètres du haut vers le bas. */
    const res = {};
    const cycle = new Set();
    function cumul(id) {
      if (cycle.has(id)) { erreurs.push(`boucle au nœud "${id}"`); return { q: 0, surface: 0, entrees: [] }; }
      cycle.add(id);
      const n = noeuds[id];
      let acc = { q: 0, surface: 0, entrees: [] };
      if (n.type === "entree") acc = { q: entrees[id].q, surface: entrees[id].surface, entrees: [id] };
      for (const t of amontsDe[id] || []) {
        const c = cumul(t.amont);
        res[t.index] = { amont: t.amont, aval: t.aval, type: t.type, q: c.q, surface: c.surface, entrees: c.entrees };
        acc.q += c.q; acc.surface += c.surface; acc.entrees = acc.entrees.concat(c.entrees);
      }
      cycle.delete(id);
      return acc;
    }
    const cumulSorties = {};
    for (const s of sortiesIds) cumulSorties[s] = cumul(s);
    if (erreurs.length) return { erreurs, alertes, hypotheses, completions, conforme: false };

    /* Diamètres : un tronçon ne peut être plus petit qu'aucun tronçon amont (§ 4.2 et § 5.7). */
    const fait = {};
    function dimensionner(t) {
      if (fait[t.index]) return res[t.index];
      const amonts = (amontsDe[t.amont] || []).map(dimensionner);
      const dnMin = Math.max(0, ...amonts.map(a => a.dn || 0));
      const o = res[t.index];
      Object.assign(o, dimensionnerTroncon(t, o, noeuds[t.amont], entrees[t.amont], dnMin, r, alerte, completions, noeuds[t.aval]));
      fait[t.index] = true;
      return o;
    }
    troncons.forEach(dimensionner);

    /* 3. Trop-pleins des entrées (§ 5.6 ; NF EN 12056-3, § 7.4). */
    for (const e of Object.values(entrees)) {
      const t = avalDe[e.id], dt = res[t.index];
      if (e.tropPleinRequis && !e.tropPlein) alerte("non_conforme", `${e.nom} : trop-plein nécessaire (${e.tropPleinRequis.motif})`, e.tropPleinRequis.source, e.id);
      if (e.tropPlein && dt.di) {
        const sDescente = PI * dt.di * dt.di / 400;
        const sTp = e.tropPlein.section;
        if (sTp > 0 && sTp < sDescente) alerte("non_conforme", `${e.nom} : trop-plein de ${fr(sTp, 0)} cm², moins que la section de la descente (${fr(sDescente, 0)} cm²)`, `${DTU}, § 5.6`, e.id);
        e.tropPlein.sectionMin = arr(sDescente, 1);
      }
    }

    /* 4. Implantation des terrasses (DTU 43.1 P1-1, § 8.6.1). */
    const resToitures = {};
    for (const t of Object.values(toitures)) {
      const ents = Object.values(entrees).filter(e => e.toiture === t.id);
      const o = { id: t.id, nom: t.nom || t.id, type: t.type, revetement: t.revetement || "toiture", surface: arr(ents.reduce((s, e) => s + e.surfacePlan, 0), 2), entrees: ents.length, controles: [] };
      resToitures[t.id] = o;
      if (t.type !== "terrasse" || !ents.length) continue;   // une toiture sans entrée renseignée ne se contrôle pas encore
      const dalles = t.accessibilite === "dalles_plots";
      const sMax = dalles ? IMPLANTATION.surfaceMaxDalles : IMPLANTATION.surfaceMax;
      const dMax = dalles ? IMPLANTATION.distanceMaxDalles : IMPLANTATION.distanceMax;
      const src = `${D431}, § 8.6.1`;
      for (const e of ents) {
        const ok = e.surfacePlan <= sMax;
        o.controles.push({ controle: `surface par entrée ≤ ${sMax} m²`, valeur: e.surfacePlan, ok, objet: e.id });
        if (!ok) alerte("non_conforme", `${e.nom} : ${fr(e.surfacePlan, 1)} m² collectés, plus que ${sMax} m² par entrée d'eaux pluviales`, src, e.id);
      }
      if (t.distanceMax != null) {
        const ok = t.distanceMax <= dMax;
        o.controles.push({ controle: `tout point à moins de ${dMax} m d'une évacuation`, valeur: t.distanceMax, ok });
        if (!ok) alerte("non_conforme", `${o.nom} : un point est à ${fr(t.distanceMax, 1)} m d'une évacuation, plus que ${dMax} m`, src, t.id);
      } else completions.push(`${o.nom} : distance au point le plus éloigné non saisie, contrôle des ${dMax} m à faire`);
      if (t.ecartDescentes != null) {
        const ok = t.ecartDescentes <= IMPLANTATION.ecartDescentes;
        o.controles.push({ controle: "30 m au plus entre deux descentes d'un chéneau ou caniveau", valeur: t.ecartDescentes, ok });
        if (!ok) alerte("non_conforme", `${o.nom} : ${fr(t.ecartDescentes, 1)} m entre deux descentes du chéneau ou caniveau, plus que 30 m`, src, t.id);
      }
      const ok = ents.length >= 2 || (ents.length === 1 && (!!t.tropPlein || ents.some(e => e.tropPlein)));
      o.controles.push({ controle: "2 descentes, ou 1 descente et un trop-plein", valeur: ents.length, ok });
      if (!ok) alerte("non_conforme", `${o.nom} : ${ents.length} entrée${ents.length > 1 ? "s" : ""} d'eaux pluviales ; il faut 2 descentes, ou 1 descente et un trop-plein`, src, t.id);
    }

    /* 5. Sorties : ce qui part vers le VRD. */
    const sorties = sortiesIds.map(id => {
      const n = noeuds[id], c = cumulSorties[id];
      const arrivees = (amontsDe[id] || []).map(t => res[t.index]);
      const surfaces = Object.fromEntries(REVETEMENTS_VRD.map(k => [k, 0]));
      for (const eid of c.entrees) {
        const e = entrees[eid], k = (toitures[e.toiture] && toitures[e.toiture].revetement) || "toiture";
        surfaces[REVETEMENTS_VRD.includes(k) ? k : "toiture"] += e.surfacePlan;
      }
      for (const k of REVETEMENTS_VRD) surfaces[k] = arr(surfaces[k], 2);
      const dernier = arrivees.length === 1 ? arrivees[0] : null;
      if (arrivees.length > 1) alerte("attention", `${n.nom || id} : ${arrivees.length} tronçons arrivent à la sortie ; un regard les réunit d'habitude avant le rejet`, "", id);
      return { id, nom: n.nom || id, q: arr(c.q, 3), surface: arr(c.surface, 2), surfaces, entrees: c.entrees.length,
        dn: dernier ? dernier.dn : null, di: dernier ? dernier.di : null, pente: dernier && dernier.type === "collecteur" ? dernier.pente : null,
        filEau: n.filEau != null ? n.filEau : null, limite: n.limite || "" };
    });

    const listeTroncons = troncons.map(t => res[t.index]);
    const conforme = !alertes.some(a => a.niveau === "non_conforme");
    return { r, zone, vent, entrees, troncons: listeTroncons, toitures: resToitures, sorties, alertes, erreurs, hypotheses, completions, conforme };
  }

  /* Une entrée : surface de calcul, débit, contrôle de l'ouvrage de collecte.
     Champs : nom, toiture (id), surface (m² en plan), ouvrage ("eep", "gouttiere", "cheneau"),
     vent : { LR, HR, mur } (m, m, m²), tropPlein : { section } (cm²).
     eep : forme ("cylindrique" ou "tronconique"), majore (diamètre majoré, série 43).
     gouttiere : modele (tableau 2) ou forme et section (cm²) ; pente (mm/m) ; naissance (forme).
     cheneau : position ("exterieur", "interieur"), profil et dimensions (mm), longueur
     d'évacuation (m), pente (mm/m), penteReguliere, equerre (changement de direction > 10°),
     contreMur ou entreVersants, naissance (forme). */
  function calculerEntree(n, toiture, r, vent, alerte, erreurs, completions) {
    const nom = n.nom || n.id;
    const S = Number(n.surface);
    if (!(S > 0)) { erreurs.push(`entrée "${n.id}" : surface en plan (m²) manquante ou nulle`); return null; }
    if (n.toiture && !toiture) erreurs.push(`entrée "${n.id}" : toiture "${n.toiture}" inconnue`);
    let A = S;
    if (vent && n.vent) {
      const { LR, HR, mur } = n.vent;
      if (LR > 0 && HR > 0) A += LR * HR / 2;
      if (mur > 0) A += 0.5 * mur;
    } else if (vent) completions.push(`${nom} : dimensions pour le vent (LR, HR, murs exposés) non saisies, surface en plan retenue`);
    const q = r * A * C_RETARDEMENT;
    const aTableaux = A * r / R_TABLEAUX;
    const e = { id: n.id, nom, toiture: n.toiture || null, ouvrage: n.ouvrage || "eep", surfacePlan: S, surface: arr(A, 2), q: arr(q, 4), surfaceTableaux: arr(aTableaux, 2), tropPlein: n.tropPlein || null, controles: [] };
    if (!n.ouvrage) completions.push(`${nom} : ouvrage non précisé, entrée d'eaux pluviales de terrasse par défaut`);
    if (!["eep", "gouttiere", "cheneau"].includes(e.ouvrage)) { erreurs.push(`entrée "${n.id}" : ouvrage "${e.ouvrage}" inconnu (eep, gouttiere, cheneau)`); return e; }

    if (e.ouvrage === "eep") {
      e.forme = n.forme === "tronconique" ? "tronconique" : "cylindrique";
      e.majore = !!n.majore;
      e.tableau6 = !!(toiture && toiture.type === "terrasse" && toiture.accessibilite === "inaccessible" && toiture.maconnerie && aTableaux <= 287);
      if (!n.forme) completions.push(`${nom} : entrée d'eaux pluviales cylindrique par défaut`);
      if (toiture && toiture.type !== "terrasse") alerte("attention", `${nom} : entrée de terrasse sur une toiture de type "${toiture.type}"`, "", n.id);
      return e;
    }

    e.naissance = n.naissance === "tronconique" ? "tronconique" : "cylindrique";
    const pente = n.pente != null ? Number(n.pente) : null;
    e.pente = pente;

    if (e.ouvrage === "gouttiere") {
      if (pente == null) { erreurs.push(`entrée "${n.id}" : pente de la gouttière (mm/m) manquante`); return e; }
      if (pente <= 3) { erreurs.push(`entrée "${n.id}" : gouttière de ${fr(pente, 1)} mm/m, à décrire en chéneau sans pente (§ 5.2.1 : 3 mm/m ou moins)`); return e; }
      if (pente < 5) alerte("non_conforme", `${nom} : pente de ${fr(pente, 1)} mm/m, moins que 5 mm/m`, `${D405}, § 5.1`, n.id);
      const iCalc = pente >= 5 ? 5 : pente; // tableau 1 valable au-delà de 5 mm/m (§ 5.2.1)
      const modele = n.modele ? GOUT[n.modele] : null;
      if (n.modele && !modele) { erreurs.push(`entrée "${n.id}" : gouttière "${n.modele}" inconnue (${GOUTTIERES.map(x => x.id).join(", ")})`); return e; }
      const forme = modele ? modele.forme : (n.forme || "demi_ronde");
      if (!MAJORATION_FORME[forme]) { erreurs.push(`entrée "${n.id}" : forme "${forme}" inconnue (demi_ronde, rectangulaire, triangulaire)`); return e; }
      const section = modele ? modele.section : Number(n.section);
      const requise = sectionBazin(q, iCalc) * MAJORATION_FORME[forme];
      e.gouttiere = { modele: modele ? modele.nom : null, forme, section, sectionRequise: arr(requise, 1), penteCalcul: iCalc };
      if (modele && pente >= 5) {
        const ok = aTableaux <= modele.surface;
        e.controles.push({ controle: `${modele.nom} : ${modele.surface} m² au plus (tableau 2)`, ok });
        if (!ok) alerte("non_conforme", `${nom} : ${fr(aTableaux, 1)} m² pour une ${modele.nom.toLowerCase()}, qui en dessert ${modele.surface} au plus`, `${DTU}, § 5.2.1, tableau 2`, n.id);
      } else {
        if (!(section > 0)) { erreurs.push(`entrée "${n.id}" : section de la gouttière (cm²) manquante`); return e; }
        const ok = section >= requise;
        e.controles.push({ controle: `section ≥ ${fr(requise, 0)} cm² (Bazin)`, ok });
        if (!ok) alerte("non_conforme", `${nom} : gouttière de ${fr(section, 0)} cm², il en faut ${fr(requise, 0)}`, `${DTU}, § 5.2.1`, n.id);
      }
      return e;
    }

    // chéneau
    const ch = Object.assign({}, n, { position: n.position === "interieur" ? "interieur" : "exterieur" });
    if (!["semi_circulaire", "rectangulaire", "trapezoidal"].includes(ch.profil)) { erreurs.push(`entrée "${n.id}" : profil de chéneau "${ch.profil}" inconnu (semi_circulaire, rectangulaire, trapezoidal)`); return e; }
    const geo = geometrieCheneau(ch);
    if (!geo || !(geo.W > 0)) { erreurs.push(`entrée "${n.id}" : dimensions du chéneau (mm) manquantes ou incohérentes`); return e; }
    if (!(n.longueur > 0)) { erreurs.push(`entrée "${n.id}" : longueur d'évacuation du chéneau (m) manquante`); return e; }
    const p = pente == null ? 0 : pente;
    const lw = n.longueur * 1000 / geo.W;
    e.cheneau = { position: ch.position, profil: ch.profil, section: arr(geo.section, 0), W: arr(geo.W, 1), francBord: arr(geo.francBord, 1), LW: arr(lw, 1), pente: p };
    if (ch.position === "interieur") e.tropPleinRequis = { motif: "chéneau intérieur ou encaissé", source: `${EN}, § 7.4` };
    else if (n.contreMur || n.entreVersants) e.tropPleinRequis = { motif: n.contreMur ? "chéneau contre mur" : "chéneau entre deux versants", source: `${DTU}, § 5.6` };

    if (ch.position === "exterieur" && p > 3) {
      // chéneau extérieur avec pente : Bazin, comme une gouttière (§ 5.2.1)
      if (p < 5) alerte("non_conforme", `${nom} : pente de ${fr(p, 1)} mm/m, moins que 5 mm/m`, `${D405}, § 5.1`, n.id);
      const forme = ch.profil === "semi_circulaire" ? "demi_ronde" : "rectangulaire";
      const requise = sectionBazin(q, p >= 5 ? 5 : p) * MAJORATION_FORME[forme] * 100; // mm²
      const ok = geo.section >= requise;
      e.cheneau.methode = "Bazin (§ 5.2.1)";
      e.cheneau.sectionRequise = arr(requise, 0);
      e.controles.push({ controle: `section ≥ ${fr(requise / 100, 0)} cm²`, ok });
      if (!ok) alerte("non_conforme", `${nom} : chéneau de ${fr(geo.section / 100, 0)} cm², il en faut ${fr(requise / 100, 0)}`, `${DTU}, § 5.2.1`, n.id);
      return e;
    }

    const FL = coefficientFL(lw, p, n.penteReguliere);
    if (FL == null) { alerte("non_conforme", `${nom} : L/W = ${fr(lw, 0)}, au-delà du tableau A.1 (500) : ajouter un exutoire`, `${DTU}, annexe A`, n.id); return e; }
    if (p > 3 && p < 4) alerte("attention", `${nom} : pente de ${fr(p, 1)} mm/m, le tableau A.1 n'a pas de colonne entre 3 et 4 mm/m ; coefficient FL pris sans pente`, `${DTU}, annexe A`, n.id);
    e.cheneau.FL = FL;

    if (ch.position === "exterieur") {
      const equerre = n.equerre ? 0.85 : 1;
      const capacite = qlCheneauExterieur(ch.profil, geo.section) * FL * equerre;
      e.cheneau.methode = `QL = 0,9 QN × FL${n.equerre ? " × 0,85" : ""} (§ 5.2.2)`;
      e.cheneau.capacite = arr(capacite, 3);
      e.cheneau.qCalcul = arr(q, 3);
      const ok = capacite >= q - 1e-9;
      e.controles.push({ controle: `capacité ${fr(capacite, 2)} l/s ≥ ${fr(q, 2)} l/s`, ok });
      if (!ok) alerte("non_conforme", `${nom} : chéneau sans pente de ${fr(capacite, 2)} l/s pour ${fr(q, 2)} l/s`, `${DTU}, § 5.2.2 ; ${EN}, § 5.1${n.equerre ? " et 5.1.8" : ""}`, n.id);
      return e;
    }

    // chéneau intérieur ou encaissé (§ 5.3) : FL et coefficient de sécurité sont lus dans la même
    // colonne de L/W ; entre deux colonnes, l'outil retient celle qui laisse le moins de marge.
    if (p > 3 && p <= 4) alerte("attention", `${nom} : pente de ${fr(p, 1)} mm/m ; le § 5.3 traite le coefficient de sécurité jusqu'à 3 mm/m et au-delà de 4 mm/m, pas entre les deux : tableau A.2 appliqué (côté sécurité)`, `${DTU}, § 5.3`, n.id);
    if (p <= 4 && A > 1000) alerte("attention", `${nom} : ${fr(A, 0)} m², au-delà du tableau A.2 (1000 m²) : coefficient de la ligne 1000 m²`, `${DTU}, annexe A`, n.id);
    const c = colonneFL(p, n.penteReguliere);
    const ql = qlCheneauInterieur(geo.section);
    let pire = null;
    for (const k of colonnesA2(lw)) {
      const FLk = c < 0 ? SANS_PENTE_A1[k] : AVEC_PENTE_A1[k][c];
      const w = p <= 4 ? surfacePondereeColonne(A, k) : { produit: A, coef: 1, ligne: null };
      const besoin = r * w.produit, cap = ql * FLk;
      if (!pire || cap / besoin < pire.cap / pire.besoin) pire = { FL: FLk, coef: w.coef, ligne: w.ligne, besoin, cap };
    }
    const coef = pire.coef, ligne = pire.ligne, qCalcul = pire.besoin, capacite = pire.cap;
    e.cheneau.FL = pire.FL;
    e.cheneau.methode = "QL = 0,9 × 3,89e-5 AW^1,25 × FL (§ 5.3)";
    e.cheneau.coefSecurite = arr(coef, 3);
    e.cheneau.ligneA2 = ligne;
    e.cheneau.qCalcul = arr(qCalcul, 3);
    e.cheneau.capacite = arr(capacite, 3);
    const ok = capacite >= qCalcul - 1e-9;
    e.controles.push({ controle: `capacité ${fr(capacite, 2)} l/s ≥ ${fr(qCalcul, 2)} l/s`, ok });
    if (!ok) alerte("non_conforme", `${nom} : chéneau intérieur de ${fr(capacite, 2)} l/s pour ${fr(qCalcul, 2)} l/s (coefficient de sécurité ${fr(coef, 2)})`, `${DTU}, § 5.3, tableau A.2`, n.id);
    return e;
  }

  /* Un tronçon : méthode, diamètre (imposé ou choisi), capacité, contrôles.
     Champs : type ("descente", "collecteur"), dn (mm, diamètre nominal), di (mm, diamètre
     intérieur ; par défaut le DN pour une descente, la valeur déduite du tableau 8 pour un
     collecteur), section ("ronde" ou "rectangulaire" avec a et b en mm, descentes), pente (mm/m,
     collecteurs), longueur (m). */
  function dimensionnerTroncon(t, o, noeudAmont, entree, dnMin, r, alerte, completions, noeudAval) {
    const lib = `${t.type === "descente" ? "Descente" : "Collecteur"} ${noeudAmont.nom || t.amont} → ${(noeudAval && noeudAval.nom) || t.aval}`;
    const out = { lib, pente: t.pente != null ? Number(t.pente) : null, longueur: t.longueur != null ? Number(t.longueur) : null, controles: [] };
    const q = o.q;
    const sousEntree = t.type === "descente" && noeudAmont.type === "entree";
    const rect = t.type === "descente" && t.section === "rectangulaire" && t.a > 0 && t.b > 0;

    let methode, catalogue, admissible;
    const paragraphe = t.type === "collecteur" ? "§ 5.7" : sousEntree && entree.ouvrage === "eep" ? "§ 5.5" : "§ 5.4";
    if (t.type === "collecteur") {
      if (!(out.pente > 0)) { alerte("non_conforme", `${lib} : pente (mm/m) manquante`, `${DTU}, § 5.7`, t.amont); out.pente = null; }
      else if (out.pente < 5 || out.pente > 50) alerte("attention", `${lib} : pente de ${fr(out.pente, 1)} mm/m, hors du tableau 8 (5 à 50 mm/m) : calcul par la formule`, `${DTU}, § 5.7`, t.amont);
      methode = "Prandtl-Colebrook, kb 1 mm, h/d 70 % (§ 5.7, tableau 8)";
      catalogue = DN_COLLECTEURS.map(dn => ({ dn, di: DN_TABLEAU8[dn] }));
      admissible = di => { const c = collecteur(di, out.pente || 0); return { ok: c.q >= q - 1e-9, capacite: c.q, vitesse: c.v }; };
    } else if (sousEntree && entree.ouvrage === "eep") {
      const t6 = entree.tableau6;
      methode = t6 ? "surface par DEP, tableau 6 (§ 5.5)" : `surface par EEP et DEP, tableau 7, ${entree.forme}${entree.majore ? ", diamètre majoré" : ""} (§ 5.5)`;
      const lignes = t6 ? TABLEAU6.map(l => l[0]) : TABLEAU7.filter(l => l[colonneT7(entree.forme, entree.majore)] != null).map(l => l[0] * 10);
      catalogue = lignes.map(d => ({ dn: d, di: d }));
      admissible = di => {
        let s = t6 ? surfaceTableau6(di) : surfaceEEP(di, entree.forme, entree.majore);
        if (s != null && rect) s *= 0.9; // DEP carrée ou rectangulaire : -10 % (§ 5.5)
        return { ok: s != null && entree.surfaceTableaux <= s + 1e-9, capacite: s, unite: "m²" };
      };
    } else {
      methode = sousEntree ? "débit de la descente (tableau 3) et surface de la naissance (tableaux 4 et 5), § 5.4" : "débit cumulé, tableau 3 (§ 5.4.1, regroupement de descentes)";
      catalogue = DI_TABLEAU3.map(d => ({ dn: d, di: d }));
      admissible = di => {
        const qmax = qDescente(di);
        let ok = qmax >= q - 1e-9, sNaiss = null;
        if (sousEntree) {
          sNaiss = surfaceNaissance(di, entree.naissance);
          ok = ok && sNaiss != null && entree.surfaceTableaux <= sNaiss + 1e-9;
        }
        return { ok, capacite: qmax, surfaceNaissance: sNaiss };
      };
    }
    out.methode = methode;

    let dn = t.dn != null ? Number(t.dn) : null;
    let di = t.di != null ? Number(t.di) : null;
    if (rect) { di = diEquivalent(t.a, t.b); dn = dn || Math.round(di); }
    if (dn == null && di == null) {
      const choix = catalogue.find(c => c.dn >= dnMin && admissible(c.di).ok);
      if (choix) { dn = choix.dn; di = choix.di; out.choisi = true; completions.push(`${lib} : DN ${dn} choisi par l'outil`); }
      else {
        const plusGrand = catalogue[catalogue.length - 1];
        dn = Math.max(plusGrand.dn, dnMin); di = plusGrand.dn >= dnMin ? plusGrand.di : dnMin; out.choisi = true;
        alerte("non_conforme", `${lib} : aucun diamètre du tableau ne suffit (${fr(q, 2)} l/s) : imposer un diamètre ou partager le débit`, `${DTU}, ${paragraphe}`, t.amont);
      }
    } else {
      if (dn == null) dn = Math.round(di);
      if (di == null) {
        di = t.type === "collecteur" && DN_TABLEAU8[dn] ? DN_TABLEAU8[dn] : dn;
        completions.push(t.type === "collecteur" && DN_TABLEAU8[dn]
          ? `${lib} : diamètre intérieur ${di} mm, déduit du tableau 8 pour le DN ${dn} (le texte ne le donne pas)`
          : `${lib} : diamètre intérieur pris égal au DN ${dn} : saisir le diamètre intérieur réel du tube`);
      }
    }
    out.dn = dn; out.di = arr(di, 1);
    const a = admissible(di);
    out.capacite = a.capacite != null ? arr(a.capacite, a.unite ? 1 : 3) : null;
    out.uniteCapacite = a.unite || "l/s";
    if (a.vitesse != null) out.vitesse = arr(a.vitesse, 2);
    if (a.surfaceNaissance !== undefined) out.surfaceNaissance = a.surfaceNaissance;
    out.taux = a.unite ? (a.capacite ? arr(entree.surfaceTableaux / a.capacite, 3) : null) : (a.capacite ? arr(q / a.capacite, 3) : null);
    out.controles.push({ controle: methode, ok: a.ok });
    if (!a.ok && !(out.choisi && dn === catalogue[catalogue.length - 1].dn)) {
      const detail = a.unite ? `${fr(entree.surfaceTableaux, 1)} m² pour ${a.capacite == null ? "un diamètre hors tableau" : fr(a.capacite, 0) + " m² admis"}`
        : sousEntree && a.surfaceNaissance != null && entree.surfaceTableaux > a.surfaceNaissance ? `naissance de ${a.surfaceNaissance} m² pour ${fr(entree.surfaceTableaux, 1)} m²`
        : `${fr(q, 2)} l/s pour ${fr(a.capacite, 2)} l/s admis`;
      alerte("non_conforme", `${lib}, DN ${dn} : insuffisant, ${detail}`, `${DTU}, ${paragraphe}`, t.amont);
    }
    if (dn < dnMin) {
      out.controles.push({ controle: `DN ≥ ${dnMin} (pas de réduction vers l'aval)`, ok: false });
      alerte("non_conforme", `${lib} : DN ${dn}, plus petit qu'un tronçon amont (DN ${dnMin})`, `${DTU}, ${t.type === "collecteur" ? "§ 5.7" : "§ 4.2"}`, t.amont);
    }
    if (t.type === "descente" && dn < 75) alerte("attention", `${lib} : DN ${dn}, sous le DN 75 : tenir compte du risque d'obstruction`, `${EN}, § 6.1.3`, t.amont);
    return out;
  }

  const API = {
    INTENSITE, C_RETARDEMENT, R_TABLEAUX, DI_TABLEAU3, TABLEAU4, TABLEAU5, TABLEAU6, TABLEAU7, GOUTTIERES,
    LW_A1, SANS_PENTE_A1, AVEC_PENTE_A1, TABLEAU_A2, SURFACES_A2, DN_TABLEAU8, IMPLANTATION, REVETEMENTS_VRD,
    SOURCES: { DTU, EN, D431, D405, D601 },
    TABLEAU3, qWylyEaton, qDescente, diEquivalent, surfaceNaissance, surfaceEEP, surfaceTableau6, qBazinDemiRonde, sectionBazin,
    qlCheneauExterieur, qlCheneauInterieur, francBord, coefficientFL, coefSecuriteA2, surfacePondereeA2,
    geometrieCheneau, collecteur, calculer
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else racine.DTU6011P3 = API;
})(typeof window !== "undefined" ? window : this);
