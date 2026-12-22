import { describe, expect, it } from 'vitest';
import { SAISON_2026_2027 } from '../donnees/saison-2026-2027';
import { genererCalendrier } from './calendrier';
import { ajouterJours, joursEntre, type DateISO } from './dates';
import { planifierSemaine, type PlanSemaine } from './semaine';

const cal = genererCalendrier(SAISON_2026_2027);
const semaine = (n: number) => cal.semaines[n - 1]!;
const tousLesJours = (n: number) => joursEntre(semaine(n).debut, semaine(n).fin);

/** « 2027-01-11 A » pour chaque séance, dans l'ordre des jours. */
const resume = (p: PlanSemaine) => p.seances.map((s) => `${s.date} ${s.type}${s.variante === 'sans-course' ? ' sans course' : ''}`);

/** Vérifie les règles de placement de la section 3 sur un plan. */
function verifierRegles(p: PlanSemaine, joursMatch: DateISO[]) {
  const parDate = new Map(p.seances.map((s) => [s.date, s]));
  for (const s of p.seances) {
    const suivante = parDate.get(ajouterJours(s.date, 1));
    if (suivante) {
      expect(s.charge === 'elevee' && suivante.charge === 'elevee', `2 jours chargés : ${s.date}`).toBe(false);
      expect(s.course && suivante.course, `2 jours de course : ${s.date}`).toBe(false);
    }
    const presDUnMatch = [-1, 0, 1].some((d) => joursMatch.includes(ajouterJours(s.date, d)));
    if (presDUnMatch) expect(s.charge, `près d'un match : ${s.date}`).toBe('faible');
  }
}

// Règles, section 3, « Exemples ».
describe('exemples des Règles', () => {
  it('1 match le mercredi, 3 séances : lundi A, jeudi C sans course, samedi B', () => {
    // S8 : premier 4 contre 4 le mercredi 13 janvier.
    const p = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: ['2027-01-11', '2027-01-14', '2027-01-16'] });
    expect(resume(p)).toEqual(['2027-01-11 A', '2027-01-14 C sans course', '2027-01-16 B']);
    expect(p.messages).toContain('Séance « haut du corps et course » en version sans course (haut du corps et tronc seulement) : elle tombe le lendemain du match.');
  });

  it('2 matchs (mercredi et jeudi), 2 séances : lundi A, vendredi repos, samedi B', () => {
    const p = planifierSemaine(cal, 8, {
      nbSeances: 2,
      joursDisponibles: ['2027-01-11', '2027-01-15', '2027-01-16'],
      matchsSupplementaires: ['2027-01-14'],
    });
    expect(resume(p)).toEqual(['2027-01-11 A', '2027-01-16 B']);
  });
});

