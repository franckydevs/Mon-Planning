import { describe, expect, it } from 'vitest';
import { shouldOfferRefresh, OFFLINE_LABELS } from './pwa-client.js';
import { renderServiceWorker } from '../scripts/generate-sw.mjs';

describe('PWA: mises a jour non destructives', () => {
  it('propose actualisation seulement pour une version differente', () => {
    expect(shouldOfferRefresh('1.0.0-rc.5', '1.0.0-rc.4')).toBe(true);
    expect(shouldOfferRefresh('1.0.0-rc.5', '1.0.0-rc.5')).toBe(false);
    expect(shouldOfferRefresh(undefined, '1.0.0-rc.5')).toBe(false);
  });
  it('inclut le numero de version de la PWA dans le controle du cache', () => {
    const sw = renderServiceWorker(['./','./index.html','./assets/a.js','./assets/b.css'], 'abcd1234', '1.0.0-rc.5');
    expect(sw).toContain("const APP_VERSION = '1.0.0-rc.5'");
    expect(sw).toContain('appVersion: APP_VERSION');
    expect(sw).toContain('self.skipWaiting()');
  });
  it('signale une mise a jour sans affirmer que le cache est absent', () => {
    expect(OFFLINE_LABELS.update).toBe('Mise à jour disponible');
    expect(OFFLINE_LABELS.desktop).toBe('Intégré à l’application');
  });
});
