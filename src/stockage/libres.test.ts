import { describe, expect, it } from 'vitest';
import { SAISON_2026_2027 } from '../donnees/saison-2026-2027';
import { genererCalendrier } from '../moteur/calendrier';
import { ajouterJours, joursEntre } from '../moteur/dates';
import { derniereActivite } from '../moteur/progression';
import { texteCommentaires } from './commentaires';
import { conseilVeille, detailLibre } from './libres';
import { calculerSaison } from './saison';
import { creerSauvegarde, lireSauvegarde } from './sauvegarde';
import { bilanSemaine, calculerSuivi, etatDuPlan } from './suivi';
import { DONNEES_VIDES, type Donnees, type SeanceLibre } from './types';

const cal = genererCalendrier(SAISON_2026_2027);
const jours = (n: number) => joursEntre(cal.semaines[n - 1]!.debut, cal.semaines[n - 1]!.fin);
const [lundi, mardi, mercredi, jeudi] = jours(2) as [string, string, string, string];
const donnees = (): Donnees => ({ ...structuredClone(DONNEES_VIDES), choix: { 2: { nbSeances: 3, joursDisponibles: jours(2) } } });
const libre = (x: Partial<SeanceLibre>): SeanceLibre => ({ id: 'l1', date: mardi, gym: { minutes: 60, travail: ['haut'] }, modifieLe: '', ...x });
const semaine2 = (d: Donnees, aujourdhui: string) => calculerSaison(cal, d, aujourdhui)[1]!;
const planifiee = (d: Donnees, type: string) => {
  const { contenu: _c, ...s } = semaine2(d, lundi).seances.find((x) => x.seance.type === type)!.seance;
  return s;
};

