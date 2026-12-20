import './style.css';
import { db, getPreference, setPreference } from './database.js';
import {
  addDays, calculateShiftMinutes, formatDuration, frenchPublicHolidays,
  getWeekDates, monthGrid, normalizeJob, normalizeShift, parseDateKey,
  shiftMonth, shiftWeek, sumShiftMinutes, toLocalDateKey,
} from './logic.js';

const app = document.querySelector('#app');
const liveRegion = document.querySelector('#live-region');
const today = new Date();
const state = {
  page: 'home',
  week: today,
  month: new Date(today.getFullYear(), today.getMonth(), 1),
  selectedDate: toLocalDateKey(today),
  planningView: 'week',
  jobFilter: 'all',
  theme: 'light',
  jobs: [],
  shifts: [],
  templates: [],
  monthShifts: [],
  storageReady: false,
  storageError: false,
  modal: null,
  toast: '',
};
let renderToken = 0;
let toastTimer;

const navItems = [
  { id: 'home', label: 'Accueil', icon: '⌂' },
  { id: 'planning', label: 'Planning', icon: '▦' },
  { id: 'clock', label: 'Pointeuse', icon: '◷' },
  { id: 'hours', label: 'Mes heures', icon: '▥' },
  { id: 'settings', label: 'Réglages', icon: '⚙' },
];
const weekdays = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const kindOptions = [
  ['work', 'Travail'], ['rest', 'Repos'], ['leave', 'Congé'],
  ['rtt', 'RTT'], ['sick', 'Maladie'], ['holiday', 'Jour férié'],
];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const attr = escapeHtml;
const formatLongDate = (date) => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(date);
const formatMonth = (date) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(date);
const formatShortDate = (date) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
const titleCase = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const dateRange = (first, last) => `${formatShortDate(first)} – ${formatShortDate(last)}`;
const jobName = (jobId) => state.jobs.find((job) => job.id === jobId)?.name ?? 'Sans emploi associé';

function announce(message) {
  liveRegion.textContent = '';
  requestAnimationFrame(() => { liveRegion.textContent = message; });
}

function notify(message) {
  state.toast = message;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { state.toast = ''; render(); }, 4200);
  announce(message);
}

function periodBounds() {
  if (state.page === 'home') {
    const days = getWeekDates(today);
    return [toLocalDateKey(days[0]), toLocalDateKey(days[6])];
  }
  if (state.page === 'planning' && state.planningView === 'day') {
    return [state.selectedDate, state.selectedDate];
  }
  if (state.page === 'planning' && state.planningView === 'month') {
    const first = new Date(state.month.getFullYear(), state.month.getMonth(), 1);
    const last = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 0);
    return [toLocalDateKey(first), toLocalDateKey(last)];
  }
  const days = getWeekDates(state.week);
  return [toLocalDateKey(days[0]), toLocalDateKey(days[6])];
}

async function loadViewData() {
  state.jobs = (await db.jobs.toArray()).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'fr'));
  const [first, last] = periodBounds();
  state.shifts = await db.shifts.where('date').between(first, last, true, true).toArray();
  if (state.page === 'hours') {
    const firstOfMonth = toLocalDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
    const lastOfMonth = toLocalDateKey(new Date(today.getFullYear(), today.getMonth() + 1, 0));
    state.monthShifts = await db.shifts.where('date').between(firstOfMonth, lastOfMonth, true, true).toArray();
  }
  if (state.page === 'planning') {
    if (state.jobFilter === 'none') state.shifts = state.shifts.filter((shift) => shift.jobId == null);
    else if (state.jobFilter !== 'all') state.shifts = state.shifts.filter((shift) => String(shift.jobId ?? '') === state.jobFilter);
  }
  state.templates = await db.weekTemplates.orderBy('createdAt').reverse().toArray();
}

function navigationMarkup() {
  return navItems.map((item) => `
    <button class="nav-link ${state.page === item.id ? 'is-active' : ''}" data-page="${item.id}" ${state.page === item.id ? 'aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${item.icon}</span><span>${item.label}</span>
    </button>`).join('');
}

function modalMarkup() {
  if (!state.modal) return '';
  const modal = state.modal;
  if (modal.type === 'job') return jobModalMarkup(modal.id);
  if (modal.type === 'shift') return shiftModalMarkup(modal.id, modal.date);
  if (modal.type === 'template') return templateModalMarkup();
  return '';
}

function shell(content) {
  const pageTitle = navItems.find((item) => item.id === state.page)?.label ?? 'Mon Planning';
  app.innerHTML = `
    <div class="app-shell" data-theme="${state.theme}">
      <aside class="sidebar" aria-label="Navigation principale">
        <a class="brand" href="#accueil" data-page="home" aria-label="Mon Planning, accueil">
          <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><rect x="5" y="7" width="26" height="24" rx="7"/><path d="M12 5v6M24 5v6M10 16h16M12 21h4m4 0h4m-12 5h4"/></svg></span>
          <span><strong>Mon Planning</strong><small>Mon temps, simplement.</small></span>
        </a>
        <nav class="primary-nav">${navigationMarkup()}</nav>
        <div class="sidebar-bottom">
          <div class="privacy-note"><span class="privacy-dot"></span><span><strong>Vos données restent ici</strong><small>Stockées sur cet appareil</small></span></div>
          <small class="version-label">Mon Planning · base 0.2.0</small>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <div class="mobile-brand"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><rect x="5" y="7" width="26" height="24" rx="7"/><path d="M12 5v6M24 5v6M10 16h16M12 21h4m4 0h4m-12 5h4"/></svg></span><strong>Mon Planning</strong></div>
          <div class="breadcrumb"><span>Mon espace</span><span class="crumb-separator">/</span><strong>${pageTitle}</strong></div>
          <div class="topbar-actions"><span class="today-label">${titleCase(formatLongDate(today))}</span><button class="icon-button theme-toggle" type="button" aria-label="${state.theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}" title="Changer de thème">${state.theme === 'light' ? '☾' : '☀'}</button></div>
        </header>
        ${state.storageError ? '<div class="notice notice-warning" role="status">Le stockage local est indisponible. Vos changements ne pourront pas être enregistrés.</div>' : ''}
        ${state.toast ? `<div class="toast" role="status">${escapeHtml(state.toast)}</div>` : ''}
        <section class="page-content" id="page-content">${content}</section>
        <nav class="mobile-nav" aria-label="Navigation mobile">${navigationMarkup().replaceAll('nav-link', 'mobile-nav-link').replaceAll('primary-nav', 'mobile-nav')}</nav>
        ${modalMarkup()}
      </main>
    </div>`;
  if (state.modal) app.querySelector('[autofocus]')?.focus();
}

