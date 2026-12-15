import { createClient } from '@supabase/supabase-js';

// Environment variables
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY || '';
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || '';
const adminPassword = process.env.ADMIN_PASSWORD || '';
const sessionSecret = process.env.SESSION_SECRET || '';

// Initialize Supabase admin client
const supabase = (supabaseUrl && supabaseSecretKey)
  ? createClient(supabaseUrl, supabaseSecretKey, { auth: { persistSession: false } })
  : null;

// Helpers
function parseCookies(header) {
  const c = {};
  if (!header) return c;
  header.split(';').forEach(item => {
    const p = item.split('=');
    const name = p.shift().trim();
    if (name) c[name] = decodeURIComponent(p.join('=').trim());
  });
  return c;
}

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function createSessionToken() {
  const s = sessionSecret || 'default_secret';
  return `${simpleHash('session_' + s)}.${Date.now()}`;
}

function isValidSession(token) {
  if (!token) return false;
  const s = sessionSecret || 'default_secret';
  return token.startsWith(`${simpleHash('session_' + s)}.`);
}

// In-Memory store fallback
const memoryStore = {
  workspace: {
    version: 1,
    data: {
      players: ['Turno 1', 'Turno 2'],
      prizes: [1000, 2000, 3000, 5000, 10000, 20000, 40000, 80000, 150000, 300000, 500000, 1000000, 2500000, 5000000, 10000000],
      categories: ['Cultura General', 'Ciencia', 'Entretenimiento', 'Historia', 'Geografía'],
      difficulties: ['Fácil', 'Media', 'Difícil'],
      questions: [],
      googleEngine: ''
    }
  },
  rooms: {},
  obsChannel: 'concursillo_obs_main',
  obsRoomCode: null,
  obsTutorial: false
};

// Supabase DB operations
async function getDbWorkspace() {
  if (supabase) {
    try {
      const { data, error } = await supabase.from('workspace').select('*').eq('id', 1).single();
      if (!error && data?.content) return data.content;
    } catch (e) {}
  }
  return memoryStore.workspace;
}

async function saveDbWorkspace(content) {
  memoryStore.workspace = content;
  if (supabase) {
    try {
      await supabase.from('workspace').upsert({ id: 1, content, updated_at: new Date().toISOString() });
    } catch (e) {}
  }
  return content;
}

async function getDbRoom(code) {
  if (!code) return null;
  const key = code.toUpperCase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('rooms').select('*').eq('code', key).single();
      if (!error && data?.content) return data.content;
    } catch (e) {}
  }
  return memoryStore.rooms[key] || null;
}

async function saveDbRoom(roomData) {
  if (!roomData?.data?.code) return;
  const key = roomData.data.code.toUpperCase();
  memoryStore.rooms[key] = roomData;
  if (supabase) {
    try {
      await supabase.from('rooms').upsert({ code: key, content: roomData, updated_at: new Date().toISOString() });
    } catch (e) {}
  }
  return roomData;
}

async function getDbRoomsList() {
  if (supabase) {
    try {
      const { data, error } = await supabase.from('rooms').select('content').order('updated_at', { ascending: false });
      if (!error && data) return data.map(row => row.content);
    } catch (e) {}
  }
  return Object.values(memoryStore.rooms);
}

async function getDbObsState() {
  if (supabase) {
    try {
      const { data, error } = await supabase.from('obs').select('*').eq('id', 1).single();
      if (!error && data) return data;
    } catch (e) {}
  }
  return { channel: memoryStore.obsChannel, room_code: memoryStore.obsRoomCode, tutorial: memoryStore.obsTutorial };
}

async function saveDbObsState(state) {
  if (state.channel !== undefined) memoryStore.obsChannel = state.channel;
  if (state.room_code !== undefined) memoryStore.obsRoomCode = state.room_code;
  if (state.tutorial !== undefined) memoryStore.obsTutorial = state.tutorial;

  if (supabase) {
    try {
      await supabase.from('obs').upsert({
        id: 1,
        channel: memoryStore.obsChannel,
        room_code: memoryStore.obsRoomCode,
        tutorial: memoryStore.obsTutorial,
        updated_at: new Date().toISOString()
      });
    } catch (e) {}
  }
}

async function broadcastRoomUpdate(code) {
  if (supabase) {
    try {
      const channel = supabase.channel(`realtime:room:${code}`);
      await channel.send({ type: 'broadcast', event: 'refresh', payload: { code } });
    } catch (e) {}
  }
}

