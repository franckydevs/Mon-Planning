import { describe, expect, it } from 'vitest';
import {
  calculateShiftMinutes,
  easterSunday,
  formatDuration,
  frenchPublicHolidays,
  getIsoWeekKey,
  getMonday,
  getWeekDates,
  monthGrid,
  normalizeJob,
  normalizeShift,
  parseDateKey,
  shiftMonth,
  sumShiftMinutes,
  toLocalDateKey,
} from './logic.js';

describe('dates du planning', () => {
  it('retourne le lundi de la semaine, y compris depuis un dimanche', () => {
    expect(toLocalDateKey(getMonday(new Date(2026, 11, 20)))).toBe('2026-12-14');
    expect(toLocalDateKey(getMonday(new Date(2026, 11, 21)))).toBe('2026-12-21');
  });

  it('produit sept jours consécutifs du lundi au dimanche', () => {
    expect(getWeekDates(new Date(2026, 11, 23)).map(toLocalDateKey)).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
      '2026-12-25', '2026-12-26', '2026-12-27',
    ]);
  });

  it('valide les dates locales sans accepter le 30 février', () => {
    expect(toLocalDateKey(parseDateKey('2024-02-29'))).toBe('2024-02-29');
    expect(parseDateKey('2026-02-30')).toBeNull();
  });

  it('construit une grille mensuelle complète commençant le lundi', () => {
    const cells = monthGrid(new Date(2026, 11, 1));
    expect(cells.length % 7).toBe(0);
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe(1);
    expect(cells.filter(Number.isInteger).at(-1)).toBe(31);
    expect(monthGrid(new Date(2026, 1, 1)).length % 7).toBe(0);
  });

  it('avance les mois sans déborder lorsque le mois source a 31 jours', () => {
    expect(toLocalDateKey(shiftMonth(new Date(2026, 0, 31), 1))).toBe('2026-02-01');
  });

  it('calcule les numéros de semaine ISO autour du nouvel an', () => {
    expect(getIsoWeekKey(new Date(2021, 0, 1))).toBe('2020-W53');
    expect(getIsoWeekKey(new Date(2021, 0, 4))).toBe('2021-W01');
  });
});

describe('calculs d’heures', () => {
  it('formate les durées en heures et minutes', () => {
    expect(formatDuration(0)).toBe('00h00');
    expect(formatDuration(75)).toBe('01h15');
    expect(formatDuration(600)).toBe('10h00');
    expect(formatDuration(-5)).toBe('00h00');
  });

  it('déduit une pause non rémunérée d’un horaire normal', () => {
    expect(calculateShiftMinutes({ startAt: '08:00', endAt: '16:30', breakMinutes: 30 })).toBe(480);
  });

  it('gère un horaire qui passe minuit', () => {
    expect(calculateShiftMinutes({ startAt: '22:00', endAt: '06:00', breakMinutes: 30 })).toBe(450);
  });

  it('ne produit pas de durée négative et ignore les horaires invalides ou nuls', () => {
    expect(calculateShiftMinutes({ startAt: '08:00', endAt: '08:15', breakMinutes: 45 })).toBe(0);
    expect(calculateShiftMinutes({ startAt: '08:00', endAt: '08:00' })).toBe(0);
    expect(calculateShiftMinutes({ startAt: '25:10', endAt: '08:00' })).toBe(0);
  });

  it('additionne les créneaux de travail et exclut repos et absences', () => {
    expect(sumShiftMinutes([
      { kind: 'work', startAt: '08:00', endAt: '12:00' },
      { kind: 'work', startAt: '13:00', endAt: '17:00' },
      { kind: 'leave', startAt: '08:00', endAt: '17:00' },
    ])).toBe(480);
  });
});

describe('profils d’emploi et créneaux', () => {
  it('normalise les heures de contrat en minutes sans rendre les champs facultatifs obligatoires', () => {
    expect(normalizeJob({ name: '  Aide-soignante  ', weeklyHours: '35' })).toEqual({
      valid: true,
      value: { name: 'Aide-soignante', employer: '', weeklyMinutes: 2100, startDate: null, endDate: null, active: true },
    });
  });

  it('refuse un emploi sans nom, des heures impossibles ou une date incohérente', () => {
    expect(normalizeJob({ name: ' ' }).valid).toBe(false);
    expect(normalizeJob({ name: 'Emploi', weeklyHours: 169 }).valid).toBe(false);
    expect(normalizeJob({ name: 'Emploi', startDate: '2026-12-20', endDate: '2026-12-19' }).valid).toBe(false);
  });

  it('valide un créneau de travail avec pause et date locale', () => {
    const result = normalizeShift({ date: '2026-12-21', kind: 'work', startAt: '08:00', endAt: '16:30', breakMinutes: 30 });
    expect(result.valid).toBe(true);
    expect(calculateShiftMinutes(result.value)).toBe(480);
  });

  it('accepte les absences sans heures et rejette un créneau identique', () => {
    expect(normalizeShift({ date: '2026-12-21', kind: 'leave' }).value.kind).toBe('leave');
    expect(normalizeShift({ date: '2026-12-21', kind: 'work', startAt: '08:00', endAt: '08:00' }).valid).toBe(false);
  });
});

describe('jours fériés français métropolitains', () => {
  it('calcule correctement Pâques pour 2026', () => {
    expect(toLocalDateKey(easterSunday(2026))).toBe('2026-04-05');
  });

  it('retourne les 11 jours fériés légaux et les jours mobiles attendus', () => {
    const holidays = frenchPublicHolidays(2026);
    expect(holidays.size).toBe(11);
    expect(holidays.get('2026-04-06')).toBe('Lundi de Pâques');
    expect(holidays.get('2026-05-14')).toBe('Ascension');
    expect(holidays.get('2026-05-25')).toBe('Lundi de Pentecôte');
    expect(holidays.get('2026-07-14')).toBe('Fête nationale');
  });
});
