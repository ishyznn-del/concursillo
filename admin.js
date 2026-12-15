import { $, aids, api, e, letters, money, outcomes, phases, watchRoom } from './shared.js';
import { displayPhoto, googleImages, questionPhotos } from './photos.js';
import { createCueSync, createSfx } from './sfx.js';

let workspace, room, stopWatching, busy = false, editId = null;
let tab = 'control';
let liveTab = 'play';
const sfx = createSfx();
const cueSync = createCueSync(sfx);
let adminSound = false;
let adminClockTimer = 0;
let manualSuspense = false;
const notice = $('#notice');
function message(text, error = false) {
  notice.hidden = !text;
  notice.textContent = text;
  notice.className = error ? 'notice error' : 'notice';
}
const options = (values, current) => values.map(v => `<option ${v === current ? 'selected' : ''}>${e(v)}</option>`).join('');
const action = (key, label, { value = '', disabled = false, pressed, style = 'secondary' } = {}) =>
  `<button type="button" class="${style}" data-action="${key}" data-value="${value}" ${disabled ? 'disabled' : ''} ${pressed === undefined ? '' : `aria-pressed="${pressed}"`}>${label}</button>`;
const choice = (name, value, label, checked, disabled = false) =>
  `<label class="choice-card"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${label}</span></label>`;
const photoFields = (q) => `
  ${q ? `<a class="button secondary" href="${e(googleImages(q))}" target="_blank" rel="noopener noreferrer">Buscar en Google Imágenes</a>` : ''}
  <label>URL de la imagen<input name="photoUrl" type="url" maxlength="1000" value="${e(q?.photo?.url)}" placeholder="https://…"></label>
  <label>Crédito de la foto<input name="photoCredit" maxlength="160" value="${e(q?.photo?.credit)}" placeholder="Autor y licencia, si corresponde"></label>`;

let photoState;
let googleOpen = false;

function currentQuestion() {
  const round = room.data.rounds[room.data.current];
  return round.questions[round.pos];
}

function photoImage(img, photo, onError, onLoad) {
  img.hidden = true;
  if (!photo) {
    img.removeAttribute('src');
    return;
  }
  img.onload = () => { img.hidden = false; onLoad?.(); };
  img.onerror = () => { img.hidden = true; onError?.(); };
  img.src = displayPhoto(photo.url);
  if (img.complete && img.naturalWidth) img.onload();
}

function renderPhotoPreview() {
  const image = $('#photo-preview img');
  if (!image) return;
  const candidate = photoState.preview ?? photoState.photos?.[0];
  const note = $('#preview-photo-status');
  const show = $('#apply-preview-photo');
  show.disabled = true;
  note.textContent = candidate?.credit || (photoState.photos ? 'No se encontró una imagen para esta pregunta.' : 'Buscando imágenes para esta pregunta…');
  photoImage(image, candidate, () => {
    note.textContent = 'No se pudo cargar esta foto. Probá otra miniatura.';
  }, () => { show.disabled = false; });
  for (const button of document.querySelectorAll('[data-photo-index]')) {
    button.setAttribute('aria-pressed', String(photoState.photos[Number(button.dataset.photoIndex)] === candidate));
  }
}

function renderPhotoTools(question) {
  const results = $('#photo-results');
  if (!results) return;
  const photos = photoState.photos;
  const thumb = $('#open-photo-panel img');
  const roomPhotos = room.data.photoVisible === true;
  const visiblePhoto = question.photo ?? photos?.[0];
  const label = $('#question-photo-label');
  label.textContent = roomPhotos ? 'Visible en pantalla' : visiblePhoto ? 'Vista previa · Oculta en pantalla' : photos ? 'Sin imagen encontrada' : 'Buscando sugerencias…';
  photoImage(thumb, visiblePhoto, () => { label.textContent = 'Ver otras imágenes'; });
  if (results.dataset.ready !== String(Boolean(photos))) {
    results.dataset.ready = String(Boolean(photos));
    results.innerHTML = photos?.length ? `<div class="photo-grid">${photos.map((photo, index) => `
      <button type="button" class="photo-pick" data-photo-index="${index}" aria-label="Previsualizar foto ${index + 1}">
        <img src="${e(displayPhoto(photo.url))}" loading="lazy" alt="" referrerpolicy="no-referrer"><span>Foto ${index + 1}</span>
      </button>`).join('')}</div>` : '';
  }
  renderPhotoPreview();
}

function preparePhotos(question, key) {
  if (photoState?.key !== key) {
    const pending = { key, preview: question.photo, photos: null };
    photoState = pending;
    googleOpen = false;
    questionPhotos(question).then(photos => {
      if (photoState !== pending || !room) return;
      pending.photos = photos;
      renderPhotoTools(currentQuestion());
    });
  }
  renderPhotoTools(question);
}


async function saveRoomPhoto(value) {
  await commandRoom('photo', value);
  const feedback = $('#photo-change-status');
  if (feedback) feedback.textContent = value.mode === 'hidden' ? 'Foto quitada.' : 'La foto ya está en la pantalla.';
  message(value.mode === 'hidden' ? 'Foto quitada de esta pregunta.' : 'Foto aplicada en la pantalla.');
}

async function commandRoom(action, value, keepDraft = false) {
  const current = room;
  try {
    room = await api('room', { code: current.data.code, data: { action, value, version: current.version } });
  } catch (error) {
    if (error.status === 409) room = await api('room', { code: current.data.code });
    else if (keepDraft) throw error;
    renderControl();
    throw error;
  }
  renderControl();
}

async function liveQuestionSearch(page = 1) {
  const values = new FormData($('#live-bank-form'));
  const results = $('#live-bank-results');
  const result = await api('catalog', { params: { scope: 'live', q: values.get('q'), category: values.get('category'), difficulty: values.get('difficulty'), page } });
  if (!results.isConnected) return;
  const round = room.data.rounds[room.data.current];
  const ids = new Set(round.questions.map(q => q.id));
  results.innerHTML = result.questions.map(q => `<button type="button" class="secondary bank-choice" data-replace-question="${e(q.id)}" ${ids.has(q.id) ? 'disabled' : ''}><strong>${e(q.text)}</strong><small>${e(q.category)} · ${e(q.difficulty)}</small></button>`).join('') || '<p>Sin resultados con esos filtros.</p>';
  results.insertAdjacentHTML('beforeend', `<div class="row"><button type="button" class="secondary" data-live-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Anterior</button><span>Página ${page} de ${result.pages}</span><button type="button" class="secondary" data-live-page="${page + 1}" ${page >= result.pages ? 'disabled' : ''}>Siguiente</button></div>`);
}

