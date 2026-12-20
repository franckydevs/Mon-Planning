import { getWeekDates, toLocalDateKey, formatDuration } from './logic.js';
import { displaySignedMinutes } from './clock-logic.js';
import { reportForRange, monthlyTrends, leaveBalances, LEAVE_TYPES, grossForJob, euro } from './report-core.js';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function reportBounds(state) {
  const anchor = state.reportAnchor instanceof Date ? state.reportAnchor : new Date();
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  if (state.reportMode === 'week') {
    const days = getWeekDates(anchor);
    return [toLocalDateKey(days[0]), toLocalDateKey(days[6])];
  }
  if (state.reportMode === 'year') return [`${year}-01-01`, `${year}-12-31`];
  if (state.reportMode === 'custom') return [state.reportCustomStart, state.reportCustomEnd];
  return [toLocalDateKey(new Date(year, month, 1)), toLocalDateKey(new Date(year, month + 1, 0))];
}

export function generateReport(state) {
  const [first, last] = reportBounds(state);
  return reportForRange({
    shifts: state.reportShifts, sessions: state.workSessions, jobs: state.jobs,
    first, last, jobFilter: state.reportJobFilter,
  });
}

function jobOptions(state, selection = 'all', includeAll = true) {
  const base = includeAll ? '<option value="all">Tous les emplois</option>' : '<option value="none">Sans emploi associé</option>';
  return base + state.jobs.map((job) => `<option value="${job.id}" ${String(selection) === String(job.id) ? 'selected' : ''}>${esc(job.name)}${!job.active ? ' (archivé)' : ''}</option>`).join('');
}

export function reportMarkup(state) {
  const report = generateReport(state);
  const monthData = monthlyTrends(report);
  const max = Math.max(1, ...monthData.flatMap((m) => [m.plannedMinutes, m.actualMinutes]));
  const rows = report.rows.map((row) => `<tr><td>${esc(row.date)}</td><td>${formatDuration(row.plannedMinutes)}</td><td>${formatDuration(row.actualMinutes)}</td><td>${displaySignedMinutes(row.diffMinutes)}</td></tr>`).join('');
  const trends = monthData.map((item) => `<div class="trend-item"><strong>${esc(item.month)}</strong><div class="trend-bars"><span class="trend-planned" style="width:${100 * item.plannedMinutes / max}%"></span><span class="trend-real" style="width:${100 * item.actualMinutes / max}%"></span></div><small>${formatDuration(item.plannedMinutes)} / ${formatDuration(item.actualMinutes)}</small></div>`).join('');
  return `<section class="card extras-card report-section" id="report-section"><div class="card-heading"><div><p class="eyebrow">BILANS & EXPORTS</p><h2>Mon récapitulatif détaillé</h2><p class="page-lead">Par semaine, mois, année ou dates personnalisées.</p></div></div>
    <div class="report-controls"><label>Période<select data-change="report-mode"><option value="week" ${state.reportMode === 'week' ? 'selected' : ''}>Semaine</option><option value="month" ${state.reportMode === 'month' ? 'selected' : ''}>Mois</option><option value="year" ${state.reportMode === 'year' ? 'selected' : ''}>Année</option><option value="custom" ${state.reportMode === 'custom' ? 'selected' : ''}>Personnalisée</option></select></label>
    <label>Emploi<select data-change="report-job"><option value="all" ${state.reportJobFilter === 'all' ? 'selected' : ''}>Tous les emplois</option><option value="none" ${state.reportJobFilter === 'none' ? 'selected' : ''}>Sans emploi</option>${state.jobs.map((job) => `<option value="${job.id}" ${String(state.reportJobFilter) === String(job.id) ? 'selected' : ''}>${esc(job.name)}</option>`).join('')}</select></label>
    ${state.reportMode === 'custom' ? `<label>Du<input type="date" data-change="report-start" value="${esc(state.reportCustomStart)}"></label><label>Au<input type="date" data-change="report-end" value="${esc(state.reportCustomEnd)}"></label><button class="button button-secondary" data-action="refresh-report">Actualiser</button>` : `<div class="report-nav"><button class="button button-secondary" data-action="report-prev" aria-label="Période précédente">←</button><span>${esc(report.first)} — ${esc(report.last)}</span><button class="button button-secondary" data-action="report-next" aria-label="Période suivante">→</button></div>`}
    </div>
    <div class="report-metrics"><div><small>Prévu</small><strong>${formatDuration(report.plannedMinutes)}</strong></div><div><small>Réel</small><strong>${formatDuration(report.actualMinutes)}</strong></div><div><small>Écart prévu/réel</small><strong>${displaySignedMinutes(report.diffMinutes)}</strong></div><div><small>Contrat indicatif</small><strong>${formatDuration(report.contractMinutes)}</strong></div><div><small>Écart au contrat</small><strong>${displaySignedMinutes(report.contractDiffMinutes)}</strong></div></div>
    <p class="helper-text">Le contrat est proratisé selon les jours civils (heures hebdomadaires ÷ 7). Les écarts ne constituent pas des heures supplémentaires ni des droits calculés. Les pauses correspondent aux pointages démarrés pendant la période.</p>
    <div class="report-breaks"><span>Pauses payées : <strong>${formatDuration(report.paidBreakMinutes)}</strong></span><span>Pauses non payées : <strong>${formatDuration(report.unpaidBreakMinutes)}</strong></span></div>
    <div class="report-downloads no-print"><button class="button button-secondary" data-action="export-csv">Exporter CSV</button><button class="button button-secondary" data-action="export-xlsx">Exporter Excel (.xlsx)</button><button class="button button-primary" data-action="export-pdf">Imprimer / Enregistrer PDF</button></div>
    <details class="report-details" open><summary>Détail quotidien (${report.days} jours)</summary><div class="report-table-wrap"><table class="report-table"><thead><tr><th>Date</th><th>Prévu</th><th>Réel</th><th>Écart</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th>Total</th><th>${formatDuration(report.plannedMinutes)}</th><th>${formatDuration(report.actualMinutes)}</th><th>${displaySignedMinutes(report.diffMinutes)}</th></tr></tfoot></table></div></details>
    <details class="report-details" ${state.reportMode === 'year' ? 'open' : ''}><summary>Graphique des heures par mois</summary><p class="helper-text">Clair : prévu · violet : réel</p><div class="trend-list">${trends}</div></details>
    ${state.financeEnabled ? salarySummaryMarkup(state, report) : ''}
  </section>`;
}

