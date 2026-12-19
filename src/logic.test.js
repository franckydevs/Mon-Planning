import { describe, expect, it } from 'vitest';
import {
  calculateShiftMinutes,
  formatDuration,
  getMonday,
  getWeekDates,
  monthGrid,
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
    const days = getWeekDates(new Date(2026, 11, 23));
    expect(days).toHaveLength(7);
    expect(days.map(toLocalDateKey)).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
      '2026-12-25', '2026-12-26', '2026-12-27',
    ]);
  });

  it('construit une grille de mois commençant le lundi', () => {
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

  it('ne produit pas de durée négative et ignore les horaires invalides', () => {
    expect(calculateShiftMinutes({ startAt: '08:00', endAt: '08:15', breakMinutes: 45 })).toBe(0);
    expect(calculateShiftMinutes({ startAt: '08:00', endAt: '08:00' })).toBe(0);
    expect(calculateShiftMinutes({ startAt: '25:10', endAt: '08:00' })).toBe(0);
  });

  it('additionne la durée des journées', () => {
    expect(sumShiftMinutes([
      { startAt: '08:00', endAt: '12:00' },
      { startAt: '13:00', endAt: '17:00' },
    ])).toBe(480);
  });
});
