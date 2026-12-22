import { STAGES, completedCount, dayDifference, localToday, selectChapters, nextChapter } from './helpers.js';
import { readSyllabus } from './importer.js';

const icons = {
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  'arrow-up': '<path d="M12 20V4m-6 6 6-6 6 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  brain: '<path d="M12 5c-3-4-8-1-7 3-4 2-3 7 0 8-1 5 6 7 7 2 1 5 8 3 7-2 3-1 4-6 0-8 1-4-4-7-7-3Zm0 0v13M5 8l3 2m11-2-3 2M5 16l3-2m11 2-3-2"/>',
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  book: '<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  sprout: '<path d="M12 22V12m0 4C5 17 3 12 3 8c6 0 9 3 9 8Zm0-4c-1-6 3-9 9-9 0 6-3 10-9 9Z"/>',
  link: '<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 12a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1" transform="translate(1 0) scale(.9)"/>',
  sparkles: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>',
  edit: '<path d="m16 3 5 5-12 12-6 1 1-6L16 3Zm-2 2 5 5"/>',
  'arrow-right': '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18m-13 4h2m4 0h2"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M3 15v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  shield: '<path d="m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4Z"/><path d="m8 12 3 3 5-6"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));
const $ = selector => document.querySelector(selector);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
let state = null, filter = 'all', editing = null, deleting = null, planRevision = null, importController = null;
let stageFilter = '', layout = 'list';
try { layout = localStorage.getItem('chapterly-layout') === 'cards' ? 'cards' : 'list'; } catch {}
let lastSubject = 'General';
try { const saved = localStorage.getItem('chapterly-subject')?.trim(); if (saved && saved.length <= 50) lastSubject = saved; } catch {}
function rememberSubject(subject) {
  lastSubject = state?.chapters.find(c => c.subject.toLowerCase() === subject.trim().toLowerCase())?.subject || subject.trim();
  try { localStorage.setItem('chapterly-subject', lastSubject); } catch {}
}
function refreshSubjectPicker(select, input, selected = select.value) {
  const subjects = new Map();
  for (const name of [...(state?.chapters.map(c => c.subject) || []), 'General', lastSubject, selected].filter(Boolean)) {
    if (!subjects.has(name.toLowerCase())) subjects.set(name.toLowerCase(), name);
  }
  select.innerHTML = [...subjects.values()].sort((a,b) => a.localeCompare(b)).map(name => `<option value="${escape(name)}">${escape(name)}</option>`).join('') + '<option value="">+ Add a new subject…</option>';
  select.value = subjects.get(selected.toLowerCase()) || '';
  input.closest('label').hidden = select.value !== '';
  input.disabled = select.value !== '';
  input.required = select.value === '';
}
function chosenSubject(select, input) { return (select.value || input.value).trim(); }
function subjectColor(name) {
  return [...name.toLowerCase()].reduce((color, letter) => (color * 31 + letter.codePointAt(0)) % 6, 0);
}
const collapsedSubjects = new Set();
const stageIcons = { reading:'book', learning:'brain', revision:'repeat', test:'check-circle' };
const label = value => value[0].toUpperCase() + value.slice(1);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function scrollToChapters() { $('#chapters-section').scrollIntoView({ behavior:reducedMotion() ? 'instant' : 'smooth', block:'start' }); }
let toastTimer;
const pendingStages = new Set();
function toast(message, error = false) { const el = $('#toast'); el.innerHTML = `${icon(error ? 'x' : 'check-circle')}<span>${escape(message)}</span><button aria-label="Dismiss notification">${icon('x')}</button>`; el.hidden = false; el.classList.toggle('error', error); el.querySelector('button').onclick = () => el.hidden = true; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.hidden = true, 4200); }
async function api(path, method = 'GET', data) {
  let response;
  try { response = await fetch(path, { method, headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined }); }
  catch { throw new Error('Cannot reach the shared board. Check your connection and try again.'); }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  if (result.state) acceptState(result.state);
  return result;
}
function acceptState(next) { if (state && next.revision < state.revision) return; state = next; render(); }
function formatDate(value, options = {}) { return value ? new Date(value + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', ...options }) : 'Not set yet'; }
function render() {
  if (!state) return;
  const { settings, chapters } = state;
  const total = chapters.length, complete = chapters.filter(c => completedCount(c) === 4).length, progress = chapters.filter(c => completedCount(c) > 0 && completedCount(c) < 4).length;
  const done = chapters.reduce((sum, chapter) => sum + completedCount(chapter), 0), percent = total ? Math.round(done / (total * 4) * 100) : 0;
  $('#plan-title').textContent = settings.title;
  $('#start-date').textContent = formatDate(settings.startDate);
  $('#end-date').textContent = formatDate(settings.endDate);
  const today = localToday(), days = settings.examDate ? dayDifference(today, settings.examDate) : null;
  $('#days-left').textContent = days === null ? '—' : Math.abs(days);
  $('#days-label').textContent = days === null ? 'days to go' : days < 0 ? 'days since exam' : days === 0 ? 'exam day!' : days === 1 ? 'day to go' : 'days to go';
  $('#exam-date').textContent = settings.examDate ? formatDate(settings.examDate, { weekday: 'short' }) : 'Your goal deserves a date.';
  $('#set-dates').innerHTML = `${settings.examDate ? 'Edit your dates' : 'Set your exam date'} ${icon('arrow-right')}`;
  let description = 'A clear plan today. A confident you on exam day.';
  if (settings.startDate && settings.endDate) {
    const duration = dayDifference(settings.startDate, settings.endDate) + 1;
    const left = dayDifference(today, settings.endDate);
    description = today < settings.startDate ? `${duration}-day study plan · Starts in ${dayDifference(today, settings.startDate)} days` : left < 0 ? 'Your study window has ended. Review your progress or update the dates.' : `${duration}-day study plan · ${left === 0 ? 'Finish day is today' : `${left} days until your finish date`}`;
  }
  $('#plan-description').textContent = description;
  for (const [id, value] of Object.entries({ 'stat-total':total, 'stat-progress':progress, 'stat-complete':complete, 'stat-percent':`${percent}%`, 'chapter-count':total, 'nav-progress':progress, 'nav-completed':complete })) $('#' + id).textContent = value;
  $('#stat-tasks').textContent = total ? `${done} of ${total * 4} steps done` : 'Let’s get started';
  $('#progress-ring').style.setProperty('--progress', `${percent}%`);
  const subjects = [...new Set(chapters.map(c => c.subject))].sort();
  const selected = $('#subject-filter').value;
  $('#subject-filter').innerHTML = '<option value="">All subjects</option>' + subjects.map(s => `<option value="${escape(s)}">${escape(s)}</option>`).join('');
  if (subjects.includes(selected)) $('#subject-filter').value = selected;
  refreshSubjectPicker($('#chapter-subject'), $('#chapter-new-subject'));
  refreshSubjectPicker($('#import-subject'), $('#import-new-subject'));
  renderMomentum();
  renderList();
}
function renderMomentum() {
  const next = nextChapter(state.chapters), total = state.chapters.length;
  $('#next-kicker').textContent = total && !next ? 'LOOK HOW FAR YOU’VE COME' : 'YOUR NEXT SMALL WIN';
  $('#next-title').textContent = next ? next.title : total ? 'Every chapter. Every step. Done.' : 'Your first chapter is waiting.';
  $('#next-description').textContent = next ? `${next.subject} · Up next: ${label(STAGES.find(s => !next.stages[s]))}. One small step is all it takes.` : total ? 'Take a breath. You’ve completed your study plan.' : 'Add a chapter or import your syllabus to get going.';
  $('#continue-btn').innerHTML = `${next ? 'Continue studying' : total ? 'Review chapters' : 'Add a chapter'} ${icon('arrow-right')}`;
  const focusStage = document.activeElement?.dataset.journey;
  $('#journey-grid').innerHTML = STAGES.map((stage, index) => {
    const done = state.chapters.filter(c => c.stages[stage]).length;
    return `<button class="journey-step" data-journey="${stage}" aria-pressed="${stageFilter === stage}" aria-label="Show chapters with ${stage} remaining"><span class="journey-icon">${icon(stageIcons[stage])}</span><span class="journey-body"><span class="journey-label">${label(stage)}<span>${done}<span class="journey-total"> / ${total}</span></span></span><span class="journey-track"><span style="width:${total ? done / total * 100 : 0}%"></span></span><span class="journey-caption">${total ? `${total-done} remaining` : 'Ready when you are'}<span>0${index+1}</span></span></span></button>`;
  }).join('');
  if (focusStage) $(`[data-journey="${focusStage}"]`)?.focus({preventScroll:true});
}
function renderList() {
  if (!state) return;
  const query = $('#search').value.trim().toLowerCase(), subject = $('#subject-filter').value;
  const chapters = selectChapters(state.chapters, { query, subject, status:filter, stage:stageFilter, sort:$('#sort-order').value });
  $('#chapter-list').classList.toggle('card-view', layout === 'cards');
  document.querySelectorAll('[data-layout]').forEach(button => { button.classList.toggle('active',button.dataset.layout === layout); button.setAttribute('aria-pressed',button.dataset.layout === layout); });
  const descriptions = [stageFilter && `${label(stageFilter)} remaining`, subject, query && `“${query}”`, filter !== 'all' && ({notstarted:'Not started',progress:'In progress',completed:'Completed'})[filter]].filter(Boolean);
  $('#active-filters').hidden = !descriptions.length;
  $('#filter-description').textContent = descriptions.join(' · ');
  const focused = document.activeElement?.dataset.focusKey;
  if (!chapters.length) {
    const empty = state.chapters.length === 0;
    $('#chapter-list').innerHTML = `<div class="empty-state"><div class="empty-illustration">${icon(empty ? 'book' : 'search')}</div><h3>${empty ? 'Big goals begin with one chapter.' : 'No chapters here just yet.'}</h3><p>${empty ? 'Add your first chapter, or turn a photo of your syllabus into a study plan. Your whole group can join in.' : 'Try a different search or filter to find what you’re looking for.'}</p><div class="empty-buttons">${empty ? `<button class="button primary" data-action="add">${icon('plus')}Add your first chapter</button><button class="button secondary" data-action="import">${icon('upload')}Import syllabus</button>` : '<button class="button secondary" data-action="clear">Clear filters</button>'}</div></div>`;
  } else {
    const groups = new Map();
    for (const chapter of chapters) { if (!groups.has(chapter.subject)) groups.set(chapter.subject, []); groups.get(chapter.subject).push(chapter); }
    const chapterMarkup = chapter => {
    const count = completedCount(chapter), index = state.chapters.findIndex(c => c.id === chapter.id) + 1;
    return `<article class="chapter-row ${count === 4 ? 'is-complete' : ''}" data-id="${chapter.id}"><div class="chapter-title-area"><div class="chapter-number">${count === 4 ? icon('check') : String(index).padStart(2, '0')}</div><div class="chapter-text"><h3>${escape(chapter.title)}</h3><div class="chapter-meta"><span class="subject-tag">${escape(chapter.subject)}</span><span>·</span><span>${count === 4 ? 'Ready for exam day' : `${count} of 4 completed`}</span></div></div></div><div class="stage-actions">${STAGES.map(stage => `<button class="stage-button stage-${stage}" aria-pressed="${chapter.stages[stage]}" aria-label="${label(stage)} for ${escape(chapter.title)}" data-stage="${stage}" data-focus-key="${chapter.id}-${stage}" ${pendingStages.has(chapter.id + stage) ? 'disabled aria-busy="true"' : ''}><span class="stage-check">${icon(chapter.stages[stage] ? 'check' : stageIcons[stage])}</span>${label(stage)}</button>`).join('')}<div class="row-controls"><button class="icon-button" data-action="edit" data-focus-key="${chapter.id}-edit" aria-label="Edit ${escape(chapter.title)}" title="Edit chapter">${icon('edit')}</button><button class="icon-button" data-action="delete" data-focus-key="${chapter.id}-delete" aria-label="Remove ${escape(chapter.title)}" title="Remove chapter">${icon('trash')}</button></div></div><div class="chapter-track" aria-hidden="true">${STAGES.map(s => `<span class="${chapter.stages[s] ? 'done' : ''}"></span>`).join('')}</div></article>`;
    };
    $('#chapter-list').innerHTML = [...groups].map(([name, group], i) => {
      const all = state.chapters.filter(c => c.subject === name), done = all.filter(c => completedCount(c) === 4).length;
      const percent = Math.round(all.reduce((sum,c) => sum + completedCount(c), 0) / (all.length * 4) * 100);
      return `<section class="subject-group subject-color-${subjectColor(name)}"><h3 class="subject-heading"><button class="subject-toggle" data-subject-toggle="${escape(name)}" aria-expanded="${!collapsedSubjects.has(name)}" aria-controls="subject-body-${i}" data-focus-key="subject-${escape(name)}"><span class="subject-chevron">${icon('chevron')}</span><span class="subject-symbol">${icon('book')}</span><span class="subject-name">${escape(name)}<small>${group.length} chapter${group.length === 1 ? '' : 's'}${group.length !== all.length ? ` shown · ${all.length} total` : ''}</small></span><span class="subject-progress"><span>${done} / ${all.length} complete</span><span class="subject-meter"><span style="width:${percent}%"></span></span></span><span class="subject-percent">${percent}%</span></button></h3><div id="subject-body-${i}" class="subject-body" ${collapsedSubjects.has(name) ? 'hidden' : ''}>${group.map(chapterMarkup).join('')}</div></section>`;
    }).join('');
  }
  if (focused) document.querySelector(`[data-focus-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll:true });
  $('#list-summary').textContent = `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}${chapters.length !== state.chapters.length ? ` of ${state.chapters.length}` : ''}`;
}
function setFilter(value) {
  filter = value;
  document.querySelectorAll('[data-filter]').forEach(el => { el.classList.toggle('active', el.dataset.filter === filter); el.setAttribute('aria-selected', el.dataset.filter === filter); el.tabIndex = el.dataset.filter === filter ? 0 : -1; });
  document.querySelectorAll('[data-view]').forEach(el => el.classList.toggle('active', el.dataset.view === filter));
  $('.breadcrumb strong').textContent = ({all:'Study overview',notstarted:'Not started',progress:'In progress',completed:'Completed'})[filter]; renderList();
}
document.querySelectorAll('[data-filter]').forEach(el => el.onclick = () => setFilter(el.dataset.filter));
document.querySelectorAll('[data-view]').forEach(el => el.onclick = () => setFilter(el.dataset.view));
$('#search').oninput = renderList; $('#subject-filter').onchange = renderList; $('#sort-order').onchange = renderList;
function clearFilters() { $('#search').value = ''; $('#subject-filter').value = ''; stageFilter = ''; setFilter('all'); if(state) renderMomentum(); }
$('#clear-filters').onclick = clearFilters;
document.querySelectorAll('[data-stat-filter]').forEach(button => button.onclick = () => { clearFilters(); setFilter(button.dataset.statFilter); scrollToChapters(); });
document.querySelectorAll('[data-layout]').forEach(button => button.onclick = () => { layout = button.dataset.layout; try { localStorage.setItem('chapterly-layout',layout); } catch {} renderList(); });
$('#journey-grid').onclick = event => {
  const button = event.target.closest('[data-journey]'); if (!button) return;
  stageFilter = stageFilter === button.dataset.journey ? '' : button.dataset.journey;
  setFilter('all'); renderMomentum(); scrollToChapters();
};
$('#continue-btn').onclick = () => {
  if (!state) return;
  const next = nextChapter(state.chapters);
  if (!state.chapters.length) return openChapter();
  clearFilters();
  if (!next) { setFilter('completed'); scrollToChapters(); return; }
  collapsedSubjects.delete(next.subject); renderList();
  const row = $(`[data-id="${next.id}"]`);
  row.scrollIntoView({behavior:reducedMotion() ? 'instant' : 'smooth',block:'center'}); row.classList.add('spotlight');
  row.querySelector('[aria-pressed="false"]')?.focus({preventScroll:true});
  setTimeout(() => row.classList.remove('spotlight'),2500);
};
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input,textarea,select,[contenteditable="true"]') || $('dialog[open]')) return;
  if (event.key === '/') { event.preventDefault(); $('#search').focus(); scrollToChapters(); }
});
document.querySelectorAll('[role="tab"]').forEach(tab => tab.addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault(); const tabs = [...document.querySelectorAll('[role="tab"]')], index = tabs.indexOf(tab);
  const target = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  target.focus(); setFilter(target.dataset.filter);
}));
$('#back-top').onclick = () => window.scrollTo({top:0,behavior:reducedMotion() ? 'instant' : 'smooth'});
window.addEventListener('scroll', () => $('#back-top').hidden = window.scrollY < 650, {passive:true});
function celebrate() {
  if (reducedMotion()) return;
  const container = $('#celebration');
  container.innerHTML = Array.from({length:24},(_,i) => `<i style="--x:${(i*47)%100}vw;--delay:${i%6*.05}s;--rotate:${i*53}deg;--color:${['#79976a','#d5a55e','#a59abd','#bfd391'][i%4]}"></i>`).join('');
  setTimeout(() => container.replaceChildren(),2200);
}
document.querySelectorAll('[data-close]').forEach(el => el.onclick = () => el.closest('dialog').close());
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } }));
function openChapter(chapter = null) {
  if (!state) return toast('Wait for the board to connect.', true);
  editing = chapter ? { ...chapter } : null;
  const form = $('#chapter-form'); form.reset();
  form.querySelector('.form-error').textContent = '';
  form.elements.title.value = chapter?.title || '';
  refreshSubjectPicker($('#chapter-subject'), $('#chapter-new-subject'), chapter?.subject || lastSubject);
  $('#chapter-dialog-title').textContent = chapter ? 'A little fine-tuning.' : 'A fresh chapter.';
  form.querySelector('[type=submit]').textContent = chapter ? 'Save changes' : 'Add chapter';
  $('#chapter-dialog').showModal(); form.elements.title.focus();
}
$('#add-btn').onclick = () => openChapter();
$('#chapter-subject').onchange = () => {
  refreshSubjectPicker($('#chapter-subject'), $('#chapter-new-subject'));
  if (!$('#chapter-subject').value) $('#chapter-new-subject').focus();
  else if (!editing) rememberSubject($('#chapter-subject').value);
};
$('#import-subject').onchange = () => {
  refreshSubjectPicker($('#import-subject'), $('#import-new-subject'));
  if (!$('#import-subject').value) $('#import-new-subject').focus();
  else rememberSubject($('#import-subject').value);
};
$('#chapter-form').onsubmit = async event => {
  event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]');
  button.disabled = true; form.querySelector('.form-error').textContent = '';
  try {
    const title = form.elements.title.value, subject = chosenSubject($('#chapter-subject'), $('#chapter-new-subject'));
    if (!subject) throw new Error('Enter a name for the new subject.');
    if (editing) { await api(`/api/chapters/${editing.id}`, 'PATCH', { title, subject, version:editing.version }); toast('Chapter updated for everyone.'); }
    else { const result = await api('/api/chapters', 'POST', { chapters:[{ title, subject }] }); rememberSubject(subject); toast(result.added ? `Chapter added to ${lastSubject}.` : 'This chapter is already on the board.'); }
    $('#chapter-dialog').close();
  } catch (error) { form.querySelector('.form-error').textContent = error.message; }
  finally { button.disabled = false; }
};
function openPlan() {
  if (!state) return toast('Wait for the board to connect.', true);
  planRevision = state.revision; const form = $('#plan-form');
  for (const [key, value] of Object.entries(state.settings)) form.elements[key].value = value;
  form.querySelector('.form-error').textContent = ''; $('#plan-dialog').showModal();
}
$('#edit-plan').onclick = openPlan; $('#set-dates').onclick = openPlan;
$('#plan-form').onsubmit = async event => {
  event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]'); button.disabled = true;
  try { await api('/api/settings', 'PATCH', { ...Object.fromEntries(new FormData(form)), revision:planRevision }); $('#plan-dialog').close(); toast('Your shared plan is updated.'); }
  catch (error) { form.querySelector('.form-error').textContent = error.message; }
  finally { button.disabled = false; }
};
$('#chapter-list').onclick = async event => {
  const button = event.target.closest('button'); if (!button) return;
  if ('subjectToggle' in button.dataset) {
    const name = button.dataset.subjectToggle;
    if (collapsedSubjects.has(name)) collapsedSubjects.delete(name); else collapsedSubjects.add(name);
    button.setAttribute('aria-expanded', !collapsedSubjects.has(name));
    document.getElementById(button.getAttribute('aria-controls')).hidden = collapsedSubjects.has(name);
    return;
  }
  const action = button.dataset.action;
  if (action === 'add') return openChapter();
  if (action === 'import') return openImport();
  if (action === 'clear') return clearFilters();
  const chapter = state?.chapters.find(c => c.id === button.closest('[data-id]')?.dataset.id); if (!chapter) return;
  if (action === 'edit') return openChapter(chapter);
  if (action === 'delete') { deleting = { ...chapter }; $('#delete-description').textContent = chapter.title; $('#delete-form .form-error').textContent = ''; return $('#delete-dialog').showModal(); }
  const stage = button.dataset.stage;
  if (stage) {
    const key = chapter.id + stage; if (pendingStages.has(key)) return; pendingStages.add(key); button.disabled = true; button.setAttribute('aria-busy','true');
    const completed = !chapter.stages[stage];
    try {
      await api(`/api/chapters/${chapter.id}`, 'PATCH', { stage, completed });
      const saved = state.chapters.find(c => c.id === chapter.id);
      if (completed && saved && completedCount(saved) === 4) { toast('Chapter complete! Four steps closer to your goal.'); celebrate(); }
      else toast(`${label(stage)} ${completed ? 'completed' : 'reopened'} · Saved for everyone`);
    }
    catch (error) { toast(error.message, true); }
    finally { pendingStages.delete(key); renderList(); }
  }
};
$('#delete-form').onsubmit = async event => {
  event.preventDefault(); const button = event.currentTarget.querySelector('[type=submit]'); button.disabled = true;
  try { await api(`/api/chapters/${deleting.id}`, 'DELETE', { version:deleting.version }); $('#delete-dialog').close(); toast('Chapter removed from the shared board.'); }
  catch (error) { $('#delete-form .form-error').textContent = error.message; }
  finally { button.disabled = false; }
};
function openImport() {
  if (!state) return toast('Wait for the board to connect.', true);
  if ($('#import-review').hidden) refreshSubjectPicker($('#import-subject'), $('#import-new-subject'), lastSubject);
  $('#import-error').textContent = ''; $('#import-dialog').showModal();
}
$('#import-btn').onclick = openImport;
$('#import-dialog').addEventListener('close', () => { importController?.abort(); });
function updateImportCount() { const count = $('#import-text').value.split('\n').filter(line => line.trim()).length; $('#import-count').textContent = `${count} found`; $('#save-import').textContent = `Add ${count || ''} chapter${count === 1 ? '' : 's'}`; $('#save-import').disabled = !count || count > 200; }
$('#import-text').oninput = updateImportCount;
async function importFile(file) {
  if (importController && !importController.signal.aborted && !$('#import-progress').hidden) return;
  const controller = new AbortController(); importController = controller;
  $('#import-review').hidden = true; $('#import-progress').hidden = false; $('#import-error').textContent = ''; $('#save-import').disabled = true; $('#dropzone').classList.add('busy'); $('#file-input').disabled = true;
  try {
    const chapters = await readSyllabus(file, message => $('#import-status').textContent = message, controller.signal);
    $('#import-text').value = chapters.join('\n'); $('#import-review').hidden = false; updateImportCount();
  } catch (error) { if (error.name !== 'AbortError') $('#import-error').textContent = error.message; }
  finally { $('#import-progress').hidden = true; $('#dropzone').classList.remove('busy'); $('#file-input').disabled = false; $('#file-input').value = ''; }
}
$('#file-input').onchange = event => { const files = event.target.files; if (files.length) importFile(files[0]); };
for (const name of ['dragenter', 'dragover']) $('#dropzone').addEventListener(name, event => { event.preventDefault(); $('#dropzone').classList.add('dragging'); });
for (const name of ['dragleave', 'drop']) $('#dropzone').addEventListener(name, event => { event.preventDefault(); $('#dropzone').classList.remove('dragging'); });
$('#dropzone').addEventListener('drop', event => { if (event.dataTransfer.files.length !== 1) $('#import-error').textContent = 'Please upload one file at a time.'; else importFile(event.dataTransfer.files[0]); });
$('#save-import').onclick = async () => {
  const subject = chosenSubject($('#import-subject'), $('#import-new-subject'));
  if (!subject) { $('#import-error').textContent = 'Enter a subject so these chapters are saved together.'; $('#import-new-subject').focus(); return; }
  const button = $('#save-import'); button.disabled = true; $('#import-error').textContent = '';
  try {
    const chapters = $('#import-text').value.split('\n').map(title => title.trim()).filter(Boolean).map(title => ({ title, subject }));
    const result = await api('/api/chapters', 'POST', { chapters });
    rememberSubject(subject);
    $('#import-dialog').close(); $('#import-review').hidden = true; $('#import-text').value = ''; $('#import-new-subject').value = ''; updateImportCount();
    toast(`${result.added} chapters added to ${chapters[0]?.subject.trim()}${result.skipped ? ` · ${result.skipped} duplicates skipped` : '.'}`);
  } catch (error) { $('#import-error').textContent = error.message; updateImportCount(); }
};
$('#share-btn').onclick = () => {
  $('#share-url').value = location.origin;
  $('#share-note').textContent = ['localhost','127.0.0.1','[::1]'].includes(location.hostname) ? 'This is a local address. For other devices on the same Wi-Fi, use this computer’s local IP address and port. A public link needs hosting.' : 'Share this address with your study group. Keep the server running so everyone can access it.';
  $('#share-dialog').showModal();
};
$('#copy-link').onclick = async () => { try { await navigator.clipboard.writeText($('#share-url').value); toast('Board link copied.'); } catch { $('#share-url').select(); toast('Select and copy the address above.'); } };
function connection(online) { $('#connection').innerHTML = `<span class="status-dot"></span>${online ? 'Live · shared with everyone' : 'Reconnecting…'}`; $('#connection').classList.toggle('offline', !online); }
const events = new EventSource('/api/events');
events.onmessage = event => { try { acceptState(JSON.parse(event.data)); connection(true); } catch { connection(false); } };
events.onerror = () => connection(false);
api('/api/state').then(acceptState).catch(error => { if (!state) $('#chapter-list').innerHTML = `<div class="empty-state"><h3>Let’s reconnect.</h3><p>${escape(error.message)} The board will reload automatically when connected.</p></div>`; });
setInterval(() => { if (state) render(); }, 60000);