describe('placement des séances', () => {
  it('respecte les règles quand tous les jours sont disponibles', () => {
    for (let n = 1; n <= 16; n++) {
      for (let k = 1; k <= 4; k++) {
        const p = planifierSemaine(cal, n, { nbSeances: k, joursDisponibles: tousLesJours(n) });
        const joursMatch = cal.semaines.flatMap((s) => s.evenements).filter((e) => e.type === 'match' || e.type === 'tournoi');
        verifierRegles(
          p,
          joursMatch.map((e) => e.date),
        );
        expect(p.seances.length, `S${n}, ${k} séances`).toBeGreaterThan(0);
      }
    }
  });

  it('place A, B et C en Fondation sans match, avec 7 jours disponibles', () => {
    const p = planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: tousLesJours(3) });
    expect(p.seances.map((s) => s.type).sort()).toEqual(['A', 'B', 'C']);
    expect(p.messages).toEqual([]);
  });

  it('utilise les séances de la colonne « 2 » en Fondation', () => {
    const p = planifierSemaine(cal, 3, { nbSeances: 2, joursDisponibles: tousLesJours(3) });
    expect(p.seances.map((s) => s.libelle)).toEqual(['Vitesse + course facile', 'Pliométrie + force complète']);
  });

  it('séance unique : une semaine sur la piste, la suivante au gym', () => {
    const s3 = planifierSemaine(cal, 3, { nbSeances: 1, joursDisponibles: ['2026-12-09'] });
    expect(s3.seances).toMatchObject([{ type: 'U', lieu: 'piste', libelle: 'Vitesse + course facile', course: true }]);
    const s4 = planifierSemaine(cal, 4, { nbSeances: 1, joursDisponibles: ['2026-12-16'] });
    expect(s4.seances).toMatchObject([{ type: 'U', lieu: 'gym', libelle: 'Force complète', date: '2026-12-16', course: false }]);
    expect(s4.messages).toEqual([]);
  });

  it('séance unique : un jour « piste seulement » passe avant l’alternance, et l’app le dit', () => {
    const p = planifierSemaine(cal, 4, { nbSeances: 1, joursDisponibles: ['2026-12-16'], lieux: { '2026-12-16': 'piste' } });
    expect(p.seances).toMatchObject([{ type: 'U', lieu: 'piste' }]);
    expect(p.messages).toEqual(['Séance sur la piste cette semaine : c\'est le lieu indiqué pour ce jour-là.']);
  });

  it('jours gym ou piste : A va sur un jour de piste, B et C sur des jours de gym', () => {
    const lieux = { '2026-12-14': 'gym', '2026-12-16': 'piste', '2026-12-18': 'gym' } as const;
    const p = planifierSemaine(cal, 4, { nbSeances: 3, joursDisponibles: Object.keys(lieux), lieux });
    expect(p.seances.find((s) => s.type === 'A')).toMatchObject({ date: '2026-12-16', lieu: 'piste' });
    expect(p.seances.filter((s) => s.type !== 'A').map((s) => `${s.type} ${s.lieu}`).sort()).toEqual(['B gym', 'C gym']);
  });

  it('deux jours « piste seulement » : C passe en version piste ; sans jour de gym, B saute', () => {
    const lieux = { '2026-12-14': 'piste', '2026-12-16': 'piste', '2026-12-18': 'gym' } as const;
    const p = planifierSemaine(cal, 4, { nbSeances: 3, joursDisponibles: Object.keys(lieux), lieux });
    expect(p.seances.map((s) => `${s.type} ${s.lieu}`).sort()).toEqual(['A piste', 'B gym', 'C piste']);
    expect(p.messages.some((m) => m.includes('en version piste'))).toBe(true);
    const sansGym = planifierSemaine(cal, 4, { nbSeances: 3, joursDisponibles: ['2026-12-14', '2026-12-16'], lieux: { '2026-12-14': 'piste', '2026-12-16': 'piste' } });
    expect(sansGym.seances.map((s) => `${s.type} ${s.lieu}`).sort()).toEqual(['A piste', 'C piste']);
  });

  it('réduit le nombre de séances quand il y a moins de jours que de séances, et le dit', () => {
    const p = planifierSemaine(cal, 3, { nbSeances: 4, joursDisponibles: ['2026-12-07', '2026-12-10'] });
    expect(p.seances).toHaveLength(2);
    expect(p.messages[0]).toBe("Tu as donné 2 jours pour 4 séances : l'app prévoit 2 séances.");
  });

  it('transforme C en version sans course plutôt que de la retirer', () => {
    // Trois jours de suite : C entre A et B ne peut pas courir (2 jours de course de suite).
    const p = planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: ['2026-12-07', '2026-12-08', '2026-12-09'] });
    expect(resume(p)).toEqual(['2026-12-07 A', '2026-12-08 C sans course', '2026-12-09 B']);
    expect(p.messages).toEqual(['Séance « haut du corps et course » en version sans course (haut du corps et tronc seulement) : elle tombe à cause des jours choisis.']);
  });

  it('garde les 2 séances quand les jours se suivent : la seconde est plus légère pour les jambes', () => {
    // Deux jours de suite en Fondation : A et B sont chargées, elles ne peuvent pas se suivre.
    const p = planifierSemaine(cal, 3, { nbSeances: 2, joursDisponibles: ['2026-12-07', '2026-12-08'] });
    expect(p.seances.map((s) => `${s.date} ${s.type} ${s.charge}`)).toEqual(['2026-12-07 A elevee', '2026-12-08 U moyenne']);
    expect(p.seances[1]!.libelle).toBe('Force complète');
  });

  it('garde toujours le nombre de séances demandé (décision du 8 décembre 2026)', () => {
    for (let n = 1; n <= 16; n++) {
      const s = cal.semaines[n - 1]!;
      const plafond = s.tournoi || joursEntre(s.debut, s.fin).every((j) => s.joursAlleges.includes(j)) ? 2 : 4;
      for (let k = 1; k <= 4; k++) {
        const p = planifierSemaine(cal, n, { nbSeances: k, joursDisponibles: tousLesJours(n) });
        expect(p.seances.length, `S${n}, ${k} séances`).toBe(Math.min(k, plafond));
      }
    }
  });

  it('seul jour possible 2 jours après un tournoi : la séance est gardée, avec un conseil', () => {
    const p = planifierSemaine(cal, 10, { nbSeances: 3, joursDisponibles: ['2027-01-25', '2027-01-26', '2027-01-27'] });
    expect(p.seances).toHaveLength(3);
    expect(p.messages.some((m) => m.includes("c'est le seul jour possible, alors elle est gardée"))).toBe(true);
  });

  it('ne met une séance le jour du match qu’en dernier recours, en charge faible', () => {
    const p = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: ['2027-01-11', '2027-01-13', '2027-01-16'] });
    expect(resume(p)).toEqual(['2027-01-11 A', '2027-01-13 C sans course', '2027-01-16 B']);
    expect(p.messages.some((m) => m.includes('le jour du match'))).toBe(true);
  });

  it('ne met jamais de séance le jour du match si un autre jour convient', () => {
    const p = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: tousLesJours(8) });
    expect(p.seances.some((s) => s.date === '2027-01-13')).toBe(false);
  });

  it('garde au moins 1 jour de repos complet', () => {
    const p = planifierSemaine(cal, 8, { nbSeances: 4, joursDisponibles: tousLesJours(8) });
    const actifs = new Set([...p.seances.map((s) => s.date), '2027-01-13']);
    expect(actifs.size).toBeLessThan(7);
  });

  it('évite de finir la semaine par une course quand le lundi suivant est prévu', () => {
    for (const n of [3, 8, 11]) {
      const p = planifierSemaine(cal, n, { nbSeances: 3, joursDisponibles: tousLesJours(n) }, [], [], true);
      expect(p.seances.some((s) => s.course && s.date === semaine(n).fin), `S${n}`).toBe(false);
    }
  });

  it('tient compte du dimanche précédent : pas 2 jours de course de suite', () => {
    const dimancheCourse = [{ date: '2026-12-06', charge: 'moyenne' as const, course: true }];
    const p = planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: tousLesJours(3) }, dimancheCourse);
    const lundi = p.seances.find((s) => s.date === '2026-12-07');
    expect(lundi?.course ?? false).toBe(false);
  });

  it('dit « lendemain du tournoi » le lundi qui suit un tournoi', () => {
    const p = planifierSemaine(cal, 10, { nbSeances: 3, joursDisponibles: ['2027-01-25', '2027-01-29', '2027-01-31'] });
    expect(p.messages).toContain('Séance « haut du corps et course » en version sans course (haut du corps et tronc seulement) : elle tombe le lendemain du tournoi.');
  });

  it('ignore un match régulier annulé', () => {
    const p = planifierSemaine(cal, 8, {
      nbSeances: 3,
      joursDisponibles: ['2027-01-11', '2027-01-14', '2027-01-16'],
      matchsAnnules: ['2027-01-13'],
    });
    expect(p.matchs).toEqual([]);
    expect(p.seances.every((s) => s.variante === 'normale')).toBe(true);
  });
});

