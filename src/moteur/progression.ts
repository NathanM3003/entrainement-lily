// Progression automatique (Règles du programme, sections 5 et 7) : charges, course facile, sprints,
// niveaux de pliométrie, douleurs. Tout est calculé à partir des résultats entrés par Lily.

import { exercice } from '../donnees/banque';
import type { Donnees, ResultatExercice, ResultatSeance, Unite } from '../stockage/types';
import type { Prescription, SeanceDetaillee } from './contenu';
import { ajouterJours, ecartJours, type DateISO } from './dates';
import type { Calendrier, Phase, Semaine } from './types';

// ---------- Matériel et crans (section 5, « Un cran ») ----------

export type Materiel = 'barre' | 'halteres' | 'kettlebell' | 'machine';

export const LIBELLES_MATERIEL: Record<Materiel, string> = {
  barre: 'Barre',
  halteres: 'Haltères',
  kettlebell: 'Kettlebells',
  machine: 'Machines et poulies',
};

/** Écart entre deux poids disponibles. Lily peut les changer selon son gym. */
export const CRANS_PAR_DEFAUT: Record<Materiel, Record<Unite, number>> = {
  barre: { kg: 2.5, lb: 5 },
  halteres: { kg: 2, lb: 5 },
  kettlebell: { kg: 4, lb: 5 },
  machine: { kg: 5, lb: 10 },
};

const MATERIEL: Record<string, Materiel> = {
  F1: 'barre',
  F2: 'machine',
  F10: 'machine',
  F16: 'machine',
  F18: 'machine',
  F21: 'machine',
  F23: 'machine',
  F11: 'kettlebell',
  F26: 'kettlebell',
};
export const materielDe = (id: string): Materiel => MATERIEL[id] ?? 'halteres';

/** Un écart donné dans une unité, converti dans l'autre et arrondi au demi. */
export const cranConverti = (valeur: number, de: Unite) => Math.max(0.5, Math.round(convertir(valeur, de, de === 'kg' ? 'lb' : 'kg') * 2) / 2);

/** Écart entre deux poids : celui réglé par Lily (dans une seule unité, l'autre est calculée), sinon la valeur par défaut. */
export function cran(id: string, unite: Unite, donnees: Donnees): number {
  const m = materielDe(id);
  const reglage = donnees.preferences.crans?.[m];
  const autre: Unite = unite === 'kg' ? 'lb' : 'kg';
  if (reglage?.[unite] !== undefined) return reglage[unite]!;
  if (reglage?.[autre] !== undefined) return cranConverti(reglage[autre]!, autre);
  return CRANS_PAR_DEFAUT[m][unite];
}

/** Exercices sans charge (poids du corps). */
const SANS_CHARGE = new Set(['F13', 'F19', 'F20', 'F22', 'A2']);
export const avecCharge = (p: Pick<Prescription, 'id' | 'secondes'>) =>
  p.id === 'A3' || (p.id.startsWith('F') && !SANS_CHARGE.has(p.id) && !p.secondes);

const LB_PAR_KG = 2.2046226218;
export const convertir = (charge: number, de: Unite, vers: Unite) => (de === vers ? charge : de === 'kg' ? charge * LB_PAR_KG : charge / LB_PAR_KG);
const arrondiBas = (x: number, pas: number) => Math.max(pas, Math.floor(x / pas + 1e-9) * pas);
const arrondiProche = (x: number, pas: number) => Math.max(pas, Math.round(x / pas) * pas);

// ---------- 1RM estimé (section 7) ----------

/** Répétitions gardées en réserve à la dernière série « + » : 2 en Fondation, 1 ensuite. */
export const reserve = (phase: Phase) => (phase === 'fondation' ? 2 : 1);

/** 1RM estimé = charge × (1 + (répétitions + répétitions en réserve) ÷ 30). */
export const estimation1RM = (charge: number, reps: number, enReserve: number) => charge * (1 + (reps + enReserve) / 30);

interface Performance {
  date: DateISO;
  phase: Phase;
  p: Prescription;
  r: ResultatExercice;
  effort?: number;
}

const phaseDe = (cal: Calendrier, r: ResultatSeance): Phase => cal.semaines[r.semaine - 1]?.phase ?? 'fondation';

