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
    let startX = 0;
    let currentX = 0;

    const getMaxSlide = () => Math.max(0, track.clientWidth - thumb.offsetWidth - 8);

    const onStart = (clientX) => {
        if (!isPocketLocked) return;
        dragging = true;
        startX = clientX - currentX;
        thumb.style.transition = 'none';
        if (fill) fill.style.transition = 'none';
    };

    const onMove = (clientX) => {
        if (!dragging || !isPocketLocked) return;
        const maxSlide = getMaxSlide();
        currentX = Math.max(0, Math.min(clientX - startX, maxSlide));
        thumb.style.transform = `translateX(${currentX}px)`;
        if (fill) fill.style.width = `${currentX + thumb.offsetWidth / 2}px`;
        if (label && maxSlide > 0) {
            label.style.opacity = String(Math.max(0.15, 1 - (currentX / maxSlide) * 1.1));
        }

        if (maxSlide > 0 && currentX >= maxSlide * 0.88) {
            dragging = false;
            currentX = 0;
            disablePocketDimLock();
        }
    };

    const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        currentX = 0;
        resetPocketUnlockSlider();
    };

    thumb.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        thumb.setPointerCapture(e.pointerId);
        onStart(e.clientX);
    });
    thumb.addEventListener('pointermove', (e) => onMove(e.clientX));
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

// ==========================================
// 🧪 ตัวจำลองการวิ่งวนยึดพื้นที่ (5 นาที / ความเร็วปกติ)
// ==========================================
let runSimulationTimer = null;

function buildClosedLoopPoints({
    centerLat = 13.736717,
    centerLng = 100.523186,
    shape = 'circle',     // 'circle' หรือ 'square'
    radiusMeters = 80,    // รัศมีวงกลม หรือครึ่งความยาวด้านสี่เหลี่ยม (เมตร)
    numPoints = 60        // 5 นาที (300 วิ) ทุก 5 วิ/จุด = 60 จุด
}) {
    const latDegPerMeter = 1 / 111320;
    const lngDegPerMeter = 1 / (111320 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
    const points = [];

    if (shape === 'square') {
        const half = radiusMeters;
        // 4 มุมสี่เหลี่ยม (เดินทวน/ตามเข็มแล้วกลับมาจุดเริ่มต้น)
        const corners = [
            [0, 0],
            [half * latDegPerMeter, 0],
            [half * latDegPerMeter, half * 2 * lngDegPerMeter],
            [0, half * 2 * lngDegPerMeter],
            [0, 0]
        ];

        const segSteps = Math.max(2, Math.floor(numPoints / 4));
        for (let c = 0; c < corners.length - 1; c++) {
            const [dLat1, dLng1] = corners[c];
            const [dLat2, dLng2] = corners[c + 1];
            const stepsInEdge = c === corners.length - 2 ? Math.max(2, numPoints - points.length) : segSteps;

            for (let i = 0; i < stepsInEdge; i++) {
                const t = i / stepsInEdge;
                points.push([
                    centerLat + dLat1 + (dLat2 - dLat1) * t,
                    centerLng + dLng1 + (dLng2 - dLng1) * t
                ]);
            }
        }
        points.push([centerLat, centerLng]);
        return points;
    }

    // รูปแบบวงกลม: เริ่มจากขอบวงกลมแล้ววนกลับมาที่จุดเริ่มต้นเดิม
    for (let i = 0; i <= numPoints; i++) {
        const angle = (i / numPoints) * Math.PI * 2;
        const dLat = radiusMeters * Math.sin(angle) * latDegPerMeter;
        const dLng = radiusMeters * (Math.cos(angle) - 1) * lngDegPerMeter;
        points.push([centerLat + dLat, centerLng + dLng]);
    }
    points[points.length - 1] = [points[0][0], points[0][1]];
    return points;
}

function stopSimulatedRun() {
    if (runSimulationTimer) {
        clearInterval(runSimulationTimer);
        runSimulationTimer = null;
    }
}

/**
 * จำลองการวิ่ง 5 นาที (300 วิ)
 * @param {Object} opts
 * @param {'circle'|'square'} opts.shape - รูปทรงเส้นทาง
 * @param {number} opts.durationSec - เวลาจำลองทั้งหมด (ค่าเริ่มต้น 300 วินาที = 5 นาที)
 * @param {number} opts.stepIntervalMs - ระยะห่างต่อรอบจำลองจริง (เช่น 1000ms = วิ่งจริง 5 นาที หรือ 100ms = เร่งสปีดเทสต์ 30 วิ)
 */
function startSimulatedTerritoryRun({
    shape = 'circle',
    radiusMeters = 80,
    durationSec = 300,
    stepIntervalMs = 1000
} = {}) {
    stopSimulatedRun();

    const basePoint =
        (typeof lastPosition !== 'undefined' && lastPosition && Number.isFinite(lastPosition.lat) && Number.isFinite(lastPosition.lng))
            ? [lastPosition.lat, lastPosition.lng]
            : (typeof userMarker !== 'undefined' && userMarker && typeof userMarker.getLatLng === 'function')
                ? [userMarker.getLatLng().lat, userMarker.getLatLng().lng]
                : [13.736717, 100.523186];

    const totalTicks = 60;
    const simSecPerTick = durationSec / totalTicks; // 300 / 60 = 5 วินาทีต่อจุด (ความเร็วปกติ)
    const loopPoints = buildClosedLoopPoints({
        centerLat: basePoint[0],
        centerLng: basePoint[1],
        shape,
        radiusMeters,
        numPoints: totalTicks
    });

    if (typeof resetAntiCheatState === 'function') {
        resetAntiCheatState();
    }

    if (!isTracking && typeof startTracking === 'function') {
        startTracking();
    }

    // ตั้งเวลาเริ่มต้นย้อนหลังเล็กน้อยเพื่อให้เวลาที่เดินสอดคล้องกับจุดจำลอง
    startTime = Date.now();
    let virtualElapsedSec = 0;
    let idx = 0;

    if (typeof showToast === 'function') {
        showToast(`🏃 เริ่มจำลองวิ่ง (${shape === 'square' ? 'สี่เหลี่ยม' : 'วงกลม'}) 5 นาที...`);
    }

    runSimulationTimer = setInterval(() => {
        if (idx >= loopPoints.length) {
            stopSimulatedRun();
            if (typeof showToast === 'function') {
                showToast('🏁 จำลองครบเส้นทางและกลับมาจุดเริ่มต้นแล้ว กด STOP เพื่อดูผลและบันทึกได้เลย');
            }
            return;
        }

        const [lat, lng] = loopPoints[idx];
        virtualElapsedSec += simSecPerTick;
        // ปรับ startTime ให้เวลาที่แสดงในแอปเดินตามเวลาจำลอง
        startTime = Date.now() - virtualElapsedSec * 1000;

        const prevDist = totalDistance;
        if (typeof processNewCoordinate === 'function') {
            processNewCoordinate(lat, lng);
        }

        const gainedKm = Math.max(0, totalDistance - prevDist);
        // เติมจำนวนก้าวให้สอดคล้องกับระยะทาง (~1,200 ก้าว/กม.) เพื่อไม่ให้ติดธงกันโกง
        if (gainedKm > 0) {
            steps += Math.max(1, Math.round(gainedKm * 1200));
        }

        if (typeof updateStats === 'function') {
            updateStats();
        }

        idx += 1;
    }, stepIntervalMs);
}