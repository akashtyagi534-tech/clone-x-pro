/**
 * Zero-missing-requirements Game Brain.
 * When the user asks for ANY game, these complete-playable-game requirements are injected
 * into the build prompt, including a real Web Audio sound engine (no broken MP3 links).
 */

export function isGamePrompt(prompt: string): boolean {
  return /\b(game|khel|gaming|arcade|shooter|runner|puzzle|platformer|snake|2048|flappy|chess|ludo|racing|endless|jump)\b/i.test(
    prompt || ''
  );
}

export interface GameRequirementOptions {
  gameTitle?: string;
  genre?: string;
}

export function buildGameRequirementsChecklist(options: GameRequirementOptions = {}): string[] {
  const title = options.gameTitle?.trim() || 'the game';
  return [
    `Built-in Web Audio API sound engine with a safe unlock on first tap (AudioContext.resume()) and zero external MP3 links.`,
    `Synthesized SFX: click, jump, coin/star pickup, hit, explosion, power-up, level-up, win, game-over + subtle optional looping background beat.`,
    `Persistent Mute / Unmute sound toggle in the HUD (localStorage).`,
    `Haptic / visual juice: guarded navigator.vibrate, particle bursts, floating score popups, screen shake on impact, hit flash, smooth easing.`,
    `Full game loop & states: MENU -> PLAYING -> PAUSED -> GAME_OVER / LEVEL_COMPLETE, Pause/Resume button, instant Restart with no stale timers or leaked requestAnimationFrame loops.`,
    `Mobile-first 60FPS: fixed deltaTime clamping (Math.min(0.05, dt)), responsive 100vw x 100vh with env(safe-area-inset-*) padding, touch-action: none, pointer/touch drag + keyboard fallback, no letterbox clipping, devicePixelRatio-crisp canvas.`,
    `Progression & persistence: localStorage Best Score, unlocked levels, coins, skins/upgrades, sound preference.`,
    `Achievements / badges system with toast notifications (e.g., First Win, Combo Master, High Scorer).`,
    `${title} must be fully playable end-to-end from the first screen with zero dead buttons.`,
  ];
}

export function buildGameSystemPromptAddendum(options: GameRequirementOptions = {}): string {
  const genre = options.genre?.trim();
  return [
    `## Game Studio Mode${genre ? ` (${genre})` : ''}: COMPLETE PLAYABLE GAME REQUIREMENTS`,
    `The user asked for a game. Even from one short sentence, include EVERY item below:`,
    ...buildGameRequirementsChecklist(options).map((item, idx) => `${idx + 1}. ${item}`),
    `Use the provided CXAudio engine (window.CXAudio.SFX) for all sounds and wire the HUD mute button to CXAudio.toggleMute().`,
  ].join('\n');
}

/**
 * Complete, dependency-free Web Audio engine (SFX + ambient + persistent mute).
 * Inlined into generated games so sound never depends on external assets.
 */
export function generateWebAudioEngine(): string {
  return `// CXAudio - built-in Web Audio SFX & music engine (no external files)
(function () {
  var STORAGE_KEY = 'cx_sound_muted';
  var ctx = null;
  var muted = false;
  try { muted = localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) {}

  function ensureCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') { ctx.resume().catch(function () {}); }
    return ctx;
  }

  function beep(freq, dur, type, gain) {
    if (muted) return;
    var c = ensureCtx();
    if (!c) return;
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    var peak = gain == null ? 0.12 : gain;
    g.gain.setValueAtTime(peak, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  var SFX = {
    click: function () { beep(440, 0.06, 'square', 0.08); },
    jump: function () { beep(660, 0.12, 'sine', 0.12); },
    coin: function () { beep(880, 0.08); setTimeout(function () { beep(1320, 0.1); }, 70); },
    hit: function () { beep(160, 0.15, 'sawtooth', 0.16); },
    explosion: function () { beep(90, 0.3, 'sawtooth', 0.2); },
    powerup: function () { beep(520, 0.2, 'triangle', 0.14); },
    levelup: function () { beep(660, 0.1); setTimeout(function () { beep(880, 0.12); }, 90); },
    win: function () { [660, 880, 1100].forEach(function (f, i) { setTimeout(function () { beep(f, 0.14); }, i * 110); }); },
    gameover: function () { [220, 180, 120].forEach(function (f, i) { setTimeout(function () { beep(f, 0.2, 'sawtooth'); }, i * 140); }); }
  };

  var ambientTimer = null;
  function startAmbient() {
    if (ambientTimer || muted) return;
    ambientTimer = setInterval(function () { beep(196, 0.4, 'sine', 0.03); }, 900);
  }
  function stopAmbient() {
    if (ambientTimer) { clearInterval(ambientTimer); ambientTimer = null; }
  }

  function toggleMute() {
    muted = !muted;
    try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); } catch (e) {}
    if (muted) stopAmbient();
    return muted;
  }
  function isMuted() { return muted; }

  // Unlock audio on the first user gesture (required on Android/iOS).
  window.addEventListener('pointerdown', function () { ensureCtx(); }, { once: true });
  window.addEventListener('keydown', function () { ensureCtx(); }, { once: true });

  window.CXAudio = {
    SFX: SFX,
    ensureCtx: ensureCtx,
    toggleMute: toggleMute,
    isMuted: isMuted,
    startAmbient: startAmbient,
    stopAmbient: stopAmbient
  };
})();`;
}