export function terminees(donnees: Donnees, avant: DateISO): ResultatSeance[] {
  return Object.values(donnees.resultats)
    .filter((r) => r.terminee && r.date < avant)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Les fois où l'exercice a été fait (hors échauffement), du plus ancien au plus récent. */
function performances(cal: Calendrier, donnees: Donnees, id: string, avant: DateISO): Performance[] {
  const liste: Performance[] = [];
  for (const res of terminees(donnees, avant)) {
    for (const bloc of res.seance.contenu.blocs) {
      if (bloc.type === 'echauffement') continue;
      for (const p of bloc.exercices) {
        if (p.id !== id) continue;
        const r = res.exercices[`${bloc.type}:${id}`];
        if (!r || r.pasFait) continue;
        liste.push({ date: res.date, phase: phaseDe(cal, res), p, r, effort: res.effort });
      }
    }
  }
  return liste;
}

// ---------- Garde-fou contre les fautes de frappe (ajouté le 22 novembre 2026) ----------

/** Charge loin de ce qui était prévu (plus de 1,5 fois ou moins de la moitié), ou plus de 150 kg sans repère : sans doute une faute de frappe. */
export function chargeImprobable(charge: number, unite: Unite, reference?: number): boolean {
  if (reference && reference > 0) return charge > reference * 1.5 || charge < reference / 2;
  return convertir(charge, unite, 'kg') > 150;
}

/** Une charge improbable que Lily n'a pas confirmée ne compte pas : ni pour la progression, ni pour les records. */
export function chargeRetenue(r: ResultatExercice, charge: number | undefined): charge is number {
  if (typeof charge !== 'number' || !(charge > 0)) return false;
  return !chargeImprobable(charge, r.unite ?? 'kg', r.prevu?.charge) || (r.chargesVerifiees ?? []).includes(charge);
}

/** Lily a coché « trop facile » sur l'exercice. */
const trop = (r: ResultatExercice) => r.avis?.ressenti === 'trop-facile';
/** « Trop facile » compte comme 4 répétitions de plus (décision du 14 décembre 2026). */
const BONUS_TROP_FACILE = 4;

const charges = (r: ResultatExercice) => (r.series ?? []).map((s) => s.charge).filter((c): c is number => chargeRetenue(r, c));

/** Maximum estimé, en kg : tests de la journée 1 (charge pour 5 répétitions, 1 en réserve) et dernières séries « + ». */
export function maximumEstime(cal: Calendrier, donnees: Donnees, id: string, avant: DateISO): number | undefined {
  let dernier: { date: DateISO; kg: number } | undefined;
  // Charge actuelle donnée à la création (décision du 18 novembre 2026) : point de départ, avec 2 répétitions en réserve.
  const actuelle = cal.config.niveau?.chargesActuelles?.[id];
  if (actuelle && actuelle.charge > 0 && actuelle.reps > 0) {
    dernier = { date: ajouterJours(cal.config.debut, -1), kg: estimation1RM(convertir(actuelle.charge, actuelle.unite, 'kg'), actuelle.reps, 2) };
  }
  for (const res of terminees(donnees, avant)) {
    const test = res.exercices[`tests:T-${id}`];
    if (test?.mesure && !test.pasFait) {
      const valeurs = [test.mesure.valeur, test.mesure.gauche, test.mesure.droite].filter((v): v is number => chargeRetenue(test, v));
      // Squat bulgare : le côté le plus faible, par prudence.
      // Charge pour 5 répétitions, 1 en réserve : × 1,2. « Trop facile » : 4 répétitions de plus.
      const facteur = 1 + (5 + 1 + (trop(test) ? BONUS_TROP_FACILE : 0)) / 30;
      if (valeurs.length) dernier = { date: res.date, kg: convertir(Math.min(...valeurs), test.unite ?? 'kg', 'kg') * facteur };
    }
  }
  for (const perf of performances(cal, donnees, id, avant)) {
    const derniere = perf.r.series?.at(-1);
    if (!perf.p.derniereSeriePlus || !derniere?.reps || !chargeRetenue(perf.r, derniere.charge)) continue;
    if (!dernier || perf.date >= dernier.date) {
      const reps = derniere.reps + (trop(perf.r) ? BONUS_TROP_FACILE : 0);
      dernier = { date: perf.date, kg: estimation1RM(convertir(derniere.charge, perf.r.unite ?? 'kg', 'kg'), reps, reserve(perf.phase)) };
    }
  }
  return dernier?.kg;
}

// ---------- Charge prévue (sections 5 et 7) ----------

export interface ChargePrevue {
  charge: number;
  unite: Unite;
  /** Répétitions visées, quand on ajoute des répétitions avant de monter la charge. */
  reps?: number;
  explication: string;
}

const nombre = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 1 });

/** Dernier jour d'entraînement avant cette date. */
export function dernierEntrainement(donnees: Donnees, avant: DateISO): DateISO | undefined {
  return terminees(donnees, avant).at(-1)?.date;
}

/**
 * Jours de match et de tournoi connus : ceux du calendrier, les matchs déclarés chaque semaine (moins les annulés),
 * les tournois ajoutés par Lily et les matchs qu'elle a notés.
 */