function defaultQuestions() {
  return [
    { id: 'q1', text: '¿Cuál es la capital de Costa Rica?', choices: ['San José', 'Alajuela', 'Cartago', 'Heredia'], correct: 0, category: 'Geografía', difficulty: 'Fácil', seconds: 0, explanation: 'San José es la capital de Costa Rica desde 1823.' },
    { id: 'q2', text: '¿Cuántos elementos tiene la tabla periódica?', choices: ['108', '118', '128', '115'], correct: 1, category: 'Ciencia', difficulty: 'Fácil', seconds: 0, explanation: 'Actualmente se reconocen 118 elementos químicos.' },
    { id: 'q3', text: '¿Quién pintó la Mona Lisa?', choices: ['Vincent van Gogh', 'Pablo Picasso', 'Leonardo da Vinci', 'Michelangelo'], correct: 2, category: 'Cultura General', difficulty: 'Fácil', seconds: 0, explanation: 'Leonardo da Vinci la pintó entre 1503 y 1519.' },
    { id: 'q4', text: '¿En qué año comenzó la Segunda Guerra Mundial?', choices: ['1914', '1939', '1945', '1929'], correct: 1, category: 'Historia', difficulty: 'Media', seconds: 0, explanation: 'Comenzó el 1 de septiembre de 1939 con la invasión a Polonia.' },
    { id: 'q5', text: '¿Cuál es el planeta más grande del sistema solar?', choices: ['Saturno', 'Júpiter', 'Neptuno', 'Tierra'], correct: 1, category: 'Ciencia', difficulty: 'Fácil', seconds: 0, explanation: 'Júpiter es el planeta de mayor tamaño.' }
  ];
}

function buildRoom(code, { source, mode, first = 0, banks = [], length = 15, category = '' }, workspace) {
  const allQuestions = (workspace.data.questions && workspace.data.questions.length > 0)
    ? workspace.data.questions
    : defaultQuestions();

  const prizes = workspace.data.prizes && workspace.data.prizes.length > 0
    ? workspace.data.prizes.slice(0, length)
    : [1000, 2000, 3000, 5000, 10000, 20000, 40000, 80000, 150000, 300000, 500000, 1000000, 2500000, 5000000, 10000000].slice(0, length);

  const players = workspace.data.players && workspace.data.players.length > 0
    ? workspace.data.players
    : ['Turno 1', 'Turno 2'];

  let roundQuestions = [];
  if (source === 'random') {
    let filtered = category ? allQuestions.filter(q => q.category === category) : [...allQuestions];
    if (filtered.length < length) filtered = [...allQuestions];
    roundQuestions = [...filtered].sort(() => Math.random() - 0.5).slice(0, length);
  } else {
    const bankFilter = banks[0] || category;
    let filtered = bankFilter ? allQuestions.filter(q => q.category === bankFilter) : [...allQuestions];
    if (filtered.length < length) filtered = [...allQuestions];
    roundQuestions = [...filtered].slice(0, length);
  }

  if (roundQuestions.length === 0) {
    roundQuestions = defaultQuestions().slice(0, length);
  }

  const rounds = [
    {
      name: players[first] || `Turno ${first + 1}`,
      pos: 0,
      points: 0,
      prizes: prizes.length > 0 ? prizes : [1000, 2000, 3000, 5000, 10000],
      questions: roundQuestions,
      used: [],
      done: false,
      history: []
    }
  ];

  if (mode === 'duo' && players.length > 1) {
    const secondIndex = first === 0 ? 1 : 0;
    let secondQuestions = [];
    if (source === 'random') {
      const usedIds = new Set(roundQuestions.map(q => q.id));
      let available = allQuestions.filter(q => !usedIds.has(q.id));
      if (category) available = available.filter(q => q.category === category);
      if (available.length < length) available = allQuestions.filter(q => !usedIds.has(q.id));
      if (available.length < length) available = [...allQuestions];
      secondQuestions = [...available].sort(() => Math.random() - 0.5).slice(0, length);
    } else {
      const bankFilter = banks[1] || category;
      let filtered = bankFilter ? allQuestions.filter(q => q.category === bankFilter) : [...allQuestions];
      if (filtered.length < length) filtered = [...allQuestions];
      secondQuestions = [...filtered].slice(0, length);
    }
    rounds.push({
      name: players[secondIndex] || `Turno ${secondIndex + 1}`,
      pos: 0,
      points: 0,
      prizes: prizes.length > 0 ? prizes : [1000, 2000, 3000, 5000, 10000],
      questions: secondQuestions,
      used: [],
      done: false,
      history: []
    });
  }

  return {
    version: 1,
    data: {
      code,
      created: new Date().toISOString(),
      names: rounds.map(r => r.name),
      phase: 'lobby',
      current: 0,
      selected: null,
      outcome: null,
      shield: false,
      hidden: [],
      searchUntil: null,
      curtain: false,
      showPrizes: true,
      photoVisible: false,
      audio: { music: true, volume: 36, effects: true },
      rounds
    }
  };
}

