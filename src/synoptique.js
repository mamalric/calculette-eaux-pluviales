/* Synoptique de saisie, repris de la Calculette Eau froide le 2026-11-29 (textes adaptés aux eaux
   pluviales : la racine est la sortie vers le VRD, les feuilles sont les entrées d'eau).
   Éditeur graphique d'un réseau ramifié, en SVG, commun aux calculettes
   CVC et VRD. Il ne calcule rien : il dessine le réseau qu'on lui donne, avec les étiquettes et
   les couleurs que la page lui fournit, et rend la main à la page à chaque modification.

   Règles du tracé (demande de Marius du 2026-11-28) :
   - un tronçon est un trait droit, de nœud à nœud, horizontal ou vertical ; un coude est un nœud ;
   - on trace soi-même, à angle droit, sur une grille aimantée : on part d'un nœud, ou d'un
     tronçon (un nœud y est posé), et chaque clic pose le nœud suivant ;
   - un nœud en bout de ligne peut devenir un logement, un équipement ou un groupe d'appareils
     (un bâtiment en VRD) : sa boîte se place au-delà du point, dans le sens du trait ;
   - rien ne se chevauche : un trait, une boîte ou un déplacement qui croiserait ou frôlerait un
     autre élément est refusé, et les étiquettes se placent là où il y a de la place.
   Gestes : outil Sélection (clic pour sélectionner, glisser un nœud pour le déplacer avec ce qu'il
   alimente, dans l'axe de son tronçon, glisser le fond pour se déplacer), outil Tracer, molette
   pour zoomer, Suppr pour supprimer, Échap pour arrêter un tracé.
   Les bandes horizontales sont les niveaux : un nœud prend le niveau de la bande où il est. Une
   bande s'agrandit en glissant son bord haut (demande du 2026-11-29 : autant de piquages qu'on
   veut sur un niveau) ; sa hauteur dessinée (etages[i].hs) n'a rien à voir avec l'altitude. */