export function joursDeMatch(cal: Calendrier, donnees: Donnees): DateISO[] {
  const annules = new Set(Object.values(donnees.choix ?? {}).flatMap((c) => c.matchsAnnules ?? []));
  const jours = new Set<DateISO>();
  for (const s of cal.semaines) for (const e of s.evenements) if ((e.type === 'match' || e.type === 'tournoi') && !annules.has(e.date)) jours.add(e.date);
  for (const c of Object.values(donnees.choix ?? {})) for (const d of c.matchsSupplementaires ?? []) jours.add(d);
  for (const t of donnees.saison?.tournois ?? []) for (let d = t.debut; d <= t.fin; d = ajouterJours(d, 1)) jours.add(d);
  for (const d of Object.keys(donnees.notesMatchs ?? {})) jours.add(d);
  return [...jours].sort();
}

/**
 * Jours actifs en dehors des séances du programme : matchs et tournois (décision du 14 décembre 2026)
 * et autres séances notées par Lily (décision du 22 décembre 2026).
 */
export function autresJoursActifs(cal: Calendrier, donnees: Donnees): DateISO[] {
  return [...new Set([...joursDeMatch(cal, donnees), ...donnees.seancesLibres.map((l) => l.date)])].sort();
}

/**
 * Dernier jour actif avant cette date, pour la règle « retour après 10 jours sans entraînement » :
 * une séance terminée, un match, un tournoi ou une autre séance.
 */
export function derniereActivite(cal: Calendrier, donnees: Donnees, avant: DateISO): DateISO | undefined {
  const seance = dernierEntrainement(donnees, avant);
  const autre = autresJoursActifs(cal, donnees).filter((d) => d < avant).at(-1);
  if (!seance) return autre;
  return autre && autre > seance ? autre : seance;
}

/**
 * Charge à prévoir pour un exercice, d'après les résultats d'avant.
 * - Mouvements testés, première séance de la phase : % du maximum estimé, −5 %.
 * - Nouvelle fourchette de répétitions : charge recalculée à partir du maximum estimé.
 * - Sinon : tableau de la dernière série « + », avec les garde-fous.
 * Renvoie undefined quand la charge est à trouver.
 */
export function chargePrevue(cal: Calendrier, donnees: Donnees, date: DateISO, phase: Phase, p: Prescription): ChargePrevue | undefined {
  if (!avecCharge(p)) return undefined;
  const perfs = performances(cal, donnees, p.id, date);
  const derniere = perfs.at(-1);
  const unite: Unite = donnees.preferences.unites[p.id] ?? derniere?.r.unite ?? 'kg';
  const pas = cran(p.id, unite, donnees);
  const dansUnite = (perf: Performance) => {
    const c = charges(perf.r);
    return c.length ? convertir(Math.max(...c), perf.r.unite ?? 'kg', unite) : undefined;
  };

  let resultat: ChargePrevue | undefined;
  const dejaCettePhase = perfs.some((x) => x.phase === phase);

  if (phase === 'affutage') {
    // La dernière charge lourde utilisée.
    const lourde = [...perfs].reverse().map(dansUnite).find((c) => c !== undefined);
    if (lourde !== undefined) resultat = { charge: arrondiBas(lourde, pas), unite, explication: 'Ta dernière charge lourde.' };
  } else if (p.pourcentage1RM && !dejaCettePhase) {
    const max = maximumEstime(cal, donnees, p.id, date);
    if (max !== undefined) {
      const kg = (max * p.pourcentage1RM) / 100 * (p.moinsCinqPourcent ? 0.95 : 1);
      resultat = {
        charge: arrondiBas(convertir(kg, 'kg', unite), pas),
        unite,
        explication: `${p.pourcentage1RM} % de ton maximum estimé (${nombre(convertir(max, 'kg', unite))} ${unite})${p.moinsCinqPourcent ? ', moins 5 % pour la 1re séance de la phase' : ''}.`,
      };
    }
  } else if (derniere) {
    const base = dansUnite(derniere);
    if (base === undefined) return undefined;
    const repsAvant = derniere.p.reps?.min;
    const repsMaintenant = p.reps?.min;
    if (repsAvant && repsMaintenant && repsAvant !== repsMaintenant && p.derniereSeriePlus) {
      // Nouvelle fourchette (changement de phase) : on repasse par le maximum estimé.
      const max = maximumEstime(cal, donnees, p.id, date);
      if (max !== undefined) {
        const kg = max / (1 + (repsMaintenant + reserve(phase)) / 30);
        resultat = { charge: arrondiBas(convertir(kg, 'kg', unite), pas), unite, explication: 'Nouvelle fourchette de répétitions : charge recalculée à partir de ton maximum estimé.' };
      }
    }
    resultat ??= progresser(p, derniere, perfs.at(-2), base, unite, pas);
  } else {
    // Jamais fait : objectif de départ tiré de la charge actuelle donnée à la création.
    const actuelle = cal.config.niveau?.chargesActuelles?.[p.id];
    const max = actuelle ? maximumEstime(cal, donnees, p.id, date) : undefined;
    if (actuelle && max !== undefined && p.reps) {
      const u = donnees.preferences.unites[p.id] ?? actuelle.unite;
      const kg = max / (1 + (p.reps.min + reserve(phase)) / 30);
      resultat = {
        charge: arrondiBas(convertir(kg, 'kg', u), cran(p.id, u, donnees)),
        unite: u,
        explication: `Objectif de départ, d'après ta charge actuelle (${nombre(actuelle.charge)} ${actuelle.unite} × ${actuelle.reps}).`,
      };
    }
  }
  if (!resultat) return undefined;

  // Retour après 10 jours ou plus sans entraînement : −15 % (section 5, décision du 18 novembre 2026).
  // Les matchs, les tournois et les autres séances comptent comme de l'entraînement (décisions des 14 et 22 décembre 2026).
  // Arrondi au poids disponible le plus proche : avec de grands écarts entre les poids, −15 % ne devient pas −50 %.
  const dernierJour = derniereActivite(cal, donnees, date);
  if (dernierJour && ecartJours(dernierJour, date) >= 10) {
    resultat = { ...resultat, charge: arrondiProche(resultat.charge * 0.85, pas), explication: `${resultat.explication} Retour après ${ecartJours(dernierJour, date)} jours sans entraînement : −15 %.` };
  }
  return resultat;
}

