import { $, aids, api, e, letters, money, outcomes, watchRoom } from './shared.js';
import { displayPhoto, questionPhotos } from './photos.js';
import { installLesson } from './tutorial-pantalla.js?v=obs-lesson-1';
import { createCueSync, createSfx } from './sfx.js';

let code = '', state, version = 0, stopWatching, sound = false, localMute = false;
let generation = 0;
let lessonActive = false;
let searchClock = 0, clockOffset = 0;
const channel = new URLSearchParams(location.search).get('obs');
const projection = $('#projection');
const music = $('#music');
const sfx = createSfx();
const cueSync = createCueSync(sfx);
music.volume = .36;
function canPlayEffects() {
  return sound && !lessonActive && state?.audio?.effects !== false;
}
function stageSnapshot(room) {
  if (!room) return null;
  return {
    curtain: Boolean(room.curtain),
    phase: room.phase,
    turn: room.turn,
    pos: room.pos,
    questionText: room.question?.text,
    selected: room.selected ?? null,
    outcome: room.outcome ?? null,
    effect: room.effect ?? '',
    hiddenCount: room.hidden?.length ?? 0,
    searchUntil: room.searchUntil
  };
}
function syncAudio() {
  const settings = state?.audio;
  music.volume = (settings?.volume ?? 36) / 100;
  if (lessonActive || !state || localMute || settings?.music === false) music.pause();
  else if (music.paused) music.play().catch(() => {});
  cueSync.update(stageSnapshot(state), { canPlay: canPlayEffects(), clockOffset, allowOneShot: false });
}
function connection(text) { $('#connection').hidden = !text; $('#connection').textContent = text; }
function showSearchClock(until) {
  const timer = $('#search-clock');
  if (!timer) return;
  const count = timer.querySelector('strong');
  const status = timer.querySelector('span');
  const tick = () => {
    const seconds = Math.min(25, Math.max(0, Math.ceil((until - Date.now() - clockOffset) / 1000)));
    count.textContent = `00:${String(seconds).padStart(2, '0')}`;
    if (seconds === 0) {
      status.textContent = 'Terminó el tiempo de búsqueda';
      timer.dataset.expired = 'true';
      clearInterval(searchClock);
    }
    return seconds;
  };
  if (tick() > 0) searchClock = setInterval(tick, 150);
}
async function showPhoto(question) {
  const frame = $('#question-photo');
  if (!frame) return;
  const photos = question.photo ? [question.photo] : (await questionPhotos(question)).slice(0, 4);
  if (!frame.isConnected || !photos.length) return;
  const image = frame.querySelector('img');
  image.addEventListener('load', () => {
    if (!frame.isConnected) return;
    frame.hidden = false;
    frame.parentElement.classList.add('with-photo');
  }, { once: true });
  const credit = frame.querySelector('figcaption');
  function tryPhoto(index) {
    const result = photos[index];
    if (!frame.isConnected || !result) return;
    if (result.source) {
      const link = document.createElement('a');
      link.href = result.source;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = result.credit;
      credit.replaceChildren(link);
    } else credit.textContent = result.credit;
    credit.hidden = !result.credit;
    image.onerror = () => tryPhoto(index + 1);
    image.src = displayPhoto(result.url);
  }
  tryPhoto(0);
}
function render(room, replay, lesson = false) {
  clearInterval(searchClock);
  if (room.curtain) {
    projection.innerHTML = '<section class="center-stage lobby-scene fade"><span class="emblem large" aria-hidden="true">?</span><h1>En espera</h1><p>El concurso continúa en breve</p></section>';
    return;
  }
  if (room.phase === 'lobby' || room.phase === 'transition') {
    const title = room.phase === 'lobby' ? 'Todo listo' : room.turns === 1 ? 'Nuevo intento' : `Turno ${room.turn}`;
    projection.innerHTML = `<section class="center-stage lobby-scene fade"><span class="emblem large" aria-hidden="true">?</span><h1>${title}</h1><p>Esperando al anfitrión</p></section>`;
    return;
  }
  if (room.phase === 'final') {
    const solo = room.results.length === 1;
    const title = solo ? 'Resultado final' : room.winner ? `Gana el turno ${room.winner}` : 'Empate';
    projection.innerHTML = `<section class="center-stage final-stage fade"><h1>${title}</h1>
      <div class="result-grid ${solo ? 'solo' : ''}">${room.results.map(r => `<article class="result ${r.turn === room.winner ? 'winner' : ''}">${solo ? '' : `<h2>Turno ${r.turn}</h2>`}<strong>${money(r.points)}</strong><p>puntos · ${r.correct} ${r.correct === 1 ? 'acierto' : 'aciertos'}</p></article>`).join('')}</div></section>`;
    return;
  }
  const q = room.question;
  const status = room.phase === 'paused' ? 'En pausa' : outcomes[room.outcome] ?? '';
  const effectText = { half: '50/50 activado', retry: 'Segunda oportunidad' };
  projection.innerHTML = `
    <div class="game-grid ${room.showPrizes === false ? 'without-ladder' : ''} ${q.text.length > 155 ? 'long-question' : ''} ${q.choices.some(choice => choice.length > 65) ? 'long-answers' : ''}">
      <section class="game-main">
        <div class="question-meta"><p class="question-number">Pregunta <strong>${String(room.pos + 1).padStart(2, '0')}</strong> / ${room.prizes.length}</p>
          <div class="topic-line"><span>${e(q.category)}</span><span class="difficulty-tag" data-tier="${e(q.difficulty)}">${e(q.difficulty)}</span>${room.shield ? '<span class="shield-status">Escudo activo</span>' : ''}${room.turns > 1 ? `<span>Turno ${room.turn}</span>` : ''}</div></div>
        <div class="stage-steps" aria-hidden="true">${room.prizes.map((_, index) => `<span data-step="${index < room.pos ? 'past' : index === room.pos ? 'active' : 'future'}"></span>`).join('')}</div>
        ${typeof room.searchUntil === 'number' ? '<div id="search-clock" class="search-clock"><span>Busca en el navegador</span><strong role="timer">00:25</strong></div>' : ''}
        <div class="question-display">
          <h2>${e(q.text)}</h2>
          ${room.photos !== false ? '<figure id="question-photo" hidden><img alt="Imagen de apoyo para la pregunta" referrerpolicy="no-referrer"><figcaption hidden></figcaption></figure>' : ''}
        </div>
        <div class="answers">${q.choices.map((choice, i) => {
          const removed = room.hidden.includes(i) && room.correct !== i;
          const style = room.correct === i ? 'right' : room.selected === i ? room.correct === undefined ? 'selected' : 'wrong' : '';
          return `<div class="answer ${removed ? 'removed' : style}"><span class="letter">${letters[i]}</span><span>${removed ? '-' : e(choice)}</span></div>`;
        }).join('')}</div>
        <div class="stage-note"><strong id="stage-status">${status || (effectText[room.effect] ?? '')}</strong><span>${e(room.explanation)}</span></div>
      </section>
      <aside class="ladder" ${room.showPrizes === false ? 'hidden' : ''}>
        <div class="ladder-title"><h2>Premios</h2><strong>${money(room.points)} puntos</strong></div>
        <ol>${room.prizes.map((p, i) => `<li class="${i === room.pos ? 'active' : p <= room.points ? 'earned' : ''}"><span>${String(i + 1).padStart(2, '0')}</span><strong>${money(p)}</strong></li>`).reverse().join('')}</ol>
        <div class="stage-aids" aria-label="Comodines">${Object.entries(aids).map(([key, value]) => {
          const icon = { half: '½', shield: '', browser: '', retry: '↻' }[key];
          const active = key === 'shield' && room.shield;
          const used = room.used.includes(key) && !active;
          return `<div class="stage-aid ${active ? 'armed' : used ? 'used' : ''}" data-aid="${key}"><i class="aid-icon" aria-hidden="true">${icon}</i><span class="aid-label">${value}</span>${used ? '<span class="stage-sr-only">Usado</span>' : ''}</div>`;
        }).join('')}</div>
      </aside>
    </div>`;
  const ladder = $('.ladder ol');
  const active = ladder.querySelector('.active');
  if (active) ladder.scrollTop += Math.max(0, active.getBoundingClientRect().bottom - ladder.getBoundingClientRect().bottom);
  if (room.photos !== false) showPhoto(q);
  if (!lesson) showSearchClock(room.searchUntil);
}
async function refresh(expected = generation) {
  const started = Date.now();
  const response = await api('view', { code });
  if (expected !== generation || response.version < version) return;
  if (Number.isFinite(response.serverTime)) clockOffset = response.serverTime - (started + Date.now()) / 2;
  if (response.version > version) {
    const next = response.room;
    const { audio: nextAudio, ...stage } = next;
    const { audio: previousAudio, ...previousStage } = state ?? {};
    state = next;
    version = response.version;
    if (!lessonActive && JSON.stringify(stage) !== JSON.stringify(previousStage)) render(state, false);
    if (JSON.stringify(nextAudio) !== JSON.stringify(previousAudio)) syncAudio();
    else cueSync.update(stageSnapshot(state), { canPlay: canPlayEffects(), clockOffset, allowOneShot: !lessonActive });
  }
  connection('');
}
async function join(value) {
  const ticket = ++generation;
  stopWatching?.();
  clearInterval(searchClock);
  cueSync.reset();
  code = value.toUpperCase();
  state = null;
  syncAudio();
  if (!lessonActive) projection.replaceChildren();
  version = 0;
  connection('Conectando…');
  try {
    await refresh(ticket);
    if (ticket !== generation) return;
    $('#join').hidden = true;
    $('#leave').hidden = Boolean(channel);
    $('#room-label').textContent = `Sala ${code}`;
    if (!channel) history.replaceState(null, '', `/pantalla?code=${code}`);
    stopWatching = watchRoom(code, () => refresh(ticket).catch(() => { if (ticket === generation) connection('Reconectando con la sala…'); }));
    return true;
  } catch (error) {
    if (ticket === generation) {
      code = '';
      connection(error.message);
    }
    return false;
  }
}
$('#join').addEventListener('submit', event => {
  event.preventDefault();
  join(new FormData(event.target).get('code').trim());
});
$('#leave').addEventListener('click', () => {
  generation++;
  stopWatching?.();
  clearInterval(searchClock);
  cueSync.reset();
  code = '';
  state = null;
  syncAudio();
  projection.replaceChildren();
  $('#join').hidden = false;
  $('#leave').hidden = true;
  $('#room-label').textContent = '';
  connection('');
  history.replaceState(null, '', '/pantalla');
});
$('#sound').addEventListener('click', async () => {
  try {
    if (!sound) {
      localMute = false;
      sound = true;
      syncAudio();
      await sfx.unlock();
      cueSync.update(stageSnapshot(state), { canPlay: canPlayEffects(), clockOffset, allowOneShot: false });
    } else {
      localMute = true;
      sound = false;
      syncAudio();
      sfx.mute();
      cueSync.update(stageSnapshot(state), { canPlay: false, clockOffset, allowOneShot: false });
    }
    $('#sound').setAttribute('aria-pressed', String(sound));
    $('#sound').textContent = sound ? 'Silenciar audio aquí' : 'Habilitar audio';
  } catch {
    sound = false;
    localMute = true;
    music.pause();
    sfx.mute();
    $('#sound').setAttribute('aria-pressed', 'false');
    $('#sound').textContent = 'Habilitar audio';
    connection('Este navegador no pudo reproducir la música.');
  }
});
$('#fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { connection('La pantalla completa no está disponible en este navegador.'); }
});
const lesson = installLesson({
  projection,
  channel,
  draw: sample => render(sample, false, true),
  start() {
    const resumeMusic = !music.paused;
    lessonActive = true;
    music.pause();
    cueSync.update(stageSnapshot(state), { canPlay: false, clockOffset, allowOneShot: false });
    projection.setAttribute('aria-live', 'off');
    return resumeMusic;
  },
  finish(resumeMusic) {
    lessonActive = false;
    projection.setAttribute('aria-live', 'polite');
    if (state) render(state, false);
    else projection.replaceChildren();
    if (resumeMusic) syncAudio();
    else cueSync.update(stageSnapshot(state), { canPlay: canPlayEffects(), clockOffset, allowOneShot: false });
  }
});

async function followOBS() {
  let foundChannel = false;
  try {
    const sentAt = performance.now();
    const output = await api('obs-view', { params: { channel } });
    foundChannel = true;
    lesson.follow(output.tutorial, output.serverTime, sentAt);
    if (output.code && output.code !== code) await join(output.code);
    else if (!output.code && !lessonActive) {
      projection.innerHTML = '<section class="center-stage lobby-scene"><h1>Listo para transmitir</h1><p>Esperando una sala desde el panel</p></section>';
      connection('');
    }
  } catch (error) {
    connection(error.message);
    if (error.status === 404) return;
  }
  setTimeout(followOBS, foundChannel ? 1400 : 6000);
}

const initial = new URLSearchParams(location.search).get('code');
if (channel !== null) {
  $('#join').hidden = true;
  if (/^[a-f0-9]{32}$/.test(channel)) followOBS();
  else connection('Enlace de OBS inválido.');
} else if (initial && /^[a-f0-9]{8}$/i.test(initial)) {
  $('#join input').value = initial;
  join(initial);
}