describe('semaines particulières de 2026-2027', () => {
  it('S1 : les tests de la journée 1 remplacent la séance A', () => {
    const p = planifierSemaine(cal, 1, { nbSeances: 3, joursDisponibles: tousLesJours(1) });
    const test = p.seances.find((s) => s.test === 'journee1');
    expect(test).toMatchObject({ type: 'A', libelle: 'Tests de la journée 1', charge: 'elevee', course: false });
  });

  it('S2 : le test de sprint se fait à la première séance A à partir du 1er décembre', () => {
    const p = planifierSemaine(cal, 2, { nbSeances: 3, joursDisponibles: ['2026-11-30', '2026-12-02', '2026-12-04'] });
    const a = p.seances.find((s) => s.type === 'A');
    expect(a?.test).toBe('sprint');
    expect(a!.date >= '2026-12-01').toBe(true);
  });

  it('S5 (Noël) : 2 séances au plus, d’environ 1 h', () => {
    const p = planifierSemaine(cal, 5, { nbSeances: 4, joursDisponibles: tousLesJours(5) });
    expect(p.seances).toHaveLength(2);
    expect(p.seances.every((s) => s.dureeMax === 60)).toBe(true);
    expect(p.messages).toContain("Période allégée : 2 séances d'environ 1 h, avec les charges gardées.");
  });

  it('S6 : les séances se placent de préférence du 28 au 31 décembre', () => {
    const p = planifierSemaine(cal, 6, { nbSeances: 3, joursDisponibles: tousLesJours(6) });
    expect(p.seances.every((s) => s.date <= '2026-12-31')).toBe(true);
    expect(p.seances.every((s) => s.dureeMax === 90)).toBe(true);
  });

  it('S6 : une séance du 1er au 3 janvier dure 1 h au plus', () => {
    const p = planifierSemaine(cal, 6, { nbSeances: 1, joursDisponibles: ['2027-01-02'] });
    expect(p.seances[0]?.dureeMax).toBe(60);
  });

  it('S9 (tournoi) : 2 séances courtes au plus, rien de chargé dans les 48 h avant le tournoi', () => {
    const p = planifierSemaine(cal, 9, { nbSeances: 4, joursDisponibles: tousLesJours(9) });
    expect(p.seances.length).toBeLessThanOrEqual(2);
    expect(p.seances.every((s) => s.courte)).toBe(true);
    for (const s of p.seances.filter((x) => x.date >= '2027-01-21')) expect(s.charge).toBe('faible');
    expect(p.seances.some((s) => s.date >= '2027-01-23')).toBe(false);
  });

  it('S10 : lundi et mardi en charge faible, tests de la journée 1 en fin de semaine', () => {
    const p = planifierSemaine(cal, 10, { nbSeances: 3, joursDisponibles: tousLesJours(10) }, [], [], true);
    for (const s of p.seances.filter((x) => x.date <= '2027-01-26')) expect(s.charge).toBe('faible');
    // Après le match du mercredi, il reste vendredi et dimanche pour les deux séances chargées :
    // la piste avec le test de sprint, et les tests de la journée 1 au gym, en fin de semaine.
    const test = p.seances.find((s) => s.test === 'journee1');
    expect(test).toMatchObject({ type: 'B', lieu: 'gym', course: false });
    expect(test!.date >= '2027-01-29').toBe(true);
    expect(p.seances.find((s) => s.test === 'sprint')).toMatchObject({ type: 'A', lieu: 'piste' });
  });

  it('S10 puis S11 : le test demi-Cooper ne suit pas un jour chargé ou de course', () => {
    const s10 = planifierSemaine(cal, 10, { nbSeances: 3, joursDisponibles: tousLesJours(10) });
    const s11 = planifierSemaine(cal, 11, { nbSeances: 3, joursDisponibles: tousLesJours(11) }, s10.seances);
    const cooper = s11.seances.find((s) => s.test === 'cooper')!;
    expect(cooper).toBeDefined(); // un test prévu n'est jamais retiré
    const veille = s10.seances.find((s) => s.date === ajouterJours(cooper.date, -1));
    expect(veille === undefined || (veille.charge !== 'elevee' && !veille.course)).toBe(true);
  });

  it('S11 : le test demi-Cooper remplace la séance C, en début de semaine', () => {
    const p = planifierSemaine(cal, 11, { nbSeances: 3, joursDisponibles: tousLesJours(11) });
    const cooper = p.seances.find((s) => s.test === 'cooper');
    expect(cooper).toMatchObject({ type: 'C', libelle: 'Test demi-Cooper', charge: 'elevee' });
    expect(cooper!.date <= '2027-02-02').toBe(true);
  });

  it('S16 : rien de chargé pour les jambes dans les 48 h avant le début de la saison', () => {
    const p = planifierSemaine(cal, 16, { nbSeances: 4, joursDisponibles: tousLesJours(16) });
    for (const s of p.seances.filter((x) => x.date >= '2027-03-11')) expect(s.charge).toBe('faible');
  });

  it('S16 : quand aucun jour ne permet A ni B, la séance D les remplace', () => {
    const p = planifierSemaine(cal, 16, { nbSeances: 1, joursDisponibles: tousLesJours(16) });
    expect(p.seances).toMatchObject([{ type: 'D', charge: 'faible' }]);
    expect(p.messages).toEqual([
      'Les jours choisis ne permettent pas la séance « vitesse ou force » en respectant les règles (matchs, repos, tibias). La séance « haut du corps et tronc » la remplace (moins de charge pour les jambes).',
    ]);
  });

  it('semaine de tournoi après un dimanche chargé : C et D plutôt que rien', () => {
    const dimancheCharge = [{ date: '2027-01-17', charge: 'elevee' as const, course: false }];
    const p = planifierSemaine(cal, 9, { nbSeances: 4, joursDisponibles: tousLesJours(9) }, dimancheCharge);
    expect(p.seances.length).toBe(2);
    expect(p.seances.map((s) => s.type).sort()).toEqual(['C', 'D']);
    expect(p.seances.some((s) => s.charge === 'elevee')).toBe(false);
    expect(p.messages).toContain(
      'Les jours choisis ne permettent pas les séances « vitesse » et « sauts et force » en respectant les règles (matchs, repos, tibias). Les séances « haut du corps et course » et « haut du corps et tronc » les remplacent (moins de charge pour les jambes).',
    );
  });

  it('sans lundi prévu la semaine suivante, le dimanche reste possible', () => {
    const avec = planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: ['2026-12-07', '2026-12-10', '2026-12-13'] }, [], [], true);
    const sans = planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: ['2026-12-07', '2026-12-10', '2026-12-13'] });
    expect(sans.seances.map((s) => s.date)).toContain('2026-12-13');
    expect(avec.seances.find((s) => s.date === '2026-12-13')?.course ?? false).toBe(false);
  });

  it('évite une séance chargée le dimanche quand c’est possible, pour laisser le lundi suivant à A', () => {
    const s8 = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: tousLesJours(8) }, [], [], true);
    expect(s8.seances.some((s) => s.date === '2027-01-17' && s.charge === 'elevee')).toBe(false);
    const s9 = planifierSemaine(cal, 9, { nbSeances: 3, joursDisponibles: tousLesJours(9) }, s8.seances);
    expect(s9.seances.find((s) => s.date === '2027-01-18')?.type).toBe('A');
  });

  it('S16 : la semaine s’arrête le vendredi 12 mars', () => {
    const p = planifierSemaine(cal, 16, { nbSeances: 3, joursDisponibles: tousLesJours(16) });
    expect(p.seances.every((s) => s.date <= '2027-03-12')).toBe(true);
  });
});