/** Tableau de la dernière série « + » et garde-fous (section 5). */
function progresser(p: Prescription, derniere: Performance, avantDerniere: Performance | undefined, base: number, unite: Unite, pas: number): ChargePrevue {
  const prevuDe = (perf: Performance) => perf.r.prevu?.reps ?? perf.p.reps?.min ?? 0;
  const manquees = (perf: Performance) => (perf.r.series ?? []).some((s) => (s.reps ?? 0) < prevuDe(perf));
  const prevu = prevuDe(derniere);
  let crans = 0;
  let explication: string;
  let plus = 0;

  if (p.role === 'puissance') {
    // Puissance : +1 cran quand toutes les répétitions ont été faites deux séances de suite.
    const deuxFois = avantDerniere && !manquees(derniere) && !manquees(avantDerniere);
    crans = deuxFois ? 1 : 0;
    explication = deuxFois ? 'Toutes les répétitions faites deux séances de suite : +1 cran.' : 'Même charge tant que toutes les répétitions ne sont pas faites deux séances de suite.';
  } else if (manquees(derniere)) {
    crans = avantDerniere && manquees(avantDerniere) ? -1 : 0;
    explication = crans < 0 ? 'Répétitions manquées deux séances de suite : −1 cran.' : 'Répétitions manquées la dernière fois : même charge.';
  } else if (!p.derniereSeriePlus) {
    explication = 'Même charge que la dernière fois.';
  } else {
    plus = (derniere.r.series?.at(-1)?.reps ?? prevu) - prevu;
    crans = plus >= 4 ? 2 : plus >= 1 ? 1 : 0;
    explication =
      crans === 2
        ? `Dernière série : ${plus} répétitions de plus que prévu, +2 crans.`
        : crans === 1
          ? `Dernière série : ${plus} répétition${plus > 1 ? 's' : ''} de plus que prévu, +1 cran.`
          : 'Dernière série faite comme prévu : même charge.';
  }

  // « Trop facile » coché par Lily (décision du 14 décembre 2026) : comme 4 répétitions de plus à la dernière série, +2 crans.
  if (trop(derniere.r) && !manquees(derniere) && crans < 2) {
    crans = 2;
    plus = Math.max(plus, 4);
    explication = 'Tu as trouvé ça trop facile : +2 crans.';
  }

  if (crans > 0 && (derniere.effort ?? 0) >= 9) {
    crans = 0;
    explication = 'Effort de 9 ou plus à la dernière séance : pas de hausse cette fois.';
  }

  let reps: number | undefined;
  if (crans > 0) {
    // Jamais plus de 10 % de hausse : si le poids suivant est trop loin, on ajoute d'abord des répétitions.
    while (crans > 0 && base + crans * pas > base * 1.1 + 1e-9) crans--;
    if (crans === 0) {
      const max = p.reps?.max ?? prevu;
      if (prevu < max) {
        reps = prevu + 1;
        explication = `${trop(derniere.r) ? 'Tu as trouvé ça trop facile, mais le poids suivant' : 'Le poids suivant'} ferait plus de 10 % de hausse : même charge, vise ${reps} répétitions.`;
      } else {
        crans = 1;
        explication = 'Haut de la fourchette atteint : poids suivant.';
      }
    } else if (plus >= 4 && crans === 1) {
      explication = trop(derniere.r) ? 'Tu as trouvé ça trop facile : +1 cran (10 % de hausse au plus).' : `Dernière série : ${plus} répétitions de plus que prévu, +1 cran (10 % de hausse au plus).`;
    }
  }
  return { charge: Math.max(pas, base + crans * pas), unite, reps, explication };
}

