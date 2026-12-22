import { useState } from 'react';
import { iconeSeance } from '../moteur/semaine';
import { detailLibre, iconeLibre, nomLibre, TRAVAUX } from '../stockage/libres';
import { texteAllure } from '../stockage/saisie';
import type { SeanceLibre, TravailGym } from '../stockage/types';
import { ChampNombre, Echelle, jourEtDate, majuscule } from './communs';
import { useDonnees } from './donnees';

/** Carte d'une autre séance (hors programme), sur l'accueil et dans la semaine. */
export function CarteLibre({ libre }: { libre: SeanceLibre }) {
  return (
    <a className="seance etat-faite carte-libre" href={`#/autre/${libre.id}`}>
      <span className="seance-type" aria-hidden="true">
        {iconeLibre(libre)}
      </span>
      <span className="seance-texte">
        <strong>{nomLibre(libre)} (autre séance)</strong>
        <span className="petit">{majuscule(detailLibre(libre))}</span>
        <span className="petit">{libre.remplace ? `À la place de : ${libre.remplace.libelle}` : 'En plus du programme'}</span>
      </span>
      <span aria-hidden="true">›</span>
    </a>
  );
}

/**
 * Noter une séance faite hors du programme : course, gym ou les deux (demande de Lily, 22 décembre 2026).
 * `param` : la date d'une nouvelle séance, ou l'id d'une séance déjà notée.
 */