describe('changer une semaine en cours de route (section 4)', () => {
  const plan3 = () => planifierSemaine(cal, 3, { nbSeances: 3, joursDisponibles: tousLesJours(3) });

  it('retrait : les séances faites restent, le reste est recalculé avec une séance de moins', () => {
    const avant = plan3();
    const a = avant.seances.find((s) => s.type === 'A')!;
    const p = planifierSemaine(cal, 3, { nbSeances: 2, joursDisponibles: tousLesJours(3), depuis: ajouterJours(a.date, 1) }, [], [a]);
    expect(p.seances.map((s) => s.type).sort()).toEqual(['A', 'B']);
    expect(p.seances.find((s) => s.type === 'A')?.date).toBe(a.date);
    expect(p.seances.every((s) => s === a || s.date > a.date)).toBe(true);
    expect(p.messages[0]).toBe('Semaine recalculée : les séances déjà faites restent, les autres sont replacées sur les jours qui restent.');
  });

  it('ajout : la séance qui manque selon l’ordre de priorité, ou D si la semaine en compte déjà 3', () => {
    const avant = plan3();
    const a = avant.seances.find((s) => s.type === 'A')!;
    const p = planifierSemaine(cal, 3, { nbSeances: 4, joursDisponibles: tousLesJours(3), depuis: ajouterJours(a.date, 1) }, [], [a]);
    expect(p.seances.map((s) => s.type).sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('match déclaré après coup : le lendemain passe en charge faible et les jours qui restent sont réorganisés', () => {
    // S3 : A faite le lundi, match imprévu le mardi, déclaré le mercredi.
    const a = { ...plan3().seances.find((s) => s.type === 'A')!, date: '2026-12-07' };
    const p = planifierSemaine(
      cal,
      3,
      { nbSeances: 3, joursDisponibles: tousLesJours(3), matchsSupplementaires: ['2026-12-08'], depuis: '2026-12-09' },
      [],
      [a],
    );
    const mercredi = p.seances.find((s) => s.date === '2026-12-09');
    expect(mercredi === undefined || mercredi.charge === 'faible').toBe(true);
    expect(p.seances.filter((s) => s.date >= '2026-12-09').length).toBe(2);
    verifierRegles({ ...p, seances: p.seances.filter((s) => s.date >= '2026-12-09') }, ['2026-12-08']);
  });

  it('un test déjà fait n’est pas reprogrammé', () => {
    const s1 = planifierSemaine(cal, 1, { nbSeances: 3, joursDisponibles: tousLesJours(1) });
    const tests = s1.seances.find((s) => s.test === 'journee1')!;
    const p = planifierSemaine(cal, 1, { nbSeances: 3, joursDisponibles: tousLesJours(1), depuis: '2026-11-25' }, [], [tests]);
    expect(p.seances.filter((s) => s.test === 'journee1')).toHaveLength(1);
    expect(p.seances.length).toBe(3);
  });
});

describe('au gym, le bas du corps d’abord (décision de Lily, 8 décembre 2026)', () => {
  // S8 : 4 contre 4 le mercredi 13 janvier, plus un match déclaré le jeudi 14.
  const deuxMatchs = { matchsSupplementaires: ['2027-01-14'] };
  const resume = (p: PlanSemaine) => p.seances.map((s) => `${s.date} ${s.type} ${s.lieu} ${s.charge}`);

  it('2 matchs et un seul jour possible pour les jambes : la séance de haut du corps au gym devient « force complète »', () => {
    const p = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: ['2027-01-12', '2027-01-15', '2027-01-17'], ...deuxMatchs });
    const fc = p.seances.find((s) => s.type === 'U')!;
    expect(fc.libelle).toBe('Force complète');
    expect(fc.charge).toBe('moyenne');
    expect(p.messages.some((m) => m.includes('devient « force complète »'))).toBe(true);
    expect(resume(p)).toEqual(['2027-01-12 U gym moyenne', '2027-01-15 C gym faible', '2027-01-17 A piste elevee']);
  });

  it('une semaine avec une séance B au gym ne change pas', () => {
    const p = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: tousLesJours(8), ...deuxMatchs });
    expect(p.seances.some((s) => s.type === 'B')).toBe(true);
    expect(p.seances.some((s) => s.type === 'U')).toBe(false);
  });

  it('le jour d’un match seulement si c’est le seul jour au gym, avec un conseil', () => {
    const seul = planifierSemaine(cal, 8, { nbSeances: 2, joursDisponibles: ['2027-01-11', '2027-01-13'], ...deuxMatchs });
    expect(seul.seances.find((s) => s.date === '2027-01-13')?.type).toBe('U');
    expect(seul.messages).toContain("Elle tombe le jour du match : c'est ton seul jour au gym, alors elle est gardée. Écoute tes jambes : baisse les charges si elles sont lourdes.");
    const autre = planifierSemaine(cal, 8, { nbSeances: 3, joursDisponibles: ['2027-01-11', '2027-01-12', '2027-01-13'], ...deuxMatchs });
    expect(autre.seances.find((s) => s.date === '2027-01-13')?.type).not.toBe('U');
  });

  it('pas pendant une semaine de tournoi', () => {
    const p = planifierSemaine(cal, 9, { nbSeances: 4, joursDisponibles: tousLesJours(9) }, [{ date: '2027-01-17', charge: 'elevee', course: false }]);
    expect(p.seances.some((s) => s.type === 'U')).toBe(false);
  });
});