// ---------- Progression d'une semaine à l'autre ----------

/** Ce qui avance de semaine en semaine : étape de course, volume de sprints, niveau de pliométrie. */
export interface EtatProgression {
  /** Étape de course facile (1 à 7, section 5). */
  etapeCourse: number;
  /** Sprints en plus du bas de la fourchette, dans la phase en cours. */
  sprintsEnPlus: number;
  phaseSprints?: Phase;
  /** Niveau de pliométrie permis (1 à 4). */
  niveauPlio: number;
  /** Séances complètes, sans douleur aux chevilles, faites au niveau permis. */
  seancesAuNiveau: number;
  dernierJour?: DateISO;
}

/** Étape de départ : la dernière course de Lily, 4 × (3 min / 1 min), correspond à l'étape 1. */
export const PROGRESSION_INITIALE: EtatProgression = { etapeCourse: 1, sprintsEnPlus: 0, niveauPlio: 2, seancesAuNiveau: 0 };

/** Seuils de douleur (section 5) : 3 ou 4 = on garde, 5 ou plus = on recule. Le lendemain matin, 3 ou plus compte comme une douleur. */
const SEUIL_RECUL = 5;
const SEUIL_LENDEMAIN = 3;

export const niveauDe = (id: string): number => {
  const e = exercice(id);
  const m = 'categorie' in e ? /Niveau (\d)/.exec(e.categorie) : null;
  return m ? Number(m[1]) : 0;
};

export const estCourseFacile = (p: Prescription) => p.role === 'course' && (p.format ?? '').startsWith('Étape');
const estSprint = (p: Prescription) => p.role === 'acceleration' || p.role === 'vitesse-max';

/** Douleurs de course (tibias et arrière du genou, traité comme les tibias). */
function douleurCourse(r: ResultatSeance): 'recul' | 'garde' | 'ok' {
  const apres = Math.max(r.douleurs?.tibias ?? 0, r.douleurs?.genou ?? 0);
  const matin = Math.max(r.douleursLendemain?.tibias ?? 0, r.douleursLendemain?.genou ?? 0);
  if (apres >= SEUIL_RECUL || matin >= SEUIL_LENDEMAIN) return 'recul';
  if (apres >= 3) return 'garde';
  return 'ok';
}