function emptyState({ icon, title, detail, action = null }) {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">${icon}</span><h3>${title}</h3><p>${detail}</p>${action ? `<button class="button button-primary" data-action="${action.action}" ${action.data ?? ''}>${action.label}</button>` : ''}</div>`;
}

function renderHome() {
  const todays = state.shifts.filter((shift) => shift.date === toLocalDateKey(today));
  const planned = sumShiftMinutes(todays);
  const weekShifts = state.shifts.filter((shift) => {
    const key = toLocalDateKey(today);
    const days = getWeekDates(today);
    return shift.date >= toLocalDateKey(days[0]) && shift.date <= toLocalDateKey(days[6]);
  });
  const weekMinutes = sumShiftMinutes(weekShifts);
  const details = todays.length ? `<div class="home-shift-list">${todays.map((shift) => shiftCard(shift, false)).join('')}</div>` : `<div class="today-empty">${emptyState({ icon: '▦', title: 'Aucun horaire prévu', detail: 'Ajoutez vos horaires dans le planning. Ils apparaîtront ici.' })}</div>`;
  return `
    <div class="welcome-row"><div><p class="eyebrow">VOTRE ESPACE PERSONNEL</p><h1>Bonjour <span class="wave" aria-hidden="true">☀</span></h1><p class="page-lead">Votre planning et vos heures, au même endroit.</p></div><div class="date-chip"><span class="date-chip-day">${today.getDate()}</span><span>${new Intl.DateTimeFormat('fr-FR', { weekday: 'short', month: 'short' }).format(today)}</span></div></div>
    <div class="dashboard-grid">
      <article class="card today-card"><div class="card-heading"><div><span class="section-kicker">AUJOURD'HUI</span><h2>${titleCase(formatLongDate(today))}</h2></div><span class="soft-icon">◷</span></div>${details}<button class="button button-primary" data-page="planning"><span aria-hidden="true">＋</span> Ouvrir mon planning</button></article>
      <article class="card week-card"><div class="card-heading"><div><span class="section-kicker">CETTE SEMAINE</span><h2>Mon temps de travail</h2></div><span class="soft-icon soft-icon-green">◴</span></div><div class="metric-value">${formatDuration(weekMinutes)}</div><div class="metric-caption">${weekShifts.length ? 'Heures planifiées' : 'Aucune heure enregistrée'}</div><div class="progress-track"><span style="width:${weeklyProgress(weekMinutes)}%"></span></div><button class="text-link" data-page="hours">Voir le récapitulatif <span aria-hidden="true">→</span></button></article>
      <article class="card quick-card"><div class="card-heading"><div><span class="section-kicker">ACCÈS RAPIDE</span><h2>Que souhaitez-vous faire ?</h2></div></div><button class="quick-action" data-page="clock"><span class="quick-icon quick-icon-violet">◷</span><span><strong>Pointer mes heures</strong><small>Démarrer ou terminer une journée</small></span><span class="quick-arrow">→</span></button><button class="quick-action" data-page="planning"><span class="quick-icon quick-icon-blue">▦</span><span><strong>Consulter mon planning</strong><small>Voir la semaine ou le mois</small></span><span class="quick-arrow">→</span></button></article>
      <article class="card privacy-card"><div class="privacy-illustration" aria-hidden="true"><span>⌂</span><i></i><i></i><i></i></div><div><span class="section-kicker">CONFIDENTIALITÉ</span><h2>Votre espace, vos données</h2><p>Vos informations sont enregistrées localement sur cet appareil. Aucun compte n'est nécessaire.</p></div></article>
    </div>`;
}

function weeklyProgress(minutes) {
  const target = state.jobs.filter((job) => job.active).reduce((sum, job) => sum + (Number(job.weeklyMinutes) || 0), 0);
  return target ? Math.min(100, Math.round(minutes / target * 100)) : 0;
}

function jobFilterMarkup() {
  return `<label class="filter-label">Emploi <select data-change="job-filter" aria-label="Filtrer par emploi"><option value="all" ${state.jobFilter === 'all' ? 'selected' : ''}>Tous les emplois</option><option value="none" ${state.jobFilter === 'none' ? 'selected' : ''}>Sans emploi associé</option>${state.jobs.map((job) => `<option value="${job.id}" ${state.jobFilter === String(job.id) ? 'selected' : ''}>${escapeHtml(job.name)}${job.active ? '' : ' · Archivé'}</option>`).join('')}</select></label>`;
}

