import './style.css';
import { db, getPreference, setPreference } from './database.js';
import {
  formatDuration,
  getWeekDates,
  shiftWeek,
  toLocalDateKey,
} from './logic.js';

const app = document.querySelector('#app');
const liveRegion = document.querySelector('#live-region');
const today = new Date();
const state = {
  page: 'home',
  week: today,
  month: new Date(today.getFullYear(), today.getMonth(), 1),
  theme: 'light',
  storageReady: false,
  storageError: false,
};

const navItems = [
  { id: 'home', label: 'Accueil', icon: '⌂' },
  { id: 'planning', label: 'Planning', icon: '▦' },
  { id: 'clock', label: 'Pointeuse', icon: '◷' },
  { id: 'hours', label: 'Mes heures', icon: '▥' },
  { id: 'settings', label: 'Réglages', icon: '⚙' },
];

const formatLongDate = (date) => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(date);
const formatMonth = (date) => new Intl.DateTimeFormat('fr-FR', {
  month: 'long', year: 'numeric',
}).format(date);
const formatShortDate = (date) => new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric', month: 'short',
}).format(date);
const titleCase = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function shell(content) {
  const pageTitle = navItems.find((item) => item.id === state.page)?.label ?? 'Mon Planning';
  app.innerHTML = `
    <div class="app-shell" data-theme="${state.theme}">
      <aside class="sidebar" aria-label="Navigation principale">
        <a class="brand" href="#accueil" data-page="home" aria-label="Mon Planning, accueil">
          <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><rect x="5" y="7" width="26" height="24" rx="7"/><path d="M12 5v6M24 5v6M10 16h16M12 21h4m4 0h4m-12 5h4"/></svg></span>
          <span><strong>Mon Planning</strong><small>Mon temps, simplement.</small></span>
        </a>
        <nav class="primary-nav">${navItems.map((item) => `
          <button class="nav-link ${state.page === item.id ? 'is-active' : ''}" data-page="${item.id}" ${state.page === item.id ? 'aria-current="page"' : ''}>
            <span class="nav-icon" aria-hidden="true">${item.icon}</span><span>${item.label}</span>
          </button>`).join('')}
        </nav>
        <div class="sidebar-bottom">
          <div class="privacy-note"><span class="privacy-dot"></span><span><strong>Vos données restent ici</strong><small>Stockées sur cet appareil</small></span></div>
          <small class="version-label">Mon Planning · base 0.1.0</small>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <div class="mobile-brand"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><rect x="5" y="7" width="26" height="24" rx="7"/><path d="M12 5v6M24 5v6M10 16h16M12 21h4m4 0h4m-12 5h4"/></svg></span><strong>Mon Planning</strong></div>
          <div class="breadcrumb"><span>Mon espace</span><span class="crumb-separator">/</span><strong>${pageTitle}</strong></div>
          <div class="topbar-actions"><span class="today-label">${titleCase(formatLongDate(today))}</span><button class="icon-button theme-toggle" type="button" aria-label="${state.theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}" title="Changer de thème">${state.theme === 'light' ? '☾' : '☀'}</button></div>
        </header>
        ${state.storageError ? '<div class="notice notice-warning" role="status">Le stockage local est indisponible. Vos changements ne pourront pas être enregistrés.</div>' : ''}
        <section class="page-content" id="page-content">${content}</section>
        <nav class="mobile-nav" aria-label="Navigation mobile">${navItems.map((item) => `
          <button class="mobile-nav-link ${state.page === item.id ? 'is-active' : ''}" data-page="${item.id}" ${state.page === item.id ? 'aria-current="page"' : ''}>
            <span class="nav-icon" aria-hidden="true">${item.icon}</span><span>${item.label}</span>
          </button>`).join('')}
        </nav>
      </main>
    </div>`;
  bindShellEvents();
}

function emptyState({ icon, title, detail, action = null }) {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">${icon}</span><h3>${title}</h3><p>${detail}</p>${action ? `<button class="button button-primary" data-page="${action.page}">${action.label}</button>` : ''}</div>`;
}

