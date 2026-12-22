// Recalcule toute la saison à partir de ce que Lily a entré : choix de chaque semaine, résultats, décisions d'essai.
// Une séance déjà commencée garde le contenu figé à sa première vraie saisie (pas un simple commentaire).

import { detaillerSemaine, type EtatContenu, type SeanceDetaillee } from '../moteur/contenu';
import { ajouterJours, ecartJours, type DateISO } from '../moteur/dates';
import { genererCalendrier } from '../moteur/calendrier';
import {
  allures,
  apresSemaine,
  conditionCooper,
  autresJoursActifs,
  intermittentsEnPlus,
  PROGRESSION_INITIALE,
  semainesLegeresAnticipees,
  seriesEnPlus,
  suiviDouleurs,
  type EtatProgression,
} from '../moteur/progression';
import { planifierSemaine, type ChoixSemaine, type PlanSemaine, type SeancePlanifiee, type SeancesPrecedentes } from '../moteur/semaine';
import type { Calendrier, RetestPrevu, Semaine, TypeRetest } from '../moteur/types';
import { conseilVeille, seanceVraimentFaite } from './libres';
import type { Donnees, ResultatSeance, SeanceLibre } from './types';

/** « remplacee » : Lily a fait une autre séance (hors programme) à la place ; elle compte comme faite. */
export type EtatSeance = 'a-faire' | 'en-cours' | 'faite' | 'manquee' | 'remplacee';

export const compteCommeFaite = (e: EtatSeance) => e === 'faite' || e === 'remplacee';

export interface SeanceAffichee {
  seance: SeanceDetaillee;
  resultat?: ResultatSeance;
  etat: EtatSeance;
  /** L'autre séance faite à la place de celle-ci. */
  libre?: SeanceLibre;
  /** Conseil de prudence : course ou jambes la veille, dans une autre séance. */
  conseil?: string;
}

export interface SemaineCalculee {
  semaine: Semaine;
  choix?: ChoixSemaine;
  plan?: PlanSemaine;
  seances: SeanceAffichee[];
  /** Autres séances (hors programme) faites cette semaine. */
  libres: SeanceLibre[];
  messages: string[];
  /** Une séance a déjà été saisie : les jours ne peuvent plus être changés. */
  commencee: boolean;
  /** Progression au début de la semaine (étape de course, sprints, niveau de pliométrie). */
  progression: EtatProgression;
  /** Lily a demandé que cette semaine soit légère. */
  legereDemandee: boolean;
}

/** Date du jour sur le téléphone (heure locale), au format AAAA-MM-JJ. */
export function dateLocale(d = new Date()): DateISO {
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Semaine à afficher en ouvrant l'app : celle du jour, la 1re avant le début, la dernière après la fin. */
export function semaineDuJour(cal: Calendrier, aujourdhui: DateISO): number {
  const s = cal.semaines.find((x) => aujourdhui >= x.debut && aujourdhui <= x.fin);
  if (s) return s.numero;
  return aujourdhui < cal.semaines[0]!.debut ? 1 : cal.semaines.length;
}

/** Décisions après les essais (section 6), la plus récente l'emporte. */
export function decisionsEssais(donnees: Donnees): Pick<EtatContenu, 'statuts' | 'reessais'> {
  const statuts: NonNullable<EtatContenu['statuts']> = {};
  const reessais = new Set<string>();
  const resultats = Object.values(donnees.resultats).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const r of resultats) {
    for (const [cle, ex] of Object.entries(r.exercices)) {
      if (!ex.decision) continue;
      const id = cle.slice(cle.indexOf(':') + 1);
      if (ex.decision === 'garde') statuts[id] = 'valide';
      if (ex.decision === 'refuse') statuts[id] = 'exclu';
      if (ex.decision === 'reessai') reessais.add(id);
      else reessais.delete(id);
    }
  }
  return { statuts, reessais: [...reessais] };
}

/** Exercices « à essayer » vraiment faits pendant une séance terminée. */
function essaisFaits(r: ResultatSeance): string[] {
  if (!r.terminee) return [];
  return r.seance.contenu.blocs.flatMap((b) =>
    b.exercices.filter((p) => p.essai && !r.exercices[`${b.type}:${p.id}`]?.pasFait).map((p) => p.id),
  );
}