function renderPlanning() {
  const viewButtons = ['day', 'week', 'month'].map((view) => `<button class="view-option ${state.planningView === view ? 'is-selected' : ''}" data-view="${view}" aria-pressed="${state.planningView === view}">${{ day: 'Jour', week: 'Semaine', month: 'Mois' }[view]}</button>`).join('');
  let body;
  if (state.planningView === 'day') body = renderDayView();
  else if (state.planningView === 'month') body = renderMonthView();
  else body = renderWeekView();
  return `<div class="page-heading planning-heading"><div><p class="eyebrow">ORGANISEZ VOTRE TEMPS</p><h1>Mon planning</h1><p class="page-lead">Horaires, repos et absences, dans un seul calendrier.</p></div><button class="button button-primary" data-action="new-shift"><span>＋</span> Ajouter des horaires</button></div>
    <div class="planning-controls"><div class="view-switch" role="group" aria-label="Choisir la période">${viewButtons}</div>${jobFilterMarkup()}</div>
    ${body}
    ${state.planningView === 'day' ? '' : renderSelectedDayAgenda()}
    ${state.planningView === 'week' ? renderTemplatesPanel() : ''}`;
}

function dateNavigator(title, subtitle, mode) {
  return `<div class="calendar-toolbar"><button class="icon-button" data-calendar="previous" aria-label="${mode === 'month' ? 'Mois précédent' : 'Période précédente'}">‹</button><div class="calendar-title"><h2>${escapeHtml(titleCase(title))}</h2><span>${escapeHtml(titleCase(subtitle))}</span></div><button class="icon-button" data-calendar="next" aria-label="${mode === 'month' ? 'Mois suivant' : 'Période suivante'}">›</button><button class="button button-secondary today-button" data-calendar="today">Aujourd’hui</button></div>`;
}

function renderWeekView() {
  const dates = getWeekDates(state.week);
  const heading = dateRange(dates[0], dates[6]);
  const weekMinutes = sumShiftMinutes(state.shifts);
  const holidays = new Map([...frenchPublicHolidays(dates[0].getFullYear()), ...frenchPublicHolidays(dates[6].getFullYear())]);
  return `<article class="card calendar-card">${dateNavigator(heading, formatMonth(state.week), 'week')}
    <div class="week-grid detailed-week-grid">${dates.map((date, index) => {
      const key = toLocalDateKey(date);
      const shifts = shiftsForDay(key);
      const holiday = holidays.get(key);
      return `<button class="day-column ${key === toLocalDateKey(today) ? 'is-today' : ''} ${key === state.selectedDate ? 'is-selected' : ''}" data-select-date="${key}" aria-label="${escapeHtml(formatLongDate(date))}, ${shifts.length ? `${shifts.length} élément(s)` : 'aucun horaire'}">
        <span class="day-header"><span>${weekdays[index]}</span><strong>${date.getDate()}</strong></span>
        <span class="day-content">${shifts.length ? shifts.slice(0, 3).map((shift) => compactShift(shift)).join('') : `<span class="day-empty-dot"></span><small>${holiday ? escapeHtml(holiday) : 'Libre'}</small>`}${shifts.length > 3 ? `<small>+${shifts.length - 3} autres</small>` : ''}</span>
        ${holiday ? `<span class="holiday-tag">${escapeHtml(holiday)}</span>` : ''}
      </button>`;
    }).join('')}</div>
    <div class="calendar-footer"><span class="legend-dot"></span><span>Journée libre</span><span class="calendar-total">Heures planifiées <strong>${formatDuration(weekMinutes)}</strong></span></div></article>`;
}

function renderDayView() {
  const date = parseDateKey(state.selectedDate) ?? today;
  const holiday = frenchPublicHolidays(date.getFullYear()).get(state.selectedDate);
  return `<article class="card calendar-card">${dateNavigator(formatLongDate(date), formatMonth(date), 'day')}
    <div class="day-view-header"><div><span class="section-kicker">${holiday ? 'JOUR FÉRIÉ' : 'JOURNÉE'}</span><h2>${escapeHtml(titleCase(formatLongDate(date)))}</h2></div><button class="button button-primary" data-action="new-shift" data-date="${state.selectedDate}">＋ Ajouter</button></div>
    ${holiday ? `<div class="holiday-banner">Jour férié : ${escapeHtml(holiday)}</div>` : ''}
    <div class="day-agenda-content">${renderShiftList(shiftsForDay(state.selectedDate), state.selectedDate)}</div>
    <div class="calendar-footer"><span class="calendar-total">Temps de travail planifié <strong>${formatDuration(sumShiftMinutes(shiftsForDay(state.selectedDate)))}</strong></span></div></article>`;
}

function renderMonthView() {
  const year = state.month.getFullYear();
  const holidays = frenchPublicHolidays(year);
  const cells = monthGrid(state.month);
  return `<article class="card calendar-card">${dateNavigator(formatMonth(state.month), 'Vue mensuelle', 'month')}
    <div class="month-weekdays">${weekdays.map((day) => `<span>${day}</span>`).join('')}</div>
    <div class="month-grid">${cells.map((day) => {
      if (!day) return '<span class="month-empty"></span>';
      const date = new Date(year, state.month.getMonth(), day);
      const key = toLocalDateKey(date);
      const shifts = shiftsForDay(key);
      const holiday = holidays.get(key);
      return `<button class="month-day ${key === toLocalDateKey(today) ? 'is-today' : ''} ${key === state.selectedDate ? 'is-selected' : ''}" data-select-date="${key}" aria-label="${escapeHtml(formatLongDate(date))}${holiday ? `, ${escapeHtml(holiday)}` : ''}${shifts.length ? `, ${shifts.length} élément(s)` : ''}"><span class="month-day-number">${day}</span>${holiday ? '<span class="month-holiday-mark" title="Jour férié"></span>' : ''}${shifts.slice(0, 2).map((shift) => `<span class="month-event kind-${shift.kind ?? 'work'}">${shift.kind === 'work' ? escapeHtml(shift.startAt ?? 'Travail') : escapeHtml(kindOptions.find(([kind]) => kind === shift.kind)?.[1] ?? 'Absence')}</span>`).join('')}${shifts.length > 2 ? `<span class="month-more">+${shifts.length - 2}</span>` : ''}</button>`;
    }).join('')}</div>
    <div class="calendar-footer"><span class="legend-dot"></span><span>Journée libre</span><span class="calendar-total">Temps planifié <strong>${formatDuration(sumShiftMinutes(state.shifts))}</strong></span></div></article>`;
}