function formatStageView(roomData) {
  const d = roomData.data;
  const round = d.rounds[d.current];
  const q = round.questions[round.pos];

  const results = d.rounds.map((r, index) => ({
    turn: index + 1,
    name: r.name,
    points: r.points,
    correct: r.history.filter(h => h.outcome === 'correct').length
  }));

  let winner = null;
  if (d.phase === 'final' && results.length > 1) {
    if (results[0].points > results[1].points) winner = 1;
    else if (results[1].points > results[0].points) winner = 2;
  }

  const isRevealed = d.phase === 'revealed';
  const sanitizeQuestion = q ? {
    id: q.id,
    text: q.text,
    choices: q.choices,
    category: q.category,
    difficulty: q.difficulty,
    photo: d.photoVisible ? q.photo : undefined,
    ...(isRevealed ? { correct: q.correct, explanation: q.explanation } : {})
  } : null;

  return {
    version: roomData.version,
    serverTime: Date.now(),
    room: {
      code: d.code,
      phase: d.phase,
      curtain: d.curtain,
      showPrizes: d.showPrizes,
      turn: d.current + 1,
      turns: d.rounds.length,
      pos: round.pos,
      points: round.points,
      prizes: round.prizes,
      used: round.used,
      question: sanitizeQuestion,
      selected: d.selected,
      outcome: d.outcome,
      shield: d.shield,
      hidden: d.hidden,
      searchUntil: d.searchUntil,
      photos: d.photoVisible,
      audio: d.audio,
      winner,
      results
    }
  };
}
function applyRoomAction(roomObj, action, value) {
  const d = roomObj.data;
  const round = d.rounds[d.current];
  const q = round.questions[round.pos];

  switch (action) {
    case 'start':
      d.phase = 'live'; d.selected = null; d.outcome = null; d.hidden = []; d.shield = false; d.searchUntil = null; d.photoVisible = false;
      break;
    case 'pause': if (d.phase === 'live') d.phase = 'paused'; break;
    case 'resume': if (d.phase === 'paused') d.phase = 'live'; break;
    case 'select': if (['live', 'paused'].includes(d.phase)) d.selected = typeof value === 'number' ? value : null; break;
    case 'clearSelection': if (['live', 'paused'].includes(d.phase)) d.selected = null; break;
    case 'reveal':
      if (d.selected !== null) {
        d.phase = 'revealed'; d.searchUntil = null;
        if (d.selected === q.correct) {
          d.outcome = 'correct'; round.points = round.prizes[round.pos] ?? round.points;
        } else {
          if (d.shield) { d.outcome = 'shielded'; d.shield = false; }
          else d.outcome = 'incorrect';
        }
        round.history.push({ pos: round.pos, question: q.text, selected: d.selected, outcome: d.outcome, points: round.points });
      }
      break;
    case 'undoReveal':
      if (d.phase === 'revealed') { d.phase = 'live'; if (round.history.length > 0) round.history.pop(); d.outcome = null; }
      break;
    case 'next':
      if (d.phase === 'revealed') {
        const isMiss = ['incorrect', 'timeout'].includes(d.outcome);
        const isLast = round.pos + 1 >= round.questions.length;
        if (isMiss || isLast) {
          round.done = true;
          if (d.current + 1 < d.rounds.length) { d.current += 1; d.phase = 'transition'; }
          else d.phase = 'final';
        } else { round.pos += 1; d.phase = 'live'; }
        d.selected = null; d.outcome = null; d.hidden = []; d.shield = false; d.searchUntil = null; d.photoVisible = false;
      }
      break;
    case 'skip':
      if (['live', 'paused'].includes(d.phase)) {
        d.outcome = 'skip';
        round.history.push({ pos: round.pos, question: q.text, selected: null, outcome: 'skip', points: round.points });
        if (round.pos + 1 < round.questions.length) { round.pos += 1; d.phase = 'live'; }
        else {
          round.done = true;
          if (d.current + 1 < d.rounds.length) { d.current += 1; d.phase = 'transition'; }
          else d.phase = 'final';
        }
        d.selected = null; d.hidden = []; d.shield = false; d.searchUntil = null; d.photoVisible = false;
      }
      break;
    case 'aid':
      if (['live', 'paused'].includes(d.phase) && !round.used.includes(value)) {
        round.used.push(value);
        if (value === 'half') {
          const wrong = [0, 1, 2, 3].filter(i => i !== q.correct).sort(() => Math.random() - 0.5);
          d.hidden = wrong.slice(0, 2);
        } else if (value === 'shield') d.shield = true;
        else if (value === 'browser') d.searchUntil = Date.now() + 25000;
        else if (value === 'retry') d.selected = null;
      }
      break;
    case 'startSearch': d.searchUntil = Date.now() + 25000; break;
    case 'resetAids': round.used = []; d.shield = false; d.hidden = []; break;
    case 'finish':
      round.done = true;
      if (d.current + 1 < d.rounds.length) { d.current += 1; d.phase = 'transition'; }
      else d.phase = 'final';
      break;
    case 'restart':
      const targetTurn = typeof value === 'number' ? value : 0;
      if (d.rounds[targetTurn]) {
        d.current = targetTurn;
        d.rounds[targetTurn].pos = 0; d.rounds[targetTurn].points = 0;
        d.rounds[targetTurn].used = []; d.rounds[targetTurn].done = false; d.rounds[targetTurn].history = [];
        d.phase = 'lobby'; d.selected = null; d.outcome = null; d.hidden = []; d.shield = false; d.searchUntil = null; d.photoVisible = false;
      }
      break;
    case 'photo':
      if (typeof value === 'object') {
        if (value.mode === 'hidden') d.photoVisible = false;
        else { q.photo = { url: value.url, credit: value.credit }; d.photoVisible = true; }
      }
      break;
    case 'curtain': d.curtain = Boolean(value); break;
    case 'showPrizes': d.showPrizes = Boolean(value); break;
    case 'audio': if (typeof value === 'object') d.audio = { ...d.audio, ...value }; break;
    case 'editQuestion':
      if (typeof value === 'object' && value.text) {
        q.text = value.text;
        if (Array.isArray(value.choices)) q.choices = value.choices;
        if (typeof value.correct === 'number') q.correct = value.correct;
        if (value.category) q.category = value.category;
        if (value.difficulty) q.difficulty = value.difficulty;
        if (value.explanation !== undefined) q.explanation = value.explanation;
      }
      break;
    case 'pickQuestion':
      if (typeof value === 'object') {
        const replacement = defaultQuestions()[0];
        round.questions[round.pos] = { ...replacement, id: `replaced_${Date.now()}` };
      }
      break;
    case 'prizes': if (Array.isArray(value)) round.prizes = value; break;
  }
  roomObj.version += 1;
  return roomObj;
}
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const endpoint = url.searchParams.get('endpoint') || url.pathname.replace(/^\/api\//, '');
  const code = url.searchParams.get('code') || req.body?.code;
  const cookies = parseCookies(req.headers.cookie);

  try {
    if (endpoint === 'config') {
      return res.status(200).json({ sse: false, realtimeUrl: supabaseUrl, realtimeKey: supabasePublishableKey });
    }

    if (endpoint === 'login') {
      const { password } = req.body || {};
      const expected = adminPassword || 'admin';
      if (password === expected) {
        const token = createSessionToken();
        res.setHeader('Set-Cookie', `concursillo_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
        return res.status(200).json({ ok: true });
      }
      return res.status(401).json({ error: 'Contraseña incorrecta.' });
    }

    if (endpoint === 'logout') {
      res.setHeader('Set-Cookie', `concursillo_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
      return res.status(200).json({ ok: true });
    }

    if (endpoint === 'view') {
      if (!code) return res.status(400).json({ error: 'Falta el código de la sala.' });
      const roomObj = await getDbRoom(code);
      if (!roomObj) return res.status(404).json({ error: 'La sala no existe o ha expirado.' });
      return res.status(200).json(formatStageView(roomObj));
    }

    if (endpoint === 'obs-view') {
      const ch = url.searchParams.get('channel');
      const obsState = await getDbObsState();
      if (ch && ch !== obsState.channel) return res.status(404).json({ error: 'Canal de OBS no encontrado.' });
      return res.status(200).json({ channel: obsState.channel, code: obsState.room_code, tutorial: obsState.tutorial, serverTime: Date.now() });
    }

    if (endpoint === 'thumbnail') {
      const filePath = url.searchParams.get('file');
      if (filePath) return res.redirect(302, `https://commons.wikimedia.org${filePath}`);
      return res.status(400).json({ error: 'Archivo no especificado.' });
    }

    // AUTH CHECK FOR ADMIN ENDPOINTS
    const sessionCookie = cookies['concursillo_session'];
    const authHeader = req.headers.authorization;
    const isAuth = isValidSession(sessionCookie) || (authHeader && authHeader.includes(sessionSecret));
    if (!isAuth && adminPassword) {
      return res.status(401).json({ error: 'Iniciá sesión para continuar.' });
    }

    if (endpoint === 'workspace') {
      let workspace = await getDbWorkspace();
      if (req.method === 'POST' && req.body?.data) {
        const newWorkspace = { version: (workspace.version || 0) + 1, data: req.body.data.data || req.body.data };
        workspace = await saveDbWorkspace(newWorkspace);
      }
      return res.status(200).json({
        version: workspace.version, data: workspace.data, drawCategories: workspace.data.categories,
        catalog: { total: workspace.data.questions?.length || 0, categories: workspace.data.categories, difficulties: workspace.data.difficulties }
      });
    }

    if (endpoint === 'room') {
      if (!code) return res.status(400).json({ error: 'Código de sala requerido.' });
      let roomObj = await getDbRoom(code);
      if (!roomObj) return res.status(404).json({ error: 'Sala no encontrada.' });

      if (req.method === 'POST' && req.body?.action) {
        const { action, value, version: clientVersion } = req.body;
        if (typeof clientVersion === 'number' && clientVersion !== roomObj.version) {
          return res.status(409).json({ error: 'La sala fue modificada en otro dispositivo.', room: roomObj });
        }
        roomObj = applyRoomAction(roomObj, action, value);
        await saveDbRoom(roomObj);
        await broadcastRoomUpdate(code);
      }
      return res.status(200).json(roomObj);
    }

    if (endpoint === 'rooms') {
      if (req.method === 'POST') {
        const workspace = await getDbWorkspace();
        const newCode = Math.random().toString(36).substring(2, 10).toUpperCase();
        const roomObj = buildRoom(newCode, req.body || {}, workspace);
        await saveDbRoom(roomObj);
        return res.status(200).json(roomObj);
      } else {
        const roomsList = await getDbRoomsList();
        return res.status(200).json(roomsList.map(r => ({ code: r.data.code, names: r.data.names, phase: r.data.phase, created: r.data.created })));
      }
    }

    if (endpoint === 'catalog') {
      const workspace = await getDbWorkspace();
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const cat = url.searchParams.get('category');
      const diff = url.searchParams.get('difficulty');
      const page = parseInt(url.searchParams.get('page') || '1', 10);

      let filtered = workspace.data.questions || defaultQuestions();
      if (q) filtered = filtered.filter(item => item.text.toLowerCase().includes(q) || item.category.toLowerCase().includes(q));
      if (cat) filtered = filtered.filter(item => item.category === cat);
      if (diff) filtered = filtered.filter(item => item.difficulty === diff);

      const limit = 10;
      const pages = Math.max(1, Math.ceil(filtered.length / limit));
      return res.status(200).json({ questions: filtered.slice((page - 1) * limit, page * limit), page, pages, total: filtered.length });
    }

    if (endpoint === 'obs') {
      const obsState = await getDbObsState();
      if (code) { obsState.room_code = code; await saveDbObsState(obsState); }
      return res.status(200).json({ channel: obsState.channel, code: obsState.room_code });
    }

    if (endpoint === 'obs-tutorial') {
      const obsState = await getDbObsState();
      obsState.tutorial = req.body?.action === 'start';
      await saveDbObsState(obsState);
      return res.status(200).json({ ok: true, tutorial: obsState.tutorial });
    }

    return res.status(404).json({ error: `Ruta desconocida: ${endpoint}` });
  } catch (err) {
    console.error('API Error:', err);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  }
}



{"error":"Iniciá sesión para continuar."}