function renderHome() {
  return `
    <div class="welcome-row"><div><p class="eyebrow">VOTRE ESPACE PERSONNEL</p><h1>Bonjour <span class="wave" aria-hidden="true">☀</span></h1><p class="page-lead">Votre planning et vos heures, au même endroit.</p></div><div class="date-chip"><span class="date-chip-day">${today.getDate()}</span><span>${new Intl.DateTimeFormat('fr-FR', { weekday: 'short', month: 'short' }).format(today)}</span></div></div>
    <div class="dashboard-grid">
      <article class="card today-card"><div class="card-heading"><div><span class="section-kicker">AUJOURD'HUI</span><h2>${titleCase(formatLongDate(today))}</h2></div><span class="soft-icon">◷</span></div><div class="today-empty">${emptyState({ icon: '▦', title: 'Votre journée est libre', detail: 'Ajoutez vos horaires dans le planning. Ils apparaîtront ici.' })}</div><button class="button button-primary" data-page="planning"><span aria-hidden="true">＋</span> Ouvrir mon planning</button></article>
      <article class="card week-card"><div class="card-heading"><div><span class="section-kicker">CETTE SEMAINE</span><h2>Mon temps de travail</h2></div><span class="soft-icon soft-icon-green">◴</span></div><div class="metric-value">00<span>h</span>00</div><div class="metric-caption">Aucune heure enregistrée</div><div class="progress-track"><span style="width:0%"></span></div><button class="text-link" data-page="hours">Voir le récapitulatif <span aria-hidden="true">→</span></button></article>
      <article class="card quick-card"><div class="card-heading"><div><span class="section-kicker">ACCÈS RAPIDE</span><h2>Que souhaitez-vous faire ?</h2></div></div><button class="quick-action" data-page="clock"><span class="quick-icon quick-icon-violet">◷</span><span><strong>Pointer mes heures</strong><small>Démarrer ou terminer une journée</small></span><span class="quick-arrow">→</span></button><button class="quick-action" data-page="planning"><span class="quick-icon quick-icon-blue">▦</span><span><strong>Consulter mon planning</strong><small>Voir la semaine ou le mois</small></span><span class="quick-arrow">→</span></button></article>
      <article class="card privacy-card"><div class="privacy-illustration" aria-hidden="true"><span>⌂</span><i></i><i></i><i></i></div><div><span class="section-kicker">CONFIDENTIALITÉ</span><h2>Votre espace, vos données</h2><p>Vos informations sont enregistrées localement sur cet appareil. Aucun compte n'est nécessaire.</p></div></article>
    </div>`;
}

function renderPlanning() {
  const dates = getWeekDates(state.week);
  const isCurrentWeek = toLocalDateKey(dates[0]) === toLocalDateKey(getWeekDates(today)[0]);
  const heading = `${formatShortDate(dates[0])} – ${formatShortDate(dates[6])}`;
  return `<div class="page-heading"><div><p class="eyebrow">ORGANISEZ VOTRE TEMPS</p><h1>Mon planning</h1><p class="page-lead">Retrouvez vos journées de travail et vos repos.</p></div><div class="view-switch" role="group" aria-label="Choisir la période"><button class="view-option is-selected" aria-pressed="true">Semaine</button><button class="view-option" aria-pressed="false" disabled title="Disponible dans un prochain lot">Mois</button></div></div>
    <article class="card calendar-card"><div class="calendar-toolbar"><button class="icon-button" data-calendar="previous" aria-label="Semaine précédente">‹</button><div class="calendar-title"><h2>${titleCase(heading)}</h2><span>${titleCase(formatMonth(state.week))}</span></div><button class="icon-button" data-calendar="next" aria-label="Semaine suivante">›</button><button class="button button-secondary today-button" data-calendar="today" ${isCurrentWeek ? 'disabled' : ''}>Cette semaine</button></div>
    <div class="week-grid">${dates.map((date) => `<div class="day-column ${toLocalDateKey(date) === toLocalDateKey(today) ? 'is-today' : ''}"><div class="day-header"><span>${new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date)}</span><strong>${date.getDate()}</strong></div><div class="day-content"><span class="day-empty-dot"></span><small>Libre</small></div></div>`).join('')}</div>
    <div class="calendar-footer"><span class="legend-dot"></span><span>Journée libre</span><span class="calendar-total">Total prévu <strong>00h00</strong></span></div></article>
    <div class="callout"><span class="callout-icon">✦</span><p><strong>Votre planning prend forme ici.</strong> La saisie et la répétition des horaires arrivent dans le prochain lot.</p></div>`;
}

function renderClock() {
  return `<div class="page-heading"><div><p class="eyebrow">SUIVEZ VOTRE TEMPS</p><h1>Ma pointeuse</h1><p class="page-lead">Enregistrez vos arrivées, pauses et départs.</p></div></div><article class="card clock-card"><div class="clock-status"><span class="status-indicator"></span>Pas encore pointée</div><div class="clock-display">00<span>:</span>00<span>:</span>00</div><p class="clock-caption">Temps travaillé aujourd'hui</p><button class="button button-primary clock-start" disabled title="Disponible dans le chapitre Pointeuse">Commencer ma journée</button><p class="helper-text">La pointeuse sera activée lors du chapitre dédié.</p></article><article class="card simple-card"><h2>Comment ça fonctionnera</h2><div class="steps-row"><div><span>1</span><strong>Arrivée</strong><small>Enregistrez votre début de journée</small></div><div><span>2</span><strong>Pause</strong><small>Déduisez vos pauses si besoin</small></div><div><span>3</span><strong>Départ</strong><small>Consultez votre total travaillé</small></div></div></article>`;
}