function shiftsForDay(date) {
  return state.shifts.filter((shift) => shift.date === date).sort((a, b) => (a.startAt ?? '').localeCompare(b.startAt ?? '') || (a.id ?? 0) - (b.id ?? 0));
}

function compactShift(shift) {
  const kind = shift.kind ?? 'work';
  if (kind !== 'work') return `<span class="shift-mini kind-${kind}">${escapeHtml(kindOptions.find(([value]) => value === kind)?.[1] ?? 'Absence')}</span>`;
  return `<span class="shift-mini kind-work">${escapeHtml(shift.startAt)}–${escapeHtml(shift.endAt)}</span>`;
}

function shiftCard(shift, showActions = true) {
  const kind = shift.kind ?? 'work';
  const typeLabel = kindOptions.find(([value]) => value === kind)?.[1] ?? 'Travail';
  const duration = kind === 'work' ? calculateShiftMinutes(shift) : 0;
  const time = kind === 'work' ? `${shift.startAt} – ${shift.endAt}${shift.breakPaid ? ' · pause rémunérée' : shift.breakMinutes ? ` · pause ${shift.breakMinutes} min` : ''}` : typeLabel;
  return `<div class="shift-card kind-${kind}"><span class="shift-card-accent"></span><div class="shift-card-copy"><strong>${escapeHtml(time)}</strong><small>${escapeHtml(jobName(shift.jobId))}${shift.note ? ` · ${escapeHtml(shift.note)}` : ''}</small></div>${kind === 'work' ? `<span class="shift-duration">${formatDuration(duration)}</span>` : ''}${showActions ? `<button class="icon-button shift-edit" data-action="edit-shift" data-id="${shift.id}" aria-label="Modifier cet élément">✎</button><button class="icon-button shift-delete" data-action="delete-shift" data-id="${shift.id}" aria-label="Supprimer cet élément">×</button>` : ''}</div>`;
}

function renderShiftList(shifts, date) {
  if (!shifts.length) {
    const holiday = frenchPublicHolidays(Number(date.slice(0, 4))).get(date);
    return `<div class="agenda-empty">${emptyState({ icon: '◷', title: holiday ? `Jour férié : ${escapeHtml(holiday)}` : 'Aucun horaire pour cette journée', detail: 'Ajoutez un créneau de travail, un repos ou une absence.' })}</div>`;
  }
  return `<div class="shift-list">${shifts.map((shift) => shiftCard(shift)).join('')}</div>`;
}

function renderSelectedDayAgenda() {
  const selected = parseDateKey(state.selectedDate);
  if (!selected) return '';
  const holiday = frenchPublicHolidays(selected.getFullYear()).get(state.selectedDate);
  return `<section class="agenda-section"><div class="agenda-heading"><div><p class="eyebrow">JOUR SÉLECTIONNÉ</p><h2>${titleCase(formatLongDate(selected))}${holiday ? ` <span class="heading-holiday">· ${escapeHtml(holiday)}</span>` : ''}</h2></div><button class="button button-secondary" data-action="new-shift" data-date="${state.selectedDate}">＋ Ajouter à cette journée</button></div>${renderShiftList(shiftsForDay(state.selectedDate), state.selectedDate)}</section>`;
}

function renderTemplatesPanel() {
  const week = getWeekDates(state.week);
  const currentWeekShifts = state.shifts.filter((shift) => shift.date >= toLocalDateKey(week[0]) && shift.date <= toLocalDateKey(week[6]));
  return `<section class="template-panel card"><div class="template-panel-heading"><div><p class="eyebrow">SEMAINES TYPES</p><h2>Réutiliser mes horaires</h2><p class="page-lead">Enregistrez une semaine pour la reprendre plus tard.</p></div><div class="template-actions"><button class="button button-secondary" data-action="save-template" ${currentWeekShifts.length ? '' : 'disabled'}>Enregistrer cette semaine</button><button class="button button-secondary" data-action="duplicate-week" ${currentWeekShifts.length ? '' : 'disabled'}>Copier vers la semaine suivante</button></div></div>
    ${state.templates.length ? `<div class="template-list">${state.templates.map((template) => `<div class="template-item"><span class="template-symbol">▦</span><span class="template-copy"><strong>${escapeHtml(template.name)}</strong><small>Créée le ${escapeHtml(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(template.createdAt)))}</small></span><button class="button button-secondary" data-action="apply-template" data-id="${template.id}">Appliquer</button><button class="icon-button" data-action="delete-template" data-id="${template.id}" aria-label="Supprimer le modèle">×</button></div>`).join('')}</div>` : '<p class="template-empty">Aucune semaine type enregistrée pour le moment.</p>'}</section>`;
}

function renderClock() {
  return `<div class="page-heading"><div><p class="eyebrow">SUIVEZ VOTRE TEMPS</p><h1>Ma pointeuse</h1><p class="page-lead">Enregistrez vos arrivées, pauses et départs.</p></div></div><article class="card clock-card"><div class="clock-status"><span class="status-indicator"></span>Pas encore pointée</div><div class="clock-display">00<span>:</span>00<span>:</span>00</div><p class="clock-caption">Temps travaillé aujourd'hui</p><button class="button button-primary clock-start" disabled title="Disponible dans le chapitre Pointeuse">Commencer ma journée</button><p class="helper-text">La pointeuse sera activée lors du chapitre dédié.</p></article><article class="card simple-card"><h2>Comment ça fonctionnera</h2><div class="steps-row"><div><span>1</span><strong>Arrivée</strong><small>Enregistrez votre début de journée</small></div><div><span>2</span><strong>Pause</strong><small>Déduisez vos pauses si besoin</small></div><div><span>3</span><strong>Départ</strong><small>Consultez votre total travaillé</small></div></div></article>`;
}

