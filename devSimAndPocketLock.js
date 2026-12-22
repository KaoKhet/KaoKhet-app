// ==========================================
// 🔒 ล็อคหน้าจอเข้าโหมดประหยัดพลังงาน (Pocket Lock)
// ==========================================
let isPocketLocked = false;
let pocketWakeLockSentinel = null;
let pocketSliderInitialized = false;

async function requestPocketWakeLock() {
    try {
        if ('wakeLock' in navigator && !pocketWakeLockSentinel) {
            pocketWakeLockSentinel = await navigator.wakeLock.request('screen');
            pocketWakeLockSentinel.addEventListener('release', () => {
                pocketWakeLockSentinel = null;
            });
        }
    } catch (err) {
        console.warn('Wake Lock ไม่สามารถเปิดใช้งานได้:', err);
    }
}

async function releasePocketWakeLock() {
    try {
        if (pocketWakeLockSentinel) {
            await pocketWakeLockSentinel.release();
            pocketWakeLockSentinel = null;
        }
    } catch (_) { }
}

function syncPocketLockStatsFromMainUI() {
    const distEl = document.getElementById('pocket-lock-distance');
    const timeEl = document.getElementById('pocket-lock-duration');
    const mainDist = document.getElementById('stat-distance') || document.getElementById('distance-val') || document.getElementById('current-distance');
    const mainTime = document.getElementById('stat-time') || document.getElementById('timer-val') || document.getElementById('current-duration');

    if (distEl && mainDist && mainDist.textContent) {
        const rawDist = mainDist.textContent.trim();
        distEl.textContent = rawDist.includes('กม.') ? rawDist : `${rawDist} กม.`;
    }
    if (timeEl && mainTime && mainTime.textContent) {
        timeEl.textContent = mainTime.textContent.trim();
    }
}

function updatePocketLockMetrics(distanceText, durationText) {
    if (!isPocketLocked) return;
    const distEl = document.getElementById('pocket-lock-distance');
    const timeEl = document.getElementById('pocket-lock-duration');
    if (distEl && distanceText) distEl.textContent = distanceText;
    if (timeEl && durationText) timeEl.textContent = durationText;
}

function resetPocketUnlockSlider() {
    const thumb = document.getElementById('pocket-unlock-thumb');
    const fill = document.getElementById('pocket-unlock-fill');
    const label = document.getElementById('pocket-unlock-label');
    if (!thumb) return;

    thumb.style.transition = 'transform 0.2s ease-out';
    thumb.style.transform = 'translateX(0px)';
    if (fill) {
        fill.style.transition = 'width 0.2s ease-out';
        fill.style.width = '0px';
    }
    if (label) {
        label.style.opacity = '1';
    }
}

function initPocketUnlockSlider() {
    if (pocketSliderInitialized) return;
    const track = document.getElementById('pocket-unlock-track');
    const thumb = document.getElementById('pocket-unlock-thumb');
    const fill = document.getElementById('pocket-unlock-fill');
    const label = document.getElementById('pocket-unlock-label');
    if (!track || !thumb) return;

    pocketSliderInitialized = true;
    let dragging = false;
    let activePointerId = null;
    let startX = 0;
    let currentX = 0;

    const getMaxSlide = () => Math.max(0, track.clientWidth - thumb.offsetWidth - 8);

    const releaseCapture = () => {
        if (activePointerId !== null && typeof thumb.releasePointerCapture === 'function') {
            try {
                if (thumb.hasPointerCapture?.(activePointerId)) {
                    thumb.releasePointerCapture(activePointerId);
                }
            } catch (_) { }
        }
        activePointerId = null;
    };

    const onStart = (e) => {
        if (!isPocketLocked) return;
        e.preventDefault();
        activePointerId = e.pointerId;
        try { thumb.setPointerCapture(e.pointerId); } catch (_) { }
        dragging = true;
        startX = e.clientX - currentX;
        thumb.style.transition = 'none';
        if (fill) fill.style.transition = 'none';
    };

    const onMove = (e) => {
        if (!dragging || !isPocketLocked || e.pointerId !== activePointerId) return;
        const maxSlide = getMaxSlide();
        currentX = Math.max(0, Math.min(e.clientX - startX, maxSlide));
        thumb.style.transform = `translateX(${currentX}px)`;
        if (fill) fill.style.width = `${currentX + thumb.offsetWidth / 2}px`;
        if (label && maxSlide > 0) {
            label.style.opacity = String(Math.max(0.15, 1 - (currentX / maxSlide) * 1.1));
        }

        if (maxSlide > 0 && currentX >= maxSlide * 0.88) {
            dragging = false;
            currentX = 0;
            releaseCapture();
            disablePocketDimLock();
        }
    };

    const onEnd = (e) => {
        if (!dragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
        dragging = false;
        currentX = 0;
        releaseCapture();
        resetPocketUnlockSlider();
    };

    thumb.addEventListener('pointerdown', onStart);
    thumb.addEventListener('pointermove', onMove);
    thumb.addEventListener('pointerup', onEnd);
    thumb.addEventListener('pointercancel', onEnd);
}

async function enablePocketDimLock() {
    const overlay = document.getElementById('pocket-lock-overlay');
    if (!overlay) return;

    if (overlay.parentElement !== document.body) {
        document.body.appendChild(overlay);
    }

    initPocketUnlockSlider();
    isPocketLocked = true;
    resetPocketUnlockSlider();
    syncPocketLockStatsFromMainUI();

    overlay.style.display = 'flex';
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.right = '0';
    overlay.style.bottom = '0';
    overlay.style.width = '100vw';
    overlay.style.height = '100dvh';
    overlay.style.maxWidth = '100vw';
    overlay.style.maxHeight = '100dvh';
    overlay.style.zIndex = '2147483647';
    overlay.style.isolation = 'isolate';

    await requestPocketWakeLock();
}

async function disablePocketDimLock() {
    const overlay = document.getElementById('pocket-lock-overlay');
    isPocketLocked = false;
    if (overlay) overlay.style.display = 'none';
    resetPocketUnlockSlider();

    await releasePocketWakeLock();
    if (typeof showToast === 'function') {
        showToast('🔓 ปลดล็อกหน้าจอแล้ว');
    }
}

document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && isPocketLocked) {
        await requestPocketWakeLock();
        syncPocketLockStatsFromMainUI();
    }
});