describe('autres séances, hors programme (ajout du 22 décembre 2026)', () => {
  it('une séance remplacée compte comme faite, sans déplacer les autres', () => {
    const d = donnees();
    const avant = semaine2(d, lundi).seances.map((s) => s.seance.date);
    d.seancesLibres = [libre({ remplace: planifiee(d, 'B') })];
    const s = semaine2(d, mardi);
    expect(s.seances.map((x) => x.seance.date)).toEqual(avant);
    expect(s.seances.filter((x) => x.etat === 'remplacee').map((x) => x.seance.type)).toEqual(['B']);
    expect(s.libres).toHaveLength(1);
  });

  it('en plus : les séances prévues restent à faire', () => {
    const d = donnees();
    d.seancesLibres = [libre({})];
    expect(semaine2(d, lundi).seances.every((x) => x.etat === 'a-faire')).toBe(true);
  });

  it('semaine déjà changée en cours de route : noter une autre séance ne déplace rien non plus', () => {
    const d = donnees();
    d.choix[2]!.depuis = lundi;
    const avant = semaine2(d, lundi).seances.map((s) => s.seance.date);
    d.seancesLibres = [libre({ remplace: planifiee(d, 'B') })];
    expect(semaine2(d, mardi).seances.map((x) => x.seance.date)).toEqual(avant);
  });

  it('semaine changée après : la séance remplacée compte le jour où l’autre a été faite, et il reste 2 séances à placer', () => {
    const d = donnees();
    const b = planifiee(d, 'B');
    d.seancesLibres = [libre({ remplace: b })];
    d.choix[2] = { ...d.choix[2]!, depuis: mercredi, libresPlacees: ['l1'] };
    const s = semaine2(d, mercredi);
    expect(s.seances).toHaveLength(3);
    const r = s.seances.filter((x) => x.etat === 'remplacee');
    expect(r.map((x) => [x.seance.date, x.seance.type])).toEqual([[mardi, 'B']]);
    expect(s.seances.filter((x) => x.etat === 'a-faire').map((x) => x.seance.type).sort()).toEqual(['A', 'C']);
    expect(s.seances.filter((x) => x.etat === 'a-faire').every((x) => x.seance.date >= mercredi)).toBe(true);
  });

  it('une séance du programme finalement terminée passe avant le remplacement', () => {
    const d = donnees();
    const s = semaine2(d, lundi).seances.find((x) => x.seance.type === 'B')!.seance;
    d.seancesLibres = [libre({ remplace: planifiee(d, 'B') })];
    d.resultats[s.date] = { date: s.date, semaine: 2, seance: s, exercices: {}, terminee: true, effort: 7, modifieLe: '' };
    expect(semaine2(d, s.date).seances.find((x) => x.seance.date === s.date)!.etat).toBe('faite');
  });

  it('compte comme de l’entraînement pour la règle des 10 jours', () => {
    const d = donnees();
    expect(derniereActivite(cal, d, jeudi)).toBeUndefined();
    d.seancesLibres = [libre({})];
    expect(derniereActivite(cal, d, jeudi)).toBe(mardi);
  });

  it('ne fait pas avancer la course', () => {
    const d = donnees();
    d.seancesLibres = [libre({ course: { minutes: 40, km: 7 }, gym: undefined, remplace: planifiee(d, 'A') })];
    const saison = calculerSaison(cal, d, jours(3)[0]!);
    expect(saison[2]!.progression.etapeCourse).toBe(saison[1]!.progression.etapeCourse);
  });

  it('conseil de prudence : course ou jambes la veille seulement', () => {
    const seance = { date: mercredi, course: true, charge: 'elevee' as const };
    expect(conseilVeille(seance, [libre({ course: { minutes: 30 }, gym: undefined })])).toContain('deux jours de course de suite');
    expect(conseilVeille(seance, [libre({ gym: { minutes: 60, travail: ['bas'] } })])).toContain('travaillé les jambes mardi');
    expect(conseilVeille(seance, [libre({})])).toBeUndefined();
    expect(conseilVeille(seance, [libre({ date: lundi, course: { minutes: 30 } })])).toBeUndefined();
    expect(conseilVeille({ ...seance, course: false, charge: 'faible' }, [libre({ course: { minutes: 30 } })])).toBeUndefined();
  });

  it('affiche le conseil sur la séance du lendemain et dans la semaine', () => {
    const d = donnees();
    const a = planifiee(d, 'A');
    // La veille peut tomber la semaine d'avant (séance le lundi).
    d.seancesLibres = [libre({ date: ajouterJours(a.date, -1), course: { minutes: 30 }, gym: undefined })];
    const s = semaine2(d, a.date);
    expect(s.seances.find((x) => x.seance.date === a.date)!.conseil).toContain('de course de suite');
    expect(s.messages.some((m) => m.includes('de course de suite'))).toBe(true);
  });

  it('entre dans la régularité, le bilan, les totaux et les minutes de course', () => {
    const d = donnees();
    d.seancesLibres = [
      libre({ course: { minutes: 30, km: 5 }, remplace: planifiee(d, 'B') }),
      libre({ id: 'l2', date: jeudi }),
    ];
    const apres = jours(3)[0]!;
    const saison = calculerSaison(cal, d, apres);
    const suivi = calculerSuivi(saison, d, apres);
    const b = bilanSemaine(saison[1]!, suivi, d);
    expect([b.faites, b.prevues, b.enPlus, b.minutes]).toEqual([1, 3, 1, 150]);
    expect(suivi.seancesFaites).toBe(2);
    expect(suivi.courbes.courseParSemaine[1]!.minutes).toBe(30);
    expect(etatDuPlan(saison, d, apres, cal.config.echeance).regularite).toBe(33);
  });

  it('est gardée dans la sauvegarde ; une ancienne sauvegarde sans autres séances se lit toujours', () => {
    const d = donnees();
    d.seancesLibres = [libre({})];
    const s = { programmes: [{ meta: { id: 'p1', nom: 'x', creeLe: '' }, donnees: d }], actif: 'p1', preferences: d.preferences, statuts: {} };
    const { contenu } = creerSauvegarde(s, mardi);
    expect(lireSauvegarde(contenu).programmes[0]!.donnees.seancesLibres).toEqual(d.seancesLibres);
    const ancienne = JSON.parse(contenu);
    delete ancienne.programmes[0].donnees.seancesLibres;
    expect(lireSauvegarde(JSON.stringify(ancienne)).programmes[0]!.donnees.seancesLibres).toEqual([]);
  });

  it('apparaît dans le texte pour Claude', () => {
    const d = donnees();
    d.seancesLibres = [libre({ course: { minutes: 30, km: 5.2 }, effort: 6, note: 'programme de mon ami' })];
    expect(detailLibre(d.seancesLibres[0]!)).toBe('course 30 min, 5,2 km · gym 60 min (haut du corps)');
    expect(texteCommentaires('Saison', d)).toContain(`- ${mardi} : course 30 min, 5,2 km · gym 60 min (haut du corps) ; effort 6/10 ; en plus du programme ; « programme de mon ami »`);
  });
});