function renderHours() {
  const dates = getWeekDates(state.week);
  const weekMinutes = sumShiftMinutes(state.shifts.filter((shift) => shift.date >= toLocalDateKey(dates[0]) && shift.date <= toLocalDateKey(dates[6])));
  const monthMinutes = sumShiftMinutes(state.monthShifts);
  const target = state.jobs.filter((job) => job.active).reduce((sum, job) => sum + (Number(job.weeklyMinutes) || 0), 0);
  const rows = dates.map((date) => {
    const shifts = shiftsForDay(toLocalDateKey(date));
    return `<div class="hours-row"><span>${escapeHtml(titleCase(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' }).format(date)))}</span><span>${shifts.length ? shifts.map((shift) => shift.kind === 'work' || !shift.kind ? `${escapeHtml(shift.startAt)}–${escapeHtml(shift.endAt)}` : escapeHtml(kindOptions.find(([kind]) => kind === shift.kind)?.[1] ?? 'Absence')).join(', ') : '—'}</span><strong>${formatDuration(sumShiftMinutes(shifts))}</strong></div>`;
  }).join('');
  return `<div class="page-heading"><div><p class="eyebrow">VOTRE SUIVI</p><h1>Mes heures</h1><p class="page-lead">Un récapitulatif simple de votre temps de travail.</p></div></div><div class="summary-grid"><article class="card summary-card"><span class="section-kicker">CETTE SEMAINE</span><strong>${formatDuration(weekMinutes)}</strong><small>${target ? `Contrat actif : ${formatDuration(target)} / semaine` : 'Aucun objectif hebdomadaire défini'}</small></article><article class="card summary-card"><span class="section-kicker">CE MOIS-CI</span><strong>${formatDuration(monthMinutes)}</strong><small>Heures planifiées</small></article><article class="card summary-card"><span class="section-kicker">EMPLOIS ACTIFS</span><strong>${state.jobs.filter((job) => job.active).length}</strong><small>${state.jobs.length ? 'Profil(s) configuré(s)' : 'À ajouter si besoin'}</small></article></div><article class="card simple-card hours-table"><div class="card-heading"><div><span class="section-kicker">DU ${escapeHtml(dateRange(dates[0], dates[6]))}</span><h2>Détail de la semaine</h2></div><button class="button button-secondary" data-page="planning">Modifier le planning</button></div><div class="hours-table-head"><span>Jour</span><span>Horaires / activité</span><span>Total</span></div>${rows}<div class="hours-total-row"><strong>Total planifié</strong><strong>${formatDuration(weekMinutes)}</strong></div></article>`;
}

function renderSettings() {
  const active = state.jobs.filter((job) => job.active);
  const archived = state.jobs.filter((job) => !job.active);
  return `<div class="page-heading"><div><p class="eyebrow">PERSONNALISEZ VOTRE ESPACE</p><h1>Réglages</h1><p class="page-lead">Gérez vos emplois et adaptez Mon Planning à vos habitudes.</p></div><button class="button button-primary" data-action="new-job"><span>＋</span> Ajouter un emploi</button></div>
    <article class="card settings-card"><div class="settings-group"><div class="settings-icon">◐</div><div class="settings-copy"><strong>Apparence</strong><small>Choisissez un thème confortable</small></div><label class="theme-control"><span>Thème sombre</span><input class="theme-checkbox" type="checkbox" ${state.theme === 'dark' ? 'checked' : ''} aria-label="Activer le thème sombre"><span class="switch" aria-hidden="true"></span></label></div><div class="settings-group"><div class="settings-icon">▣</div><div class="settings-copy"><strong>Stockage</strong><small>Base locale sur cet appareil</small></div><span class="storage-status ${state.storageReady ? 'is-ready' : ''}"><span></span>${state.storageReady ? 'Prêt' : state.storageError ? 'Indisponible' : 'Initialisation…'}</span></div></article>
    <section class="jobs-section"><div class="section-heading"><div><p class="eyebrow">MES EMPLOIS</p><h2>Mes emplois et contrats</h2><p class="page-lead">Chaque emploi garde son propre planning et son historique.</p></div><button class="button button-secondary" data-action="new-job">＋ Ajouter</button></div>
      ${active.length ? `<div class="job-list">${active.map(jobCard).join('')}</div>` : `<article class="card job-empty">${emptyState({ icon: '▣', title: 'Aucun emploi enregistré', detail: 'Vous pourrez créer un profil quand vous le souhaiterez. Le planning peut aussi être utilisé sans emploi associé.', action: { action: 'new-job', label: 'Ajouter un emploi' } })}</article>`}
      ${archived.length ? `<details class="archived-jobs"><summary>Emplois archivés (${archived.length})</summary><div class="job-list">${archived.map(jobCard).join('')}</div></details>` : ''}
    </section><div class="settings-note"><strong>Votre vie privée est importante.</strong><span>Les emplois et horaires sont conservés localement sur cet appareil.</span></div>`;
}

