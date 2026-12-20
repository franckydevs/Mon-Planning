import { describe, it, expect } from 'vitest';
import { reportCsv, reportXlsx, reportMatrix } from './report-export.js';

const report = { first: '2026-12-14', last: '2026-12-15',
  rows: [{ date: '2026-12-14', plannedMinutes: 420, actualMinutes: 480, diffMinutes: 60 }, { date: '2026-12-15', plannedMinutes: 0, actualMinutes: 0, diffMinutes: 0 }],
  plannedMinutes: 420, actualMinutes: 480, diffMinutes: 60, contractMinutes: 600, contractDiffMinutes: -120, paidBreakMinutes: 30, unpaidBreakMinutes: 60 };

describe('exports de récapitulatifs', () => {
  it('inclut les jours et totaux', () => expect(reportMatrix(report).length).toBe(8));
  it('produit un CSV UTF8-BOM pour Excel', () => expect(reportCsv(report).startsWith('\uFEFFsep=;')).toBe(true));
  it('échappe les cellules par guillemets', () => expect(reportCsv(report).includes('"2026-12-14";"420";"480";"60"')).toBe(true));
  it('inclut le contrat et les pauses dans le CSV', () => expect(reportCsv(report).includes('PAUSES NON PAYÉES')).toBe(true));
  it('produit une archive ZIP XLSX valide au niveau de l’en-tête', async () => {
    const blob = reportXlsx(report);
    const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    expect([...bytes]).toEqual([80, 75, 3, 4]);
  });
  it('conserve le type Excel natif', () => expect(reportXlsx(report).type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
});
