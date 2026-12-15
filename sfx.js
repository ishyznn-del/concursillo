export function createSfx() {
  let ctx = null;
  let enabled = false;
  let suspenseTimer = 0;
  let suspenseActive = false;

  function ensureContext() {
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    return ctx;
  }

  async function unlock() {
    const audio = ensureContext();
    enabled = true;
    if (audio && audio.state === 'suspended') {
      await audio.resume();
    }
    return Boolean(audio && audio.state === 'running');
  }

  function mute() {
    enabled = false;
    stopSuspense();
  }

  function isReady() {
    return enabled && Boolean(ctx) && ctx.state === 'running';
  }

  function tone({ freq, endFreq, type = 'sine', start = 0, duration = 0.25, gain = 0.16, filterFreq }) {
    if (!isReady()) return;
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.02, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    if (filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, t0);
      osc.connect(filter).connect(env).connect(ctx.destination);
    } else {
      osc.connect(env).connect(ctx.destination);
    }
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function noiseClick({ start = 0, duration = 0.03, freq = 1800, q = 3, gain = 0.14 }) {
    if (!isReady()) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / sampleCount) * 6);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = ctx.createGain();
    const t0 = ctx.currentTime + start;
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    source.connect(filter).connect(env).connect(ctx.destination);
    source.start(t0);
  }

  function playCorrect() {
    if (!isReady()) return;
    [392.0, 493.88, 587.33, 783.99].forEach((freq, i, arr) => {
      const start = i * 0.095;
      const dur = i === arr.length - 1 ? 0.58 : 0.26;
      tone({ freq, type: 'triangle', start, duration: dur, gain: 0.16, filterFreq: 3400 });
      tone({ freq: freq * 2, type: 'sine', start, duration: dur * 0.85, gain: 0.05 });
    });
  }

  function playIncorrect() {
    if (!isReady()) return;
    tone({ freq: 207.65, endFreq: 185.0, type: 'sawtooth', start: 0, duration: 0.24, gain: 0.14, filterFreq: 850 });
    tone({ freq: 155.56, endFreq: 116.54, type: 'sawtooth', start: 0.2, duration: 0.45, gain: 0.16, filterFreq: 720 });
    tone({ freq: 146.83, endFreq: 110.0, type: 'triangle', start: 0.2, duration: 0.45, gain: 0.11 });
  }

  function playTimeout() {
    if (!isReady()) return;
    tone({ freq: 523.25, type: 'square', start: 0, duration: 0.11, gain: 0.08, filterFreq: 1400 });
    tone({ freq: 392.0, type: 'square', start: 0.14, duration: 0.11, gain: 0.08, filterFreq: 1200 });
    tone({ freq: 164.81, endFreq: 110.0, type: 'sawtooth', start: 0.28, duration: 0.44, gain: 0.15, filterFreq: 750 });
  }

  function playShielded() {
    if (!isReady()) return;
    [329.63, 440.0, 554.37, 659.25].forEach((freq, i) => {
      tone({ freq, type: 'sine', start: i * 0.09, duration: 0.36, gain: 0.14 });
    });
  }

  function playStart() {
    if (!isReady()) return;
    [220.0, 277.18, 329.63, 440.0].forEach((freq, i) => {
      tone({ freq, type: 'sine', start: i * 0.075, duration: 0.28, gain: 0.11 });
    });
  }

  function playRetry() {
    if (!isReady()) return;
    tone({ freq: 349.23, type: 'triangle', start: 0, duration: 0.14, gain: 0.13, filterFreq: 2000 });
    tone({ freq: 440.0, type: 'triangle', start: 0.15, duration: 0.22, gain: 0.14, filterFreq: 2200 });
  }

  function playClockTick(remainingSeconds) {
    if (!isReady()) return;
    const urgent = remainingSeconds <= 5;
    const odd = remainingSeconds % 2 === 1;
    noiseClick({ start: 0, duration: 0.032, freq: urgent ? 2600 : odd ? 2100 : 1600, q: 4.5, gain: urgent ? 0.2 : 0.14 });
    tone({ freq: urgent ? (odd ? 1046.5 : 880) : (odd ? 784 : 659.25), type: 'sine', start: 0, duration: 0.045, gain: urgent ? 0.09 : 0.05 });
    if (urgent) noiseClick({ start: 0.45, duration: 0.025, freq: 2200, q: 5, gain: 0.11 });
  }

  function playClockEnd() {
    if (!isReady()) return;
    tone({ freq: 587.33, type: 'triangle', start: 0, duration: 0.22, gain: 0.14, filterFreq: 2200 });
    tone({ freq: 440.0, type: 'triangle', start: 0.18, duration: 0.42, gain: 0.15, filterFreq: 1800 });
  }

  function pulseSuspense() {
    if (!isReady()) {
      stopSuspense();
      return;
    }
    tone({ freq: 82.41, endFreq: 65.41, type: 'sine', start: 0, duration: 0.24, gain: 0.14 });
    tone({ freq: 110.0, type: 'triangle', start: 0.02, duration: 0.18, gain: 0.06, filterFreq: 380 });
    noiseClick({ start: 0.38, duration: 0.024, freq: 1500, q: 5, gain: 0.05 });
  }

  function startSuspense({ sting = false } = {}) {
    if (!isReady()) return;
    if (sting) {
      tone({ freq: 146.83, type: 'triangle', start: 0, duration: 0.48, gain: 0.1, filterFreq: 650 });
      tone({ freq: 220.0, type: 'sine', start: 0.05, duration: 0.45, gain: 0.07 });
    }
    if (suspenseActive) return;
    suspenseActive = true;
    pulseSuspense();
    suspenseTimer = setInterval(pulseSuspense, 850);
  }

  function stopSuspense() {
    suspenseActive = false;
    if (suspenseTimer) {
      clearInterval(suspenseTimer);
      suspenseTimer = 0;
    }
  }

  function isSuspenseActive() {
    return suspenseActive;
  }

  function play(kind) {
    if (kind === 'correct') playCorrect();
    else if (kind === 'incorrect') playIncorrect();
    else if (kind === 'timeout') playTimeout();
    else if (kind === 'shielded') playShielded();
    else if (kind === 'start') playStart();
    else if (kind === 'retry') playRetry();
    else if (kind === 'clockTick') playClockTick(10);
    else if (kind === 'clockEnd') playClockEnd();
    else if (kind === 'suspense') startSuspense({ sting: true });
  }

  function stopAll() {
    stopSuspense();
  }

  return {
    unlock,
    mute,
    isReady,
    play,
    playClockTick,
    playClockEnd,
    startSuspense,
    stopSuspense,
    isSuspenseActive,
    stopAll
  };
}

