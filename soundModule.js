// ==========================================
// 🔊 soundModule.js — โมดูลเสียง UI, เสียงสไลด์เมนู และเสียงแจ้งเตือน
// ==========================================

const SOUND_STORAGE_KEY = 'kaokhet_sound_enabled';

let audioCtx = null;
let soundEnabled = true;
const lastSoundTime = {
    tap: 0,
    slide: 0,
    notify: 0
};

function loadSoundPref() {
    try {
        const saved = localStorage.getItem(SOUND_STORAGE_KEY);
        if (saved !== null) {
            soundEnabled = saved === 'true';
        }
    } catch (_) { }
    syncSoundUi();
    return soundEnabled;
}

function setSoundEnabled(enabled) {
    soundEnabled = Boolean(enabled);
    try {
        localStorage.setItem(SOUND_STORAGE_KEY, String(soundEnabled));
    } catch (_) { }
    syncSoundUi();
}

function toggleSoundEnabled() {
    setSoundEnabled(!soundEnabled);
    if (soundEnabled) {
        unlockAudioContext();
        playUiSound('tap');
    }
}

function syncSoundUi() {
    const btn = document.getElementById('btn-toggle-sound');
    if (!btn) return;
    btn.textContent = soundEnabled ? '🔊' : '🔇';
    btn.title = soundEnabled ? 'เสียงแอป: เปิดอยู่' : 'เสียงแอป: ปิดอยู่';
}

function unlockAudioContext() {
    if (!soundEnabled) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;

    if (!audioCtx) {
        audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => { });
    }
    return audioCtx;
}

function playTone({ freqStart, freqEnd, duration = 0.08, type = 'sine', gainPeak = 0.08, delay = 0 }) {
    const ctx = unlockAudioContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
}

function playUiSound(kind = 'tap') {
    if (!soundEnabled) return;
    const nowMs = Date.now();

    if (kind === 'tap') {
        if (nowMs - lastSoundTime.tap < 60) return;
        lastSoundTime.tap = nowMs;
        playTone({ freqStart: 540, freqEnd: 680, duration: 0.055, type: 'sine', gainPeak: 0.07 });
        return;
    }

    if (kind === 'slide') {
        if (nowMs - lastSoundTime.slide < 180) return;
        lastSoundTime.slide = nowMs;
        playTone({ freqStart: 320, freqEnd: 520, duration: 0.11, type: 'triangle', gainPeak: 0.065 });
        return;
    }

    if (kind === 'notify') {
        if (nowMs - lastSoundTime.notify < 300) return;
        lastSoundTime.notify = nowMs;
        playTone({ freqStart: 660, freqEnd: 880, duration: 0.09, type: 'sine', gainPeak: 0.08, delay: 0 });
        playTone({ freqStart: 880, freqEnd: 1046, duration: 0.12, type: 'sine', gainPeak: 0.08, delay: 0.085 });
    }
}

document.addEventListener('DOMContentLoaded', () => {
    loadSoundPref();
});

document.addEventListener('pointerdown', (e) => {
    unlockAudioContext();
    if (!soundEnabled) return;

    if (e.target.closest('#btn-toggle-sound')) return;

    if (e.target.closest('.drag-handle, #menuToggle, .menu-toggle-btn')) {
        playUiSound('slide');
        return;
    }

    if (e.target.closest('button, .nav-item, .menu-item, [role="button"]')) {
        playUiSound('tap');
    }
}, { passive: true });

if (typeof window !== 'undefined') {
    window.playUiSound = playUiSound;
    window.toggleSoundEnabled = toggleSoundEnabled;
    window.setSoundEnabled = setSoundEnabled;
}