/** Met à jour l'état après une semaine, à partir de ses séances prévues et de leurs résultats. */
export function apresSemaine(
  etat: EtatProgression,
  semaine: Semaine,
  seances: { seance: SeanceDetaillee; resultat?: ResultatSeance }[],
  /** Matchs, tournois et autres séances : ils comptent comme de l'entraînement pour la règle des 10 jours. */
  autresJours: DateISO[] = [],
): EtatProgression {
  const suivant = { ...etat };
  if (suivant.phaseSprints !== semaine.phase) {
    suivant.phaseSprints = semaine.phase;
    suivant.sprintsEnPlus = 0;
  }
  const faites = seances.filter((s) => s.resultat?.terminee).map((s) => s.resultat!);
  const legere = semaine.legere?.etendue === 'complete';

  // Retour après 10 jours ou plus sans entraînement : la course recule d'une étape.
  const premier = faites[0];
  if (premier && etat.dernierJour) {
    const autre = autresJours.filter((d) => d < premier.date).at(-1);
    const actif = autre && autre > etat.dernierJour ? autre : etat.dernierJour;
    if (ecartJours(actif, premier.date) >= 10) suivant.etapeCourse = Math.max(1, suivant.etapeCourse - 1);
  }

  // Course facile : au plus une étape par semaine, sans douleur. Une course manquée n'arrête pas la progression
  // (décision de Lily, 18 novembre 2026) : il suffit d'au moins une course faite dans la semaine.
  const avecCourse = seances.filter((s) => s.seance.contenu.blocs.some((b) => b.exercices.some(estCourseFacile)));
  if (avecCourse.length) {
    const douleurs = avecCourse.map((s) => (s.resultat?.terminee ? douleurCourse(s.resultat) : 'ok'));
    const auMoinsUne = avecCourse.some((s) => {
      const r = s.resultat;
      if (!r?.terminee) return false;
      return s.seance.contenu.blocs.some((b) => b.exercices.filter(estCourseFacile).some((p) => !r.exercices[`${b.type}:${p.id}`]?.pasFait));
    });
    if (douleurs.includes('recul')) suivant.etapeCourse = Math.max(1, suivant.etapeCourse - 1);
    else if (!douleurs.includes('garde') && auMoinsUne && !legere) suivant.etapeCourse = Math.min(7, suivant.etapeCourse + 1);
  }

  // Sprints : +1 la semaine suivante quand la séance de vitesse est faite en entier, sans tension.
  const avecSprints = seances.filter((s) => s.seance.contenu.blocs.some((b) => b.exercices.some(estSprint)));
  const sprintsComplets =
    avecSprints.length > 0 &&
    avecSprints.every((s) => {
      const r = s.resultat;
      if (!r?.terminee) return false;
      return s.seance.contenu.blocs.every((b) =>
        b.exercices.filter(estSprint).every((p) => {
          const x = r.exercices[`${b.type}:${p.id}`];
          return x && !x.pasFait && !x.tension && (x.nombre ?? 0) >= (p.reps?.min ?? 0);
        }),
      );
    });
  if (sprintsComplets && !legere) suivant.sprintsEnPlus += 1;

  // Pliométrie : niveau suivant après 2 séances complètes avec une douleur aux chevilles de 2 ou moins.
  for (const s of seances) {
    const r = s.resultat;
    const plio = s.seance.contenu.blocs.filter((b) => b.type === 'pliometrie').flatMap((b) => b.exercices.filter((p) => p.role === 'plio').map((p) => ({ b, p })));
    if (!r?.terminee || plio.length === 0) continue;
    const niveau = Math.max(...plio.map(({ p }) => niveauDe(p.id)));
    const chevilles = r.douleurs?.chevilles ?? 0;
    const complete = plio.every(({ b, p }) => !r.exercices[`${b.type}:${p.id}`]?.pasFait);
    if (chevilles >= SEUIL_RECUL) {
      suivant.niveauPlio = Math.max(1, niveau - 1);
      suivant.seancesAuNiveau = 0;
    } else if (chevilles <= 2 && complete && niveau >= suivant.niveauPlio) {
      suivant.seancesAuNiveau += 1;
      if (suivant.seancesAuNiveau >= 2 && suivant.niveauPlio < 4) {
        suivant.niveauPlio += 1;
        suivant.seancesAuNiveau = 0;
      }
    }
  }

  if (faites.length) suivant.dernierJour = faites.at(-1)!.date;
  return suivant;
}

// ---------- Douleurs et tension : effets immédiats ----------

export interface SuiviDouleurs {
  /** La prochaine course facile après cette date est remplacée (cardio sans impact, ou rien). */
  courseEnCardioApres?: DateISO;
  /** Pas de V3 ni de vitesse maximale jusqu'à cette date (tension derrière la cuisse ou le genou). */
  vitesseMaxEnPauseJusquau?: DateISO;
  pauseCourse: boolean;
  pausePlio: boolean;
  alertes: string[];
}

const ZONES = { tibias: 'aux tibias', genou: "à l'arrière du genou", chevilles: 'aux chevilles' } as const;

export function suiviDouleurs(donnees: Donnees): SuiviDouleurs {
  const faites = terminees(donnees, '9999-12-31');
  const suivi: SuiviDouleurs = { pauseCourse: false, pausePlio: false, alertes: [] };

  // Douleur de 5 ou plus après une course, ou douleur le lendemain : la course suivante devient du cardio sans impact.
  for (const r of faites) {
    const aCouru = r.seance.contenu.blocs.some((b) => b.exercices.some(estCourseFacile));
    if (aCouru && douleurCourse(r) === 'recul') suivi.courseEnCardioApres = r.date;
  }
  if (suivi.courseEnCardioApres) {
    const apres = suivi.courseEnCardioApres;
    const consommee = faites.some((r) => r.date > apres && r.seance.contenu.blocs.some((b) => b.exercices.some((p) => p.remplaceCourse || estCourseFacile(p))));
    if (consommee) suivi.courseEnCardioApres = undefined;
  }

  // Tension derrière la cuisse ou le genou pendant les sprints : 1 semaine sans V3 ni vitesse maximale.
  for (const r of faites) {
    if (Object.values(r.exercices).some((x) => x.tension)) suivi.vitesseMaxEnPauseJusquau = ajouterJours(r.date, 7);
  }

  // 5 ou plus pendant plus d'une semaine : pause des exercices liés à la zone, et conseil de voir la physio.
  for (const zone of Object.keys(ZONES) as (keyof typeof ZONES)[]) {
    const notes: { date: DateISO; v: number }[] = [];
    for (const r of faites) {
      if (r.douleurs?.[zone] !== undefined) notes.push({ date: r.date, v: r.douleurs[zone]! });
      if (r.douleursLendemain?.[zone] !== undefined) notes.push({ date: ajouterJours(r.date, 1), v: r.douleursLendemain[zone]! });
    }
    notes.sort((a, b) => (a.date < b.date ? -1 : 1));
    let debut: DateISO | undefined;
    for (const n of notes) debut = n.v >= SEUIL_RECUL ? (debut ?? n.date) : undefined;
    const derniere = notes.at(-1);
    if (debut && derniere && ecartJours(debut, derniere.date) >= 7) {
      if (zone === 'chevilles') suivi.pausePlio = true;
      else suivi.pauseCourse = true;
      suivi.alertes.push(
        `Douleur de 5 ou plus ${ZONES[zone]} depuis plus d'une semaine : ${zone === 'chevilles' ? 'la pliométrie est en pause' : 'la course est en pause'}. Va voir la physio.`,
      );
    }
  }
  return suivi;
}