function jobCard(job) {
  const hours = job.weeklyMinutes ? `${formatDuration(job.weeklyMinutes)} / semaine` : 'Durée hebdomadaire à définir';
  const dates = job.startDate ? `Début : ${escapeHtml(job.startDate)}` : 'Date de début non renseignée';
  return `<article class="card job-card"><span class="job-mark">▣</span><div class="job-card-copy"><strong>${escapeHtml(job.name)}</strong><small>${job.employer ? `${escapeHtml(job.employer)} · ` : ''}${hours}</small><small>${dates}${job.endDate ? ` · Fin : ${escapeHtml(job.endDate)}` : ''}</small></div><button class="button button-secondary" data-action="edit-job" data-id="${job.id}">Modifier</button><button class="icon-button" data-action="toggle-job" data-id="${job.id}" aria-label="${job.active ? 'Archiver' : 'Réactiver'} ${escapeHtml(job.name)}" title="${job.active ? 'Archiver' : 'Réactiver'}">${job.active ? '⌄' : '↻'}</button></article>`;
}

function jobModalMarkup(id) {
  const job = id ? state.jobs.find((entry) => entry.id === Number(id)) : null;
  const weeklyHours = job ? (job.weeklyMinutes / 60) : '';
  return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><p class="eyebrow">PROFIL PROFESSIONNEL</p><h2 id="modal-title">${job ? 'Modifier un emploi' : 'Ajouter un emploi'}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Fermer">×</button></div><form data-form="job" data-id="${job?.id ?? ''}"><label>Nom du métier ou de l’emploi <span class="required-mark">*</span><input name="name" maxlength="80" required autofocus value="${attr(job?.name ?? '')}" placeholder="Ex. Vendeuse, aide-soignante…"></label><label>Employeur <span class="form-optional">(facultatif)</span><input name="employer" maxlength="100" value="${attr(job?.employer ?? '')}" placeholder="Nom de l'entreprise"></label><label>Heures prévues par semaine <span class="form-optional">(facultatif)</span><input name="weeklyHours" type="number" min="0" max="168" step="0.25" value="${weeklyHours}" placeholder="Ex. 35"></label><div class="form-grid"><label>Date de début <span class="form-optional">(facultatif)</span><input name="startDate" type="date" value="${attr(job?.startDate ?? '')}"></label><label>Date de fin <span class="form-optional">(facultatif)</span><input name="endDate" type="date" value="${attr(job?.endDate ?? '')}"></label></div><p class="form-error" data-form-error hidden></p><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Annuler</button><button class="button button-primary" type="submit">${job ? 'Enregistrer' : 'Créer l’emploi'}</button></div></form></section></div>`;
}