(function (racine) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const H = 150;                  // hauteur par défaut d'une bande de niveau, en unités du dessin
  const H_MIN = 80;
  const GRILLE = 10;
  const GROUPE = { l: 132, h: 44 };
  const SEUL = { l: 112, h: 32 };   // un appareil seul (un WC, un lavabo...)
  const L_MIN = 20;               // longueur minimale d'un trait
  const M = { trait: 10, boite: 8, point: 8, boites: 10, points: 12 };     // distances minimales
  const VERSION = 3;              // version du tracé (positions des nœuds)

  function el(nom, attrs, parent) {
    const e = document.createElementNS(NS, nom);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  const arrondi = v => Math.round(v / GRILLE) * GRILLE;
  // Rectangles { x0, y0, x1, y1 } et distance entre deux rectangles (0 s'ils se touchent)
  const rect = (x0, y0, x1, y1) => ({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  const dist = (a, b) => Math.hypot(Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1)));
  const recouvre = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  /* Segment [p, q] raccourci de d du côté de p (pour ne pas compter le nœud partagé). */
  function raccourci(p, q, d) {
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l <= d + 1e-9) return null;
    const k = d / l;
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  }

  class Synoptique {
    /* options : reseau() rend le réseau courant ; modifie() est appelé après une modification ;
       selection(sel) après un changement de sélection ; etiquette(troncon) rend
       { lignes: [..], niveau } ; etatNoeud(noeud) rend { niveau, texte } ; resume(noeud) rend le
       texte court d'un groupe ; nouveauGroupe(n), nouveauNoeud(n), nouveauTroncon(t, de, vers)
       complètent un élément neuf ; critique() rend { troncons: Set, noeud } ou null ;
       coloration() rend { troncons: {id: couleur}, noeuds: {id: couleur} } ou null ;
       barre : élément des boutons [data-outil] et [data-action] ; aide : élément du texte d'aide ;
       nomGroupe : "logement" ou "bâtiment". */
    constructor(svg, options) {
      this.svg = svg; this.o = options;
      this.mode = "selection";
      this.sel = null;          // { type: "noeud" | "troncon", id }
      this.vue = { x: -60, y: -500, l: 1000, h: 560 };
      this.depart = null;       // nœud de départ du tracé en cours
      this.apercu = null;       // { q, raison } : point visé par le tracé
      this.geste = null;
      this.raison = "";
      svg.setAttribute("tabindex", "0");
      svg.addEventListener("pointerdown", e => this.appui(e));
      svg.addEventListener("pointermove", e => this.glisse(e));
      svg.addEventListener("pointerup", e => this.relache(e));
      svg.addEventListener("pointercancel", () => { this.geste = null; });
      svg.addEventListener("pointerleave", () => { if (this.apercu) { this.apercu = null; this.dessiner(); } });
      svg.addEventListener("dblclick", () => { if (this.mode === "tracer") this.arreterTrace(); });
      svg.addEventListener("contextmenu", e => { if (this.mode === "tracer" && this.depart) { e.preventDefault(); this.arreterTrace(); } });
      svg.addEventListener("wheel", e => this.molette(e), { passive: false });
      // Échap et Suppr marchent même quand le focus est resté sur un bouton de la barre
      document.addEventListener("keydown", e => this.clavier(e));
      const b = options.barre;
      if (b) {
        b.querySelectorAll("[data-outil]").forEach(x => x.addEventListener("click", () => this.choisirMode(x.dataset.outil)));
        b.querySelectorAll("[data-action]").forEach(x => x.addEventListener("click", () => this.action(x.dataset.action)));
      }
      new ResizeObserver(() => this.dessiner()).observe(svg);
    }

    get reseau() { return this.o.reseau(); }
    nbNiveaux() { return Math.max(1, (this.reseau.parametres.etages || []).length); }
    hNiv(i) { const e = (this.reseau.parametres.etages || [])[i]; return e && e.hs >= H_MIN ? e.hs : H; }
    basNiv(i) { let s = 0; for (let k = 0; k < i; k++) s += this.hNiv(k); return -s; }
    hautTotal() { return -this.basNiv(this.nbNiveaux()); }
    yNiveau(i) { return this.basNiv(i) - this.hNiv(i) / 2; }
    niveauDe(y) {
      const n = this.nbNiveaux();
      for (let i = 0; i < n; i++) if (y >= this.basNiv(i + 1)) return i;
      return n - 1;
    }
    point(e) {
      const p = this.svg.createSVGPoint();
      p.x = e.clientX; p.y = e.clientY;
      return p.matrixTransform(this.svg.getScreenCTM().inverse());
    }
    noeud(id) { return this.reseau.noeuds.find(n => n.id === id); }
    troncon(id) { return this.reseau.troncons.find(t => t.id === id); }
    amont(id) { return this.reseau.troncons.find(t => t.vers === id) || null; }
    aval(id) { return this.reseau.troncons.filter(t => t.de === id); }
    nouvelId(prefixe, liste) {
      let max = 0;
      for (const x of liste) { const m = /^\D*(\d+)$/.exec(x.id); if (m) max = Math.max(max, +m[1]); }
      return prefixe + (max + 1);
    }

    /* ---------------- géométrie */
    pos(pos, id) { return (pos && pos[id]) || this.noeud(id); }
    /* Sens d'arrivée sur un nœud (vecteur unitaire depuis son amont), { x: 1, y: 0 } par défaut. */
    sens(id, pos) {
      const t = this.amont(id);
      if (!t) return { x: 1, y: 0 };
      const a = this.pos(pos, t.de), b = this.pos(pos, id);
      const dx = b.x - a.x, dy = b.y - a.y;
      return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) };
    }
    /* Boîte d'un groupe : au-delà du point d'arrivée, dans le sens du trait. */
    boite(n, pos) {
      const p = this.pos(pos, n.id), s = this.sens(n.id, pos), d = n.seul ? SEUL : GROUPE, L = d.l, h = d.h;
      if (s.x > 0) return rect(p.x, p.y - h / 2, p.x + L, p.y + h / 2);
      if (s.x < 0) return rect(p.x - L, p.y - h / 2, p.x, p.y + h / 2);
      if (s.y < 0) return rect(p.x - L / 2, p.y - h, p.x + L / 2, p.y);
      return rect(p.x - L / 2, p.y, p.x + L / 2, p.y + h);
    }
    /* Emprise d'un élément pour les contrôles de chevauchement. */
    emprise(n, pos) {
      const p = this.pos(pos, n.id);
      if (n.type === "groupe") return this.boite(n, pos);
      if (n.type === "source") return rect(p.x - 13, p.y - 13, p.x + 13, p.y + 13);
      return rect(p.x - 6, p.y - 6, p.x + 6, p.y + 6);
    }

    /* Contrôle de chevauchement. pos : positions modifiées ({id: {x, y}}) ; extra : tronçon et
       nœud provisoires (tracé en cours) ; touches : ensemble des ids (nœuds "N:", tronçons "T:")
       à contrôler contre tout le reste. Rend la raison du refus, ou "" si tout va bien.
       Seul un chevauchement nouveau est refusé : ce qui se chevauchait déjà (ancien fichier) ne
       bloque pas les modifications. */
    conflit(pos, touches, extra) {
      const avant = new Set(this.conflits(null, touches).map(c => c.cle));
      const apres = this.conflits(pos, touches, extra).find(c => !avant.has(c.cle));
      return apres ? apres.texte : "";
    }
    /* Tous les chevauchements entre les éléments touchés et le reste : [{ cle, texte, ids }]. */
    conflits(pos, touches, extra) {
      const liste = [];
      const res = this.reseau;
      const noeuds = res.noeuds.concat(extra && extra.noeud ? [extra.noeud] : []);
      const troncons = res.troncons.concat(extra && extra.troncon ? [extra.troncon] : []);
      const P = id => (extra && extra.noeud && extra.noeud.id === id) ? extra.noeud : this.pos(pos, id);
      const posX = Object.assign({}, pos || {}, extra && extra.noeud ? { [extra.noeud.id]: extra.noeud } : {});
      const nomN = n => n.nom ? "de " + n.nom : n.type === "groupe" ? "d'une " + (this.o.nomGroupe || "logement") : n.type === "source" ? "de la sortie" : "d'un nœud";
      const items = [];
      for (const t of troncons) {
        const a = P(t.de), b = P(t.vers);
        if (!a || !b) continue;
        items.push({ cle: "T:" + t.id, type: "trait", t, a, b, r: rect(a.x, a.y, b.x, b.y), nom: "du tronçon " + t.id });
      }
      for (const n of noeuds) items.push({ cle: "N:" + n.id, type: n.type === "groupe" ? "boite" : n.type === "source" ? "boite" : "point", n, r: this.emprise(n, posX), nom: nomN(n) });
      const lies = (i, j) => {   // un trait et ses deux extrémités ne se contrôlent pas entre eux
        if (i.type === "trait" && j.n) return i.t.de === j.n.id || i.t.vers === j.n.id;
        if (j.type === "trait" && i.n) return j.t.de === i.n.id || j.t.vers === i.n.id;
        return false;
      };
      const commun = (i, j) => [i.t.de, i.t.vers].find(id => id === j.t.de || id === j.t.vers);
      for (const i of items) {
        if (!touches.has(i.cle)) continue;
        for (const j of items) {
          if (i === j || (touches.has(j.cle) && j.cle < i.cle) || lies(i, j)) continue;
          let d, m;
          if (i.type === "trait" && j.type === "trait") {
            const c = commun(i, j);
            if (c) {
              // deux traits d'un même nœud : on les compare loin du nœud ; ils ne doivent pas se superposer
              const pc = P(c), ai = i.t.de === c ? i.b : i.a, aj = j.t.de === c ? j.b : j.a;
              const ri = raccourci(pc, ai, M.trait), rj = raccourci(pc, aj, M.trait);
              if (!ri || !rj) continue;
              d = dist(rect(ri.x, ri.y, ai.x, ai.y), rect(rj.x, rj.y, aj.x, aj.y)); m = 1;
            } else { d = dist(i.r, j.r); m = M.trait; }
          } else if (i.type === "trait" || j.type === "trait") { d = dist(i.r, j.r); m = (i.type === "point" || j.type === "point") ? M.point : M.boite; }
          else { d = dist(i.r, j.r); m = (i.type === "point" && j.type === "point") ? M.points : M.boites; }
          if (d < m - 1e-6) liste.push({ cle: [i.cle, j.cle].sort().join("|"), ids: [i.cle, j.cle], texte: `Trop près ${j.nom}${d === 0 ? " (ils se touchent)" : ""}.` });
        }
      }
      return liste;
    }
    /* Éléments qui se chevauchent déjà, ou logement placé au milieu d'une ligne (ancien tracé). */
    anomalies() {
      const res = this.reseau, tout = new Set();
      for (const t of res.troncons) tout.add("T:" + t.id);
      for (const n of res.noeuds) tout.add("N:" + n.id);
      const ids = new Set();
      for (const c of this.conflits(null, tout)) for (const k of c.ids) ids.add(k);
      for (const n of res.noeuds) if (n.type === "groupe" && this.aval(n.id).length) ids.add("N:" + n.id);
      return ids;
    }
    /* Ce qui bouge quand on glisse un nœud : lui, et tout ce qu'il alimente, sauf la suite de la
       ligne sur laquelle il se trouve (un piquage glisse le long de sa colonne, qui reste en place). */
    deplacement(id) {
      const n = this.noeud(id), t = n && this.amont(id), a = t && this.noeud(t.de);
      if (!n || n.type === "source" || !a) return null;
      const axe = a.x === n.x ? "y" : a.y === n.y ? "x" : null;
      if (!axe) return null;
      const autre = axe === "x" ? "y" : "x", sgn = Math.sign(n[axe] - a[axe]) || 1;
      let suite = null;
      for (const s of this.aval(id)) {
        const c = this.noeud(s.vers);
        if (c && c[autre] === n[autre] && Math.sign(c[axe] - n[axe]) === sgn) { suite = c; break; }
      }
      const ids = new Set([id]);
      for (const s of this.aval(id)) if (!suite || s.vers !== suite.id) for (const k of this.sousArbre(s.vers)) ids.add(k);
      const base = {};
      for (const k of ids) { const m = this.noeud(k); base[k] = { x: m.x, y: m.y }; }
      const lim = [a[axe] + sgn * L_MIN, suite ? suite[axe] - sgn * L_MIN : sgn * Infinity].sort((u, v) => u - v);
      return { ids, base, axe, n, lim };
    }

    /* ---------------- disposition d'un réseau reçu sans coordonnées (pilotage par une IA).
       Le premier fils d'un autre niveau reste dans la colonne de son père : colonne montante
       droite. Les fils du même niveau : un bout de ligne à gauche si la place est libre, un autre
       juste en dessous quand rien n'arrive par le bas, les suivants à droite, dans la première
       colonne libre du niveau ; le dernier sur le trait, les autres une voie plus bas pour que le
       trait commun passe au-dessus d'eux. Les bandes de niveau s'agrandissent pour loger les
       voies. Un tronçon en L reçoit un coude : il garde son id et sa longueur jusqu'au nœud qu'il
       dessert, un tronçon de longueur nulle fait le retour. Rend le nombre de coudes ajoutés. */
    disposer() {
      const res = this.reseau, PAS = 180, VOIE = 40, GAUCHE = 40;
      const parId = Object.fromEntries(res.noeuds.map(n => [n.id, n]));
      const fils = {}; for (const n of res.noeuds) fils[n.id] = [];
      for (const t of res.troncons) if (fils[t.de] && parId[t.vers]) fils[t.de].push(parId[t.vers]);
      const niv = n => n.etage || 0, feuille = n => !fils[n.id].length;
      const pos = {}, occ = new Set(), voieMax = {};
      const prendre = (c, l) => occ.add(l + ":" + c), pris = (c, l) => occ.has(l + ":" + c);
      const entre = (a, b) => { const o = []; for (let l = Math.min(a, b) + 1; l < Math.max(a, b); l++) o.push(l); return o; };
      const mettre = (n, c, voie, dx = 0) => { pos[n.id] = { c, voie, dx }; prendre(c, niv(n)); voieMax[niv(n)] = Math.max(voieMax[niv(n)] || 0, voie); };
      // parBas : le nœud est atteint par un trait qui monte vers lui dans sa colonne
      const placer = (n, c, voie, parBas) => {
        if (pos[n.id]) return;
        mettre(n, c, voie);
        const meme = fils[n.id].filter(m => niv(m) === niv(n)).sort((a, b) => feuille(b) - feuille(a));
        const [haut, ...autres] = fils[n.id].filter(m => niv(m) !== niv(n));
        if (haut) {   // colonne montante (ou descendante) droite : les niveaux traversés sont pris
          for (const l of entre(niv(n), niv(haut))) prendre(c, l);
          placer(haut, c, 0, niv(haut) > niv(n));
        }
        const droite = [...autres];
        let gauche = false, dessous = false;
        for (const m of meme) {
          if (feuille(m) && !gauche && !pris(c - 1, niv(n))) { gauche = true; mettre(m, c, voie, -GAUCHE); prendre(c - 1, niv(n)); continue; }
          if (feuille(m) && !dessous && !parBas && !(haut && niv(haut) < niv(n))) { dessous = true; mettre(m, c, voie + 1); continue; }
          droite.push(m);
        }
        let k = c;
        droite.forEach((m, i) => {
          const traverses = entre(niv(n), niv(m));
          do k++; while ([niv(n), niv(m), ...traverses].some(l => pris(k, l)));
          for (const l of traverses) prendre(k, l);
          prendre(k, niv(n));
          placer(m, k, niv(m) !== niv(n) ? 0 : i < droite.length - 1 ? voie + 1 : voie, niv(m) > niv(n));
        });
      };
      const fin = () => Math.max(-1, ...Object.values(pos).map(p => p.c));
      for (const s of res.noeuds.filter(n => n.type === "source")) placer(s, fin() < 0 ? 0 : fin() + 2, 0, false);
      for (const n of res.noeuds) if (!pos[n.id]) placer(n, fin() + 2, 0, false);   // nœuds isolés
      // bandes : la voie 0 au milieu de la bande, ou en haut quand des voies s'ajoutent dessous
      const etages = res.parametres.etages || (res.parametres.etages = [{ nom: "RDC", altitude: 0 }]);
      for (const [l, m] of Object.entries(voieMax)) if (m > 0 && etages[l]) etages[l].hs = Math.max(this.hNiv(+l), arrondi(60 + m * VOIE + GROUPE.h + 20));
      for (const n of res.noeuds) {
        const p = pos[n.id], l = niv(n), m = voieMax[l] || 0;
        n.x = p.c * PAS + p.dx;
        n.y = m > 0 ? this.basNiv(l) - this.hNiv(l) + 60 + p.voie * VOIE : this.yNiveau(l);
      }
      // coudes
      let coudes = 0;
      for (const t of res.troncons.slice()) {
        const a = parId[t.de], b = parId[t.vers];
        if (!a || !b || a.x === b.x || a.y === b.y) continue;
        const c = { id: this.nouvelId("N", res.noeuds), type: "noeud", nom: "", x: b.x, y: a.y, etage: niv(a), hauteur: Number(a.hauteur) || 0 };
        res.noeuds.push(c); parId[c.id] = c;
        res.troncons.push({ id: this.nouvelId("T", res.troncons), de: a.id, vers: c.id, longueur: 0, ...(t.materiau ? { materiau: t.materiau } : {}), coude: true });
        t.de = c.id; coudes++;
      }
      res.trace = VERSION;
      return coudes;
    }

    /* ---------------- reprise des anciens fichiers : traits droits, boîtes au bout du trait */
    normaliser() {
      const res = this.reseau;
      if ((res.trace || 0) >= VERSION) return;
      // Groupes : la position était le centre de la boîte ; elle devient le point d'arrivée.
      for (const n of res.noeuds) {
        n.x = Number(n.x) || 0; n.y = Number(n.y) || 0;
        if (n.type !== "groupe") continue;
        const t = this.amont(n.id), a = t && this.noeud(t.de);
        if (!a) continue;
        if (a.y === n.y) n.x += a.x < n.x ? -GROUPE.l / 2 : GROUPE.l / 2;
        else if (a.x === n.x) n.y += a.y < n.y ? -GROUPE.h / 2 : GROUPE.h / 2;
        else n.y += a.y < n.y ? -GROUPE.h / 2 : GROUPE.h / 2;   // arrivée verticale (ancien tracé en L)
      }
      // Traits en L : un coude devient un nœud (le premier trait garde la longueur)
      for (const t of res.troncons.slice()) {
        const a = this.noeud(t.de), b = this.noeud(t.vers);
        if (!a || !b || a.x === b.x || a.y === b.y) continue;
        const c = { id: this.nouvelId("N", res.noeuds), type: "noeud", nom: "", x: b.x, y: a.y, etage: a.etage || 0, hauteur: Number(a.hauteur) || 0 };
        res.noeuds.push(c);
        const t2 = { ...t, id: this.nouvelId("T", res.troncons), de: c.id, vers: b.id, longueur: 0 };
        delete t2.debitForce;
        t.vers = c.id;
        res.troncons.push(t2);
      }
      for (const n of res.noeuds) n.etage = this.niveauDe(n.y);
      res.trace = VERSION;
    }

    /* ---------------- modes et actions */
    choisirMode(mode) {
      this.mode = mode === "tracer" ? "tracer" : "selection";
      this.depart = null; this.apercu = null; this.raison = "";
      if (this.mode === "tracer" && this.sel && this.sel.type === "noeud") {
        const n = this.noeud(this.sel.id);
        if (n && n.type !== "groupe") this.depart = n.id;
      }
      this.dessiner();
    }
    arreterTrace() {
      if (this.depart) { this.sel = { type: "noeud", id: this.depart }; this.depart = null; this.apercu = null; this.dessiner(); if (this.o.selection) this.o.selection(this.sel); }
      else this.choisirMode("selection");
    }
    selectionner(sel) {
      this.sel = sel;
      this.dessiner();
      if (this.o.selection) this.o.selection(sel);
    }
    possibles() {
      const sel = this.sel, n = sel && sel.type === "noeud" ? this.noeud(sel.id) : null;
      const nomG = this.o.nomGroupe || "logement";
      const seul = !n ? { ok: false, raison: "Sélectionnez un nœud en bout de ligne pour en faire un appareil seul." }
        : n.type !== "noeud" ? { ok: false, raison: n.type === "groupe" ? "C'est déjà un groupe d'appareils." : "La sortie reste telle quelle." }
        : this.aval(n.id).length ? { ok: false, raison: "D'autres éléments se raccordent à ce nœud : seul un nœud en bout de ligne devient un appareil seul." } : { ok: true };
      return {
        seul, compteur: { ok: true },
        inserer: sel && sel.type === "troncon" ? { ok: true } : { ok: false, raison: "Sélectionnez un tronçon : le nœud se pose en son milieu." },
        groupe: !n ? { ok: false, raison: `Sélectionnez un nœud en bout de ligne pour en faire une ${nomG}.` }
          : n.type !== "noeud" ? { ok: false, raison: n.type === "groupe" ? `C'est déjà une ${nomG}.` : "La sortie reste telle quelle." }
          : this.aval(n.id).length ? { ok: false, raison: `D'autres éléments se raccordent à ce nœud : seul un nœud en bout de ligne devient une ${nomG}.` }
          : { ok: true }
      };
    }
    action(a) {
      const p = this.possibles()[a];
      if (!p) return;
      if (!p.ok) { if (this.o.message) this.o.message(p.raison); return; }
      if (a === "inserer") {
        const t = this.troncon(this.sel.id), A = this.noeud(t.de), B = this.noeud(t.vers);
        const q = A.x === B.x ? { x: A.x, y: arrondi((A.y + B.y) / 2) } : { x: arrondi((A.x + B.x) / 2), y: A.y };
        const n = this.couper(t, q);
        if (n) this.selectionner({ type: "noeud", id: n.id });
        this.o.modifie();
      } else if (a === "groupe") this.transformer(this.sel.id, "groupe");
    }
    /* Change un nœud en bout de ligne en groupe (ou l'inverse) ; contrôle la place de la boîte. */
    transformer(id, type) {
      const n = this.noeud(id);
      if (!n || n.type === type) return true;
      if (type === "groupe") {
        if (this.aval(id).length) { if (this.o.message) this.o.message(`D'autres éléments se raccordent à ce nœud : il ne peut pas devenir une ${this.o.nomGroupe || "logement"}.`); return false; }
        const avant = n.type;
        n.type = "groupe";
        const r = this.conflit(null, new Set(["N:" + id]));
        if (r) { n.type = avant; if (this.o.message) this.o.message(`Pas la place pour la boîte ici. ${r}`); return false; }
        if (this.o.nouveauGroupe) this.o.nouveauGroupe(n, true);
      } else n.type = type;
      this.dessiner(); this.o.modifie(); if (this.o.selection) this.o.selection(this.sel);
      return true;
    }
    /* Pose un nœud sur un tronçon au point q ; le tronçon est coupé en deux (longueurs au prorata). */
    couper(t, q) {
      const res = this.reseau, A = this.noeud(t.de), B = this.noeud(t.vers);
      const lt = Math.hypot(B.x - A.x, B.y - A.y), l1 = Math.hypot(q.x - A.x, q.y - A.y);
      if (l1 < M.trait || lt - l1 < M.trait) { if (this.o.message) this.o.message("Trop près d'une extrémité du tronçon."); return null; }
      const n = { id: this.nouvelId("N", res.noeuds), type: "noeud", nom: "", x: q.x, y: q.y, etage: this.niveauDe(q.y), hauteur: Number(A.hauteur) || 0 };
      if (this.o.nouveauNoeud) this.o.nouveauNoeud(n);
      res.noeuds.push(n);
      const L = Number(t.longueur) || 0, k = lt > 0 ? l1 / lt : 0.5;
      const t2 = { ...t, id: this.nouvelId("T", res.troncons), de: n.id, vers: B.id, longueur: Math.round(L * (1 - k) * 10) / 10 };
      delete t2.debitForce;
      t.vers = n.id; t.longueur = Math.round(L * k * 10) / 10;
      res.troncons.push(t2);
      return n;
    }

    /* ---------------- dessin */
    cadrer(ids) {
      const ns = ids ? this.reseau.noeuds.filter(n => ids.includes(n.id)) : this.reseau.noeuds;
      const r = this.svg.getBoundingClientRect();
      const ratio = r.width > 0 && r.height > 0 ? r.height / r.width : 0.55;
      let x0 = ids ? Infinity : 0, x1 = ids ? -Infinity : 600, y0 = -this.hautTotal(), y1 = 0;
      for (const n of ns) { const e = this.emprise(n); x0 = Math.min(x0, e.x0); x1 = Math.max(x1, e.x1); }
      if (!isFinite(x0)) { x0 = 0; x1 = 600; }
      x0 -= 120; x1 += 60; y0 -= 20; y1 += 30;
      let l = x1 - x0, h = y1 - y0;
      if (h / l > ratio) l = h / ratio; else h = l * ratio;
      this.vue = { x: x0, y: y0 - (h - (y1 - y0)) / 2, l, h };
      this.dessiner();
    }

    dessiner() {
      const svg = this.svg, v = this.vue, res = this.reseau;
      const r = svg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) v.h = v.l * r.height / r.width;
      svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.l} ${v.h}`);
      svg.replaceChildren();
      svg.dataset.mode = this.mode;
      this.majBarre();
      const pos = this.geste && this.geste.pos ? this.geste.pos : null;
      const P = id => this.pos(pos, id);

      // Bandes de niveau et grille
      const gN = el("g", { class: "niveaux" }, svg);
      const etages = res.parametres.etages || [];
      etages.forEach((et, i) => {
        const hb = this.hNiv(i), y = this.basNiv(i) - hb;
        el("rect", { x: v.x, y, width: v.l, height: hb, class: i % 2 ? "bande b2" : "bande" }, gN);
        el("line", { x1: v.x, x2: v.x + v.l, y1: y + hb, y2: y + hb, class: "plancher" }, gN);
        const t = el("text", { x: v.x + 8, y: y + 16, class: "niveau-nom" }, gN);
        t.textContent = `${et.nom}  (${String(et.altitude).replace(".", ",")} m)`;
      });
      // Poignées : le bord haut de chaque bande se glisse pour l'agrandir (posées au-dessus de tout)
      const gP = el("g", { class: "poignees" });
      etages.forEach((et, i) => {
        const y = this.basNiv(i) - this.hNiv(i);
        const g = el("g", { class: "poignee-niv", "data-niveau": i }, gP);
        el("title", {}, g).textContent = `Glisser pour agrandir ou réduire la bande ${et.nom}`;
        el("rect", { x: v.x, y: y - 4, width: v.l, height: 8, class: "prise-niv" }, g);
        el("path", { d: `M${v.x + 8} ${y + 22}h18M${v.x + 8} ${y + 25.5}h18`, class: "grip-niv" }, g);
      });
      if (this.mode === "tracer" && v.l < 2600) {
        const pas = GRILLE * 2, d = [];
        for (let x = Math.ceil(v.x / pas) * pas; x < v.x + v.l; x += pas)
          for (let y = Math.ceil(v.y / pas) * pas; y < v.y + v.h; y += pas) d.push(`M${x} ${y}h0.01`);
        el("path", { d: d.join(""), class: "grille" }, svg);
      }

      const crit = this.o.critique ? this.o.critique() : null;
      const col = this.o.coloration ? this.o.coloration() : null;
      const conflitIds = this.geste && this.geste.conflit ? this.geste.ids : null;
      const anom = this.anomalies();
      this.nbAnomalies = [...anom].filter(k => k[0] === "N").length;

      // Bâtiments : un cadre autour de ce que dessert chaque entrée de bâtiment
      const zones = this.o.zones ? this.o.zones() : [];
      const cadres = [];
      if (zones.length) {
        const gZ = el("g", { class: "batiments" }, svg);
        for (const z of zones) {
          let e = null;
          for (const id of z.ids) {
            const n = this.noeud(id); if (!n) continue;
            const r = this.emprise(n, pos);
            e = e ? rect(Math.min(e.x0, r.x0), Math.min(e.y0, r.y0), Math.max(e.x1, r.x1), Math.max(e.y1, r.y1)) : r;
          }
          if (!e) continue;
          const m = 22, c = rect(e.x0 - m, e.y0 - m - 14, e.x1 + m, e.y1 + m);
          el("rect", { x: c.x0, y: c.y0, width: c.x1 - c.x0, height: c.y1 - c.y0, rx: 10, class: "cadre-bat" }, gZ);
          const t = el("text", { x: c.x0 + 10, y: c.y0 + 14, class: "nom-bat" }, gZ); t.textContent = z.nom;
          cadres.push(rect(c.x0 + 6, c.y0 + 2, c.x0 + 14 + z.nom.length * 6.6, c.y0 + 18));
        }
      }

      // Tronçons
      const gT = el("g", { class: "troncons" }, svg);
      const placer = [];
      for (const t of res.troncons) {
        const a = P(t.de), b = P(t.vers);
        if (!a || !b) continue;
        const d = a.x === b.x || a.y === b.y ? `M${a.x} ${a.y} L${b.x} ${b.y}` : `M${a.x} ${a.y} H${b.x} V${b.y}`;
        const et = this.o.etiquette ? this.o.etiquette(t) : { lignes: [t.id], niveau: null };
        const choisi = this.sel && this.sel.type === "troncon" && this.sel.id === t.id;
        const c = col && col.troncons ? col.troncons[t.id] : null;
        const g = el("g", { class: `troncon ${col ? "colore" : et.niveau || ""} ${choisi ? "choisi" : ""} ${anom.has("T:" + t.id) ? "anomalie" : ""} ${crit && crit.troncons.has(t.id) ? "critique" : ""}`, "data-troncon": t.id }, gT);
        if (choisi) el("path", { d, class: "halo" }, g);
        el("path", { d, class: "trace", style: c ? `stroke:${c}` : null }, g);
        el("path", { d, class: "prise" }, g);
        placer.push({ t, a, b, et, g });
      }

      // Nœuds
      const gG = el("g", { class: "noeuds" }, svg);
      const obstacles = cadres.slice();
      for (const n of res.noeuds) {
        const p = P(n.id);
        const choisi = this.sel && this.sel.type === "noeud" && this.sel.id === n.id;
        const etat = this.o.etatNoeud ? this.o.etatNoeud(n) : null;
        const c = col && col.noeuds ? col.noeuds[n.id] : null;
        const cls = `noeud type-${n.type} ${choisi ? "choisi" : ""} ${this.depart === n.id ? "depart" : ""} ${!col && etat && etat.niveau ? etat.niveau : ""} ${crit && crit.noeud === n.id ? "critique" : ""} ${(conflitIds && conflitIds.has(n.id)) || anom.has("N:" + n.id) ? "conflit" : ""}`;
        const g = el("g", { class: cls, "data-noeud": n.id }, gG);
        const sty = c ? `stroke:${c}` : null;
        if (n.type === "source") {
          el("rect", { x: p.x - 13, y: p.y - 13, width: 26, height: 26, rx: 4, class: "forme" }, g);
          const l = el("text", { x: p.x, y: p.y + 4.5, "text-anchor": "middle", class: "lettre" }, g); l.textContent = this.o.lettreSource || "C";
          const t = el("text", { x: p.x, y: p.y + 30, "text-anchor": "middle", class: "nom" }, g); t.textContent = n.nom || "";
          if (etat && etat.texte) { const q = el("text", { x: p.x, y: p.y + 43, "text-anchor": "middle", class: "info" }, g); q.textContent = etat.texte; }
          const lt = Math.max(26, String(n.nom || "").length * 6.5, etat && etat.texte ? etat.texte.length * 5.6 : 0);
          obstacles.push(rect(p.x - 13, p.y - 13, p.x + 13, p.y + 13), rect(p.x - lt / 2, p.y + 18, p.x + lt / 2, p.y + (etat && etat.texte ? 46 : 33)));
        } else if (n.type === "groupe") {
          const b = this.boite(n, pos);
          el("rect", { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0, rx: 7, class: "forme", style: sty }, g);
          const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
          if (n.seul) {
            // Appareil seul : son pictogramme, son nom, la pression
            const pic = el("g", { class: "picto", transform: `translate(${b.x0 + 5} ${cy - 11}) scale(0.92)` }, g);
            pic.innerHTML = this.o.pictogramme ? this.o.pictogramme(n) : "";
            const nom = String(n.nom || ""), court = nom.length > 14 ? nom.slice(0, 13) + "…" : nom;
            const t = el("text", { x: b.x0 + 30, y: cy - 2, class: "nom" }, g); t.textContent = court;
            if (nom !== court) el("title", {}, g).textContent = nom;
            if (etat && etat.texte) { const q = el("text", { x: b.x0 + 30, y: cy + 10, class: "info", style: c ? `fill:${c}` : null }, g); q.textContent = etat.texte; }
            obstacles.push(b);
            continue;
          }
          const nb = Math.max(1, Number(n.nombre) || 1);
          const t = el("text", { x: cx, y: cy - 6, "text-anchor": "middle", class: "nom" }, g);
          t.textContent = (nb > 1 ? `${nb} × ` : "") + (n.nom || "");
          const s = el("text", { x: cx, y: cy + 8, "text-anchor": "middle", class: "resume" }, g);
          s.textContent = this.o.resume ? this.o.resume(n) : "";
          if (etat && etat.texte) { const q = el("text", { x: cx, y: cy + 19, "text-anchor": "middle", class: "info", style: c ? `fill:${c}` : null }, g); q.textContent = etat.texte; }
          obstacles.push(b);
        } else {
          el("circle", { cx: p.x, cy: p.y, r: 6, class: "forme", style: sty }, g);
          el("circle", { cx: p.x, cy: p.y, r: 14, class: "prise" }, g);
          obstacles.push(rect(p.x - 7, p.y - 7, p.x + 7, p.y + 7));
          if (n.nom) {
            const t = el("text", { x: p.x + 9, y: p.y - 9, class: "nom petit" }, g); t.textContent = n.nom;
            obstacles.push(rect(p.x + 8, p.y - 19, p.x + 10 + n.nom.length * 5.8, p.y - 6));
          }
          if (etat && etat.texte) { const q = el("text", { x: p.x + 9, y: p.y + 16, class: "info" }, g); q.textContent = etat.texte; obstacles.push(rect(p.x + 8, p.y + 7, p.x + 10 + etat.texte.length * 5.4, p.y + 19)); }
        }
      }
      for (const x of placer) obstacles.push(rect(x.a.x - 1.5, x.a.y - 1.5, x.b.x + 1.5, x.b.y + 1.5));

      // Étiquettes : la première place libre parmi plusieurs, autour du trait
      for (const x of placer) this.etiqueter(x, obstacles);

      svg.appendChild(gP);
      // Tracé en cours
      if (this.mode === "tracer" && this.depart && this.apercu) {
        const a = this.noeud(this.depart), q = this.apercu.q, ko = !!this.apercu.raison;
        el("path", { d: `M${a.x} ${a.y} L${q.x} ${q.y}`, class: `apercu ${ko ? "ko" : ""}` }, svg);
        el("circle", { cx: q.x, cy: q.y, r: 5, class: `apercu-point ${ko ? "ko" : ""}` }, svg);
      }
    }

    etiqueter(x, obstacles) {
      const { a, b, et, g } = x;
      const lignes = et.lignes || [];
      if (!lignes.length) return;
      const w = Math.max(...lignes.map((l, i) => l.length * (i ? 5.0 : 5.6))) + 4, h = lignes.length * 12;
      const cands = [];
      if (a.y === b.y) {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), cx = (x0 + x1) / 2;
        for (const xx of [cx - w / 2, x0 + 10, x1 - 10 - w]) cands.push(rect(xx, a.y - 5 - h, xx + w, a.y - 5), rect(xx, a.y + 5, xx + w, a.y + 5 + h));
      } else {
        const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), cy = (y0 + y1) / 2;
        for (const yy of [cy - h / 2, y0 + 10, y1 - 10 - h, y0 + (y1 - y0) / 4 - h / 2, y0 + 3 * (y1 - y0) / 4 - h / 2])
          cands.push(rect(a.x - 7 - w, yy, a.x - 7, yy + h), rect(a.x + 7, yy, a.x + 7 + w, yy + h));
      }
      let mieux = cands[0], score = Infinity;
      for (const c of cands) {
        const s = obstacles.reduce((t, o) => t + recouvre(c, o), 0);
        if (s < score) { score = s; mieux = c; }
        if (s === 0) break;
      }
      obstacles.push(mieux);
      const tx = el("text", { x: mieux.x0 + 2, y: mieux.y0 + 9, class: "etiquette" }, g);
      lignes.forEach((l, i) => { const s = el("tspan", { x: mieux.x0 + 2, dy: i ? 12 : 0, class: i ? "" : "fort" }, tx); s.textContent = l; });
    }

    majBarre() {
      const b = this.o.barre, p = this.possibles();
      if (b) {
        b.querySelectorAll("[data-outil]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.outil === this.mode)));
        b.querySelectorAll("[data-action]").forEach(x => {
          const r = p[x.dataset.action]; if (!r) return;
          if (x.dataset.titre == null) x.dataset.titre = x.getAttribute("title") || x.textContent.trim();
          x.classList.toggle("inactif", !r.ok);
          x.setAttribute("aria-disabled", String(!r.ok));
          x.title = r.ok ? x.dataset.titre : r.raison;
        });
      }
      if (this.o.aide) {
        let t;
        if (this.mode === "tracer") {
          if (!this.depart) t = "Cliquez un nœud, ou un tronçon pour y poser un nœud : c'est le départ du trait.";
          else if (this.apercu && this.apercu.raison) t = "Impossible ici : " + this.apercu.raison;
          else t = "Cliquez l'arrivée : le trait reste horizontal ou vertical, sur la grille. Double-clic, clic droit ou Échap : arrêter.";
        } else if (this.raison) t = this.raison;
        else if (this.nbAnomalies) t = `${this.nbAnomalies} élément${this.nbAnomalies > 1 ? "s se chevauchent" : " chevauche un autre élément"} (en rouge pointillé, reprise d'un ancien tracé) : ${this.nbAnomalies > 1 ? "déplacez-les" : "déplacez-le"} ou supprimez ce qui est en trop.`;
        else if (this.sel && this.sel.type === "noeud") t = "Glisser le nœud : il coulisse dans l'axe de son tronçon, avec ses piquages ; la suite de la ligne reste en place.";
        else if (this.sel && this.sel.type === "troncon") t = "Glisser le tronçon : il coulisse le long de la ligne qui le porte (un piquage le long de sa colonne).";
        else t = "Clic : sélectionner. Glisser le fond : se déplacer. Molette : zoom. Outil Tracer pour ajouter.";
        this.o.aide.textContent = t;
      }
    }

    /* ---------------- gestes */
    cible(e) {
      const n = e.target.closest("[data-noeud]");
      if (n) return { type: "noeud", id: n.dataset.noeud };
      const t = e.target.closest("[data-troncon]");
      if (t) return { type: "troncon", id: t.dataset.troncon };
      return null;
    }
    appui(e) {
      if (e.button !== 0 && e.button !== 1) return;
      this.svg.focus({ preventScroll: true });
      const c = this.cible(e);
      this.svg.setPointerCapture(e.pointerId);
      this.geste = { x0: e.clientX, y0: e.clientY, p0: this.point(e), cible: c, bouge: false, vue0: { ...this.vue } };
      const pn = e.button === 0 && e.target.closest("[data-niveau]");
      if (pn) {
        const i = Number(pn.dataset.niveau), base = {};
        for (const n of this.reseau.noeuds) base[n.id] = n.y;
        // la bande ne descend pas sous ce qu'elle contient
        let haut = this.basNiv(i);
        for (const n of this.reseau.noeuds) if ((n.etage || 0) === i) haut = Math.min(haut, this.emprise(n).y0);
        this.geste = { ...this.geste, cible: null, niveau: { i, h0: this.hNiv(i), base, hMin: Math.max(H_MIN, arrondi(this.basNiv(i) - haut + 24)) } };
      }
      if (this.mode === "selection" && e.button === 0 && c) {
        if (c.type === "noeud") this.geste.deplace = this.deplacement(c.id);
        else {
          // un tronçon se glisse perpendiculairement à lui-même : c'est son nœud de départ qui
          // coulisse sur la ligne qui l'alimente (un piquage le long de sa colonne)
          const t = this.troncon(c.id), A = t && this.noeud(t.de), B = t && this.noeud(t.vers);
          const D = A && this.deplacement(A.id);
          if (D && B && ((D.axe === "y" && A.y === B.y) || (D.axe === "x" && A.x === B.x))) this.geste.deplace = D;
        }
      }
    }
    glisse(e) {
      const g = this.geste;
      if (this.mode === "tracer" && this.depart && !(g && g.bouge)) {
        const a = this.noeud(this.depart), p = this.point(e);
        const dx = p.x - a.x, dy = p.y - a.y;
        let q = Math.abs(dx) >= Math.abs(dy) ? { x: arrondi(p.x), y: a.y } : { x: a.x, y: arrondi(p.y) };
        q.y = Math.max(-this.hautTotal() + 10, Math.min(-10, q.y));
        if (q.x !== a.x && q.y !== a.y) q = { x: q.x, y: a.y };
        this.apercu = { q, raison: this.verifierTrace(a, q) };
        if (!g) { this.dessiner(); return; }
      }
      if (!g) return;
      if (!g.bouge && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 4) g.bouge = true;
      if (!g.bouge) return;
      const p = this.point(e);
      if (g.niveau) {
        const N = g.niveau, et = this.reseau.parametres.etages[N.i];
        const h = Math.max(N.hMin, arrondi(N.h0 - (p.y - g.p0.y))), d = h - N.h0;
        et.hs = h;
        for (const n of this.reseau.noeuds) if ((n.etage || 0) > N.i) n.y = N.base[n.id] - d;
        this.raison = `${et.nom} : bande de ${h} (au moins ${N.hMin} avec ce qu'elle contient).`;
        this.dessiner();
        return;
      }
      if (g.deplace) {
        const D = g.deplace, k = D.axe, b0 = D.base[D.n.id][k];
        let delta = arrondi(p[k] - g.p0[k]);
        // le nœud reste entre son amont et la suite de sa ligne
        delta = Math.max(D.lim[0] - b0, Math.min(D.lim[1] - b0, delta));
        if (k === "y") {
          const ys = [...D.ids].map(id => D.base[id].y), lo = -this.hautTotal() + 10;
          delta = Math.max(lo - Math.min(...ys), Math.min(-10 - Math.max(...ys), delta));
        }
        const pos = {};
        for (const id of D.ids) pos[id] = { x: D.base[id].x + (k === "x" ? delta : 0), y: D.base[id].y + (k === "y" ? delta : 0) };
        const touches = new Set([...D.ids].map(id => "N:" + id));
        for (const t of this.reseau.troncons) if (D.ids.has(t.vers) || D.ids.has(t.de)) touches.add("T:" + t.id);
        const r = this.conflit(pos, touches);
        g.pos = pos; g.conflit = r; g.ids = D.ids;
        this.raison = r ? "Impossible ici : " + r : "";
        this.dessiner();
        return;
      }
      const rr = this.svg.getBoundingClientRect(), k = g.vue0.l / rr.width;
      this.vue.x = g.vue0.x - (e.clientX - g.x0) * k;
      this.vue.y = g.vue0.y - (e.clientY - g.y0) * k;
      this.dessiner();
    }
    relache() {
      const g = this.geste;
      this.geste = null;
      if (!g) return;
      if (g.niveau) { this.raison = ""; if (g.bouge) this.o.modifie(); else this.dessiner(); return; }
      if (g.bouge) {
        if (g.deplace && g.pos) {
          if (g.conflit) { if (this.o.message) this.o.message("Déplacement refusé : " + g.conflit); }
          else {
            for (const id of g.deplace.ids) { const n = this.noeud(id); n.x = g.pos[id].x; n.y = g.pos[id].y; n.etage = this.niveauDe(n.y); }
            this.o.modifie();
          }
          this.raison = "";
          this.selectionner(g.cible);
        }
        return;
      }
      if (this.mode === "tracer") return this.clicTrace(g);
      this.selectionner(g.cible);
    }

    clicTrace(g) {
      const c = g.cible;
      if (!this.depart || (c && c.type === "troncon")) {
        if (c && c.type === "noeud") {
          const n = this.noeud(c.id);
          if (n.type === "groupe") { if (this.o.message) this.o.message(`Une ${this.o.nomGroupe || "logement"} est une extrémité : partez d'un nœud.`); return; }
          this.depart = n.id; this.sel = c; this.dessiner(); if (this.o.selection) this.o.selection(c);
        } else if (c && c.type === "troncon") {
          const t = this.troncon(c.id), A = this.noeud(t.de), B = this.noeud(t.vers);
          if (!(A.x === B.x || A.y === B.y)) return;
          const q = A.x === B.x ? { x: A.x, y: arrondi(g.p0.y) } : { x: arrondi(g.p0.x), y: A.y };
          const n = this.couper(t, q);
          if (n) { this.depart = n.id; this.sel = { type: "noeud", id: n.id }; this.o.modifie(); if (this.o.selection) this.o.selection(this.sel); }
        }
        return;
      }
      if (c && c.type === "noeud" && c.id !== this.depart) {
        const n = this.noeud(c.id);
        if (n.type !== "groupe") { this.depart = n.id; this.sel = c; this.apercu = null; this.dessiner(); if (this.o.selection) this.o.selection(c); }
        return;
      }
      if (!this.apercu) return;
      if (this.apercu.raison) { if (this.o.message) this.o.message(this.apercu.raison); return; }
      const res = this.reseau, a = this.noeud(this.depart), q = this.apercu.q;
      const n = { id: this.nouvelId("N", res.noeuds), type: "noeud", nom: "", x: q.x, y: q.y, etage: this.niveauDe(q.y), hauteur: 0 };
      if (this.o.nouveauNoeud) this.o.nouveauNoeud(n);
      res.noeuds.push(n);
      const t = { id: this.nouvelId("T", res.troncons), de: a.id, vers: n.id };
      if (this.o.nouveauTroncon) this.o.nouveauTroncon(t, a, n);
      res.troncons.push(t);
      this.depart = n.id; this.sel = { type: "noeud", id: n.id }; this.apercu = null;
      this.o.modifie();
      if (this.o.selection) this.o.selection(this.sel);
    }
    verifierTrace(a, q) {
      if (Math.hypot(q.x - a.x, q.y - a.y) < L_MIN) return "trait trop court.";
      const n = { id: "__q", type: "noeud", x: q.x, y: q.y };
      const t = { id: "__t", de: a.id, vers: "__q" };
      return this.conflit(null, new Set(["N:__q", "T:__t"]), { noeud: n, troncon: t });
    }

    molette(e) {
      e.preventDefault();
      const p = this.point(e);
      const k = Math.exp(Math.sign(e.deltaY) * 0.12);
      const l = Math.min(8000, Math.max(200, this.vue.l * k));
      const f = l / this.vue.l;
      this.vue.x = p.x - (p.x - this.vue.x) * f;
      this.vue.y = p.y - (p.y - this.vue.y) * f;
      this.vue.l = l;
      this.dessiner();
    }
    clavier(e) {
      const t = e.target;
      if (!this.svg.isConnected || !this.svg.getClientRects().length) return;                // onglet caché
      if (t && t.closest && (t.closest("input, select, textarea, [contenteditable], dialog") || t.isContentEditable)) return;
      if (document.querySelector("dialog[open]")) return;
      if ((e.key === "Delete" || (e.key === "Backspace" && t === this.svg)) && this.sel) { e.preventDefault(); this.supprimer(this.sel); }
      else if (e.key === "Escape") { if (this.mode === "tracer") this.arreterTrace(); else this.selectionner(null); }
    }

    /* ---------------- suppression */
    sousArbre(id) {
      const ids = new Set([id]), pile = [id];
      while (pile.length) for (const t of this.aval(pile.pop())) if (!ids.has(t.vers)) { ids.add(t.vers); pile.push(t.vers); }
      return ids;
    }
    /* Un nœud au milieu d'une ligne droite (un tronçon avant, un après, alignés) s'efface en
       recollant les deux tronçons ; sinon l'élément part avec tout ce qu'il alimente. */
    supprimer(sel) {
      const res = this.reseau;
      const id = sel.type === "troncon" ? (this.troncon(sel.id) || {}).vers : sel.id;
      const n = id && this.noeud(id);
      if (!n) return;
      if (n.type === "source" && res.noeuds.filter(x => x.type === "source").length < 2) { if (this.o.message) this.o.message("La seule sortie ne se supprime pas."); return; }
      const am = this.amont(id), av = this.aval(id);
      if (sel.type === "noeud" && n.type === "noeud" && am && av.length === 1) {
        const A = this.noeud(am.de), B = this.noeud(av[0].vers);
        if (A && B && ((A.x === n.x && n.x === B.x) || (A.y === n.y && n.y === B.y))) {
          am.vers = B.id; am.longueur = Math.round(((Number(am.longueur) || 0) + (Number(av[0].longueur) || 0)) * 10) / 10;
          res.troncons = res.troncons.filter(t => t !== av[0]);
          res.noeuds = res.noeuds.filter(x => x !== n);
          this.selectionner({ type: "troncon", id: am.id });
          this.o.modifie();
          return;
        }
      }
      const ids = this.sousArbre(id);
      if (n.type === "source" && !confirm(`Supprimer ${n.nom || "cette sortie"}${ids.size > 1 ? ` et les ${ids.size - 1} élément${ids.size > 2 ? "s" : ""} qui s'y raccorde${ids.size > 2 ? "nt" : ""}` : ""} ?`)) return;
      if (n.type !== "source" && ids.size > 1 && !confirm(`Supprimer ${n.nom || (sel.type === "troncon" ? "ce tronçon" : "ce nœud")} et les ${ids.size - 1} élément${ids.size > 2 ? "s" : ""} qui s'y raccorde${ids.size > 2 ? "nt" : ""} ?`)) return;
      res.noeuds = res.noeuds.filter(x => !ids.has(x.id));
      res.troncons = res.troncons.filter(t => !ids.has(t.de) && !ids.has(t.vers));
      this.selectionner(am ? { type: "noeud", id: am.de } : null);
      this.o.modifie();
    }
  }

  /* Couleurs d'affichage : catégories (matériau, diamètre) ou classes de valeurs (vitesse, pression). */
  const CATEGORIES = ["#20718f", "#c0761a", "#7a4fa3", "#2f8f5b", "#bc3f38", "#5b6770", "#b5579a", "#8a7a12"];
  const SUITE = ["#2b7bba", "#2f8f5b", "#b99a12", "#c0761a", "#bc3f38"];
  Synoptique.categories = function (valeurs, ordre) {
    const cles = [...new Set(Object.values(valeurs))].filter(v => v != null);
    if (ordre) cles.sort(ordre);
    const coul = {}; cles.forEach((k, i) => { coul[k] = CATEGORIES[i % CATEGORIES.length]; });
    const out = {}; for (const [id, v] of Object.entries(valeurs)) if (v != null) out[id] = coul[v];
    return { couleurs: out, legende: cles.map(k => [coul[k], k]) };
  };
  /* Dégradé du vert (plus faible) au rouge (plus fort), en passant par le jaune. */
  const DEG = [[47, 143, 91], [212, 165, 20], [188, 63, 56]];
  const degre = t => {
    t = Math.max(0, Math.min(1, t));
    const [a, b, u] = t < 0.5 ? [DEG[0], DEG[1], t * 2] : [DEG[1], DEG[2], (t - 0.5) * 2];
    return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(",")})`;
  };
  Synoptique.DEGRADE = `linear-gradient(90deg, ${degre(0)}, ${degre(0.5)}, ${degre(1)})`;
  Synoptique.degrade = function (valeurs, format) {
    const vs = Object.values(valeurs).filter(v => v != null && isFinite(v));
    if (!vs.length) return { couleurs: {}, legende: [] };
    const lo = Math.min(...vs), hi = Math.max(...vs), e = hi - lo;
    const out = {};
    for (const [id, v] of Object.entries(valeurs)) if (v != null && isFinite(v)) out[id] = degre(e > 1e-9 ? (v - lo) / e : 0.5);
    return { couleurs: out, legende: [], barre: [format(lo), format(hi)] };
  };
  /* Catégories ordonnées (diamètres) : du vert pour la plus petite au rouge pour la plus grande. */
  Synoptique.gradue = function (valeurs, ordre) {
    const cles = [...new Set(Object.values(valeurs))].filter(v => v != null).sort(ordre);
    const coul = {}; cles.forEach((k, i) => { coul[k] = degre(cles.length > 1 ? i / (cles.length - 1) : 0.5); });
    const out = {}; for (const [id, v] of Object.entries(valeurs)) if (v != null) out[id] = coul[v];
    return { couleurs: out, legende: cles.map(k => [coul[k], k]) };
  };
  Synoptique.classes = function (valeurs, format) {
    const vs = Object.values(valeurs).filter(v => v != null && isFinite(v));
    if (!vs.length) return { couleurs: {}, legende: [] };
    const lo = Math.min(...vs), hi = Math.max(...vs), n = hi - lo < 1e-9 ? 1 : SUITE.length, pas = (hi - lo) / n || 1;
    const out = {};
    for (const [id, v] of Object.entries(valeurs)) if (v != null && isFinite(v)) out[id] = SUITE[Math.min(n - 1, Math.floor((v - lo) / pas))];
    const legende = [];
    for (let i = 0; i < n; i++) legende.push([SUITE[i], n === 1 ? format(lo) : `${format(lo + i * pas)} à ${format(lo + (i + 1) * pas)}`]);
    return { couleurs: out, legende };
  };

  Synoptique.HAUTEUR_NIVEAU = H;
  Synoptique.VERSION_TRACE = VERSION;
  racine.Synoptique = Synoptique;
})(this);