// ---------- Test demi-Cooper, VMA et allures (sections 5 et 7) ----------

export const LONGUEUR_PISTE = 460;
export const distanceCooper = (tours = 0, reste = 0) => tours * LONGUEUR_PISTE + reste;

export interface Allures {
  /** VMA en km/h, ajustements compris. Absente avant le premier test demi-Cooper. */
  vma?: number;
  /** VMA tirée du dernier test : distance en mètres ÷ 200. */
  vmaTest?: number;
  /** Ajustement depuis le dernier test : ±0,5 km/h selon les intermittents. */
  ajustement: number;
  dateTest?: DateISO;
}

const estIntermittentDeCourse = (p: Prescription) => p.role === 'intermittent' && p.id !== 'E10';
const effortsPrevus = (p: Prescription) => (p.id === 'E7' ? 1 : (p.series ?? 1) * (p.reps?.min ?? 1));

/**
 * VMA = distance du test demi-Cooper (6 min) ÷ 100 (décision de Lily, 18 novembre 2026). Ensuite (section 5, « Selon les chiffres entrés ») :
 * plus vite que prévu sur au moins la moitié des efforts deux séances de suite : +0,5 km/h ;
 * efforts manqués, ou plus lente sur au moins la moitié des efforts : −0,5 km/h.
 */
export function allures(donnees: Donnees): Allures {
  const faites = terminees(donnees, '9999-12-31');
  let resultat: Allures = { ajustement: 0 };
  let viteDeSuite = 0;
  for (const r of faites) {
    const c = r.exercices['tests:T-cooper'];
    if (c?.cooper?.tours !== undefined && !c.pasFait) {
      const vmaTest = distanceCooper(c.cooper.tours, c.cooper.reste) / 100;
      resultat = { vmaTest, vma: vmaTest, ajustement: 0, dateTest: r.date };
      viteDeSuite = 0;
      continue;
    }
    if (resultat.vmaTest === undefined) continue;
    for (const b of r.seance.contenu.blocs) {
      for (const p of b.exercices.filter(estIntermittentDeCourse)) {
        const x = r.exercices[`${b.type}:${p.id}`];
        const manque = !!x?.pasFait || (x?.nombre ?? effortsPrevus(p)) < effortsPrevus(p) || x?.rythme === 'plus-lent';
        if (manque) {
          resultat.ajustement -= 0.5;
          viteDeSuite = 0;
        } else if (x?.rythme === 'plus-vite') {
          viteDeSuite += 1;
          if (viteDeSuite === 2) {
            resultat.ajustement += 0.5;
            viteDeSuite = 0;
          }
        } else viteDeSuite = 0;
      }
    }
    resultat.vma = resultat.vmaTest + resultat.ajustement;
  }
  return resultat;
}

/** Plus haut nombre de répétitions par série de chaque format (version « plus difficile » de la banque). */
export const INTERMITTENTS_MAX: Record<string, number> = { E5: 10, E6: 8, E8: 10, E12: 10 };

/**
 * Intermittents : 1 répétition de plus par série chaque fois que le format revient après une séance réussie,
 * jusqu'au haut de la fourchette. Les semaines légères ne comptent pas.
 */