function salarySummaryMarkup(state, report) {
  const rows = [];
  let total = 0;
  for (const job of state.jobs) {
    if (report.jobFilter !== 'all' && String(job.id) !== String(report.jobFilter)) continue;
    const setting = state.salarySettings.find((item) => String(item.jobKey) === String(job.id));
    if (!setting || !(Number(setting.hourlyGross) > 0)) continue;
    const jobReport = reportForRange({
      shifts: state.reportShifts, sessions: state.workSessions, jobs: state.jobs,
      first: report.first, last: report.last, jobFilter: String(job.id),
    });
    const estimate = grossForJob(jobReport.actualMinutes, setting.hourlyGross, setting.extraGross);
    total += estimate;
    rows.push(`<li>${esc(job.name)} : ${formatDuration(jobReport.actualMinutes)} × ${euro(setting.hourlyGross)}/h + ${euro(setting.extraGross)} de prime saisie = <strong>${euro(estimate)}</strong></li>`);
  }
  return `<div class="salary-report"><h3>Estimation facultative de rémunération brute</h3>${rows.length ? `<ul>${rows.join('')}</ul><strong>Total estimé : ${euro(total)}</strong>` : '<p>Configurez le taux horaire dans Réglages pour afficher une estimation.</p>'}<p class="helper-text">Estimation indicative pour la période choisie, non assimilable à une fiche de paie. Les primes saisies sont ajoutées une fois par période ; cotisations, fiscalité et majorations légales non calculées.</p></div>`;
}

