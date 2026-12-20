import { describe, expect, it } from 'vitest';
import {
  activeSession, allocateDisplayMinutes, sessionMinutesByLocalDay, periodDisplayMinutes, correctedBreakOverrides, overlappingEntry, displayMinutes, displaySignedMinutes, displayWorkedDuration, instantMs,
  localDayBounds, parseLocalDateTime, periodWorkedMs, sessionGrossMs, toLocalDateTime,
  totalWorkedMs, paidBreakMinutes, unpaidBreakMinutes, validateManualRecord, workedMs, workedMsInRange,
} from './clock-logic.js';

const iso = (value) => new Date(value).toISOString();
const base = (extras = {}) => ({
  startedAt: iso('2026-12-19T09:00:00Z'), endedAt: iso('2026-12-19T17:00:00Z'),
  jobId: null, status: 'closed', pauses: [], breakOverrideMinutes: null,
  ...extras,
});
const ms = (minutes) => minutes * 60_000;

// Tests use explicit offsets so they are reproducible on Windows and Ubuntu.
describe('Pointeuse : calculs et horodatages', () => {
  it('refuse les dates incohérentes et accepte les ISO valides', () => {
    expect(instantMs('2026-12-19T09:00:00.000Z')).not.toBeNull();
    expect(instantMs('2026-12-19')).toBeNull();
    expect(instantMs('2026-99-99T09:00:00Z')).toBeNull();
  });
  it('valide une heure locale et rejette le 30 février', () => {
    expect(parseLocalDateTime('2026-02-28T09:15')).not.toBeNull();
    expect(parseLocalDateTime('2026-02-30T09:15')).toBeNull();
    expect(parseLocalDateTime('2026-02-28T25:00')).toBeNull();
  });
  it('retrouve l’heure locale à partir d’un ISO', () => {
    const input = '2026-12-19T09:15';
    expect(toLocalDateTime(parseLocalDateTime(input))).toBe(input);
  });
  it('refuse une fin antérieure à un début sans nuit explicitement datée', () => {
    expect(validateManualRecord({ startLocal: '2026-12-19T22:00', endLocal: '2026-12-19T06:00' }).valid).toBe(false);
  });
  it('accepte une période manuelle traversant minuit', () => {
    const value = validateManualRecord({ startLocal: '2026-12-19T22:00', endLocal: '2026-12-20T06:00', breakMinutes: 30 });
    expect(value.valid).toBe(true);
    expect(workedMs({ ...value.value, pauses: [] })).toBe(ms(450));
  });
  it('refuse une pause dépassant la durée', () => {
    expect(validateManualRecord({ startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T10:00', breakMinutes: 61 }).valid).toBe(false);
  });
  it('refuse des pauses décimales ou négatives', () => {
    for (const breakMinutes of [-1, 0.3, 'NaN']) {
      expect(validateManualRecord({ startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T10:00', breakMinutes }).valid).toBe(false);
    }
  });
  it('autorise un pointage sans emploi', () => {
    const value = validateManualRecord({ startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T10:00', jobId: '', breakMinutes: 0 });
    expect(value.value.jobId).toBe(null);
  });
  it('refuse un identifiant d’emploi non numérique', () => {
    expect(validateManualRecord({ startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T10:00', jobId: 'xxx' }).valid).toBe(false);
  });
  it('nettoie les notes saisies', () => {
    const result = validateManualRecord({ startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T10:00', note: ' abc ' });
    expect(result.value.note).toBe('abc');
  });
  it('compte une session simple de huit heures', () => {
    expect(workedMs(base())).toBe(ms(480));
    expect(sessionGrossMs(base())).toBe(ms(480));
  });
  it('déduit une pause non rémunérée terminée', () => {
    const entry = base({ pauses: [{ startedAt: iso('2026-12-19T12:00Z'), endedAt: iso('2026-12-19T13:00Z'), paid: false }] });
    expect(workedMs(entry)).toBe(ms(420));
  });
  it('ne déduit pas une pause rémunérée', () => {
    const entry = base({ pauses: [{ startedAt: iso('2026-12-19T12:00Z'), endedAt: iso('2026-12-19T13:00Z'), paid: true }] });
    expect(workedMs(entry)).toBe(ms(480));
  });
  it('déduit plusieurs pauses sans confondre payées et non payées', () => {
    const entry = base({ pauses: [
      { startedAt: iso('2026-12-19T11:00Z'), endedAt: iso('2026-12-19T11:15Z'), paid: false },
      { startedAt: iso('2026-12-19T13:00Z'), endedAt: iso('2026-12-19T13:30Z'), paid: true },
      { startedAt: iso('2026-12-19T15:00Z'), endedAt: iso('2026-12-19T15:30Z'), paid: false },
    ] });
    expect(workedMs(entry)).toBe(ms(435));
  });
  it('compte le pointage ouvert à partir de maintenant', () => {
    const entry = base({ endedAt: null, status: 'working' });
    expect(workedMs(entry, new Date('2026-12-19T11:00:00Z'))).toBe(ms(120));
  });
  it('exclut la pause en cours du temps travaillé', () => {
    const entry = base({ endedAt: null, status: 'paused', pauses: [{ startedAt: iso('2026-12-19T10:00Z'), endedAt: null, paid: false }] });
    expect(workedMs(entry, new Date('2026-12-19T12:00Z'))).toBe(ms(60));
  });
  it('continue à compter une pause rémunérée en cours', () => {
    const entry = base({ endedAt: null, status: 'paused', pauses: [{ startedAt: iso('2026-12-19T10:00Z'), endedAt: null, paid: true }] });
    expect(workedMs(entry, new Date('2026-12-19T12:00Z'))).toBe(ms(180));
  });
  it('ignore une session annulée dans les calculs', () => {
    expect(workedMs(base({ voidedAt: '2026-12-20T00:00:00.000Z' }))).toBe(0);
  });
  it('additionne plusieurs sessions', () => {
    const entries = [base(), base({ startedAt: iso('2026-12-19T18:00Z'), endedAt: iso('2026-12-19T19:00Z') })];
    expect(totalWorkedMs(entries, new Date('2026-12-19T00:00Z'), new Date('2026-12-20T00:00Z'))).toBe(ms(540));
  });
  it('préserve les fractions de minute pour les cumuls', () => {
    const entry = base({ startedAt: iso('2026-12-19T09:00Z'), endedAt: iso('2026-12-19T09:00:59Z') });
    expect(workedMs(entry)).toBe(59_000);
    expect(displayMinutes(workedMs(entry))).toBe(0);
  });
  it('gère un décalage d’horloge en évitant les durées négatives', () => {
    const entry = base({ endedAt: null });
    expect(workedMs(entry, new Date('2026-12-19T08:00Z'))).toBe(0);
  });
  it('ne compte pas les pauses en dehors de la période réelle', () => {
    const entry = base({ pauses: [{ startedAt: iso('2026-12-18T12:00Z'), endedAt: iso('2026-12-18T13:00Z'), paid: false }] });
    expect(workedMs(entry)).toBe(ms(480));
  });
  it('utilise une pause corrigée pour le total réel', () => {
    const entry = base({ breakOverrideMinutes: 35, pauses: [{ startedAt: iso('2026-12-19T12:00Z'), endedAt: iso('2026-12-19T13:00Z'), paid: false }] });
    expect(workedMs(entry)).toBe(ms(445));
    expect(unpaidBreakMinutes(entry)).toBe(35);
  });
  it('répartit une pause manuelle sur une frontière de journée de manière additive', () => {
    const start = new Date(2026, 11, 19, 22);
    const end = new Date(2026, 11, 20, 6);
    const entry = base({ startedAt: start.toISOString(), endedAt: end.toISOString(), breakOverrideMinutes: 30 });
    const d1 = localDayBounds('2026-12-19');
    const d2 = localDayBounds('2026-12-20');
    expect(workedMsInRange(entry, d1[0], d1[1]) + workedMsInRange(entry, d2[0], d2[1])).toBeCloseTo(ms(450), 5);
  });
  it('affecte les pauses horodatées au bon jour civil', () => {
    const start = new Date(2026, 11, 19, 22);
    const end = new Date(2026, 11, 20, 6);
    const pausedAt = new Date(2026, 11, 20, 2);
    const resumedAt = new Date(2026, 11, 20, 2, 30);
    const entry = base({ startedAt: start.toISOString(), endedAt: end.toISOString(), pauses: [{ startedAt: pausedAt.toISOString(), endedAt: resumedAt.toISOString(), paid: false }] });
    expect(periodWorkedMs([entry], '2026-12-19', '2026-12-19')).toBe(ms(120));
    expect(periodWorkedMs([entry], '2026-12-20', '2026-12-20')).toBe(ms(330));
  });
  it('ne compte pas le lundi précédent dans la nouvelle semaine', () => {
    const entry = base({ startedAt: new Date(2026, 11, 20, 22).toISOString(), endedAt: new Date(2026, 11, 21, 6).toISOString() });
    expect(periodWorkedMs([entry], '2026-12-21', '2026-12-27')).toBe(ms(360));
  });
  it('assure une journée locale plutôt que 24 h fixes', () => {
    const bounds = localDayBounds('2026-03-29');
    expect(bounds).not.toBe(null);
    expect(bounds[1].getDate()).toBe(30);
    expect(bounds[1] > bounds[0]).toBe(true);
  });
  it('formate les durées de plus de 24 h sans boucler', () => {
    expect(displayWorkedDuration(ms(26 * 60 + 15) + 1_000)).toBe('26:15:01');
  });
  it('formate les différences positives et négatives', () => {
    expect(displaySignedMinutes(-75)).toBe('−01h15');
    expect(displaySignedMinutes(95)).toBe('+01h35');
    expect(displaySignedMinutes(0)).toBe('00h00');
  });
  it('distingue une session ouverte et des sessions fermées', () => {
    const open = base({ status: 'paused', endedAt: null });
    expect(activeSession([base(), open])).toBe(open);
    expect(activeSession([base()])).toBeNull();
  });
  it('ignore une session ouverte annulée', () => {
    expect(activeSession([base({ status: 'working', endedAt: null, voidedAt: '2026-12-19T12:00Z' })])).toBeNull();
  });
  it('détecte les saisies chevauchantes pour un même emploi', () => {
    const entry = base({ id: 8, jobId: 3 });
    expect(overlappingEntry([entry], iso('2026-12-19T16:00Z'), iso('2026-12-19T18:00Z'), 3)?.id).toBe(8);
  });
  it('autorise deux intervalles consécutifs sans chevauchement', () => {
    const entry = base({ id: 8, jobId: 3 });
    expect(overlappingEntry([entry], iso('2026-12-19T17:00Z'), iso('2026-12-19T18:00Z'), 3)).toBeNull();
  });
  it('ne bloque pas un autre emploi, un enregistrement annulé ni une correction de soi-même', () => {
    const entry = base({ id: 8, jobId: 3 });
    const start = iso('2026-12-19T16:00Z');
    const end = iso('2026-12-19T18:00Z');
    expect(overlappingEntry([entry], start, end, 4)).toBeNull();
    expect(overlappingEntry([entry], start, end, 3, 8)).toBeNull();
    expect(overlappingEntry([{ ...entry, voidedAt: '2026-12-19T18:00Z' }], start, end, 3)).toBeNull();
  });
  it('ne présente pas un intervalle sans intersection comme travaillé', () => {
    expect(workedMsInRange(base(), new Date('2026-12-20T00:00Z'), new Date('2026-12-21T00:00Z'))).toBe(0);
  });
});


describe('Correctif 0.3.1 : pauses payées et minutes cohérentes', () => {
  const manual = (breakMinutes = 0, paidBreakMinutesInput = 0) => validateManualRecord({
    startLocal: '2026-12-19T09:00', endLocal: '2026-12-19T17:00',
    breakMinutes, paidBreakMinutes: paidBreakMinutesInput,
  });

  it('conserve séparément deux catégories de pauses en saisie manuelle', () => {
    const result = manual(30, 45);
    expect(result.valid).toBe(true);
    expect(result.value.breakOverrideMinutes).toBe(30);
    expect(result.value.paidBreakOverrideMinutes).toBe(45);
    expect(unpaidBreakMinutes(result.value)).toBe(30);
    expect(paidBreakMinutes(result.value)).toBe(45);
    expect(workedMs(result.value)).toBe(ms(450));
  });
  it('conserve les heures payées malgré une pause rémunérée de 60 min', () => {
    const result = manual(0, 60);
    expect(result.valid).toBe(true);
    expect(workedMs(result.value)).toBe(ms(480));
  });
  it('ne change pas le résultat des anciennes saisies sans champ rémunéré', () => {
    const entry = base({ breakOverrideMinutes: 30 });
    expect(paidBreakMinutes(entry)).toBe(0);
    expect(workedMs(entry)).toBe(ms(450));
    expect(manual(30).valid).toBe(true);
    expect(manual(30).value.paidBreakOverrideMinutes).toBe(0);
  });
  it('refuse les deux pauses dépassant ensemble les heures du créneau', () => {
    expect(manual(300, 181).valid).toBe(false);
    expect(manual(300, 180).valid).toBe(true);
  });
  it('refuse une pause rémunérée négative, fractionnaire ou non numérique', () => {
    for (const bad of [-1, 0.5, 'abc', 'Infinity']) {
      expect(manual(0, bad).valid).toBe(false);
    }
  });
  it('compte les pauses payées et non payées issues du chronomètre', () => {
    const entry = base({ pauses: [
      { startedAt: iso('2026-12-19T10:00Z'), endedAt: iso('2026-12-19T10:30Z'), paid: false },
      { startedAt: iso('2026-12-19T12:00Z'), endedAt: iso('2026-12-19T13:00Z'), paid: true },
    ] });
    expect(paidBreakMinutes(entry)).toBe(60);
    expect(unpaidBreakMinutes(entry)).toBe(30);
    expect(workedMs(entry)).toBe(ms(450));
  });
  it('préserve les pauses exactes d’un pointage corrigé sans changer les bornes', () => {
    const previous = base({ pauses: [
      { startedAt: iso('2026-12-19T10:00Z'), endedAt: iso('2026-12-19T10:20Z'), paid: false },
      { startedAt: iso('2026-12-19T13:00Z'), endedAt: iso('2026-12-19T13:45Z'), paid: true },
    ] });
    const overrides = correctedBreakOverrides(previous, {
      startedAt: previous.startedAt, endedAt: previous.endedAt,
      breakOverrideMinutes: 20, paidBreakOverrideMinutes: 45,
    });
    expect(overrides).toEqual({ breakOverrideMinutes: null, paidBreakOverrideMinutes: null });
  });
  it('ne change que la catégorie de pause que l’on corrige', () => {
    const previous = base({ pauses: [
      { startedAt: iso('2026-12-19T10:00Z'), endedAt: iso('2026-12-19T10:20Z'), paid: false },
      { startedAt: iso('2026-12-19T13:00Z'), endedAt: iso('2026-12-19T13:45Z'), paid: true },
    ] });
    const overrides = correctedBreakOverrides(previous, {
      startedAt: previous.startedAt, endedAt: previous.endedAt,
      breakOverrideMinutes: 30, paidBreakOverrideMinutes: 45,
    });
    expect(overrides).toEqual({ breakOverrideMinutes: 30, paidBreakOverrideMinutes: null });
  });
  it('convertit les deux pauses en minutes si les bornes changent', () => {
    const previous = base({ pauses: [] });
    expect(correctedBreakOverrides(previous, {
      startedAt: previous.startedAt,
      endedAt: iso('2026-12-19T18:00Z'), breakOverrideMinutes: 20, paidBreakOverrideMinutes: 10,
    })).toEqual({ breakOverrideMinutes: 20, paidBreakOverrideMinutes: 10 });
  });
  it('répartit 7h30 sur 2 jours et conserve la somme 7h30', () => {
    const entry = base({
      startedAt: new Date(2026, 11, 16, 22).toISOString(),
      endedAt: new Date(2026, 11, 17, 6).toISOString(),
      breakOverrideMinutes: 30, paidBreakOverrideMinutes: 15,
    });
    const days = ['2026-12-16', '2026-12-17'].map((day) => periodWorkedMs([entry], day, day));
    const allocated = allocateDisplayMinutes(days);
    expect(allocated).toEqual([113, 337]);
    expect(allocated.reduce((a, b) => a + b, 0)).toBe(450);
    expect(displayMinutes(periodWorkedMs([entry], '2026-12-16', '2026-12-17'))).toBe(450);
  });
  it('ne donne pas de minute à une journée sans heures', () => {
    expect(allocateDisplayMinutes([ms(60), 0, 0])).toEqual([60, 0, 0]);
  });
  it('répartit plusieurs fractions avec une égalité déterministe', () => {
    expect(allocateDisplayMinutes([30_000, 30_000, 30_000, 30_000])).toEqual([1, 1, 0, 0]);
  });
  it('ne compte pas la pause payée parmi les pauses à déduire la nuit', () => {
    const entry = base({
      startedAt: new Date(2026, 11, 16, 22).toISOString(),
      endedAt: new Date(2026, 11, 17, 6).toISOString(),
      breakOverrideMinutes: 30, paidBreakOverrideMinutes: 45,
    });
    expect(workedMs(entry)).toBe(ms(450));
    expect(paidBreakMinutes(entry)).toBe(45);
  });
  it('la répartition conserve le total sur de multiples fractions arbitraires', () => {
    for (let seed = 0; seed < 100; seed++) {
      const values = Array.from({ length: 7 }, (_, index) => Math.round((seed * 47219 + index * 18947) % 4321) * 1000);
      const result = allocateDisplayMinutes(values);
      expect(result.reduce((a, b) => a + b, 0)).toBe(displayMinutes(values.reduce((a, b) => a + b, 0)));
      expect(result.every((item) => Number.isInteger(item) && item >= 0)).toBe(true);
    }
  });
});


describe('Correctif 0.3.2 : arrondis par pointage', () => {
  const night = () => base({
    id: 101,
    startedAt: new Date(2026, 11, 16, 22).toISOString(),
    endedAt: new Date(2026, 11, 17, 6).toISOString(),
    breakOverrideMinutes: 30,
    paidBreakOverrideMinutes: 45,
  });
  const keys = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  it('répartit 7h30 sur 16 et 17 décembre sans déplacer la minute au dimanche', () => {
    const data = sessionMinutesByLocalDay([night()], keys);
    expect(data).toEqual([0, 0, 113, 337, 0, 0, 0]);
    expect(data[2] + data[3]).toBe(450);
    expect(periodDisplayMinutes([night()], '2026-12-16', '2026-12-17')).toBe(450);
  });
  it('conserve les autres pointages de la semaine indépendamment', () => {
    const monday = base({id: 102,
      startedAt: new Date(2026, 11, 14, 9).toISOString(),
      endedAt: new Date(2026, 11, 14, 18).toISOString(),
      breakOverrideMinutes: 60,
    });
    const friday = base({id: 103,
      startedAt: new Date(2026, 11, 18, 9).toISOString(),
      endedAt: new Date(2026, 11, 18, 17).toISOString(),
      breakOverrideMinutes: 60, paidBreakOverrideMinutes: 30,
    });
    const sunday = base({id: 104,
      startedAt: new Date(2026, 11, 20, 10).toISOString(),
      endedAt: new Date(2026, 11, 20, 10, 2, 20).toISOString(),
    });
    const result = sessionMinutesByLocalDay([monday, night(), friday, sunday], keys);
    expect(result).toEqual([480, 0, 113, 337, 420, 0, 2]);
    expect(result.reduce((sum, minutes) => sum + minutes, 0)).toBe(1352);
    expect(periodDisplayMinutes([monday, night(), friday, sunday], keys[0], keys[6])).toBe(1352);
    expect(periodDisplayMinutes([monday, night(), friday, sunday], keys[2], keys[3])).toBe(450);
  });
  it('ne transmet pas les 30 secondes du dimanche au pointage de nuit', () => {
    const sunday = base({
      startedAt: new Date(2026, 11, 20, 16).toISOString(),
      endedAt: new Date(2026, 11, 20, 16, 0, 30).toISOString(),
    });
    const data = sessionMinutesByLocalDay([night(), sunday], keys);
    expect(data).toEqual([0, 0, 113, 337, 0, 0, 0]);
  });
  it('exclut les pointages annulés sans supprimer leurs données', () => {
    const entry = night();
    entry.voidedAt = '2026-12-20T11:00:00Z';
    expect(sessionMinutesByLocalDay([entry], keys)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
  it('ne change pas le comportement des anciennes saisies sans pauses payées', () => {
    const old = night();
    delete old.paidBreakOverrideMinutes;
    expect(sessionMinutesByLocalDay([old], keys)).toEqual([0, 0, 113, 337, 0, 0, 0]);
  });
  it('un pointage de 59 secondes reste inférieur à une minute', () => {
    const entry = base({
      startedAt: new Date(2026, 11, 20, 16).toISOString(),
      endedAt: new Date(2026, 11, 20, 16, 0, 59).toISOString(),
    });
    expect(sessionMinutesByLocalDay([entry], keys)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
  it('deux pointages de 30 secondes ne fabriquent pas une minute', () => {
    const entry = base({
      startedAt: new Date(2026, 11, 20, 16).toISOString(),
      endedAt: new Date(2026, 11, 20, 16, 0, 30).toISOString(),
    });
    const second = base({
      startedAt: new Date(2026, 11, 20, 17).toISOString(),
      endedAt: new Date(2026, 11, 20, 17, 0, 30).toISOString(),
    });
    expect(periodDisplayMinutes([entry, second], keys[0], keys[6])).toBe(0);
  });
  it('conserve les pauses horodatées sur leur jour civil exact', () => {
    const entry = night();
    entry.breakOverrideMinutes = null;
    entry.pauses = [{
      startedAt: new Date(2026, 11, 17, 2).toISOString(),
      endedAt: new Date(2026, 11, 17, 2, 30).toISOString(), paid: false,
    }];
    expect(sessionMinutesByLocalDay([entry], keys)).toEqual([0, 0, 120, 330, 0, 0, 0]);
  });
  it('une semaine tronquée conserve les jours qui lui appartiennent', () => {
    const entry = base({
      startedAt: new Date(2026, 11, 20, 22).toISOString(),
      endedAt: new Date(2026, 11, 21, 6).toISOString(),
      breakOverrideMinutes: 30,
    });
    expect(sessionMinutesByLocalDay([entry], ['2026-12-20', '2026-12-21'])).toEqual([113, 337]);
    expect(periodDisplayMinutes([entry], '2026-12-14', '2026-12-20')).toBe(113);
    expect(periodDisplayMinutes([entry], '2026-12-21', '2026-12-27')).toBe(337);
  });
  it('un mois et une semaine affichent la même quantité pour un même jour', () => {
    const entry = night();
    expect(periodDisplayMinutes([entry], '2026-12-01', '2026-12-31')).toBe(450);
    expect(periodDisplayMinutes([entry], '2026-12-14', '2026-12-20')).toBe(450);
  });
  it('une période invalide affiche zéro', () => {
    expect(periodDisplayMinutes([night()], '2026-12-21', '2026-12-14')).toBe(0);
    expect(periodDisplayMinutes([night()], 'invalid', '2026-12-20')).toBe(0);
    expect(sessionMinutesByLocalDay([night()], ['bad'])).toEqual([0]);
  });
  it('respecte les minutes d’un pointage ouvert à une heure déterministe', () => {
    const start = new Date(2026, 11, 20, 10).toISOString();
    const entry = base({startedAt: start, endedAt: null, status: 'working'});
    expect(periodDisplayMinutes([entry], '2026-12-20', '2026-12-20', new Date(2026, 11, 20, 10, 3, 10))).toBe(3);
  });
});
