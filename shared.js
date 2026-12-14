export const $ = (selector) => document.querySelector(selector);
export const letters = ['A', 'B', 'C', 'D'];
export const aids = { half: '50/50', shield: 'Escudo', browser: 'Busca en el navegador', retry: 'Segunda oportunidad' };
export const phases = { lobby: 'Sala preparada', live: 'En juego', paused: 'Pausa', revealed: 'Pregunta resuelta', transition: 'Cambio de turno', final: 'Finalizado' };
export const outcomes = { correct: 'Correcta', incorrect: 'Incorrecta', shielded: 'Escudo aplicado · Conservás tus puntos', timeout: 'Tiempo agotado', skip: 'Pregunta saltada' };
export const money = (number) => new Intl.NumberFormat('es-CR', { maximumFractionDigits: 0 }).format(number);
export const e = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(endpoint, { code, params, data, method = data === undefined ? 'GET' : 'POST' } = {}) {
  const query = new URLSearchParams({ ...params, endpoint });
  if (code) query.set('code', code);
  const response = await fetch(`/api/gateway?${query}`, {
    method, cache: 'no-store', signal: AbortSignal.timeout(12000),
    ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  });
  const body = await response.json().catch(() => ({ error: 'Servicio temporalmente inaccesible.' }));
  if (!response.ok) throw Object.assign(new Error(body.error), { status: response.status });
  return body;
}

export function watchRoom(code, refresh) {
  let socket, events, heartbeat, reconnect;
  let stopped = false;
  let online = false;
  let retry = 1000;
  let nextCheck = 0;
  const poll = setInterval(() => {
    const now = Date.now();
    if (now < nextCheck) return;
    nextCheck = now + (online ? 30000 : 3000);
    refresh();
  }, 1000);
  const onFocus = () => refresh();
  window.addEventListener('focus', onFocus);
  api('config').then(config => {
    if (stopped) return;
    if (config.sse) {
      events = new EventSource(`/events?code=${code}`);
      events.onmessage = () => { online = true; refresh(); };
      events.onerror = () => { online = false; nextCheck = 0; };
    } else if (config.realtimeUrl && config.realtimeKey) {
      const endpoint = new URL('/realtime/v1/websocket', config.realtimeUrl);
      endpoint.protocol = 'wss:';
      endpoint.search = new URLSearchParams({ apikey: config.realtimeKey, vsn: '1.0.0' });
      const topic = `realtime:room:${code}`;
      function connect() {
        if (stopped) return;
        socket = new WebSocket(endpoint);
        let ref = 0;
        const send = (topic, event, payload) => socket.send(JSON.stringify({ topic, event, payload, ref: String(++ref) }));
        socket.onopen = () => {
          send(topic, 'phx_join', { config: { broadcast: { self: false, ack: false }, presence: { enabled: false }, private: false } });
          heartbeat = setInterval(() => send('phoenix', 'heartbeat', {}), 25000);
        };
        socket.onmessage = ({ data }) => {
          const received = JSON.parse(data);
          if (received.topic !== topic) return;
          if (received.event === 'phx_reply' && received.ref === '1' && received.payload.status === 'ok') {
            online = true;
            retry = 1000;
            refresh();
          }
          if (received.event === 'broadcast' && received.payload.event === 'refresh') refresh();
          if (['phx_error', 'phx_close'].includes(received.event)) socket.close();
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          clearInterval(heartbeat);
          online = false;
          nextCheck = 0;
          if (!stopped) reconnect = setTimeout(connect, retry = Math.min(retry * 2, 30000));
        };
      }
      connect();
    }
  }).catch(() => {});
  return () => {
    stopped = true;
    clearInterval(poll);
    clearInterval(heartbeat);
    clearTimeout(reconnect);
    socket?.close();
    events?.close();
    window.removeEventListener('focus', onFocus);
  };
}