export function createCueSync(sfx) {
  let prev = null;
  let latest = null;
  let clockTimer = 0;
  let lastClockSec = null;
  let lastClockUntil = null;

  function stopClock() {
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = 0;
    }
    lastClockSec = null;
    lastClockUntil = null;
  }

  function update(next, { canPlay = false, clockOffset = 0, allowOneShot = true } = {}) {
    latest = next;
    if (!next) {
      prev = null;
      stopClock();
      sfx.stopAll();
      return;
    }

    if (allowOneShot && canPlay && prev) {
      const changedQuestion = prev.turn !== next.turn || prev.pos !== next.pos || prev.questionText !== next.questionText;
      if (next.phase === 'final' && prev.phase !== 'final') {
        sfx.play('correct');
      } else if (next.outcome && next.outcome !== prev.outcome) {
        if (['correct', 'incorrect', 'timeout', 'shielded'].includes(next.outcome)) {
          sfx.play(next.outcome);
        }
      } else if (next.phase === 'live' && !next.curtain) {
        if (changedQuestion || prev.phase === 'lobby' || prev.phase === 'transition') {
          sfx.play('start');
        } else if (
          (next.effect === 'retry' && (prev.effect !== 'retry' || next.hiddenCount > prev.hiddenCount)) ||
          (next.retryTriggered && next.hiddenCount > prev.hiddenCount)
        ) {
          sfx.play('retry');
        }
      }
    }

    const liveVisible = next.phase === 'live' && !next.curtain;
    const hasClock = liveVisible && typeof next.searchUntil === 'number';
    const remaining = hasClock
      ? Math.min(25, Math.max(0, Math.ceil((next.searchUntil - Date.now() - clockOffset) / 1000)))
      : 0;
    const clockActive = hasClock && remaining > 0;

    if (!canPlay || !liveVisible) {
      stopClock();
      sfx.stopSuspense();
    } else if (clockActive) {
      sfx.stopSuspense();
      if (lastClockUntil !== next.searchUntil || !clockTimer) {
        stopClock();
        lastClockUntil = next.searchUntil;
        lastClockSec = remaining;
        sfx.playClockTick(remaining);
        clockTimer = setInterval(() => {
          const sec = Math.min(25, Math.max(0, Math.ceil((next.searchUntil - Date.now() - clockOffset) / 1000)));
          if (sec !== lastClockSec) {
            lastClockSec = sec;
            if (sec > 0) {
              sfx.playClockTick(sec);
            } else {
              sfx.playClockEnd();
              stopClock();
              if (latest?.selected !== null && latest?.selected !== undefined) {
                sfx.startSuspense({ sting: true });
              }
            }
          }
        }, 150);
      }
    } else {
      stopClock();
      const hasSelection = next.selected !== null && next.selected !== undefined;
      if (hasSelection) {
        const newlySelected = prev ? (prev.selected !== next.selected || prev.phase !== 'live') : false;
        sfx.startSuspense({ sting: newlySelected });
      } else {
        sfx.stopSuspense();
      }
    }

    prev = next;
  }

  function reset() {
    prev = null;
    latest = null;
    stopClock();
    sfx.stopAll();
  }

  return { update, reset };
}