export function extraSettingsMarkup(state) {
  const balances = leaveBalances(state.leaveEntries, state.leaveJobFilter);
  const salaryChoices = `<option value="">Sélectionner un emploi</option>${state.jobs.map((job) => `<option value="${job.id}" ${state.financeJobId === String(job.id) ? 'selected' : ''}>${esc(job.name)}</option>`).join('')}`;
  const selectedSalary = state.salarySettings.find((item) => item.jobKey === state.financeJobId);
  const leaveOptions = `<option value="all" ${state.leaveJobFilter === 'all' ? 'selected' : ''}>Tous les emplois</option><option value="none" ${state.leaveJobFilter === 'none' ? 'selected' : ''}>Sans emploi</option>${state.jobs.map((job) => `<option value="${job.id}" ${state.leaveJobFilter === String(job.id) ? 'selected' : ''}>${esc(job.name)}</option>`).join('')}`;
  const leaveRows = state.leaveEntries.filter((entry) => state.leaveJobFilter === 'all' || (state.leaveJobFilter === 'none' ? entry.jobId == null : String(entry.jobId) === state.leaveJobFilter)).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60).map((entry) => `<li><span>${esc(entry.date)} · ${LEAVE_TYPES[entry.category]?.title ?? 'Compteur'} · ${entry.delta > 0 ? '+' : ''}${entry.delta} ${LEAVE_TYPES[entry.category]?.unit ?? ''} ${esc(entry.note ?? '')}${entry.voidedAt ? ' (annulé)' : ''}</span>${!entry.voidedAt ? `<button type="button" class="button button-secondary" data-action="void-leave" data-id="${entry.id}">Annuler</button>` : ''}</li>`).join('');
  return `<section class="card extras-card settings-extras"><div class="card-heading"><div><p class="eyebrow">MODULE FACULTATIF</p><h2>Estimation de rémunération</h2></div></div><label class="settings-inline"><input type="checkbox" data-change="salary-enabled" ${state.financeEnabled ? 'checked' : ''}> Activer l’estimation de salaire brut</label>
    ${state.financeEnabled ? `<form data-form="salary" class="extras-form"><label>Emploi<select name="jobKey" data-change="salary-job" required>${salaryChoices}</select></label><label>Taux horaire brut (€)<input type="number" name="hourlyGross" min="0" max="10000" step="0.01" required value="${esc(selectedSalary?.hourlyGross ?? '')}"></label><label>Prime brute pour la période (€)<input type="number" name="extraGross" min="0" max="1000000" step="0.01" required value="${esc(selectedSalary?.extraGross ?? 0)}"></label><button class="button button-primary" type="submit">Enregistrer</button></form><p class="helper-text">Calcul indicatif : heures réelles × taux horaire + prime indiquée. Aucun calcul de net, majoration obligatoire ou droit salarial.</p>` : '<p class="helper-text">Module désactivé : aucune estimation de salaire n’est présentée.</p>'}
    </section>
    <section class="card extras-card settings-extras"><div class="card-heading"><div><p class="eyebrow">COMPTEURS PERSONNALISABLES</p><h2>Congés, RTT et récupération</h2></div></div><label>Afficher les compteurs d’un emploi<select data-change="leave-job">${leaveOptions}</select></label><div class="leave-metrics">${Object.entries(LEAVE_TYPES).map(([key, info]) => `<div><small>${info.title}</small><strong>${balances[key]} ${info.unit}</strong></div>`).join('')}</div><p class="helper-text">Les droits ne sont pas calculés automatiquement. Ajoutez un crédit positif ou une utilisation négative selon votre situation.</p>
    <form data-form="leave-entry" class="extras-form"><label>Emploi<select name="jobId"><option value="">Sans emploi</option>${state.jobs.map((job) => `<option value="${job.id}">${esc(job.name)}</option>`).join('')}</select></label><label>Compteur<select name="category"><option value="leave">Congés payés (jours)</option><option value="rtt">RTT (jours)</option><option value="recovery">Récupération (heures)</option></select></label><label>Date<input type="date" name="date" value="${toLocalDateKey(new Date())}" required></label><label>Quantité (+ crédit / − utilisation)<input type="number" name="delta" step="0.01" min="-10000" max="10000" required placeholder="Ex. 2 ou -1"></label><label>Note<input type="text" name="note" maxlength="300" placeholder="Ex. Solde initial ou jour posé"></label><button class="button button-primary" type="submit">Ajouter le mouvement</button></form>
    <details class="report-details"><summary>Historique des mouvements</summary><ul class="leave-history">${leaveRows || '<li>Aucun mouvement enregistré.</li>'}</ul></details></section>
    <section class="card extras-card settings-extras"><div class="card-heading"><div><p class="eyebrow">SÉCURITÉ DES DONNÉES</p><h2>Sauvegarde et restauration</h2></div></div><p class="page-lead">Export local en JSON avec empreinte SHA-256. Aucune connexion à un compte n’est nécessaire.</p><div class="report-downloads"><button type="button" class="button button-primary" data-action="backup-json">Télécharger ma sauvegarde</button><button type="button" class="button button-secondary" data-action="choose-backup-json">Restaurer un fichier JSON</button></div>${state.restoreMessage ? `<p class="restore-feedback ${state.restoreStatus === 'error' ? 'is-error' : state.restoreStatus === 'success' ? 'is-success' : ''}" role="status" aria-live="polite">${esc(state.restoreMessage)}</p>` : ''}<p class="helper-text">Avant une restauration, une sauvegarde de sécurité des données actuelles est proposée. La restauration remplace les données locales de cet appareil, pas celles d’un autre appareil.</p></section>
    <section class="card extras-card settings-extras"><div class="card-heading"><div><p class="eyebrow">RAPPELS</p><h2>Rappel de pointage</h2></div></div><form data-form="reminder" class="extras-form"><label class="settings-inline"><input type="checkbox" name="enabled" ${state.reminderEnabled ? 'checked' : ''}> Activer le rappel</label><label>Heure du rappel<input type="time" name="time" value="${esc(state.reminderTime)}" required></label><button class="button button-secondary" type="submit">Enregistrer le rappel</button></form><p class="helper-text">Rappel de meilleure qualité lorsque l’application est ouverte et que le navigateur autorise les notifications. Un rappel fiable lorsque l’application est fermée n’est pas garanti sur Android ou Ubuntu.</p></section>`;
}