async function dialogTask(statusId, fn) {
  const status = document.getElementById(statusId);
  status.textContent = '';
  try { await fn(); }
  catch (error) {
    if (!status.isConnected) throw error;
    status.textContent = error.message;
  }
}

function showTab(id) {
  tab = id;
  for (const section of document.querySelectorAll('.tab')) section.hidden = section.id !== id;
  for (const button of document.querySelectorAll('[data-tab]')) button.setAttribute('aria-current', button.dataset.tab === id ? 'page' : 'false');
  syncNavigation();
  if (id === 'history') renderHistory();
}
function syncNavigation() {
  $('#setup-nav').hidden = Boolean(room);
  $('#live-nav').hidden = !room;
  document.body.classList.toggle('admin-in-room', Boolean(room));
  for (const pane of document.querySelectorAll('[data-live-pane]')) pane.hidden = pane.dataset.livePane !== liveTab;
  for (const button of document.querySelectorAll('#live-nav button')) {
    button.setAttribute('aria-current', tab === 'control' && button.dataset.liveTab === liveTab ? 'page' : 'false');
  }
}

function saveAudio(form) {
  const status = $('#audio-status');
  if (busy) {
    status.textContent = 'Esperá a que termine el cambio anterior.';
    return;
  }
  const data = new FormData(form);
  task(async () => {
    form.querySelector('fieldset').disabled = true;
    status.textContent = 'Enviando a la pantalla…';
    await commandRoom('audio', { music: data.has('music'), effects: data.has('effects'), volume: Number(data.get('volume')) });
    $('#audio-status').textContent = 'Sonido actualizado en la pantalla.';
  });
}

async function task(fn) {
  if (busy) return;
  busy = true;
  message('');
  try { await fn(); }
  catch (error) {
    message(error.message, true);
    if (error.status === 401 && !$('#app').hidden) showLogin();
  } finally { busy = false; }
}
function adminSnapshot(loadedRoom) {
  const data = loadedRoom?.data;
  if (!data) return null;
  const round = data.rounds[data.current];
  const q = round?.questions?.[round.pos];
  return {
    curtain: Boolean(data.curtain),
    phase: data.phase,
    turn: data.current,
    pos: round?.pos ?? 0,
    questionText: q?.text,
    selected: data.selected ?? null,
    outcome: data.outcome ?? null,
    retryTriggered: Boolean(round?.used?.includes('retry') && data.selected === null),
    hiddenCount: data.hidden?.length ?? 0,
    searchUntil: data.searchUntil
  };
}

function syncAdminSound({ allowOneShot = true } = {}) {
  manualSuspense = false;
  cueSync.update(adminSnapshot(room), { canPlay: adminSound, allowOneShot });
}

async function toggleAdminSound(forceEnable) {
  const next = forceEnable === undefined ? !adminSound : Boolean(forceEnable);
  if (next) {
    adminSound = true;
    await sfx.unlock();
    syncAdminSound({ allowOneShot: false });
  } else {
    adminSound = false;
    manualSuspense = false;
    sfx.mute();
    syncAdminSound({ allowOneShot: false });
  }
  const button = $('#admin-sound');
  if (button) {
    button.setAttribute('aria-pressed', String(adminSound));
    button.textContent = adminSound ? 'Silenciar audio' : 'Habilitar audio';
  }
  const suspenseTest = $('[data-test-sfx="suspense"]');
  if (suspenseTest) suspenseTest.setAttribute('aria-pressed', String(manualSuspense));
}

