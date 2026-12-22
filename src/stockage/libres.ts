// Autres séances, faites hors du programme (Règles, section 7, « Ajouts du 22 décembre 2026 ») :
// elles comptent comme de l'entraînement, peuvent remplacer une séance prévue, et donnent un conseil de prudence
// pour le lendemain. Les charges et les étapes de course n'avancent pas : on ne connaît pas leur détail.

import { ajouterJours, JOURS, jourSemaine, type DateISO } from '../moteur/dates';
import type { SeancePlanifiee } from '../moteur/semaine';
import type { SeanceLibre, TravailGym } from './types';

export const TRAVAUX: { id: TravailGym; nom: string }[] = [
  { id: 'haut', nom: 'Haut du corps' },
  { id: 'bas', nom: 'Bas du corps' },
  { id: 'tronc', nom: 'Abdos et tronc' },
  { id: 'explosif', nom: 'Sauts et explosivité' },
  { id: 'mobilite', nom: 'Mobilité' },
];

export const minutesLibre = (l: SeanceLibre) => (l.course?.minutes ?? 0) + (l.gym?.minutes ?? 0);
export const nomLibre = (l: SeanceLibre) => (l.course && l.gym ? 'Course et gym' : l.course ? 'Course' : 'Gym');
export const iconeLibre = (l: SeanceLibre) => (l.course ? '🏃' : '🏋️');
export const travailLibre = (l: SeanceLibre) => TRAVAUX.filter((t) => l.gym?.travail.includes(t.id)).map((t) => t.nom.toLowerCase());

/** « course 30 min, 5,2 km · gym 45 min (haut du corps, abdos et tronc) » */
export function detailLibre(l: SeanceLibre): string {
  const parts: string[] = [];
  if (l.course) parts.push(`course ${l.course.minutes} min${l.course.km ? `, ${l.course.km.toLocaleString('fr-CA')} km` : ''}`);
  if (l.gym) parts.push(`gym ${l.gym.minutes} min${l.gym.travail.length ? ` (${travailLibre(l).join(', ')})` : ''}`);
  return parts.join(' · ');
}

const jambes = (l: SeanceLibre) => !!l.gym?.travail.some((t) => t === 'bas' || t === 'explosif');

/** La séance remplacée, telle qu'elle a vraiment été faite : son jour, sa course et sa charge pour les jambes. Un test n'est pas fait. */
export function seanceVraimentFaite(l: SeanceLibre): SeancePlanifiee {
  return {
    ...l.remplace!,
    date: l.date,
    test: undefined,
    course: !!l.course,
    charge: jambes(l) ? 'elevee' : l.course ? 'moyenne' : 'faible',
    lieu: l.gym ? 'gym' : 'piste',
  };
}

/** Conseil pour une séance de course ou de jambes, quand Lily a couru ou travaillé les jambes la veille dans une autre séance. */
export function conseilVeille(seance: Pick<SeancePlanifiee, 'date' | 'course' | 'charge'>, libres: SeanceLibre[]): string | undefined {
  const jour = (d: DateISO) => JOURS[jourSemaine(d) - 1]!;
  const veille = libres.filter((l) => l.date === ajouterJours(seance.date, -1));
  if (seance.course && veille.some((l) => l.course)) {
    return `Tu as couru ${jour(ajouterJours(seance.date, -1))} : ça fait deux jours de course de suite. Surveille tes tibias ; si ça tire, saute la course de ${jour(seance.date)}.`;
  }
  if ((seance.course || seance.charge !== 'faible') && veille.some((l) => l.course || jambes(l))) {
    const quoi = veille.some(jambes) ? 'travaillé les jambes' : 'couru';
    return `Tu as ${quoi} ${jour(ajouterJours(seance.date, -1))}, la veille de ta séance de ${jour(seance.date)}. Écoute tes jambes : si elles sont lourdes, baisse les charges ou change de jour.`;
  }
  return undefined;
}