function shiftModalMarkup(id, date) {
  const shift = id ? state.shifts.find((entry) => entry.id === Number(id)) : null;
  const selectedDate = shift?.date ?? date ?? state.selectedDate;
  const selectedJob = shift?.jobId == null ? '' : String(shift.jobId);
  const selectedKind = shift?.kind ?? 'work';
  const jobOptions = `<option value="">Sans emploi associé</option>${state.jobs.map((job) => `<option value="${job.id}" ${selectedJob === String(job.id) ? 'selected' : ''}>${escapeHtml(job.name)}${job.active ? '' : ' · Archivé'}</option>`).join('')}`;
  return `<div class="modal-backdrop" data-action="close-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><p class="eyebrow">MON PLANNING</p><h2 id="modal-title">${shift ? 'Modifier l’activité' : 'Ajouter au planning'}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Fermer">×</button></div><form data-form="shift" data-id="${shift?.id ?? ''}"><label>Date <input name="date" type="date" required value="${attr(selectedDate)}" autofocus></label><div class="form-grid"><label>Activité<select name="kind">${kindOptions.map(([kind, label]) => `<option value="${kind}" ${selectedKind === kind ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>Emploi<select name="jobId">${jobOptions}</select></label></div><div data-work-fields ${selectedKind !== 'work' ? 'hidden' : ''}><div class="form-grid"><label>Début<input name="startAt" type="time" value="${attr(shift?.startAt ?? '08:00')}"></label><label>Fin<input name="endAt" type="time" value="${attr(shift?.endAt ?? '17:00')}"></label></div><div class="form-grid break-fields"><label>Pause <span class="form-optional">(minutes)</span><input name="breakMinutes" type="number" min="0" max="720" step="1" value="${Number(shift?.breakMinutes ?? 0)}"></label><label class="check-label"><input name="breakPaid" type="checkbox" ${shift?.breakPaid ? 'checked' : ''}> Pause rémunérée</label></div></div><label>Note <span class="form-optional">(facultatif)</span><textarea name="note" rows="2" maxlength="500" placeholder="Ex. Remplacement, horaire exceptionnel…">${escapeHtml(shift?.note ?? '')}</textarea></label><p class="form-error" data-form-error hidden></p><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Annuler</button><button class="button button-primary" type="submit">${shift ? 'Enregistrer' : 'Ajouter au planning'}</button></div></form></section></div>`;
}

function templateModalMarkup() {
  return `<div class="modal-backdrop" data-action="close-modal"><section class="modal modal-small" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><div><p class="eyebrow">SEMAINE TYPE</p><h2 id="modal-title">Enregistrer cette semaine</h2></div><button class="icon-button" data-action="close-modal" aria-label="Fermer">×</button></div><form data-form="template"><label>Nom du modèle<input name="name" maxlength="60" required autofocus placeholder="Ex. Semaine du matin"></label><p class="form-help">Les horaires de la semaine sélectionnée seront copiés dans un modèle réutilisable.</p><p class="form-error" data-form-error hidden></p><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Annuler</button><button class="button button-primary" type="submit">Enregistrer le modèle</button></div></form></section></div>`;
}

function render() {
  const token = ++renderToken;
  loadViewData().then(() => {
    if (token !== renderToken) return;
    const content = ({ home: renderHome, planning: renderPlanning, clock: renderClock, hours: renderHours, settings: renderSettings })[state.page]();
    shell(content);
  }).catch((error) => {
    console.error('Lecture de la base locale impossible.', error);
    state.storageError = true;
    if (token === renderToken) shell('<article class="card simple-card"><h1>Impossible d’ouvrir les données</h1><p>Fermez puis rouvrez Mon Planning. Vos fichiers personnels ne sont pas supprimés.</p></article>');
  });
}

function setPage(page) {
  if (!navItems.some((item) => item.id === page)) return;
  state.page = page;
  render();
  announce(`${navItems.find((item) => item.id === page).label} affiché`);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  try {
    await setPreference('theme', state.theme);
    state.storageReady = true;
  } catch {
    state.storageError = true;
  }
  render();
  announce(`Thème ${state.theme === 'light' ? 'clair' : 'sombre'} activé`);
}

function showFormError(form, message) {
  const error = form.querySelector('[data-form-error]');
  if (!error) return;
  error.textContent = message;
  error.hidden = false;
}

async function saveJob(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  const existing = form.dataset.id ? state.jobs.find((job) => job.id === Number(form.dataset.id)) : null;
  const result = normalizeJob({ ...values, active: existing?.active ?? true });
  if (!result.valid) return showFormError(form, result.error);
  try {
    if (form.dataset.id) await db.jobs.update(Number(form.dataset.id), result.value);
    else await db.jobs.add({ ...result.value, createdAt: new Date().toISOString() });
    state.modal = null;
    notify('Emploi enregistré.');
  } catch (error) {
    console.error(error);
    showFormError(form, 'Impossible d’enregistrer cet emploi. Vérifiez le stockage local.');
  }
}

async function saveShift(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  const raw = {
    ...values,
    jobId: values.jobId ? Number(values.jobId) : null,
    breakMinutes: values.breakMinutes === '' ? 0 : Number(values.breakMinutes),
    breakPaid: form.elements.breakPaid.checked,
  };
  if (raw.breakPaid) raw.breakMinutes = 0;
  const result = normalizeShift(raw);
  if (!result.valid) return showFormError(form, result.error);
  try {
    if (form.dataset.id) await db.shifts.update(Number(form.dataset.id), result.value);
    else await db.shifts.add(result.value);
    state.selectedDate = result.value.date;
    state.modal = null;
    notify('Activité ajoutée au planning.');
  } catch (error) {
    console.error(error);
    showFormError(form, 'Impossible d’enregistrer cet horaire. Vérifiez le stockage local.');
  }
}

async function saveTemplate(form) {
  const name = String(new FormData(form).get('name') ?? '').trim();
  if (!name) return showFormError(form, 'Donnez un nom à cette semaine type.');
  const dates = getWeekDates(state.week);
  const first = toLocalDateKey(dates[0]);
  const last = toLocalDateKey(dates[6]);
  const entries = state.shifts
    .filter((shift) => shift.date >= first && shift.date <= last)
    .map(({ id, date, ...shift }) => ({ ...shift, dateOffset: Math.round((parseDateKey(date) - dates[0]) / 86400000) }));
  if (!entries.length) return showFormError(form, 'Cette semaine ne contient aucun horaire à enregistrer.');
  await db.weekTemplates.add({ name, entries, createdAt: new Date().toISOString(), jobId: state.jobFilter === 'all' || state.jobFilter === 'none' ? null : Number(state.jobFilter) });
  state.modal = null;
  notify('Semaine type enregistrée.');
}

function setModal(modal) {
  state.modal = modal;
  render();
}

async function handleClick(event) {
  const target = event.target.closest('button, a, [data-action="close-modal"]');
  if (!target || !app.contains(target)) return;
  if (target.hasAttribute('data-page')) { event.preventDefault(); setPage(target.dataset.page); return; }
  if (target.classList.contains('theme-toggle')) { await toggleTheme(); return; }
  if (target.dataset.view) { state.planningView = target.dataset.view; render(); return; }
  if (target.dataset.selectDate) {
    state.selectedDate = target.dataset.selectDate;
    const selected = parseDateKey(state.selectedDate);
    if (selected) { state.week = selected; state.month = new Date(selected.getFullYear(), selected.getMonth(), 1); }
    render();
    return;
  }
  if (target.dataset.calendar) {
    if (target.dataset.calendar === 'previous') {
      if (state.planningView === 'month') {
        state.month = shiftMonth(state.month, -1);
        state.selectedDate = toLocalDateKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1));
        state.week = parseDateKey(state.selectedDate);
      } else if (state.planningView === 'day') {
        state.selectedDate = toLocalDateKey(addDays(parseDateKey(state.selectedDate) ?? today, -1));
        state.week = parseDateKey(state.selectedDate);
      } else {
        state.week = shiftWeek(state.week, -1);
        state.selectedDate = toLocalDateKey(addDays(parseDateKey(state.selectedDate) ?? state.week, -7));
      }
    }
    if (target.dataset.calendar === 'next') {
      if (state.planningView === 'month') {
        state.month = shiftMonth(state.month, 1);
        state.selectedDate = toLocalDateKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1));
        state.week = parseDateKey(state.selectedDate);
      } else if (state.planningView === 'day') {
        state.selectedDate = toLocalDateKey(addDays(parseDateKey(state.selectedDate) ?? today, 1));
        state.week = parseDateKey(state.selectedDate);
      } else {
        state.week = shiftWeek(state.week, 1);
        state.selectedDate = toLocalDateKey(addDays(parseDateKey(state.selectedDate) ?? state.week, 7));
      }
    }
    if (target.dataset.calendar === 'today') {
      state.week = today;
      state.month = new Date(today.getFullYear(), today.getMonth(), 1);
      state.selectedDate = toLocalDateKey(today);
    }
    render();
    return;
  }
  if (target.dataset.action === 'close-modal') {
    if (target.classList.contains('modal-backdrop') && event.target !== target) return;
    state.modal = null; render(); return;
  }
  switch (target.dataset.action) {
    case 'new-job': setModal({ type: 'job' }); break;
    case 'edit-job': setModal({ type: 'job', id: target.dataset.id }); break;
    case 'toggle-job': await toggleJob(target.dataset.id); break;
    case 'new-shift': setModal({ type: 'shift', date: target.dataset.date ?? state.selectedDate }); break;
    case 'edit-shift': setModal({ type: 'shift', id: target.dataset.id }); break;
    case 'delete-shift': await deleteShift(target.dataset.id); break;
    case 'save-template': setModal({ type: 'template' }); break;
    case 'apply-template': await applyTemplate(target.dataset.id); break;
    case 'delete-template': await deleteTemplate(target.dataset.id); break;
    case 'duplicate-week': await duplicateWeek(); break;
  }
}

async function handleSubmit(event) {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  if (form.dataset.form === 'job') await saveJob(form);
  if (form.dataset.form === 'shift') await saveShift(form);
  if (form.dataset.form === 'template') await saveTemplate(form);
}

function handleChange(event) {
  if (event.target.matches('[data-change="job-filter"]')) {
    state.jobFilter = event.target.value;
    render();
  }
  if (event.target.matches('[name="kind"]')) {
    const workFields = app.querySelector('[data-work-fields]');
    if (workFields) workFields.hidden = event.target.value !== 'work';
  }
  if (event.target.matches('.theme-checkbox')) toggleTheme();
}

async function toggleJob(id) {
  const job = await db.jobs.get(Number(id));
  if (!job) return;
  await db.jobs.update(job.id, { active: !job.active });
  notify(job.active ? 'Emploi archivé. Son historique est conservé.' : 'Emploi réactivé.');
}

async function deleteShift(id) {
  if (!window.confirm('Supprimer cette activité du planning ?')) return;
  await db.shifts.delete(Number(id));
  notify('Activité supprimée.');
}

async function deleteTemplate(id) {
  if (!window.confirm('Supprimer cette semaine type ? Les horaires déjà utilisés ne seront pas modifiés.')) return;
  await db.weekTemplates.delete(Number(id));
  notify('Semaine type supprimée.');
}

function selectedWeekRange() {
  const week = getWeekDates(state.week);
  return { first: toLocalDateKey(week[0]), last: toLocalDateKey(week[6]), dates: week };
}

async function duplicateWeek() {
  const { first, last, dates } = selectedWeekRange();
  const source = state.shifts.filter((shift) => shift.date >= first && shift.date <= last);
  if (!source.length) return notify('Cette semaine ne contient aucun horaire à copier.');
  const targetDates = dates.map((date) => toLocalDateKey(addDays(date, 7)));
  const existing = await db.shifts.where('date').between(targetDates[0], targetDates[6], true, true).toArray();
  const jobIds = new Set(source.map((shift) => shift.jobId ?? null));
  const collides = existing.some((shift) => jobIds.has(shift.jobId ?? null));
  if (collides) return notify('La semaine suivante contient déjà des horaires pour cet emploi. Rien n’a été remplacé.');
  await db.transaction('rw', db.shifts, async () => {
    for (const shift of source) {
      const offset = Math.round((parseDateKey(shift.date) - dates[0]) / 86400000);
      const copy = { ...shift, id: undefined, date: toLocalDateKey(addDays(dates[offset], 7)), status: 'planned' };
      delete copy.id;
      await db.shifts.add(copy);
    }
  });
  state.week = addDays(state.week, 7);
  state.selectedDate = toLocalDateKey(addDays(parseDateKey(state.selectedDate) ?? dates[0], 7));
  notify('Semaine copiée vers la semaine suivante.');
}

async function applyTemplate(id) {
  const template = await db.weekTemplates.get(Number(id));
  if (!template) return;
  const week = getWeekDates(state.week);
  const first = toLocalDateKey(week[0]);
  const last = toLocalDateKey(week[6]);
  const existing = state.shifts.filter((shift) => shift.date >= first && shift.date <= last);
  const targetJob = state.jobFilter !== 'all' ? (state.jobFilter === 'none' ? null : Number(state.jobFilter)) : undefined;
  const templateJobs = new Set(template.entries.map((entry) => targetJob === undefined ? (entry.jobId ?? null) : targetJob));
  if (existing.some((shift) => templateJobs.has(shift.jobId ?? null))) {
    return notify('Cette semaine contient déjà des horaires pour cet emploi. Rien n’a été remplacé.');
  }
  await db.transaction('rw', db.shifts, async () => {
    for (const entry of template.entries) {
      const copy = { ...entry, id: undefined, date: toLocalDateKey(addDays(week[0], Number(entry.dateOffset) || 0)), status: 'planned' };
      delete copy.id;
      if (targetJob !== undefined) copy.jobId = targetJob;
      await db.shifts.add(copy);
    }
  });
  notify(`Modèle « ${template.name} » appliqué.`);
}

app.addEventListener('click', (event) => { handleClick(event).catch((error) => { console.error(error); notify('Une erreur est survenue. Vos données existantes sont conservées.'); }); });
app.addEventListener('submit', (event) => { handleSubmit(event).catch((error) => { console.error(error); notify('Impossible d’enregistrer les changements.'); }); });
app.addEventListener('change', handleChange);

async function initialize() {
  try {
    await db.open();
    state.storageReady = true;
    const storedTheme = await getPreference('theme', 'light');
    state.theme = storedTheme === 'dark' ? 'dark' : 'light';
  } catch (error) {
    console.error('Initialisation du stockage local impossible.', error);
    state.storageError = true;
  }
  render();
}

initialize();
