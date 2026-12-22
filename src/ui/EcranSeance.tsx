import { useState } from 'react';
import { exercice } from '../donnees/banque';
import { lieuxSeance, texteDosage, texteDuree, type Bloc, type Prescription } from '../moteur/contenu';
import { allures, chargePrevue, chargeRetenue, convertir, maximumEstime } from '../moteur/progression';
import type { Phase } from '../moteur/types';
import {
  avecCharge,
  cleExercice,
  convertirCharge,
  distanceCooper,
  douleursDemandees,
  genreSaisie,
  LIBELLES_DOULEURS,
  distanceEffort,
  nomExercice,
  preremplir,
  TESTS_CHARGE,
  texteAllure,
  texteCharge,
  texteVitesse,
} from '../stockage/saisie';
import type { Decision, Donnees, RaisonPasFait, ResultatExercice, ResultatSeance, Unite } from '../stockage/types';
import { ChampNombre, Echelle, Illustration, jourEtDate, majuscule, useIllustrations } from './communs';
import { useDonnees } from './donnees';
import { CarteLibre } from './EcranAutreSeance';


export function EcranSeance({ date }: { date: string }) {
  const { saison, donnees, cal, aujourdhui, enregistrerResultat, supprimerResultat, choisirSemaine } = useDonnees();
  const illustrations = useIllustrations();
  const semaine = saison.find((s) => s.seances.some((x) => x.seance.date === date));
  const affichee = semaine?.seances.find((x) => x.seance.date === date);
  if (!semaine || !affichee) {
    return (
      <main className="page">
        <p>Pas de séance prévue ce jour-là.</p>
        <a href="#/">Retour à la semaine</a>
      </main>
    );
  }
  const { seance } = affichee;
  const resultat = affichee.resultat;
  const phase = semaine.semaine.phase;

  /** Toute modification crée la saisie (avec le contenu figé) ou la met à jour. */
  const modifier = (changement: (r: ResultatSeance) => ResultatSeance) => {
    const base: ResultatSeance = resultat ?? {
      date,
      semaine: semaine.semaine.numero,
      seance,
      exercices: {},
      terminee: false,
      modifieLe: '',
    };
    enregistrerResultat({ ...changement(base), modifieLe: new Date().toISOString() });
  };

  const valeur = (bloc: Bloc, p: Prescription): ResultatExercice => {
    const enregistre = resultat?.exercices[cleExercice(bloc.type, p)];
    if (enregistre) return enregistre;
    const prevue = chargePrevue(cal, donnees, date, phase, p);
    const prerempli = preremplir(bloc.type, p, prevue);
    const prefere = donnees.preferences.unites[p.id.replace(/^T-/, '')];
    if (prefere && prerempli.unite && !prevue) prerempli.unite = prefere;
    return prerempli;
  };

  /** En terminant, ce qui n'a pas été modifié est enregistré tel que prévu : la progression en a besoin. */
  const completer = (r: ResultatSeance): ResultatSeance => {
    const exercices = { ...r.exercices };
    for (const bloc of seance.contenu.blocs) {
      if (bloc.type === 'echauffement') continue;
      for (const p of bloc.exercices) exercices[cleExercice(bloc.type, p)] ??= valeur(bloc, p);
    }
    return { ...r, exercices };
  };

  const changerExercice = (bloc: Bloc, p: Prescription, r: ResultatExercice) =>
    modifier((x) => ({ ...x, exercices: { ...x.exercices, [cleExercice(bloc.type, p)]: r } }));

  const zones = douleursDemandees(seance);
  const fini = resultat?.terminee ?? false;

  return (
    <main className="page">
      <a className="retour" href={`#/semaine/${semaine.semaine.numero}`}>
        ‹ Semaine {semaine.semaine.numero}
      </a>
      <p className="surtitre">
        {majuscule(jourEtDate(date))}
      </p>
      <h1>{seance.libelle}</h1>
      {resultat?.modifieLe && (
        // Tout est enregistré sur le téléphone à chaque saisie : l'étiquette le montre (et s'allume à chaque fois).
        <p key={resultat.modifieLe} className="enregistre" role="status">
          ✓ Enregistré à {new Date(resultat.modifieLe).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
      <p className="aide">
        <strong>{lieuxSeance(seance.contenu, cal.config.disponibilites?.lieux, seance.lieu)}</strong> · environ {seance.contenu.minutes} min ({seance.express ? 'version express' : `${texteDuree(seance.dureeMax)} au plus`})
        {seance.courte && ' · version courte, sans record'}
      </p>
      {!resultat && !seance.test && semaine.choix && (
        <div className="actions">
          <button
            type="button"
            className={seance.express ? '' : 'discret'}
            onClick={() => {
              const avant = semaine.choix!.express ?? [];
              const express = seance.express ? avant.filter((d) => d !== date) : [...avant, date];
              choisirSemaine(semaine.semaine.numero, { ...semaine.choix!, express });
            }}
          >
            {seance.express ? 'Revenir à la séance complète' : "Je manque de temps : version express (environ 40 min)"}
          </button>
        </div>
      )}
      {!fini && affichee.etat !== 'remplacee' && seance.date <= aujourdhui && (
        <p className="aide">
          <a href={`#/autre/${date}`}>J'ai fait une autre séance à la place</a>
        </p>
      )}
      {affichee.libre && (
        <>
          <p className="bandeau">Remplacée par une autre séance : elle compte comme faite. Tu n'as rien à remplir ici.</p>
          <CarteLibre libre={affichee.libre} />
        </>
      )}
      {(seance.contenu.messages.length > 0 || affichee.etat === 'manquee' || affichee.conseil) && (
        <ul className="messages">
          {affichee.conseil && <li>{affichee.conseil}</li>}
          {affichee.etat === 'manquee' && <li>Cette séance est passée. Pas de rattrapage : tu peux quand même la noter si tu l'as faite.</li>}
          {seance.contenu.messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}

      {seance.contenu.blocs.map((bloc) => (
        <section key={bloc.type} className="bloc">
          <h2>
            {bloc.titre} <span className="petit">{bloc.minutes} min</span>
          </h2>
          {bloc.type === 'echauffement' ? (
            <Echauffement
              bloc={bloc}
              illustrations={illustrations}
              faits={resultat?.echauffementFait ?? []}
              onChange={(faits) => modifier((r) => ({ ...r, echauffementFait: faits }))}
            />
          ) : (
            <ul className="fiches">
              {bloc.exercices.map((p) => (
                <Fiche
                  key={p.id}
                  bloc={bloc}
                  p={p}
                  phase={phase}
                  donnees={donnees}
                  date={date}
                  illustrations={illustrations}
                  valeur={valeur(bloc, p)}
                  prevue={chargePrevue(cal, donnees, date, phase, p)}
                  maximumConnu={maximumEstime(cal, donnees, p.id, date) !== undefined}
                  enregistre={!!resultat?.exercices[cleExercice(bloc.type, p)]}
                  onChange={(r) => changerExercice(bloc, p, r)}
                />
              ))}
            </ul>
          )}
        </section>
      ))}

      <section className="carte fin">
        <h2>Fin de séance</h2>
        <Echelle
          label="Effort de la séance"
          aide="(0 = repos, 10 = maximal)"
          valeur={resultat?.effort}
          onChange={(v) => modifier((r) => ({ ...r, effort: v }))}
        />
        <p className="aide">
          Repères : 3 facile · 5 moyen · <strong>7 séance réussie</strong> : tu as forcé, c'était dur mais correct et tu te sentais bien · 9 très dur, à la limite ·
          10 maximal. À 9 ou plus, les charges ne montent pas à la séance suivante.
        </p>
        {resultat?.effort === undefined && (
          <button type="button" className="discret" onClick={() => modifier((r) => ({ ...r, effort: 7 }))}>
            Rien à signaler : 7
          </button>
        )}
        <div className="champ-duree">
          <ChampNombre
            label="Durée de la séance"
            unite="min"
            valeur={resultat?.duree ?? seance.contenu.minutes}
            onChange={(v) => modifier((r) => ({ ...r, duree: v === undefined || v === seance.contenu.minutes ? undefined : v }))}
          />
          <p className="aide">Prévu : environ {seance.contenu.minutes} min. Change-la seulement si c'était différent.</p>
        </div>
        {zones.map((z) => (
          <Echelle
            key={z}
            label={`Douleur : ${LIBELLES_DOULEURS[z].toLowerCase()}`}
            aide="(0 = aucune)"
            valeur={resultat?.douleurs?.[z]}
            onChange={(v) => modifier((r) => ({ ...r, douleurs: { ...r.douleurs, [z]: v } }))}
          />
        ))}
        {(['tibias', 'genou'] as const).some((z) => (resultat?.douleurs?.[z] ?? 0) >= 5) && (
          <p className="aide">Douleur de 5 ou plus : la course recule d'une étape, et la prochaine course est sautée.</p>
        )}
        {(resultat?.douleurs?.chevilles ?? 0) >= 5 && <p className="aide">Douleur de 5 ou plus aux chevilles : la pliométrie revient au niveau précédent.</p>}
        <div className="actions">
          {fini ? (
            <>
              <p className="ok">Séance terminée ✓</p>
              <button type="button" onClick={() => modifier((r) => ({ ...r, terminee: false }))}>
                Rouvrir
              </button>
            </>
          ) : (
            <button
              type="button"
              className="principal"
              disabled={resultat?.effort === undefined}
              onClick={() => {
                modifier((r) => ({ ...completer(r), terminee: true }));
                location.hash = `#/semaine/${semaine.semaine.numero}`;
              }}
            >
              Terminer la séance
            </button>
          )}
          {resultat && !fini && (
            <button
              type="button"
              className="discret"
              onClick={() => confirm('Effacer tout ce qui a été noté pour cette séance ?') && supprimerResultat(date)}
            >
              Tout effacer
            </button>
          )}
        </div>
        {!fini && resultat?.effort === undefined && <p className="aide">Note l'effort pour terminer.</p>}
      </section>
    </main>
  );
}

/** Échauffement : chaque exercice se coche, pour donner envie de le faire en entier. */
function Echauffement({
  bloc,
  illustrations,
  faits,
  onChange,
}: {
  bloc: Bloc;
  illustrations: Record<string, string>;
  faits: string[];
  onChange: (faits: string[]) => void;
}) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const ids = bloc.exercices.map((p) => p.id);
  const nbFaits = ids.filter((id) => faits.includes(id)).length;
  const complet = nbFaits === ids.length;
  const basculer = (id: string) => onChange(faits.includes(id) ? faits.filter((x) => x !== id) : [...faits, id]);
  return (
    <>
      <ul className={`liste-echauffement${complet ? ' complet' : ''}`}>
        {bloc.exercices.map((p) => (
          <li key={p.id + p.nom} className={faits.includes(p.id) ? 'coche' : undefined}>
            <div className="ligne-echauffement">
              <label className="coche-echauffement">
                <input type="checkbox" checked={faits.includes(p.id)} onChange={() => basculer(p.id)} aria-label={`${nomExercice(p)} fait`} />
              </label>
              <button type="button" className="ligne" aria-expanded={ouvert === p.id} onClick={() => setOuvert(ouvert === p.id ? null : p.id)}>
                <span>{nomExercice(p)}</span>
                <span className="petit">
                  {texteDosage(p)}
                  {p.intensite ? ` · ${p.intensite} %` : ''}
                </span>
              </button>
            </div>
            {ouvert === p.id && <Illustration id={p.illustration} nom={nomExercice(p)} illustrations={illustrations} />}
          </li>
        ))}
      </ul>
      <div className="actions">
        {complet ? (
          <p className="ok">Échauffement fait ✓ Tu es prête.</p>
        ) : (
          <>
            <span className="petit">
              {nbFaits} sur {ids.length} fait{nbFaits > 1 ? 's' : ''}
            </span>
            <button type="button" className="discret" onClick={() => onChange([...new Set([...faits, ...ids])])}>
              Tout fait
            </button>
          </>
        )}
      </div>
    </>
  );
}

const RESSENTIS = { 'trop-dur': 'Trop dur', 'trop-facile': 'Trop facile', aime: "J'aime", 'aime-pas': "Je n'aime pas" } as const;
type Ressenti = keyof typeof RESSENTIS;

/**
 * Ressenti et commentaire sur un exercice : ils servent à adapter le programme plus tard.
 * Repliés par défaut : on ne les ouvre que si quelque chose sort de l'ordinaire.
 */
function Avis({ valeur, onChange, charge }: { valeur: ResultatExercice; onChange: (r: ResultatExercice) => void; charge: boolean }) {
  const avis = valeur.avis ?? {};
  const [ouvert, setOuvert] = useState(!!(avis.ressenti || avis.commentaire));
  if (!ouvert) {
    return (
      <div className="avis-exercice">
        <button type="button" className="discret" aria-expanded={false} onClick={() => setOuvert(true)}>
          Un commentaire ?
        </button>
      </div>
    );
  }
  return (
    <div className="avis-exercice">
      <p className="petit">Seulement si quelque chose sort de l'ordinaire. Si c'était normal, ne touche à rien.</p>
      <div className="segments petit-segments" role="group" aria-label="Ton ressenti">
        {(Object.keys(RESSENTIS) as Ressenti[]).map((r) => (
          <button key={r} type="button" aria-pressed={avis.ressenti === r} onClick={() => onChange({ ...valeur, avis: { ...avis, ressenti: avis.ressenti === r ? undefined : r } })}>
            {RESSENTIS[r]}
          </button>
        ))}
      </div>
      {charge && avis.ressenti === 'trop-facile' && <p className="petit">La charge montera à la prochaine séance.</p>}
      <label className="champ champ-texte">
        <span className="champ-label">Ta note sur cet exercice (facultatif)</span>
        <textarea
          rows={2}
          defaultValue={avis.commentaire ?? ''}
          placeholder="Trop lourd, douleur, à changer…"
          onBlur={(e) => e.target.value !== (avis.commentaire ?? '') && onChange({ ...valeur, avis: { ...avis, commentaire: e.target.value } })}
        />
      </label>
      {!avis.ressenti && !avis.commentaire && (
        <button type="button" className="discret" aria-expanded onClick={() => setOuvert(false)}>
          Fermer
        </button>
      )}
    </div>
  );
}

const RAISONS: Record<RaisonPasFait, string> = { temps: 'Pas le temps', materiel: 'Matériel pris', douleur: 'Douleur', autre: 'Autre' };
const DECISIONS: Record<Decision, string> = { garde: 'Je garde', refuse: 'Je ne garde pas', reessai: 'Je réessaie une fois' };

function Fiche({
  bloc,
  p,
  phase,
  donnees,
  date,
  illustrations,
  valeur,
  enregistre,
  onChange,
  prevue,
  maximumConnu,
}: {
  prevue?: ReturnType<typeof chargePrevue>;
  maximumConnu: boolean;
  bloc: Bloc;
  p: Prescription;
  phase: Phase;
  donnees: Donnees;
  date: string;
  illustrations: Record<string, string>;
  valeur: ResultatExercice;
  enregistre: boolean;
  onChange: (r: ResultatExercice) => void;
}) {
  const { modifierPreferences, cal } = useDonnees();
  const [details, setDetails] = useState(false);
  const [raisons, setRaisons] = useState(false);
  const banque = p.id.startsWith('T-') ? null : exercice(p.id);
  const nom = nomExercice(p);
  const genre = genreSaisie(bloc.type, p);

  const consignes: string[] = [];
  if (prevue) {
    consignes.push(`Charge prévue : ${texteCharge(prevue.charge, prevue.unite)}${prevue.reps ? `, ${prevue.reps} répétitions` : ''}. ${prevue.explication}`);
  } else if (p.pourcentage1RM && !maximumConnu) {
    consignes.push(`Charge : ${p.pourcentage1RM} % de ton maximum. Elle sera calculée après les tests de la journée 1 : d'ici là, prends une charge qui te laisse 2 ou 3 répétitions en réserve.`);
  } else if (genre === 'series' && avecCharge(p) && !p.note) {
    consignes.push('Première fois : choisis une charge qui te laisse 2 ou 3 répétitions en réserve. L’app la retient pour la suite.');
  }
  if (p.derniereSeriePlus) {
    consignes.push(
      `Dernière série « + » : continue tant qu'il te reste ${phase === 'fondation' ? '2 répétitions' : '1 répétition'} en réserve, et note le nombre fait.`,
    );
  }
  if (p.intensite) consignes.push(`Intensité : ${p.intensite} % au maximum.`);
  const unite = donnees.preferences.allure;
  if (p.vitesseKmh) {
    const effort = { E5: 15, E6: 30, E8: 30 }[p.id as 'E5'];
    consignes.push(
      `Allure : ${texteVitesse(p.vitesseKmh, unite)}${effort ? `, soit environ ${distanceEffort(p.vitesseKmh.min, effort)} m en ${effort} s` : ''}.${p.id === 'E7' ? ' 100 % sur les efforts de 15 et 30 s, 95 % sur ceux de 45 et 60 s.' : ''}${p.id === 'E8' ? ' Au moins cette allure.' : ''}`,
    );
    if (p.allureEstimee) consignes.push("D'après tes allures connues, en attendant le test demi-Cooper.");
    if (p.recuperationKmh) consignes.push(`Récupération trottinée : ${texteVitesse(p.recuperationKmh, unite)} (la marche est permise).`);
  } else if (p.allure) {
    consignes.push(p.role === 'intermittent' && p.pctVMA ? 'Avant le test demi-Cooper : effort de 8 sur 10.' : `${p.allure}.`);
  }
  // Repère le jour des tests, d'après ce que Lily pense faire (charges et allures données à la création) ou ses derniers résultats.
  if (p.id.startsWith('T-F')) {
    const max = maximumEstime(cal, donnees, p.id.slice(2), date);
    if (max !== undefined) {
      const u = donnees.preferences.unites[p.id.slice(2)] ?? 'kg';
      consignes.push(`Repère : environ ${Math.round(convertir(max / 1.2, 'kg', u))} ${u} pour 5 répétitions. C'est une estimation : monte par paliers et fie-toi à tes sensations.`);
    }
  }
  if (p.id === 'T-cooper') {
    const vma = allures(donnees).vma;
    const tresRapide = cal.config.niveau?.alluresConnues?.tresRapide;
    const metres = vma ? vma * 100 : tresRapide ? 360000 / tresRapide : undefined;
    if (metres) consignes.push(`Repère : environ ${Math.round(metres / 10) * 10} m${vma ? ' (ton dernier test)' : " (d'après ton allure très rapide)"}.`);
  }
  if (p.serieEnPlus) {
    consignes.push(`1 série de plus du côté ${p.serieEnPlus.cote} (écart de ${p.serieEnPlus.ecart} % au dernier test).`);
  }
  if (p.note) consignes.push(p.note);

  return (
    <li className={`fiche${valeur.pasFait ? ' pas-fait' : ''}${p.essai ? ' essai' : ''}`}>
      <Illustration id={p.illustration} nom={nom} illustrations={illustrations} />
      <div className="fiche-corps">
        <p className="fiche-meta">
          {!p.id.startsWith('T-') && <span className="numero">{p.id}</span>}
          {p.essai && (
            <span className="etiquette">
              À essayer{p.essai.remplacement ? ` · sinon ${p.essai.remplacement} ${exercice(p.essai.remplacement).nom}` : ''}
            </span>
          )}
        </p>
        <h3>{nom}</h3>
        <p className="dosage">{texteDosage(p)}</p>
        {consignes.map((c) => (
          <p key={c} className="consigne">
            {c}
          </p>
        ))}

        {banque && (
          <button type="button" className="lien" aria-expanded={details} onClick={() => setDetails(!details)}>
            {details ? 'Moins de détails' : 'Comment faire'}
          </button>
        )}
        {details && banque && (
          <div className="details">
            <p>{banque.description}</p>
            {banque.pourLeFrisbee && <p className="aide">Pour le frisbee : {banque.pourLeFrisbee}</p>}
            <dl>
              <dt>Matériel</dt>
              <dd>{banque.materiel}</dd>
              <dt>Plus facile</dt>
              <dd>{banque.plusFacile}</dd>
              <dt>Plus difficile</dt>
              <dd>{banque.plusDifficile}</dd>
            </dl>
            {banque.video && (
              <a href={banque.video} target="_blank" rel="noopener noreferrer">
                Voir une démonstration vidéo
              </a>
            )}
          </div>
        )}

        {valeur.pasFait ? (
          <div className="saisie">
            <p className="ok">
              Pas fait : {RAISONS[valeur.pasFait.raison].toLowerCase()}
              {valeur.pasFait.versionPlusFacile ? ' (remplacé par la version plus facile)' : ''}
            </p>
            {valeur.pasFait.raison === 'materiel' && banque && (
              <label className="case">
                <input
                  type="checkbox"
                  checked={!!valeur.pasFait.versionPlusFacile}
                  onChange={(e) => onChange({ ...valeur, pasFait: { raison: 'materiel', versionPlusFacile: e.target.checked } })}
                />
                Je l'ai remplacé par la version plus facile : {banque.plusFacile}
              </label>
            )}
            {valeur.pasFait.raison === 'douleur' && <p className="aide">Noté. Pense aussi à la note de douleur en fin de séance.</p>}
            <button type="button" onClick={() => onChange({ ...valeur, pasFait: undefined })}>
              Finalement, c'est fait
            </button>
          </div>
        ) : (
          <div className="saisie">
            <Saisie genre={genre} p={p} valeur={valeur} onChange={onChange} onUnite={(u) => modifierPreferences({ unites: { ...donnees.preferences.unites, [p.id.replace(/^T-/, '')]: u } })} />
            {p.essai && (
              <fieldset className="choix">
                <legend>Après l'essai</legend>
                <div className="segments">
                  {(Object.keys(DECISIONS) as Decision[]).map((d) => (
                    <button key={d} type="button" aria-pressed={valeur.decision === d} onClick={() => onChange({ ...valeur, decision: d })}>
                      {DECISIONS[d]}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <Avis valeur={valeur} onChange={onChange} charge={avecCharge(p)} />
            {raisons ? (
              <div className="segments raisons">
                {(Object.keys(RAISONS) as RaisonPasFait[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onChange({ ...valeur, pasFait: { raison: r } });
                      setRaisons(false);
                    }}
                  >
                    {RAISONS[r]}
                  </button>
                ))}
                <button type="button" className="discret" onClick={() => setRaisons(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <div className="fiche-actions">
                <button type="button" className="discret" onClick={() => setRaisons(true)}>
                  Pas fait
                </button>
                {genre !== 'case' && genre !== 'test' && !enregistre && <span className="petit">Prérempli avec ce qui était prévu</span>}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function SelecteurUnite({ unite, onChange }: { unite: Unite; onChange: (u: Unite) => void }) {
  return (
    <div className="segments petit-segments" role="group" aria-label="Unité de charge">
      {(['kg', 'lb'] as Unite[]).map((u) => (
        <button key={u} type="button" aria-pressed={unite === u} onClick={() => onChange(u)}>
          {u}
        </button>
      ))}
    </div>
  );
}

function Saisie({
  genre,
  p,
  valeur,
  onChange,
  onUnite,
}: {
  genre: ReturnType<typeof genreSaisie>;
  p: Prescription;
  valeur: ResultatExercice;
  onChange: (r: ResultatExercice) => void;
  onUnite: (u: Unite) => void;
}) {
  const { donnees } = useDonnees();
  const set = (champ: Partial<ResultatExercice>) => onChange({ ...valeur, ...champ });
  const unite = valeur.unite ?? 'kg';
  const changerUnite = (u: Unite) => {
    // Les charges déjà entrées sont converties.
    const series = valeur.series?.map((s) => (s.charge === undefined ? s : { ...s, charge: convertirCharge(s.charge, unite, u) }));
    const conv = (v: number | undefined) => (v === undefined ? v : convertirCharge(v, unite, u));
    const m = valeur.mesure;
    const mesure = m && TESTS_CHARGE.has(p.id) ? { valeur: conv(m.valeur), gauche: conv(m.gauche), droite: conv(m.droite) } : m;
    const prevu = valeur.prevu && { ...valeur.prevu, charge: conv(valeur.prevu.charge) };
    const chargesVerifiees = valeur.chargesVerifiees?.map((c) => convertirCharge(c, unite, u));
    onChange({ ...valeur, unite: u, series, mesure, prevu, chargesVerifiees });
    onUnite(u);
  };

  switch (genre) {
    case 'series': {
      const series = valeur.series ?? [];
      const charge = avecCharge(p);
      // Une charge changée se recopie sur les séries suivantes qui avaient la même charge : on ne la tape qu'une fois.
      const changerSerie = (i: number, champ: Partial<NonNullable<ResultatExercice['series']>[number]>) => {
        const ancienne = series[i]?.charge;
        set({
          series: series.map((s, j) =>
            j === i ? { ...s, ...champ } : j > i && 'charge' in champ && s.charge === ancienne ? { ...s, charge: champ.charge } : s,
          ),
        });
      };
      return (
        <>
          {charge && <SelecteurUnite unite={unite} onChange={changerUnite} />}
          <ol className="series">
            {series.map((s, i) => (
              <li key={i}>
                <span className="serie-num">Série {i + 1}{p.derniereSeriePlus && i === series.length - 1 ? ' +' : ''}</span>
                {p.secondes ? (
                  <ChampNombre label="Durée" unite="s" valeur={s.secondes} onChange={(v) => changerSerie(i, { secondes: v })} />
                ) : (
                  <ChampNombre label={p.parCote ? 'Rép. par côté' : 'Rép.'} valeur={s.reps} onChange={(v) => changerSerie(i, { reps: v })} />
                )}
                {charge && <ChampNombre label="Charge" unite={unite} decimal valeur={s.charge} onChange={(v) => changerSerie(i, { charge: v })} />}
              </li>
            ))}
          </ol>
          {charge && <VerifierCharges valeur={valeur} charges={series.map((s) => s.charge)} onChange={onChange} />}
          {charge && series.some((s) => s.charge) && (
            <p className="petit">Dernière série : {texteCharge(series.at(-1)?.charge ?? 0, unite)}</p>
          )}
          <div className="fiche-actions">
            <button type="button" className="discret" onClick={() => set({ series: [...series, { ...(series.at(-1) ?? {}) }] })}>
              + Une série
            </button>
            {series.length > 1 && (
              <button type="button" className="discret" onClick={() => set({ series: series.slice(0, -1) })}>
                − Une série
              </button>
            )}
          </div>
        </>
      );
    }
    case 'sprints':
      return (
        <div className="champs">
          <ChampNombre label="Sprints faits" valeur={valeur.nombre} onChange={(v) => set({ nombre: v })} />
          <ChampNombre label="Distance" unite="m" valeur={valeur.distance} onChange={(v) => set({ distance: v })} />
          <ChampNombre label="Temps filmé (facultatif)" unite="s" decimal valeur={valeur.temps} onChange={(v) => set({ temps: v })} />
          <label className="case">
            <input type="checkbox" checked={!!valeur.tension} onChange={(e) => set({ tension: e.target.checked })} />
            Tension derrière la cuisse ou le genou : j'ai arrêté les sprints
          </label>
          {valeur.tension && <p className="aide">Arrête les sprints pour aujourd'hui. Pendant 1 semaine : pas de V3 ni de vitesse maximale, mais F10 et M10 restent.</p>}
        </div>
      );
    case 'sauts':
      return (
        <div className="champs">
          <ChampNombre label={p.unite ? `${p.unite[0]!.toUpperCase()}${p.unite.slice(1)} faits` : 'Sauts faits'} valeur={valeur.nombre} onChange={(v) => set({ nombre: v })} />
          {p.id === 'P4' && <ChampNombre label="Hauteur de boîte" unite="cm" valeur={valeur.hauteur} onChange={(v) => set({ hauteur: v })} />}
          {p.id === 'P5' && <ChampNombre label="Meilleur saut" unite="cm" valeur={valeur.distance} onChange={(v) => set({ distance: v })} />}
        </div>
      );
    case 'efforts':
      return (
        <div className="champs">
          <ChampNombre label={p.id === 'E7' ? 'Pyramides faites' : 'Efforts faits'} valeur={valeur.nombre} onChange={(v) => set({ nombre: v })} />
          {p.id === 'E8' && <ChampNombre label="Distance totale" unite="m" valeur={valeur.distance} onChange={(v) => set({ distance: v })} />}
          {p.pctVMA && (
            <fieldset className="choix">
              <legend>Sur la plupart des efforts, j'étais :</legend>
              <div className="segments">
                {(
                  [
                    ['plus-vite', 'Plus vite'],
                    ['prevu', 'Comme prévu'],
                    ['plus-lent', 'Plus lente'],
                  ] as const
                ).map(([v, t]) => (
                  <button key={v} type="button" aria-pressed={(valeur.rythme ?? 'prevu') === v} onClick={() => set({ rythme: v })}>
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      );
    case 'duree': {
      const allure = valeur.minutes && valeur.km ? texteAllure(valeur.minutes, valeur.km, donnees.preferences.allure) : '';
      return (
        <div className="champs">
          <ChampNombre label="Durée" unite="min" valeur={valeur.minutes} onChange={(v) => set({ minutes: v })} />
          {p.role === 'course' && <ChampNombre label="Distance (facultatif)" unite="km" decimal valeur={valeur.km} onChange={(v) => set({ km: v })} />}
          {allure && <p className="petit">Allure : {allure}</p>}
        </div>
      );
    }
    case 'test':
      return <SaisieTest p={p} valeur={valeur} set={set} unite={unite} changerUnite={changerUnite} />;
    case 'case':
      return null;
  }
}

function SaisieTest({
  p,
  valeur,
  set,
  unite,
  changerUnite,
}: {
  p: Prescription;
  valeur: ResultatExercice;
  set: (c: Partial<ResultatExercice>) => void;
  unite: Unite;
  changerUnite: (u: Unite) => void;
}) {
  const mesure = valeur.mesure ?? {};
  const setMesure = (c: Partial<NonNullable<ResultatExercice['mesure']>>) => set({ mesure: { ...mesure, ...c } });
  if (p.id === 'T-cooper') {
    const c = valeur.cooper ?? {};
    return (
      <div className="champs">
        <ChampNombre label="Tours complets (460 m)" valeur={c.tours} onChange={(v) => set({ cooper: { ...c, tours: v } })} />
        <ChampNombre label="Dernier tour partiel" unite="m" valeur={c.reste} onChange={(v) => set({ cooper: { ...c, reste: v } })} />
        {c.tours !== undefined && (
          <p className="petit">
            Distance : {distanceCooper(c.tours, c.reste)} m · VMA environ {(distanceCooper(c.tours, c.reste) / 100).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} km/h
          </p>
        )}
      </div>
    );
  }
  const charge = TESTS_CHARGE.has(p.id);
  const libelleUnite = charge ? unite : p.mesure;
  const decimal = p.mesure === 's' || charge;
  return (
    <>
      {charge && <SelecteurUnite unite={unite} onChange={changerUnite} />}
      <div className="champs">
        {p.parCote ? (
          <>
            <ChampNombre label="Gauche" unite={libelleUnite} decimal={decimal} valeur={mesure.gauche} onChange={(v) => setMesure({ gauche: v })} />
            <ChampNombre label="Droite" unite={libelleUnite} decimal={decimal} valeur={mesure.droite} onChange={(v) => setMesure({ droite: v })} />
          </>
        ) : (
          <ChampNombre label={p.mesure === 's' ? 'Meilleur temps' : 'Résultat'} unite={libelleUnite} decimal={decimal} valeur={mesure.valeur} onChange={(v) => setMesure({ valeur: v })} />
        )}
      </div>
      {charge && <VerifierCharges valeur={valeur} charges={[mesure.valeur, mesure.gauche, mesure.droite]} onChange={(r) => set(r)} />}
      {charge && mesure.valeur !== undefined && <p className="petit">{texteCharge(mesure.valeur, unite)}</p>}
    </>
  );
}

/** Garde-fou contre les fautes de frappe : une charge improbable ne compte que si Lily la confirme. */
function VerifierCharges({ valeur, charges, onChange }: { valeur: ResultatExercice; charges: (number | undefined)[]; onChange: (r: ResultatExercice) => void }) {
  const unite = valeur.unite ?? 'kg';
  const douteuses = [...new Set(charges.filter((c): c is number => typeof c === 'number' && c > 0 && !chargeRetenue(valeur, c)))];
  if (douteuses.length === 0) return null;
  const prevu = valeur.prevu?.charge;
  return (
    <div className="verifier" role="alert">
      <p>
        Vérifie : {douteuses.map((c) => texteCharge(c, unite)).join(', ')}
        {prevu ? `, c'est loin des ${texteCharge(prevu, unite)} prévus.` : ", c'est beaucoup."} Tant que tu ne confirmes pas, ce chiffre ne compte pas pour la suite.
      </p>
      <button type="button" className="discret" onClick={() => onChange({ ...valeur, chargesVerifiees: [...(valeur.chargesVerifiees ?? []), ...douteuses] })}>
        C'est bien ça
      </button>
    </div>
  );
}