function updateAdminSearchClock(until) {
  clearInterval(adminClockTimer);
  adminClockTimer = 0;
  const timer = $('#admin-search-clock');
  if (!timer || typeof until !== 'number') return;
  const count = timer.querySelector('strong');
  const label = timer.querySelector('span');
  const tick = () => {
    const seconds = Math.min(25, Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    count.textContent = `00:${String(seconds).padStart(2, '0')}`;
    if (seconds === 0) {
      label.textContent = 'Terminó el tiempo de búsqueda';
      timer.dataset.expired = 'true';
      clearInterval(adminClockTimer);
      adminClockTimer = 0;
    }
    return seconds;
  };
  if (tick() > 0 && room?.data?.phase === 'live') {
    adminClockTimer = setInterval(tick, 150);
  }
}

function showLogin() {
  stopWatching?.();
  clearInterval(adminClockTimer);
  adminClockTimer = 0;
  manualSuspense = false;
  cueSync.reset();
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#logout').hidden = true;
}
async function enter() {
  workspace = await api('workspace');
  $('#logout').hidden = false;
  $('#login').hidden = true;
  $('#app').hidden = false;
  renderSettings();
  renderBank();
  renderControl();
  showTab('control');
  const saved = localStorage.getItem('concursillo.admin.room');
  if (saved) try { await openRoom(saved); } catch (error) { if (error.status !== 404) throw error; }
}
function renderSettings() {
  const data = workspace.data;
  $('#settings').innerHTML = `
    <section class="panel"><h1>Ajustes de próximas salas</h1><form id="setup-form">
      <h2>Participantes</h2>
      <div class="field-grid">${[0, 1].map(i => `<label>Participante ${i + 1}<input name="player${i}" value="${e(data.players[i])}" maxlength="42" placeholder="Nombre"></label>`).join('')}</div>
      <p class="muted">Podés editar o borrar un nombre. Las salas existentes conservan los nombres y bancos con los que se crearon.</p>
      <h2>Premios por defecto</h2>
      <div class="field-grid">
        <label>Premios por escalón, separados por comas<input name="prizes" value="${data.prizes.join(', ')}" required></label>
      </div>
      <details><summary>Categorías, dificultades y buscador de imágenes</summary>
      <label>Categorías, una por línea<textarea name="categories" rows="3" required>${e(data.categories.join('\n'))}</textarea></label>
      <label>Dificultades, una por línea<textarea name="difficulties" rows="3" required>${e(data.difficulties.join('\n'))}</textarea></label>

        <label>ID del buscador<input name="googleEngine" value="${e(data.googleEngine)}" maxlength="100" autocomplete="off"></label>
      </details>
      <button class="gold">Guardar para próximas salas</button>
    </form></section>`;
}
function renderBank() {
  const data = workspace.data;
  const catalog = workspace.catalog;
  const q = data.questions.find(item => item.id === editId);
  $('#bank').innerHTML = `
    ${catalog ? `<section class="panel"><div class="section-heading"><h1>Catálogo del sorteo</h1><span class="chip">${money(catalog.total)} preguntas</span></div>
      <button id="show-catalog" class="secondary" aria-expanded="false">Explorar catálogo</button>
      <div id="catalog-browser" hidden>
        <div class="field-grid">
          <label>Categoría del catálogo<select id="catalog-category"><option value="">Todas</option>${options(catalog.categories)}</select></label>
          <label>Dificultad del catálogo<select id="catalog-difficulty"><option value="">Todas</option>${options(catalog.difficulties)}</select></label>
        </div>
        <div id="catalog-results"></div>
      </div>
    </section>` : ''}
    <section class="panel"><div class="section-heading"><h1>Banco de preguntas</h1><span class="chip">${data.questions.length} / 250</span></div>
    <label>Buscar en mi banco<input type="search" data-filter-list="own-questions" placeholder="Escribí un tema o una palabra"></label>
    <div class="row"><button data-export="json" class="secondary">Exportar JSON</button><button data-export="csv" class="secondary">Exportar CSV</button></div>
    <label>Importar preguntas como JSON o CSV<input id="import" type="file" accept=".json,.csv"></label>
    <div class="question-list" id="own-questions">${data.questions.map((item, i) => `<div class="question-item"><div><strong>${i + 1}. ${e(item.text)}</strong><small>${e(item.category)} · ${e(item.difficulty)}</small></div><button class="secondary" data-edit="${e(item.id)}">Editar</button></div>`).join('') || '<p>Aún no hay preguntas.</p>'}<p data-no-match hidden>No se encontraron preguntas.</p></div></section>
    <section class="panel" id="question-editor"><h2>${q ? 'Editar pregunta' : 'Nueva pregunta'}</h2><form id="question-form">
      <label>Enunciado<textarea name="text" rows="2" required maxlength="400">${e(q?.text)}</textarea></label>
      <div class="field-grid">${letters.map((letter, i) => `<label>Opción ${letter}<input name="choice${i}" value="${e(q?.choices[i])}" maxlength="125" required></label>`).join('')}</div>
      <div class="field-grid">
        <label>Respuesta correcta<select name="correct">${options(letters, letters[q?.correct ?? 0])}</select></label>
        <label>Categoría<select name="category">${options(data.categories, q?.category)}</select></label>
        <label>Dificultad<select name="difficulty">${options(data.difficulties, q?.difficulty)}</select></label>
      </div>
      <label>Explicación opcional<textarea name="explanation" rows="2" maxlength="480">${e(q?.explanation)}</textarea></label>
      <details class="photo-editor"><summary>Foto de la pregunta</summary><div>${photoFields(q)}</div></details>
      <div class="row"><button class="gold">Guardar pregunta</button>${q ? '<button type="button" id="new-question" class="secondary">Nueva</button><button type="button" id="delete-question" class="danger">Eliminar pregunta</button>' : ''}</div>
    </form></section>`;
}
async function catalogPage(page = 1) {
  const target = $('#catalog-results');
  const category = $('#catalog-category').value;
  const difficulty = $('#catalog-difficulty').value;
  target.textContent = 'Cargando preguntas…';
  const result = await api('catalog', { params: { category, difficulty, page } });
  if ($('#catalog-results') !== target || category !== $('#catalog-category').value || difficulty !== $('#catalog-difficulty').value) return;
  target.innerHTML = `<div class="question-list">${result.questions.map(q => `<details><summary>${e(q.text)}</summary><p class="muted">${e(q.category)} · ${e(q.difficulty)}</p><p>${e(q.choices[q.correct])} · ${e(q.explanation)}</p></details>`).join('') || '<p>No hay preguntas para esos filtros.</p>'}</div>
    <div class="row"><button class="secondary" data-catalog-page="${result.page - 1}" ${result.page <= 1 ? 'disabled' : ''}>Anterior</button>
    <span>Página ${result.page} de ${result.pages}</span>
    <button class="secondary" data-catalog-page="${result.page + 1}" ${result.page >= result.pages ? 'disabled' : ''}>Siguiente</button></div>`;
}
function renderControl() {
  const data = room?.data;
  if (!data) {
    clearInterval(adminClockTimer);
    adminClockTimer = 0;
    manualSuspense = false;
    cueSync.reset();
    photoState = undefined;
    const { categories, prizes } = workspace.data;
    const players = workspace.data.players.length ? workspace.data.players : ['Turno 1', 'Turno 2'];
    const solo = players.length === 1;
    $('#control').innerHTML = `<section class="panel setup-card"><h1>Nueva sala</h1>
      <form id="room-form">
      <fieldset class="setup-section"><legend>Modo de juego</legend><div class="choice-grid">
        ${choice('format', 'solo', 'Individual', solo)}${choice('format', 'duo', 'Dos participantes', !solo, solo)}
      </div></fieldset>
      <label><span id="player-label">${solo ? 'Quién juega' : 'Quién comienza'}</span><select name="first">${players.map((p, i) => `<option value="${i}">${e(p)}</option>`).join('')}</select></label>
      <fieldset class="setup-section"><legend>Selección de preguntas</legend><div class="choice-grid">
        ${choice('source', 'random', 'Sorteo de hasta 15', true)}${choice('source', 'manual', 'Banco manual', false)}
      </div></fieldset>
      <fieldset id="random-room">
        <label>Categoría del sorteo<select name="category"><option value="">Todas las categorías</option>${options(workspace.drawCategories ?? workspace.catalog?.categories ?? [])}</select></label>
        <p class="muted">Hasta 5 fáciles, 5 medias y 5 difíciles por turno. En dos turnos el sorteo usa preguntas distintas y ajusta la cantidad a las disponibles.</p>
      </fieldset>
      <fieldset id="manual-room" disabled hidden>
        <label id="bank-mode-label" ${solo ? 'hidden' : ''}>Preguntas<select name="mode" id="bank-mode"><option value="same">El mismo banco para ambos</option><option value="different">Bancos diferentes por categoría</option></select></label>
        <label id="shared-bank">Banco de preguntas<select name="shared"><option value="">Todas las categorías</option>${options(categories)}</select></label>
        <div id="different-banks" class="field-grid" hidden>${players.map((p, i) => `<label>Banco de ${e(p)}<select name="bank${i}">${options(categories, categories[i])}</select></label>`).join('')}</div>
        <label>Preguntas por turno<input id="room-length" name="length" type="number" min="1" max="20" value="${prizes.length}" required></label>
        <p class="muted" id="room-length-note"></p>
      </fieldset>
      <button class="gold create-room">Crear sala</button></form></section>`;
    if ($('#room-form')) updateRoomForm();
    syncNavigation();
    return;
  }
  const round = data.rounds[data.current];
  const q = round.questions[round.pos];
  const open = ['live', 'paused'].includes(data.phase);
  const showing = open || data.phase === 'revealed';
  const onHold = ['lobby', 'transition'].includes(data.phase);
  const afterTurn = ['final', 'transition'].includes(data.phase);
  const phase = data.phase === 'transition' && data.rounds.length === 1 ? 'Reinicio del turno' : phases[data.phase];
  const audio = data.audio ?? { music: true, volume: 36, effects: true };
  const showRoundTools = $('.round-tools')?.open;
  const choiceLabel = data.selected === null ? 'Marcá una respuesta' : `Seleccionada ${letters[data.selected]}`;
  const nextLabel = round.pos + 1 >= round.questions.length || ['incorrect', 'timeout'].includes(data.outcome) ? 'Cerrar turno' : 'Siguiente pregunta';
  const photoKey = JSON.stringify([data.code, data.current, round.pos, q.id, q.text, q.category, q.difficulty]);
  const keepPhotoEditor = photoState?.key === photoKey && $('#photo-panel')?.open;
  $('#control').innerHTML = `
    <section class="panel play-panel live-pane" id="live-play" data-live-pane="play">
      <div class="section-heading play-heading"><div><span class="phase-tag" data-phase="${data.phase}">${phase}</span><h2>${data.phase === 'final' ? 'Final del concurso' : e(round.name)}</h2></div><strong class="live-score">${money(round.points)} puntos</strong></div>
      ${onHold ? `<p class="start-meta">${round.questions.length} preguntas · ${money(round.prizes.at(-1))} puntos en el último escalón</p>${action('start', `Iniciar turno de ${e(round.name)}`, { style: 'gold start-turn' })}` : ''}
      ${showing ? `<div class="play-question">
        <div><p class="question-position">Pregunta ${round.pos + 1} de ${round.questions.length} <span>${e(q.category)} · ${e(q.difficulty)}</span></p>
          <progress class="round-progress" value="${round.pos + 1}" max="${round.questions.length}" aria-label="Avance del turno"></progress><h3>${e(q.text)}</h3></div>
        </div>
        <div class="answer-heading"><strong>Respuestas</strong><span class="muted shortcut-note">A-D para marcar</span></div>
        <div class="admin-options">${q.choices.map((option, i) => {
          const selected = data.selected === i;
          const resolved = !open && data.outcome !== 'skip';
          const style = resolved && q.correct === i ? 'answer-good' : resolved && selected ? 'answer-miss' : selected ? 'answer-picked' : '';
          return action('select', `<span class="admin-letter">${letters[i]}</span><span>${e(option)}</span>`, {
            value: i, disabled: !open || data.hidden.includes(i), pressed: selected, style: `secondary answer-option ${style}`
          });
        }).join('')}</div>
        <details class="private-answer"><summary>Ver respuesta correcta en el panel</summary><p>${letters[q.correct]} · ${e(q.choices[q.correct])}</p>${q.explanation ? `<p>${e(q.explanation)}</p>` : ''}</details>
      ` : ''}
      ${open ? `<div class="answer-heading"><strong>Comodines</strong><span class="muted">${Object.keys(aids).filter(key => !round.used.includes(key)).length} disponibles</span></div>
        <div class="aid-grid">${Object.entries(aids).map(([key, name]) => {
          const used = round.used.includes(key);
          const detail = key === 'shield' && data.shield ? 'Activo en esta pregunta' : key === 'browser' && data.searchUntil === null ? 'Listo para iniciar' : used ? 'Usado' : key === 'shield' ? 'Protege esta pregunta' : '';
          return action('aid', `${name}${detail ? ` <small>${detail}</small>` : ''}`, { value: key, disabled: used, style: 'secondary aid-option' });
        }).join('')}</div>
        ${data.searchUntil === null ? `<div class="row search-start">${action('startSearch', 'Empezar 25 segundos', { style: 'gold' })}</div>` : ''}
        ${typeof data.searchUntil === 'number' ? '<div id="admin-search-clock" class="admin-search-clock"><span>Reloj de búsqueda</span><strong role="timer">00:25</strong></div>' : ''}` : ''}
      ${showing ? `<div class="play-dock"><p class="action-feedback" id="action-feedback" role="status">${open ? choiceLabel : outcomes[data.outcome] ?? ''}</p><div class="play-buttons">
        ${open ? `${action(data.phase === 'paused' ? 'resume' : 'pause', data.phase === 'paused' ? 'Reanudar' : 'Pausar')}${action('reveal', 'Revelar respuesta', { style: 'gold', disabled: data.selected === null })}` : action('next', nextLabel, { style: 'gold' })}
      </div></div><details class="round-tools" ${showRoundTools ? 'open' : ''}><summary>Más controles</summary><div class="row">
        ${open ? `${action('skip', 'Saltar pregunta')}${action('clearSelection', 'Desmarcar respuesta', { disabled: data.selected === null })}${action('resetAids', 'Restaurar comodines', { disabled: !round.used.length })}` : action('undoReveal', 'Deshacer resultado')}${action('finish', 'Terminar turno', { style: 'danger' })}${action('restart', 'Reiniciar turno', { value: data.current, style: 'danger' })}
      </div></details>` : ''}
      ${afterTurn ? `<div class="row">${data.rounds.map((r, i) => r.done ? action('restart', `Reiniciar a ${e(r.name)}`, { value: i }) : '').join('')}</div>` : ''}
    </section>
    <section class="panel live-pane" id="live-questions" data-live-pane="questions">
      <h2>Preguntas</h2>
      ${showing ? `<div class="play-question"><p class="question-position">Pregunta ${round.pos + 1} de ${round.questions.length}</p><h3>${e(q.text)}</h3></div>` : ''}
      ${open ? questionEditor(q) : `<p class="muted">${data.phase === 'revealed' ? 'Deshacé el resultado en Partida para cambiar la pregunta actual.' : 'Iniciá el turno para cambiar la pregunta en vivo.'}</p>`}
      <div class="row"><button type="button" class="secondary" data-tab="bank">Abrir banco completo</button></div>
    </section>
    <section class="panel live-pane" id="live-sound" data-live-pane="sound">
      <h2>Sonido</h2>
      <form id="audio-form">
        <fieldset>
          <label class="sound-switch"><span>Música<small>Estudio nocturno</small></span><input type="checkbox" name="music" ${audio.music ? 'checked' : ''}></label>
          <div class="volume-control">
            <label for="music-volume">Volumen de música <output id="volume-label" for="music-volume">${audio.volume}%</output></label>
            <input type="range" id="music-volume" name="volume" min="0" max="100" value="${audio.volume}">
            <div class="volume-shortcuts" aria-label="Volúmenes rápidos">${[0, 25, 50, 75, 100].map(level => `<button type="button" class="secondary" data-volume="${level}" aria-pressed="${audio.volume === level}">${level}%</button>`).join('')}</div>
          </div>
          <label class="sound-switch"><span>Efectos<small>Aciertos, errores y reloj/suspenso</small></span><input type="checkbox" name="effects" ${audio.effects ? 'checked' : ''}></label>
        </fieldset>
        <p id="audio-status" class="muted" role="status">Sincronizado con la sala.</p>
      </form>
      <div class="sound-test-box">
        <h3>Efectos en el panel</h3>
        <p class="muted small">Activá o silenciá el audio desde el botón de arriba o probá cada sonido acá:</p>
        <div class="sound-test-grid">
          <button type="button" class="secondary" data-test-sfx="correct">Respuesta correcta</button>
          <button type="button" class="secondary" data-test-sfx="incorrect">Respuesta incorrecta</button>
          <button type="button" class="secondary" data-test-sfx="clockTick">Reloj</button>
          <button type="button" class="secondary" data-test-sfx="suspense" aria-pressed="${manualSuspense}">Suspenso</button>
        </div>
      </div>
    </section>
    <section class="panel live-pane" id="live-screen" data-live-pane="screen">
      <h2>Pantalla</h2>
        <div class="row">${action('curtain', data.curtain ? 'Volver al concurso' : 'Poner pantalla en espera', { value: data.curtain ? 'off' : 'on', pressed: Boolean(data.curtain) })}
          ${action('showPrizes', data.showPrizes === false ? 'Mostrar escalera' : 'Ocultar escalera', { value: data.showPrizes === false ? 'on' : 'off' })}</div>
      ${showing ? `<h3>Foto de la pregunta</h3><p class="muted">Cada pregunta empieza sin foto en la pantalla.</p>
        <div class="live-question-tools">
        <button type="button" id="open-photo-panel" class="secondary question-photo-button">
          <img hidden alt="" referrerpolicy="no-referrer"><span><strong>Elegir imagen</strong><small id="question-photo-label">Buscando foto…</small></span></button>
        ${data.photoVisible ? '<button type="button" id="quick-hide-photo" class="secondary">Quitar foto</button>' : ''}</div>
        <dialog class="photo-dialog" id="photo-panel" aria-labelledby="photo-panel-title">
          <header><h2 id="photo-panel-title">Imagen de la pregunta</h2><button type="button" class="secondary" id="close-photo-panel">Cerrar</button></header>
          <p id="photo-change-status" role="status"></p>
          <figure id="photo-preview"><img hidden alt="Vista previa de la foto seleccionada" referrerpolicy="no-referrer"><figcaption id="preview-photo-status" role="status"></figcaption></figure>
          <div class="photo-dialog-actions"><button type="button" class="gold" id="apply-preview-photo" disabled>Mostrar en pantalla</button>
            <button type="button" class="secondary" id="hide-question-photo" ${data.photoVisible ? '' : 'disabled'}>Quitar foto</button></div>
          <div id="photo-results"></div>
          ${workspace.data.googleEngine ? `<details id="google-photo-panel" ${keepPhotoEditor && googleOpen ? 'open' : ''}><summary>Elegir fotos de Google</summary>
          <iframe id="google-photo-frame" title="Resultados de imágenes de Google" sandbox="allow-scripts allow-popups allow-forms" data-query="${e(q.text + ' ' + q.category)}"></iframe></details>` : ''}
          <details class="photo-editor manual-photo"><summary>Usar una imagen de Google</summary>
            <form id="live-photo-form">${photoFields(q)}<button class="secondary">Aplicar enlace</button></form>
          </details>
        </dialog>` : ''}
    </section>
    <section class="panel live-pane" id="live-room" data-live-pane="room">
    <div class="room-banner"><div><p class="muted small">Código de sala</p><h1 class="code">${data.code}</h1></div>
    <div class="room-main-actions"><a class="button secondary" href="/pantalla?code=${data.code}" target="_blank" rel="noopener">Abrir pantalla</a>
      <button class="secondary" id="share">Copiar enlace</button></div>
      </div>
      <section class="obs-controls">
        <h3>OBS</h3>
        <p class="muted">Pegá el enlace fijo una sola vez en la fuente de navegador de OBS. Después elegí qué sala mostrar desde acá.</p>
        <div class="row"><button type="button" class="secondary" id="obs-link">Copiar enlace fijo</button>
          <button type="button" class="gold" id="obs-send">Enviar esta sala a OBS</button></div>
        <div class="row"><button type="button" class="gold" id="obs-tutorial-start">Reproducir tutorial en OBS</button>
          <button type="button" class="secondary" id="obs-tutorial-stop">Detener tutorial</button></div>
        <label id="obs-link-field" hidden>Enlace fijo para OBS<input id="obs-url" readonly type="url"></label>
        <p id="obs-status" role="status"></p>
      </section>
      <div class="row"><button type="button" class="secondary" data-tab="history">Historial</button><button type="button" class="secondary" data-tab="settings">Ajustes de próximas salas</button><button type="button" class="secondary" id="new-room">Nueva sala</button></div>
      <h3>Resultados</h3>${data.rounds.map((r, i) => `<details ${i === data.current ? 'open' : ''}><summary>${e(r.name)} · ${money(r.points)} puntos</summary>
      <p class="muted">${r.done ? 'Turno finalizado' : i === data.current ? phase : 'Turno pendiente'}</p>
      ${r.history.map(item => `<p><strong>${e(item.question)}</strong><br>${item.selected === null ? 'Sin respuesta' : letters[item.selected]} · ${outcomes[item.outcome]} · +${money(item.points)}</p>`).join('')}</details>`).join('')}
      <h3>Escalera de ${e(round.name)}</h3><ol class="mini-ladder">${round.prizes.map((p, i) => `<li class="${i === round.pos && showing ? 'active' : ''}"><span>${i + 1}</span> ${money(p)}</li>`).reverse().join('')}</ol>
      ${!round.done ? prizesEditor(round) : ''}
    </section>`;
  syncNavigation();
  updateAdminSearchClock(data.searchUntil);
  syncAdminSound();
  if (showing) {
    preparePhotos(q, photoKey);
    if (keepPhotoEditor) $('#photo-panel').showModal();
  }
}
function questionEditor(q) {
  const categories = [...new Set([q.category, ...workspace.data.categories, ...(workspace.catalog?.categories ?? [])])];
  const difficulties = [...new Set([q.difficulty, ...workspace.data.difficulties, ...(workspace.catalog?.difficulties ?? [])])];
  return `<div id="question-panel">
    <p class="muted">Se cambia solo este escalón. Conservás el puntaje y los comodines gastados. Se limpia la respuesta marcada.</p>
    <form id="live-bank-form" class="live-tools">
      <label>Buscar en el banco<input type="search" name="q" maxlength="150" placeholder="Por ejemplo, Nintendo"></label>
      <div class="field-grid"><label>Categoría<select name="category"><option value="">Todas</option>${options(categories, q.category)}</select></label>
      <label>Dificultad<select name="difficulty"><option value="">Todas</option>${options(difficulties, q.difficulty)}</select></label></div>
      <div class="row"><button class="secondary">Buscar preguntas</button><button type="button" class="gold" id="draw-live-question">Sortear otra</button></div>
    </form>
    <div id="live-bank-results" class="live-bank-results" aria-live="polite"></div>
    <details><summary>Editar a mano</summary><form id="live-question-form">
      <label>Enunciado<textarea name="text" maxlength="400" required>${e(q.text)}</textarea></label>
      <div class="field-grid">${q.choices.map((answer, i) => `<label>Respuesta ${letters[i]}<input name="choice${i}" maxlength="125" value="${e(answer)}" required></label>`).join('')}</div>
      <div class="field-grid"><label>Correcta<select name="correct">${options(letters, letters[q.correct])}</select></label>
      <label>Categoría<input name="category" value="${e(q.category)}" maxlength="40" required></label><label>Dificultad<input name="difficulty" value="${e(q.difficulty)}" maxlength="40" required></label></div>
      <label>Explicación<textarea name="explanation" maxlength="480">${e(q.explanation)}</textarea></label>
      <button class="gold">Guardar pregunta en vivo</button>
    </form></details>
    <p id="live-question-status" role="alert"></p>
  </div>`;
}

function prizesEditor(round) {
  return `<button type="button" class="secondary" id="open-prizes-panel">Editar premios</button>
    <dialog class="photo-dialog" id="prizes-panel" aria-labelledby="prizes-title"><header><h2 id="prizes-title">Editar premios</h2><button type="button" class="secondary" data-close-dialog="prizes-panel">Cerrar</button></header>
      <form id="prizes-form"><p class="muted">Solo se pueden editar escalones sin resolver. Los premios van de menor a mayor.</p><div class="field-grid">${round.prizes.map((p, i) => `<label>Escalón ${i + 1}<input type="number" name="prize${i}" min="1" max="1000000000" value="${p}" ${i < round.history.length ? 'readonly' : 'required'}></label>`).join('')}</div><button class="gold">Guardar premios</button><p role="alert" id="prizes-status"></p></form>
    </dialog>`;
}

function chosenBanks(values) {
  const mode = values.get('format');
  const shared = values.get('shared');
  const different = mode === 'duo' && values.get('mode') === 'different';
  return { mode, different, banks: mode === 'solo' ? [shared] : different ? [values.get('bank0'), values.get('bank1')] : [shared, shared] };
}
function updateRoomLength() {
  const form = $('#room-form');
  const { banks } = chosenBanks(new FormData(form));
  const { questions, prizes } = workspace.data;
  const maximum = Math.min(20, ...banks.map(bank => questions.filter(q => !bank || q.category === bank).length));
  const count = $('#room-length');
  count.max = String(Math.max(1, maximum));
  count.value = String(Math.max(1, banks.every(Boolean) ? maximum : Math.min(prizes.length, maximum)));
  form.querySelector('button[type=submit], button:not([type])').disabled = maximum === 0;
  $('#room-length-note').textContent = maximum === 0
    ? 'Agregá preguntas al banco seleccionado.'
    : `Podés usar hasta ${maximum} preguntas por turno. Si superás los premios configurados, la sala agrega escalones automáticamente.`;
}
function updateRoomForm() {
  const values = new FormData($('#room-form'));
  const manual = values.get('source') === 'manual';
  $('#manual-room').disabled = $('#manual-room').hidden = !manual;
  $('#random-room').disabled = $('#random-room').hidden = manual;
  const solo = values.get('format') === 'solo';
  const different = !solo && $('#bank-mode').value === 'different';
  $('#player-label').textContent = solo ? 'Quién juega' : 'Quién comienza';
  $('#bank-mode-label').hidden = solo;
  $('#shared-bank').hidden = different;
  $('#different-banks').hidden = !different;
  if (manual) updateRoomLength();
  else $('#room-form button').disabled = false;
}
async function openRoom(code) {
  const loaded = await api('room', { code });
  stopWatching?.();
  cueSync.reset();
  room = loaded;
  liveTab = 'play';
  localStorage.setItem('concursillo.admin.room', code);
  renderControl();
  stopWatching = watchRoom(code, async () => {
    if (room?.data.code !== code || busy || $('#prizes-panel')?.open) return;
    try {
      const current = await api('room', { code });
      if (!busy && room?.data.code === code && current.version > room.version && !$('#prizes-panel')?.open) { room = current; renderControl(); }
    } catch {}
  });
}
async function renderHistory() {
  try {
    const rooms = await api('rooms');
    $('#history').innerHTML = `<section class="panel"><h1>Historial de salas</h1>
      <label>Buscar sala<input type="search" data-filter-list="room-results" placeholder="Nombre o código"></label>
      <div id="room-results" class="question-list">${rooms.map(r => `<div class="question-item"><div><strong>${e(r.names.join(' · '))}</strong><small>${e(r.code)} · ${phases[r.phase]} · ${new Date(r.created).toLocaleString('es-CR')}</small></div><button class="secondary" data-room="${e(r.code)}">Abrir</button></div>`).join('') || '<p>No hay partidas guardadas.</p>'}
      <p data-no-match hidden>No se encontraron salas.</p></div></section>`;
  } catch (error) { message(error.message, true); }
}
async function save(data) {
  workspace = await api('workspace', { data: { version: workspace.version, data } });
  renderSettings();
  renderBank();
  if (!room) renderControl();
  message('Cambios guardados.');
}
function csvParse(source) {
  const records = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && !field) quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      records.push([...row, field]); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('Hay una celda CSV con comillas sin cerrar.');
  if (field || row.length) records.push([...row, field]);
  return records.filter(record => record.some(Boolean));
}
const csvColumns = ['id', 'text', 'A', 'B', 'C', 'D', 'correct', 'category', 'difficulty', 'explanation', 'seconds', 'photoUrl', 'photoCredit'];
const undoCsvEscape = v => /^'[\s]*[=+@'-]/.test(v) ? v.slice(1) : v;
function csvQuestions(source) {
  const [header, ...rows] = csvParse(source);
  if (!header || !csvColumns.slice(1, 11).every(column => header.includes(column))) throw new Error('Usá los encabezados del CSV exportado.');
  return rows.map(row => {
    const value = Object.fromEntries(header.map((key, i) => [key, undoCsvEscape(row[i] ?? '')]));
    return { id: value.id, text: value.text, choices: letters.map(l => value[l]), correct: letters.indexOf(value.correct.trim().toUpperCase()), category: value.category, difficulty: value.difficulty, explanation: value.explanation, seconds: Number(value.seconds), ...(value.photoUrl ? { photo: { url: value.photoUrl, credit: value.photoCredit } } : {}) };
  });
}
function exportBank(format) {
  const records = workspace.data.questions;
  const quote = v => `"${String(v).replace(/^([\s]*[=+@'-])/, "'$1").replaceAll('"', '""')}"`;
  const csv = () => [csvColumns.join(','), ...records.map(q => [q.id, q.text, ...q.choices, letters[q.correct], q.category, q.difficulty, q.explanation, q.seconds, q.photo?.url ?? '', q.photo?.credit ?? ''].map(quote).join(','))].join('\r\n');
  const blob = new Blob([format === 'json' ? JSON.stringify(records, null, 2) : '\uFEFF' + csv()], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `preguntas.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function id() { return globalThis.crypto.randomUUID?.() ?? [...globalThis.crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join(''); }
document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  task(async () => {
    if (form.id === 'live-bank-form') await dialogTask('live-question-status', () => liveQuestionSearch());
    if (form.id === 'live-question-form') await dialogTask('live-question-status', async () => {
      await commandRoom('editQuestion', {
        text: values.get('text'), choices: letters.map((_, i) => values.get(`choice${i}`)),
        correct: letters.indexOf(values.get('correct')), category: values.get('category'),
        difficulty: values.get('difficulty'), explanation: values.get('explanation')
      }, true);
      message('Pregunta actualizada en pantalla.');
    });
    if (form.id === 'prizes-form') await dialogTask('prizes-status', async () => {
      await commandRoom('prizes', [...values.values()].map(Number), true);
      message('Escalera actualizada en pantalla.');
    });
    if (form.id === 'login') { await api('login', { data: { password: values.get('password') } }); form.reset(); await enter(); }
    if (form.id === 'setup-form') {
      const lines = (name) => values.get(name).split('\n').map(v => v.trim()).filter(Boolean);
      await save({ ...workspace.data, players: [values.get('player0'), values.get('player1')].map(v => v.trim()).filter(Boolean), categories: lines('categories'), difficulties: lines('difficulties'), prizes: values.get('prizes').split(',').map(Number), googleEngine: values.get('googleEngine') });
    }
    if (form.id === 'question-form') {
      const questions = [...workspace.data.questions];
      const index = questions.findIndex(q => q.id === editId);
      const photo = { url: values.get('photoUrl'), credit: values.get('photoCredit') };
      const question = { id: editId ?? id(), text: values.get('text'), choices: letters.map((_, i) => values.get(`choice${i}`)), correct: letters.indexOf(values.get('correct')), category: values.get('category'), difficulty: values.get('difficulty'), seconds: questions[index]?.seconds ?? 0, explanation: values.get('explanation'), ...(photo.url ? { photo } : {}) };
      if (index < 0) questions.push(question);
      else questions[index] = question;
      await save({ ...workspace.data, questions });
    }
    if (form.id === 'live-photo-form') {
      await saveRoomPhoto({ mode: 'custom', url: values.get('photoUrl'), credit: values.get('photoCredit') });
    }
    if (form.id === 'room-form') {
      const { mode, different, banks } = chosenBanks(values);
      const source = values.get('source');
      if (source === 'manual' && different && banks[0] === banks[1]) throw new Error('Elegí categorías distintas para los dos bancos.');
      const created = await api('rooms', { data: { source, mode, first: Number(values.get('first')), banks, length: Number(values.get('length')), category: values.get('category') ?? '' } });
      await openRoom(created.data.code);
    }
  });
});
document.addEventListener('input', event => {
  if (event.target.id === 'music-volume') $('#volume-label').textContent = `${event.target.value}%`;
  const list = document.getElementById(event.target.dataset.filterList);
  if (!list) return;
  const simplify = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
  const query = simplify(event.target.value);
  const items = [...list.querySelectorAll('.question-item')];
  for (const item of items) item.hidden = !simplify(item.firstElementChild.textContent).includes(query);
  list.querySelector('[data-no-match]').hidden = !query || items.some(item => !item.hidden);
});
document.addEventListener('toggle', event => {
  if (event.target.id === 'google-photo-panel') {
    googleOpen = event.target.open;
    const frame = $('#google-photo-frame');
    if (frame && googleOpen && !frame.hasAttribute('src')) {
      const query = new URLSearchParams({ cx: workspace.data.googleEngine, q: frame.dataset.query });
      frame.src = `/google-picker.html#${query}`;
    }
  }
}, true);
window.addEventListener('message', event => {
  const frame = $('#google-photo-frame');
  if (!frame || event.source !== frame.contentWindow || event.origin !== 'null' || event.data?.type !== 'concursillo-google-image') return;
  if (typeof event.data.url !== 'string') return;
  if (!event.data.url.startsWith('https://')) return;
  photoState.preview = { url: event.data.url, credit: event.data.credit };
  renderPhotoPreview();
});
document.addEventListener('keydown', event => {
  if (tab !== 'control' || liveTab !== 'play' || $('dialog[open]') || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, select, [contenteditable], button')) return;
  const index = letters.indexOf(event.key.toUpperCase());
  if (index < 0) return;
  const choice = document.querySelector(`[data-action="select"][data-value="${index}"]:enabled`);
  if (!choice) return;
  event.preventDefault();
  choice.click();
});
document.addEventListener('change', event => {
  if (event.target.form?.id === 'audio-form') saveAudio(event.target.form);
  if (event.target.form?.id === 'room-form' && ['format', 'mode', 'shared', 'bank0', 'bank1', 'source'].includes(event.target.name)) updateRoomForm();
  if (['catalog-category', 'catalog-difficulty'].includes(event.target.id)) {
    catalogPage().catch(error => message(error.message, true));
  }
  if (event.target.id === 'import' && event.target.files[0]) task(async () => {
    const file = event.target.files[0];
    if (file.size > 1024 * 1024) throw new Error('El archivo supera 1 MB.');
    const source = (await file.text()).replace(/^\uFEFF/, '');
    const imported = file.name.toLowerCase().endsWith('.csv') ? csvQuestions(source) : JSON.parse(source);
    if (!Array.isArray(imported)) throw new Error('El archivo debe contener una lista de preguntas.');
    const data = structuredClone(workspace.data);
    const existing = new Set(data.questions.map(q => q.id));
    for (const item of imported) {
      if (!item || typeof item !== 'object') throw new Error('Hay una pregunta inválida en el archivo.');
      if (typeof item.category === 'string' && !data.categories.includes(item.category)) data.categories.push(item.category);
      if (typeof item.difficulty === 'string' && !data.difficulties.includes(item.difficulty)) data.difficulties.push(item.difficulty);
      if (!item.id || existing.has(item.id)) item.id = id();
      existing.add(item.id);
      data.questions.push(item);
    }
    await save(data);
    message(`Se importaron ${imported.length} preguntas.`);
  });
});
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action: key, value, edit, tab: id, room: code, export: format } = button.dataset;
  if (id || button.dataset.liveTab) {
    if (button.dataset.liveTab) liveTab = button.dataset.liveTab;
    showTab(id ?? 'control');
    window.scrollTo(0, 0);
  }
  if (button.dataset.volume !== undefined && !busy) {
    $('#music-volume').value = button.dataset.volume;
    $('#volume-label').textContent = `${button.dataset.volume}%`;
    saveAudio($('#audio-form'));
  }
  if (edit) { editId = edit; renderBank(); $('#question-editor').scrollIntoView({ behavior: 'smooth' }); }
  if (format) exportBank(format);
  if (button.id === 'show-catalog') {
    const browser = $('#catalog-browser');
    browser.hidden = !browser.hidden;
    button.setAttribute('aria-expanded', String(!browser.hidden));
    if (!browser.hidden) catalogPage().catch(error => message(error.message, true));
  }
  if (button.dataset.catalogPage) catalogPage(Number(button.dataset.catalogPage)).catch(error => message(error.message, true));
  if (code) task(async () => { await openRoom(code); showTab('control'); });
  if (button.id === 'logout') task(async () => { await api('logout', { data: {} }); showLogin(); });
  if (button.id === 'open-photo-panel') $('#photo-panel').showModal();
  if (button.id === 'open-prizes-panel') $('#prizes-panel').showModal();
  if (button.dataset.closeDialog) document.getElementById(button.dataset.closeDialog).close();
  if (button.dataset.livePage) task(() => dialogTask('live-question-status', () => liveQuestionSearch(Number(button.dataset.livePage))));
  if (button.id === 'draw-live-question' || button.dataset.replaceQuestion) task(() => dialogTask('live-question-status', async () => {
    const filters = new FormData($('#live-bank-form'));
    const value = button.dataset.replaceQuestion ? { id: button.dataset.replaceQuestion } : { category: filters.get('category'), difficulty: filters.get('difficulty') };
    await commandRoom('pickQuestion', value, true);
    message('Pregunta reemplazada en pantalla.');
  }));
  if (button.id === 'close-photo-panel') $('#photo-panel').close();
  if (button.id === 'apply-preview-photo') {
    const photo = photoState.preview ?? photoState.photos?.[0];
    if (photo) task(() => saveRoomPhoto({ ...photo, mode: 'custom' }));
  }
  if (['hide-question-photo', 'quick-hide-photo'].includes(button.id)) task(() => saveRoomPhoto({ mode: 'hidden' }));
  if (button.dataset.photoIndex !== undefined) {
    photoState.preview = photoState.photos[Number(button.dataset.photoIndex)];
    renderPhotoPreview();
  }
  if (button.id === 'new-question') { editId = null; renderBank(); }
  if (button.id === 'delete-question' && confirm('¿Eliminar esta pregunta del banco?')) task(async () => {
    const question = editId;
    editId = null;
    await save({ ...workspace.data, questions: workspace.data.questions.filter(q => q.id !== question) });
  });
  if (button.id === 'admin-sound') {
    toggleAdminSound().catch(() => message('Este navegador no pudo activar el audio.', true));
    return;
  }
  if (button.dataset.testSfx) {
    const kind = button.dataset.testSfx;
    toggleAdminSound(true).then(() => {
      if (kind === 'suspense') {
        if (manualSuspense) {
          manualSuspense = false;
          sfx.stopSuspense();
        } else {
          manualSuspense = true;
          sfx.startSuspense({ sting: true });
        }
        button.setAttribute('aria-pressed', String(manualSuspense));
      } else {
        manualSuspense = false;
        const suspenseBtn = $('[data-test-sfx="suspense"]');
        if (suspenseBtn) suspenseBtn.setAttribute('aria-pressed', 'false');
        sfx.stopSuspense();
        sfx.play(kind);
      }
    }).catch(() => message('Este navegador no pudo activar el audio.', true));
    return;
  }
  if (button.id === 'new-room') { stopWatching?.(); localStorage.removeItem('concursillo.admin.room'); room = null; renderControl(); }
  if (button.id === 'share') task(async () => {
    const url = new URL(`/pantalla?code=${room.data.code}`, location.origin).href;
    try { await navigator.clipboard.writeText(url); message('Enlace para OBS copiado.'); }
    catch { message(url); }
  });
  if (button.id === 'obs-tutorial-start' || button.id === 'obs-tutorial-stop') task(async () => {
    const starting = button.id === 'obs-tutorial-start';
    await api('obs-tutorial', { data: { action: starting ? 'start' : 'stop' } });
    message(starting ? 'Tutorial enviado al enlace fijo de OBS.' : 'Tutorial detenido en OBS.');
  });
  if (button.id === 'obs-link' || button.id === 'obs-send') task(async () => {
    const sending = button.id === 'obs-send';
    const output = await api('obs', sending ? { code: room.data.code, data: {} } : {});
    const status = $('#obs-status');
    if (sending) {
      status.textContent = `Sala ${output.code} enviada a OBS.`;
      return;
    }
    const url = new URL('/pantalla', location.origin);
    url.searchParams.set('obs', output.channel);
    $('#obs-url').value = url.href;
    $('#obs-link-field').hidden = false;
    try {
      await navigator.clipboard.writeText(url.href);
      status.textContent = 'Enlace fijo copiado.';
    } catch {
      $('#obs-url').select();
      status.textContent = 'Copiá el enlace del campo de arriba.';
    }
  });
  if (key) {
    if (key === 'restart' && !confirm('¿Reiniciar el turno seleccionado? Se borrará únicamente su resultado.')) return;
    if (key === 'finish' && !confirm('¿Terminar este turno ahora?')) return;
    task(async () => {
      const panel = $('#control');
      const feedback = $('#action-feedback');
      const hadFocus = button.matches(':focus-visible');
      panel.setAttribute('aria-busy', 'true');
      if (feedback) feedback.textContent = 'Enviando a la pantalla…';
      const parsed = ['curtain', 'showPrizes'].includes(key) ? value === 'on' : value && /^\d+$/.test(value) ? Number(value) : value;
      try {
        await commandRoom(key, parsed);
      } finally {
        panel.removeAttribute('aria-busy');
        if (hadFocus) {
          const next = [...panel.querySelectorAll('[data-action]:enabled')].find(item => item.dataset.action === key && item.dataset.value === value);
          (next ?? panel.querySelector('[data-action="next"], [data-action="start"]'))?.focus({ preventScroll: true });
        }
      }
    });
  }
});
enter().catch(error => { showLogin(); if (error.status !== 401) message(error.message, true); });