export function intermittentsEnPlus(cal: Calendrier, donnees: Donnees, avant: DateISO): Record<string, number> {
  const plus: Record<string, number> = {};
  for (const r of terminees(donnees, avant)) {
    if (cal.semaines[r.semaine - 1]?.legere?.etendue === 'complete') continue;
    for (const b of r.seance.contenu.blocs) {
      for (const p of b.exercices.filter((x) => x.role === 'intermittent' && INTERMITTENTS_MAX[x.id])) {
        const x = r.exercices[`${b.type}:${p.id}`];
        const reussi = !x?.pasFait && (x?.nombre ?? effortsPrevus(p)) >= effortsPrevus(p) && x?.rythme !== 'plus-lent';
        if (reussi) plus[p.id] = (plus[p.id] ?? 0) + 1;
      }
    }
  }
  return plus;
}

// ---------- Écarts entre les côtés (section 6, « Ce que les retests changent ») ----------

export interface SerieEnPlus {
  cote: 'gauche' | 'droite';
  /** Écart en %, arrondi. */
  ecart: number;
}

/** Test → exercice qui reçoit 1 série de plus du côté le plus faible. */
const TESTS_COTES: Record<string, string> = { 'T-F7': 'F7', 'T-mollet': 'M1', 'T-cheville': 'M1', 'T-saut-une-jambe': 'P10' };

/** Écart de plus de 10 % au dernier test : 1 série de plus du côté le plus faible, jusqu'au retest suivant. */
export function seriesEnPlus(donnees: Donnees): Record<string, SerieEnPlus> {
  const derniers: Record<string, { gauche: number; droite: number }> = {};
  for (const r of terminees(donnees, '9999-12-31')) {
    for (const test of Object.keys(TESTS_COTES)) {
      const m = r.exercices[`tests:${test}`]?.mesure;
      if (m?.gauche && m.droite) derniers[test] = { gauche: m.gauche, droite: m.droite };
    }
  }
  const resultat: Record<string, SerieEnPlus> = {};
  for (const [test, m] of Object.entries(derniers)) {
    const ecart = Math.abs(m.gauche - m.droite) / Math.max(m.gauche, m.droite);
    if (ecart <= 0.1) continue;
    const id = TESTS_COTES[test]!;
    const s: SerieEnPlus = { cote: m.gauche < m.droite ? 'gauche' : 'droite', ecart: Math.round(ecart * 100) };
    if (!resultat[id] || resultat[id].ecart < s.ecart) resultat[id] = s;
  }
  return resultat;
}

// ---------- Test demi-Cooper sous condition, semaine légère anticipée (section 6) ----------

/** Le test demi-Cooper est proposé dès que Lily a couru 20 min en continu deux fois sans douleur (section 5). */
export function conditionCooper(donnees: Donnees, avant: DateISO): boolean {
  let fois = 0;
  for (const r of terminees(donnees, avant)) {
    const vingtMinutes = r.seance.contenu.blocs.some((b) =>
      b.exercices.some((p) => estCourseFacile(p) && /^Étape [5-7]/.test(p.format ?? '') && !r.exercices[`${b.type}:${p.id}`]?.pasFait),
    );
    if (vingtMinutes && douleurCourse(r) === 'ok' && Math.max(r.douleurs?.tibias ?? 0, r.douleurs?.genou ?? 0) <= 2) fois++;
  }
  return fois >= 2;
}

/**
 * Semaine légère anticipée (section 6) : la semaine qui suit 2 séances avec une note d'effort de 9 ou plus,
 * ou une douleur de 3 ou 4 à deux endroits en même temps. Plus les semaines que Lily a demandées.
 */
export function semainesLegeresAnticipees(donnees: Donnees, demandees: number[] = [], automatiques = false): { semaine: number; raison: string }[] {
  const liste = demandees.map((semaine) => ({ semaine, raison: 'Semaine légère demandée' }));
  // Décision de Lily (18 novembre 2026) : pas de semaine légère automatique, seulement à sa demande.
  if (!automatiques) return liste;
  const parSemaine = new Map<number, ResultatSeance[]>();
  for (const r of terminees(donnees, '9999-12-31')) parSemaine.set(r.semaine, [...(parSemaine.get(r.semaine) ?? []), r]);
  for (const [semaine, resultats] of parSemaine) {
    if (resultats.filter((r) => (r.effort ?? 0) >= 9).length >= 2) {
      liste.push({ semaine: semaine + 1, raison: "Semaine légère anticipée : 2 séances avec un effort de 9 ou plus la semaine d'avant" });
    }
    const deuxZones = resultats.some((r) =>
      [r.douleurs, r.douleursLendemain].some((d) => Object.values(d ?? {}).filter((v) => v !== undefined && v >= 3 && v <= 4).length >= 2),
    );
    if (deuxZones) liste.push({ semaine: semaine + 1, raison: "Semaine légère anticipée : douleur de 3 ou 4 à deux endroits la semaine d'avant" });
  }
  return liste;
}