/** Test présent dans une séance : journée 1 (squat), sprint, Cooper. */
const TEST_DE: Partial<Record<TypeRetest, string>> = { journee1: 'T-F1', sprint: 'T-sprint-10', cooper: 'T-cooper' };
const contientTest = (r: ResultatSeance, type: TypeRetest) => r.terminee && r.seance.contenu.blocs.some((b) => b.exercices.some((p) => p.id === TEST_DE[type]));
const testFait = (donnees: Donnees, type: TypeRetest) => Object.values(donnees.resultats).some((r) => contientTest(r, type));

export function calculerSaison(calBase: Calendrier, donnees: Donnees, aujourdhui: DateISO): SemaineCalculee[] {
  // Semaines légères anticipées ou demandées (section 6) : le calendrier est refait avec elles,
  // ce qui remet à zéro le compte des semaines normales de suite.
  // Matchs réguliers et tournois ajoutés par Lily (section 4) : ils entrent dans le calendrier comme les autres.
  const anticipees = semainesLegeresAnticipees(donnees, donnees.legeresDemandees ?? []).filter((l) => l.semaine <= calBase.semaines.length);
  const ajouts = donnees.saison ?? { matchsReguliers: [], tournois: [] };
  const cal = genererCalendrier({
    ...calBase.config,
    semainesLegeres: [...calBase.config.semainesLegeres, ...anticipees],
    matchsReguliers: [...calBase.config.matchsReguliers, ...ajouts.matchsReguliers],
    tournois: [...calBase.config.tournois, ...ajouts.tournois].sort((a, b) => (a.debut < b.debut ? -1 : 1)),
  });
  // Les statuts changés dans l'écran Exercices passent après les décisions d'essai.
  const decisions = decisionsEssais(donnees);
  const statuts = { ...decisions.statuts, ...donnees.statuts };
  const reessais = decisions.reessais;
  const vitesses = allures(donnees);
  const cotes = seriesEnPlus(donnees);
  let reportes: RetestPrevu[] = [];
  const essais: Record<string, number> = {};
  const compter = (ids: string[]) => ids.forEach((id) => (essais[id] = (essais[id] ?? 0) + 1));
  let precedentes: SeancesPrecedentes = [];
  // Étape de course de départ : d'après la dernière course faite sans douleur (questionnaire de création).
  let progression: EtatProgression = { ...PROGRESSION_INITIALE, etapeCourse: calBase.config.niveau?.etapeCourse ?? PROGRESSION_INITIALE.etapeCourse };
  const douleurs = suiviDouleurs(donnees);
  let courseEnCardioApres = douleurs.courseEnCardioApres;
  // Matchs, tournois et autres séances : ils comptent comme de l'entraînement pour la règle des 10 jours.
  const autresJours = autresJoursActifs(cal, donnees);

  return cal.semaines.map((semaine) => {
    const choix = donnees.choix[semaine.numero];
    const messagesTests: string[] = [];
    // Test manqué la semaine d'avant : il est reporté (sauf pendant l'affûtage, sans test).
    if (reportes.length && semaine.phase !== 'affutage') {
      for (const r of reportes) {
        if (semaine.retests.some((x) => x.type === r.type)) continue;
        // Reportée après le 1er décembre, la journée 1 comprend aussi le sprint.
        semaine.retests.push({ ...r, semaine: semaine.numero, moment: 'semaine', sansSprint: false });
        messagesTests.push(`${r.type === 'cooper' ? 'Test demi-Cooper' : r.type === 'sprint' ? 'Test de sprint' : 'Tests de la journée 1'} reporté de la semaine dernière.`);
      }
    }
    reportes = [];
    // Test demi-Cooper « dès que la condition est remplie » : 20 min de course en continu, deux fois, sans douleur.
    const condition = semaine.retests.find((r) => r.type === 'cooper' && r.moment === 'condition');
    if (condition && !testFait(donnees, 'cooper') && conditionCooper(donnees, semaine.debut)) {
      semaine.retests = semaine.retests.map((r) => (r === condition ? { ...r, moment: 'semaine' } : r));
      messagesTests.push('Test demi-Cooper proposé cette semaine : tu as couru 20 min en continu deux fois sans douleur.');
    }
    const tous = Object.values(donnees.resultats).filter((r) => r.semaine === semaine.numero);
    // Une séance à venir où Lily n'a encore rien fait (seulement un commentaire ou une décision d'essai) n'est pas figée :
    // elle suit les changements du plan et de l'app (décision du 14 décembre 2026).
    const nonFigee = (r: ResultatSeance) => !r.terminee && r.date >= aujourdhui && !saisieReelle(r);
    const resultats = tous.filter((r) => !nonFigee(r));
    const libres = donnees.seancesLibres.filter((l) => l.date >= semaine.debut && l.date <= semaine.fin);
    const auDebut = progression;
    const aVenir = semaine.fin >= aujourdhui;
    if (!choix) {
      // Pas de plan cette semaine : seules les séances déjà saisies comptent.
      tous.forEach((r) => compter(essaisFaits(r)));
      precedentes = tous.map((r) => r.seance);
      const seances = tous.map((r) => ({ seance: r.seance, resultat: r, etat: r.terminee ? ('faite' as const) : ('en-cours' as const) }));
      progression = apresSemaine(progression, semaine, seances, autresJours);
      if (semaine.fin < aujourdhui) {
        for (const r of semaine.retests) {
          if (r.type !== 'mini' && r.moment !== 'condition' && !resultats.some((x) => contientTest(x, r.type))) reportes.push(r);
        }
      }
      return {
        semaine,
        seances,
        libres,
        messages: aVenir ? douleurs.alertes : [],
        commencee: tous.length > 0,
        progression: auDebut,
        legereDemandee: (donnees.legeresDemandees ?? []).includes(semaine.numero),
      };
    }

    // Retour après 10 jours ou plus sans entraînement : la course reprend une étape plus bas (section 5).
    const reference = semaine.debut > aujourdhui ? semaine.debut : aujourdhui;
    const dernierAutre = autresJours.filter((d) => d < reference).at(-1);
    const actif = progression.dernierJour !== undefined && dernierAutre !== undefined && dernierAutre > progression.dernierJour ? dernierAutre : progression.dernierJour;
    const retour = aVenir && actif !== undefined && ecartJours(actif, reference) >= 10;
    // Semaine changée en cours de route : les séances déjà faites ou commencées restent à leur place.
    // Séances remplacées par une autre séance (hors programme) : elles comptent comme faites. Si la semaine a été changée
    // après, elles passent au jour où l'autre séance a eu lieu ; sinon elles gardent leur jour, et le plan ne bouge pas.
    const remplacees = new Map<DateISO, SeanceLibre>();
    const fixesLibres: SeancePlanifiee[] = [];
    const abandonnees = new Set<DateISO>();
    for (const l of libres) {
      if (!l.remplace || donnees.resultats[l.remplace.date]?.terminee) continue;
      abandonnees.add(l.remplace.date);
      const deplacee = (choix.libresPlacees ?? []).includes(l.id) && !remplacees.has(l.date) && !donnees.resultats[l.date]?.terminee;
      const fixe = deplacee ? seanceVraimentFaite(l) : l.remplace;
      if (remplacees.has(fixe.date)) continue;
      remplacees.set(fixe.date, l);
      fixesLibres.push(fixe);
    }
    const commencees = resultats.filter((r) => r.terminee || !(abandonnees.has(r.date) || remplacees.has(r.date)));
    const faites: SeancePlanifiee[] = choix.depuis ? [...commencees.map((r) => r.seance), ...fixesLibres] : [];
    const lundiSuivant = ajouterJours(semaine.fin, 1);
    const lundiSuivantPrevu = (donnees.choix[semaine.numero + 1]?.joursDisponibles ?? []).includes(lundiSuivant);
    const plan = planifierSemaine(cal, semaine.numero, choix, precedentes, faites, lundiSuivantPrevu);
    const contenu = detaillerSemaine(cal, plan, {
      statuts,
      reessais,
      essais: { ...essais },
      etapeCourse: Math.max(1, progression.etapeCourse - (retour ? 1 : 0)),
      sprintsEnPlus: progression.phaseSprints === semaine.phase ? progression.sprintsEnPlus : 0,
      niveauPlio: progression.niveauPlio,
      vitesseMaxEnPauseJusquau: douleurs.vitesseMaxEnPauseJusquau,
      pauseCourse: aVenir && douleurs.pauseCourse,
      pausePlio: aVenir && douleurs.pausePlio,
      courseEnCardioApres,
      vma: vitesses.vma,
      alluresConnues: calBase.config.niveau?.alluresConnues,
      intermittentsEnPlus: intermittentsEnPlus(cal, donnees, semaine.debut),
      seriesEnPlus: cotes,
    });
    if (contenu.courseEnCardioUtilisee) courseEnCardioApres = undefined;
    const seances: SeanceAffichee[] = contenu.seances.map((s) => {
      const resultat = donnees.resultats[s.date];
      const libre = remplacees.get(s.date);
      if (libre) return { seance: s, resultat, etat: 'remplacee', libre };
      if (resultat && nonFigee(resultat)) {
        // Le contenu suit le plan ; la saisie garde ses commentaires et ses décisions.
        compter(essaisFaits(resultat));
        return { seance: s, resultat: { ...resultat, seance: s }, etat: 'en-cours' };
      }
      if (resultat) {
        compter(essaisFaits(resultat));
        return { seance: resultat.seance, resultat, etat: resultat.terminee ? 'faite' : 'en-cours' };
      }
      // Une séance à venir compte comme faite pour les essais des semaines suivantes ; une séance manquée, non.
      if (s.date >= aujourdhui) compter(s.contenu.essais);
      return { seance: s, etat: s.date < aujourdhui ? 'manquee' : 'a-faire' };
    });
    // Séance remplacée dont le jour a changé dans le plan (rare) : on la retrouve par son type.
    for (const libre of remplacees.values()) {
      if (seances.some((s) => s.libre === libre)) continue;
      const i = seances.findIndex((s) => s.seance.type === libre.remplace!.type && !s.resultat && !s.libre);
      if (i >= 0) seances[i] = { seance: seances[i]!.seance, etat: 'remplacee', libre };
    }
    // Séances saisies un jour qui n'est plus dans le plan (rare) : on les garde.
    for (const r of commencees) {
      if (!seances.some((s) => s.seance.date === r.date)) {
        compter(essaisFaits(r));
        seances.push({ seance: r.seance, resultat: r, etat: r.terminee ? 'faite' : 'en-cours' });
      }
    }
    seances.sort((a, b) => (a.seance.date < b.seance.date ? -1 : 1));
    precedentes = seances.map((s) => s.seance);
    progression = apresSemaine(progression, semaine, seances, autresJours);
    // Semaine finie sans le test prévu (séance manquée, ou A placée avant le sprint à 100 %) : report.
    if (semaine.fin < aujourdhui) {
      for (const r of semaine.retests) {
        if (r.type === 'mini' || r.moment === 'condition') continue;
        if (!seances.some((s) => s.resultat && contientTest(s.resultat, r.type))) reportes.push(r);
      }
    }
    // Course ou jambes la veille dans une autre séance : conseil de prudence (décision du 22 décembre 2026).
    for (const s of seances) {
      if (s.seance.date >= aujourdhui && (s.etat === 'a-faire' || s.etat === 'en-cours')) s.conseil = conseilVeille(s.seance, donnees.seancesLibres);
    }
    return {
      semaine,
      choix,
      plan,
      seances,
      libres,
      messages: [...(aVenir ? douleurs.alertes : []), ...messagesTests, ...seances.flatMap((s) => s.conseil ?? []), ...plan.messages, ...contenu.messages],
      commencee: resultats.length > 0,
      progression: auDebut,
      legereDemandee: (donnees.legeresDemandees ?? []).includes(semaine.numero),
    };
  });
}

/**
 * Lily a vraiment commencé la séance : une série, une mesure, un « Pas fait », une note d'effort ou de douleur,
 * un exercice d'échauffement coché… Un commentaire ou une décision d'essai seuls ne comptent pas.
 */
export function saisieReelle(r: ResultatSeance): boolean {
  if (r.effort !== undefined || r.duree !== undefined || r.douleurs || r.douleursLendemain || (r.echauffementFait ?? []).length) return true;
  return Object.values(r.exercices).some(
    (x) =>
      (x.series ?? []).length > 0 ||
      x.pasFait !== undefined ||
      x.mesure !== undefined ||
      x.cooper !== undefined ||
      x.tension !== undefined ||
      x.rythme !== undefined ||
      [x.nombre, x.distance, x.hauteur, x.temps, x.km].some((v) => v !== undefined) ||
      (x.minutes !== undefined && x.decision === undefined),
  );
}
