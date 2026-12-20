import { describe, expect, it } from 'vitest';
import { clockEnd, clockPause, clockResume, newClockSession } from './clock-transitions.js';
import { workedMs, unpaidBreakMinutes } from './clock-logic.js';

const start = '2026-12-19T09:00:00.000Z';
const at = (hours, minutes = 0) => new Date(Date.UTC(2026, 11, 19, hours, minutes)).toISOString();

describe('Pointeuse : transitions sécurisées', () => {
  it('initialise un pointage sans emploi', () => {
    const entry = newClockSession(null, start);
    expect(entry.status).toBe('working');
    expect(entry.jobId).toBeNull();
    expect(entry.endedAt).toBeNull();
  });
  it('initialise un pointage avec emploi', () => {
    expect(newClockSession(3, start).jobId).toBe(3);
  });
  it('commence une pause non rémunérée', () => {
    const entry = clockPause(newClockSession(null, start), at(12));
    expect(entry.status).toBe('paused');
    expect(entry.pauses[0].paid).toBe(false);
  });
  it('commence une pause rémunérée', () => {
    const entry = clockPause(newClockSession(null, start), at(12), true);
    expect(entry.pauses[0].paid).toBe(true);
  });
  it('reprend le travail en clôturant la pause', () => {
    const entry = clockResume(clockPause(newClockSession(null, start), at(12)), at(13));
    expect(entry.status).toBe('working');
    expect(entry.pauses[0].endedAt).toBe(at(13));
  });
  it('termine un pointage en cours', () => {
    const entry = clockEnd(newClockSession(null, start), at(17));
    expect(entry.status).toBe('closed');
    expect(workedMs(entry)).toBe(8 * 3_600_000);
  });
  it('termine correctement une pause ouverte', () => {
    const entry = clockEnd(clockPause(newClockSession(null, start), at(12)), at(13));
    expect(entry.pauses[0].endedAt).toBe(at(13));
    expect(workedMs(entry)).toBe(3 * 3_600_000);
  });
  it('enchaîne plusieurs périodes sans perdre les minutes', () => {
    let entry = newClockSession(null, start);
    entry = clockResume(clockPause(entry, at(10, 15)), at(10, 35));
    entry = clockResume(clockPause(entry, at(12), true), at(12, 45));
    entry = clockEnd(entry, at(17));
    expect(unpaidBreakMinutes(entry)).toBe(20);
    expect(workedMs(entry)).toBe((8 * 60 - 20) * 60_000);
  });
  it('refuse de commencer une deuxième pause sans reprise', () => {
    const entry = clockPause(newClockSession(null, start), at(10));
    let threw = false;
    try { clockPause(entry, at(11)); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it('refuse une reprise sans pause', () => {
    let threw = false;
    try { clockResume(newClockSession(null, start), at(10)); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it('refuse un deuxième départ sur un pointage clos', () => {
    const entry = clockEnd(newClockSession(null, start), at(11));
    let threw = false;
    try { clockEnd(entry, at(12)); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it('refuse une pause avant le début du pointage', () => {
    let threw = false;
    try { clockPause(newClockSession(null, start), at(8)); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it('refuse un départ antérieur ou identique à l’arrivée', () => {
    let threw = false;
    try { clockEnd(newClockSession(null, start), start); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it('ne modifie pas le pointage original par référence', () => {
    const entry = newClockSession(null, start);
    const next = clockPause(entry, at(12));
    expect(entry.status).toBe('working');
    expect(entry.pauses.length).toBe(0);
    expect(next.pauses.length).toBe(1);
  });
});
