import { describe, it, expect } from 'vitest';
import { contractMinutesForDates, datesInRange, reportForRange, monthlyTrends, grossForJob, leaveBalances, validateLeaveEntry } from './report-core.js';

const job = { id: 1, name: 'TEST', weeklyMinutes: 2100, active: true, startDate: '2026-01-01' };
const shifts = [
  { id: 1, jobId: 1, date: '2026-12-14', kind: 'work', startAt: '09:00', endAt: '17:00', breakMinutes: 60 },
  { id: 2, jobId: 1, date: '2026-12-15', kind: 'rest' },
  { id: 3, jobId: 2, date: '2026-12-14', kind: 'work', startAt: '12:00', endAt: '16:00', breakMinutes: 0 },
];
const sessions = [
  { id: 1, jobId: 1, startedAt: '2026-12-14T09:00:00+01:00', endedAt: '2026-12-14T17:00:00+01:00', status: 'closed', breakOverrideMinutes: 60, paidBreakOverrideMinutes: 30 },
  { id: 2, jobId: 1, startedAt: '2026-12-16T22:00:00+01:00', endedAt: '2026-12-17T06:00:00+01:00', status: 'closed', breakOverrideMinutes: 30 },
  { id: 3, jobId: 1, startedAt: '2026-12-15T10:00:00+01:00', endedAt: '2026-12-15T12:00:00+01:00', voidedAt: '2026-12-18T10:00:00+01:00' },
];
const input = { jobs: [job], shifts, sessions, first: '2026-12-14', last: '2026-12-20' };

describe('dates et filtres de bilans', () => {
  it('inclut le lundi et le dimanche', () => expect(datesInRange('2026-12-14', '2026-12-20').length).toBe(7));
  it('rejette dates invalides', () => expect(datesInRange('2026-02-30', '2026-03-01').length).toBe(0));
  it('rejette périodes inversées', () => expect(datesInRange('2026-12-20', '2026-12-14').length).toBe(0));
  it('limite les périodes à deux ans', () => expect(datesInRange('2026-01-01', '2029-01-01').length).toBe(0));
  it('gère le passage décembre-janvier', () => expect(datesInRange('2026-12-31', '2027-01-02')).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']));
  it('prorata contrat 35h sur 7 jours', () => expect(contractMinutesForDates([job], datesInRange('2026-12-14', '2026-12-20'))).toBe(2100));
  it('ne compte pas avant prise de fonction', () => expect(contractMinutesForDates([{ ...job, startDate: '2026-12-18' }], datesInRange('2026-12-14', '2026-12-20'))).toBe(900));
  it('utilise le stockage réel weeklyMinutes pour les 35 h', () => expect(reportForRange({ ...input }).contractMinutes).toBe(2100));
  it('garde une compatibilité ancienne pour weeklyHours', () => expect(contractMinutesForDates([{ id: 1, weeklyHours: 35 }], datesInRange('2026-12-14', '2026-12-20'))).toBe(2100));
  it('ignore les contrats non renseignés', () => expect(contractMinutesForDates([{ id: 1, weeklyMinutes: 0 }], datesInRange('2026-12-14', '2026-12-20'))).toBe(0));
  it('filtre par emploi et date de fin', () => expect(contractMinutesForDates([{ ...job, endDate: '2026-12-16' }, { ...job, id: 2, weeklyMinutes: 840 }], datesInRange('2026-12-14', '2026-12-20'), '1')).toBe(900));
});

describe('récapitulatifs', () => {
  it('compte 7h prévues du premier emploi', () => expect(reportForRange({ ...input, jobFilter: '1' }).plannedMinutes).toBe(420));
  it('compte le deuxième emploi dans Tous', () => expect(reportForRange(input).plannedMinutes).toBe(660));
  it('compte 14h30 réalisées, hors annulé', () => expect(reportForRange(input).actualMinutes).toBe(870));
  it('répartit un travail de nuit sur deux jours', () => {
    const result = reportForRange(input);
    expect(result.rows[2].actualMinutes + result.rows[3].actualMinutes).toBe(450);
  });
  it('ne donne pas les heures du second emploi au premier', () => expect(reportForRange({ ...input, jobFilter: '2' }).actualMinutes).toBe(0));
  it('compte 30 minutes payées et 90 minutes non payées', () => {
    const result = reportForRange(input);
    expect(result.paidBreakMinutes).toBe(30);
    expect(result.unpaidBreakMinutes).toBe(90);
  });
  it('donne un écart prévu/réel sans assimiler heures sup', () => expect(reportForRange(input).diffMinutes).toBe(210));
  it('totalise correctement les tendances mensuelles', () => expect(monthlyTrends(reportForRange(input))[0].actualMinutes).toBe(870));
});

describe('rémunération et compteurs facultatifs', () => {
  it('calcule le brut avec taux horaire et prime', () => expect(grossForJob(450, 13.5, 10)).toBe(111.25));
  it('rejette les montants négatifs', () => {
    let failed = false; try { grossForJob(60, -10); } catch { failed = true; }
    expect(failed).toBe(true);
  });
  it('somme crédits moins utilisation', () => expect(leaveBalances([{ category: 'leave', delta: 5 }, { category: 'leave', delta: -2 }]).leave).toBe(3));
  it('ne compte pas les écritures annulées', () => expect(leaveBalances([{ category: 'rtt', delta: -1, voidedAt: 'date' }]).rtt).toBe(0));
  it('accepte les centièmes', () => expect(validateLeaveEntry({ category: 'recovery', date: '2026-12-20', delta: '0.29' }).delta).toBe(0.29));
  it('rejette une date impossible', () => {
    let failed = false; try { validateLeaveEntry({ category: 'leave', date: '2026-02-30', delta: '1' }); } catch { failed = true; }
    expect(failed).toBe(true);
  });
  it('limite la précision à deux décimales', () => {
    let failed = false; try { validateLeaveEntry({ category: 'leave', date: '2026-12-20', delta: '0.123' }); } catch { failed = true; }
    expect(failed).toBe(true);
  });
});