function renderHours() {
  return `<div class="page-heading"><div><p class="eyebrow">VOTRE SUIVI</p><h1>Mes heures</h1><p class="page-lead">Un récapitulatif simple de votre temps de travail.</p></div><button class="button button-secondary" disabled title="Disponible dans un prochain lot">Exporter</button></div><div class="summary-grid"><article class="card summary-card"><span class="section-kicker">AUJOURD'HUI</span><strong>00h00</strong><small>Aucune heure enregistrée</small></article><article class="card summary-card"><span class="section-kicker">CETTE SEMAINE</span><strong>00h00</strong><small>Sur 00h00 prévues</small></article><article class="card summary-card"><span class="section-kicker">CE MOIS-CI</span><strong>00h00</strong><small>Heures effectuées</small></article></div><article class="card simple-card hours-empty">${emptyState({ icon: '▥', title: 'Votre récapitulatif apparaîtra ici', detail: 'Les totaux se mettront à jour à mesure que vous ajouterez des horaires ou utiliserez la pointeuse.', action: { page: 'planning', label: 'Voir mon planning' } })}</article>`;
}

function renderSettings() {
  return `<div class="page-heading"><div><p class="eyebrow">PERSONNALISEZ VOTRE ESPACE</p><h1>Réglages</h1><p class="page-lead">Quelques options pour adapter Mon Planning à vos habitudes.</p></div></div><article class="card settings-card"><div class="settings-group"><div class="settings-icon">◐</div><div class="settings-copy"><strong>Apparence</strong><small>Choisissez un thème confortable</small></div><label class="theme-control"><span>Thème sombre</span><input class="theme-checkbox" type="checkbox" ${state.theme === 'dark' ? 'checked' : ''} aria-label="Activer le thème sombre"><span class="switch" aria-hidden="true"></span></label></div><div class="settings-group"><div class="settings-icon">▣</div><div class="settings-copy"><strong>Stockage</strong><small>Base locale sur cet appareil</small></div><span class="storage-status ${state.storageReady ? 'is-ready' : ''}"><span></span>${state.storageReady ? 'Prêt' : state.storageError ? 'Indisponible' : 'Initialisation…'}</span></div><div class="settings-group"><div class="settings-icon">ⓘ</div><div class="settings-copy"><strong>À propos</strong><small>Version de développement 0.1.0</small></div><span class="version-pill">Version 0.1.0</span></div></article><div class="settings-note"><strong>Votre vie privée est importante.</strong><span>Mon Planning ne crée pas de compte et n'envoie pas vos données à un serveur.</span></div>`;
}

function render() {
  const content = ({ home: renderHome, planning: renderPlanning, clock: renderClock, hours: renderHours, settings: renderSettings })[state.page]();
  shell(content);
}

function announce(message) {
  liveRegion.textContent = '';
  requestAnimationFrame(() => { liveRegion.textContent = message; });
}

function bindShellEvents() {
  app.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const page = button.dataset.page;
      if (!navItems.some((item) => item.id === page)) return;
      state.page = page;
      render();
      announce(`${navItems.find((item) => item.id === page).label} affiché`);
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });
  app.querySelector('.theme-toggle')?.addEventListener('click', toggleTheme);
  app.querySelector('.theme-checkbox')?.addEventListener('change', toggleTheme);
  app.querySelectorAll('[data-calendar]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.calendar === 'previous') state.week = shiftWeek(state.week, -1);
      if (button.dataset.calendar === 'next') state.week = shiftWeek(state.week, 1);
      if (button.dataset.calendar === 'today') state.week = today;
      render();
    });
  });
}

async function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  render();
  try {
    await setPreference('theme', state.theme);
    state.storageReady = true;
  } catch {
    state.storageError = true;
  }
  render();
  announce(`Thème ${state.theme === 'light' ? 'clair' : 'sombre'} activé`);
}

async function initialize() {
  render();
  try {
    await db.open();
    state.storageReady = true;
    const storedTheme = await getPreference('theme', 'light');
    state.theme = storedTheme === 'dark' ? 'dark' : 'light';
    render();
  } catch (error) {
    console.error('Initialisation du stockage local impossible.', error);
    state.storageError = true;
    render();
  }
}

initialize();