export function EcranAutreSeance({ param }: { param: string }) {
  const { saison, donnees, aujourdhui, cal, enregistrerLibre, supprimerLibre } = useDonnees();
  const existante = donnees.seancesLibres.find((l) => l.id === param);
  const [date, setDate] = useState(existante?.date ?? (/^\d{4}-\d{2}-\d{2}$/.test(param) && param <= aujourdhui ? param : aujourdhui));
  const [course, setCourse] = useState(!!existante?.course);
  const [gym, setGym] = useState(!!existante?.gym);
  const [minutesCourse, setMinutesCourse] = useState(existante?.course?.minutes);
  const [km, setKm] = useState(existante?.course?.km);
  const [minutesGym, setMinutesGym] = useState(existante?.gym?.minutes);
  const [travail, setTravail] = useState<TravailGym[]>(existante?.gym?.travail ?? []);
  const [effort, setEffort] = useState(existante?.effort);
  const [note, setNote] = useState(existante?.note ?? '');

  // Séances prévues la même semaine et pas encore faites (ni remplacées par une autre).
  const semaine = saison.find((s) => date >= s.semaine.debut && date <= s.semaine.fin);
  const remplacables = (semaine?.seances ?? []).filter((s) => s.etat !== 'faite' && (!s.libre || s.libre.id === existante?.id));
  const dejaRemplacee = existante?.remplace && remplacables.find((s) => s.libre?.id === existante.id)?.seance.date;
  // undefined : pas encore touché. On propose alors la séance prévue ce jour-là, s'il y en a une.
  const [choix, setChoix] = useState<string | null | undefined>(existante ? (dejaRemplacee ?? null) : undefined);
  const propose = choix === undefined ? (remplacables.find((s) => s.seance.date === date)?.seance.date ?? null) : choix;
  const remplacee = remplacables.find((s) => s.seance.date === propose);

  const manque = !course && !gym ? 'Choisis course, gym ou les deux.' : course && !minutesCourse ? 'Entre la durée de la course.' : gym && !minutesGym ? 'Entre la durée au gym.' : gym && !travail.length ? 'Choisis ce que tu as travaillé.' : undefined;
  const retour = `#/semaine/${semaine?.semaine.numero ?? ''}`;

  const enregistrer = () => {
    // On garde la séance remplacée telle qu'elle était prévue, sans son contenu détaillé.
    let remplace = existante?.remplace && remplacee?.libre?.id === existante.id ? existante.remplace : undefined;
    if (remplacee && !remplace) {
      const { contenu: _contenu, ...planifiee } = remplacee.seance;
      remplace = planifiee;
    }
    enregistrerLibre({
      id: existante?.id ?? `l${Date.now().toString(36)}`,
      date,
      ...(course ? { course: { minutes: minutesCourse!, ...(km ? { km } : {}) } } : {}),
      ...(gym ? { gym: { minutes: minutesGym!, travail } } : {}),
      ...(effort !== undefined ? { effort } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(remplace ? { remplace } : {}),
      modifieLe: new Date().toISOString(),
    });
    location.hash = retour;
  };

  return (
    <main className="page">
      <a className="retour" href={retour}>
        ‹ Semaine {semaine?.semaine.numero}
      </a>
      <h1>{existante ? 'Autre séance' : "J'ai fait une autre séance"}</h1>
      <p className="aide">Pour une séance qui n'est pas dans ton programme, par exemple celle d'un ami.</p>

      <section className="carte">
        <label className="champ champ-texte champ-court">
          <span className="champ-label">Quel jour ?</span>
          <input
            type="date"
            value={date}
            min={cal.semaines[0]!.debut}
            max={aujourdhui}
            onChange={(e) => {
              const d = e.target.value;
              if (!d || d > aujourdhui || d < cal.semaines[0]!.debut) return;
              // Une séance ne remplace qu'une séance de la même semaine.
              if (semaine && (d < semaine.semaine.debut || d > semaine.semaine.fin)) setChoix(undefined);
              setDate(d);
            }}
          />
        </label>
        <fieldset className="choix">
          <legend>Qu'as-tu fait ?</legend>
          <div className="segments">
            <button type="button" aria-pressed={course} onClick={() => setCourse(!course)}>
              🏃 Course
            </button>
            <button type="button" aria-pressed={gym} onClick={() => setGym(!gym)}>
              🏋️ Gym
            </button>
          </div>
          <p className="aide">Tu peux choisir les deux.</p>
        </fieldset>

        {course && (
          <fieldset className="choix">
            <legend>Course</legend>
            <div className="champs">
              <ChampNombre label="Durée" unite="min" valeur={minutesCourse} onChange={setMinutesCourse} />
              <ChampNombre label="Distance (facultatif)" unite="km" decimal valeur={km} onChange={setKm} />
            </div>
            {!!minutesCourse && !!km && <p className="aide">Allure moyenne : {texteAllure(minutesCourse, km, donnees.preferences.allure)}</p>}
          </fieldset>
        )}

        {gym && (
          <fieldset className="choix">
            <legend>Gym</legend>
            <div className="champs">
              <ChampNombre label="Durée" unite="min" valeur={minutesGym} onChange={setMinutesGym} />
            </div>
            <p className="champ-label travail-titre">Qu'as-tu travaillé ? (plusieurs choix possibles)</p>
            <div className="segments">
              {TRAVAUX.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={travail.includes(t.id)}
                  onClick={() => setTravail((x) => (x.includes(t.id) ? x.filter((y) => y !== t.id) : [...x, t.id]))}
                >
                  {t.nom}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <Echelle label="Effort de la séance" aide="(facultatif, 0 à 10)" valeur={effort} onChange={setEffort} />

        {remplacables.length > 0 && (
          <fieldset className="choix">
            <legend>Est-ce que ça remplace une séance prévue ?</legend>
            {[null, ...remplacables].map((s) => (
              <label key={s?.seance.date ?? 'plus'} className="case">
                <input type="radio" name="remplace" checked={propose === (s?.seance.date ?? null)} onChange={() => setChoix(s?.seance.date ?? null)} />
                {s ? (
                  <span>
                    {iconeSeance(s.seance)} {s.seance.libelle} <span className="petit">({jourEtDate(s.seance.date)})</span>
                  </span>
                ) : (
                  <span>Non, c'est en plus</span>
                )}
              </label>
            ))}
            <p className="aide">Une séance remplacée compte comme faite : l'app ne te la redemande pas.{remplacee?.seance.test && ' Le test prévu, lui, sera reporté.'}</p>
          </fieldset>
        )}

        <label className="avis-exercice">
          <span className="champ-label">Un commentaire ? (facultatif)</span>
          <textarea rows={3} value={note} placeholder="Ex. : programme de mon ami, squat, fentes et gainage" onChange={(e) => setNote(e.target.value)} />
        </label>

        <div className="actions">
          <button type="button" className="principal" disabled={!!manque} onClick={enregistrer}>
            Enregistrer
          </button>
          <button type="button" onClick={() => (location.hash = retour)}>
            Annuler
          </button>
          {existante && (
            <button
              type="button"
              className="discret"
              onClick={() => {
                if (!confirm('Supprimer cette séance ?')) return;
                supprimerLibre(existante.id);
                location.hash = retour;
              }}
            >
              Supprimer
            </button>
          )}
        </div>
        {manque && <p className="aide">{manque}</p>}
      </section>
    </main>
  );
}
