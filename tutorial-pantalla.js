const times = [
  [
    0.0,
    "turnos",
    "Dos participantes juegan por turnos. Cuando termina el primero, empieza el segundo con sus propios comodines."
  ],
  [
    6.4961,
    "pregunta",
    "La pregunta aparece aquí. Arriba podés ver el número de pregunta, la categoría y la dificultad."
  ],
  [
    12.1448,
    "respuestas",
    "Abajo están las cuatro respuestas. Decile al anfitrión cuál elegís y esperá a que revele si acertaste."
  ],
  [
    18.548,
    "premios",
    "A la derecha está la escalera de premios. El escalón resaltado muestra cuántos puntos vale esta pregunta."
  ],
  [
    24.9397,
    "mitad",
    "El cincuenta y cincuenta quita dos opciones incorrectas."
  ],
  [
    28.8004,
    "escudo",
    "El escudo protege los puntos que ya ganaste si fallás en esta pregunta."
  ],
  [
    32.8932,
    "segunda",
    "Segunda oportunidad te deja volver a elegir después de un error."
  ],
  [
    36.5798,
    "navegador",
    "Con Busca en el navegador, el anfitrión arranca el reloj. Tenés veinticinco segundos para buscar."
  ],
  [
    42.2284,
    "final",
    "Al terminar los dos turnos, acá se comparan los resultados. Gana quien consiga más puntos. ¡A jugar!"
  ]
];

const prizes = [500, 1000, 1500, 2500, 3500, 4500, 5500, 7000, 8500, 10000, 11500, 13000, 14500, 16000, 17500];
const question = {
  category: 'Tiary',
  difficulty: 'Media',
  text: '¿A qué se dedica Bandit, el papá de Bluey?',
  choices: ['Es periodista', 'Es carpintero', 'Es arqueólogo', 'Es veterinario']
};

const selectors = {
  turnos: '.topic-line > span:last-child',
  pregunta: '.question-display',
  respuestas: '.answers',
  premios: '.ladder ol',
  mitad: '[data-aid="half"]',
  escudo: '[data-aid="shield"]',
  segunda: '[data-aid="retry"]',
  navegador: '[data-aid="browser"]',
  final: '.result-grid'
};

function demonstration(key) {
  return {
    phase: key === 'final' ? 'final' : 'live',
    question, prizes, pos: 8, points: 7000, turns: 2, turn: 1, photos: false,
    hidden: key === 'mitad' ? [0, 3] : key === 'segunda' ? [1] : [],
    used: key === 'mitad' ? ['half'] : key === 'segunda' ? ['retry'] : key === 'navegador' ? ['browser'] : [],
    selected: key === 'respuestas' ? 2 : undefined,
    shield: key === 'escudo',
    effect: key === 'mitad' ? 'half' : key === 'segunda' ? 'retry' : '',
    searchUntil: key === 'navegador' ? 0 : undefined,
    results: [{turn: 1, points: 7000, correct: 8}, {turn: 2, points: 8500, correct: 9}],
    winner: 2
  };
}

export function installLesson({ projection, channel, draw, start, finish }) {
  const trigger = document.querySelector('#guided-open');
  const bar = document.querySelector('#guided-lesson');
  const caption = document.querySelector('#guided-caption');
  const audio = document.querySelector('#guided-audio');
  const exit = document.querySelector('#guided-close');
  const allowAudio = document.querySelector('#guided-allow-audio');
  const remote = channel !== null;
  let active = -1;
  let resumeMusic = false;
  let commandId;
  let beginTimer;
  let endTimer;
  let remoteStart;

  if (remote) {
    trigger.hidden = true;
    exit.hidden = true;
    audio.hidden = true;
    audio.preload = 'auto';
  }

  function update() {
    if (bar.hidden) return;
    let next = 0;
    for (let i = 1; i < times.length && times[i][0] <= audio.currentTime; i++) next = i;
    const [at, key, line] = times[next];
    if (next !== active) {
      active = next;
      draw(demonstration(key));
      const item = projection.querySelector(selectors[key]);
      item?.classList.add('lesson-focus', 'lesson-arrow');
      if (key === 'navegador') projection.querySelector('#search-clock')?.classList.add('lesson-focus');
      caption.textContent = line;
      if (!remote && window.matchMedia('(max-width: 720px)').matches) {
        item?.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
    }
    if (key === 'navegador') {
      const count = projection.querySelector('#search-clock strong');
      const seconds = Math.max(0, 25 - Math.floor(audio.currentTime - at));
      if (count) count.textContent = '00:' + String(seconds).padStart(2, '0');
    }
  }

  function play() {
    if (remote && remoteStart != null) {
      audio.currentTime = Math.max(0, (performance.now() - remoteStart) / 1000);
    }
    const id = commandId;
    audio.play().then(() => { allowAudio.hidden = true; }).catch(() => {
      if (remote && !bar.hidden && id === commandId) allowAudio.hidden = false;
    });
  }

  function open(autoplay) {
    if (bar.hidden) {
      resumeMusic = start();
      active = -1;
      document.body.classList.add('lesson-active');
      bar.hidden = false;
      trigger.setAttribute('aria-pressed', 'true');
      audio.currentTime = 0;
    }
    if (autoplay) play();
    update();
  }

  function close() {
    if (bar.hidden) return;
    audio.pause();
    allowAudio.hidden = true;
    bar.hidden = true;
    document.body.classList.remove('lesson-active');
    trigger.removeAttribute('aria-pressed');
    finish(resumeMusic);
    if (!remote) trigger.focus();
  }

  function follow(command, serverTime, sentAt) {
    if (!remote || command === undefined) return;
    if (!command || !Number.isFinite(serverTime)
        || !Number.isFinite(command.startAt) || !Number.isFinite(command.endAt)) {
      commandId = undefined;
      clearTimeout(beginTimer);
      clearTimeout(endTimer);
      close();
      return;
    }
    if (commandId === command.id) return;
    clearTimeout(beginTimer);
    clearTimeout(endTimer);
    commandId = command.id;
    const midpoint = (sentAt + performance.now()) / 2;
    remoteStart = midpoint + command.startAt - serverTime;
    const stopIn = midpoint + command.endAt - serverTime - performance.now();
    if (stopIn <= 0) {
      close();
      return;
    }
    beginTimer = setTimeout(() => open(true), Math.max(0, remoteStart - performance.now()));
    endTimer = setTimeout(close, stopIn);
  }

  trigger.addEventListener('click', () => open(true));
  exit.addEventListener('click', close);
  allowAudio.addEventListener('click', play);
  audio.addEventListener('timeupdate', update);
  audio.addEventListener('seeked', update);
  if (remote) audio.addEventListener('ended', close);
  document.addEventListener('keydown', event => {
    if (!remote && !bar.hidden && event.key === 'Escape') close();
  });
  if (!remote && new URLSearchParams(location.search).get('tutorial') === '1') open(false);
  return { follow };
}
