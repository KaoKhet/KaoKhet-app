// ==========================================
// 🛡️ ระบบกันโกง & 🪙 ระบบคำนวณพอยต์แลกรางวัล
// ==========================================
const ANTI_CHEAT_CONFIG = {
    maxSegmentSpeedKmh: 24,      // ความเร็วช่วงสั้น ๆ เกินเกณฑ์นี้ต่อเนื่อง -> เข้าข่ายยานพาหนะ
    maxAvgSpeedKmh: 20,          // ความเร็วเฉลี่ยทั้งทริปเกินเกณฑ์นี้ -> เข้าข่ายยานพาหนะ
    maxJumpMetersPerSec: 12,     // กระโดดข้ามไกลเกินจริงต่อวินาที (Teleport / GPS Jitter)
    maxGpsAccuracyMeters: 60,    // ความแม่นยำ GPS แย่กว่านี้ ให้ระวังจุดแกว่ง
    minValidDistanceKm: 0.05,    // ระยะขั้นต่ำสำหรับนับเป็นทริปมีระยะ
    maxVehicleFlagsToBlock: 2    // จำนวนครั้งที่ความเร็วพุ่งเกินเกณฑ์ช่วงสั้น ๆ ก่อนตั้งธงทริป
};

let antiCheatTripState = {
    lastPoint: null, // { lat, lng, timestampMs, accuracy }
    highSpeedSegments: 0,
    totalSegments: 0,
    jumpRejectedSegments: 0,
    flags: [],
    reasons: []
};

function resetAntiCheatState() {
    antiCheatTripState = {
        lastPoint: null,
        highSpeedSegments: 0,
        totalSegments: 0,
        jumpRejectedSegments: 0,
        flags: [],
        reasons: []
    };
}

function addAntiCheatFlag(flagCode, reasonText) {
    if (!antiCheatTripState.flags.includes(flagCode)) {
        antiCheatTripState.flags.push(flagCode);
    }
    if (reasonText && !antiCheatTripState.reasons.includes(reasonText)) {
        antiCheatTripState.reasons.push(reasonText);
    }
}

// เรียกใน processNewCoordinate(lat, lng, accuracy) เพื่อกรองจุดกระโดดและเช็กความเร็วช่วงสั้น ๆ
function inspectGpsSegmentAntiCheat(lat, lng, accuracy = null, nowMs = Date.now()) {
    if (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > ANTI_CHEAT_CONFIG.maxGpsAccuracyMeters) {
        addAntiCheatFlag('POOR_GPS_ACCURACY', `ความแม่นยำ GPS คลาดเคลื่อน (${Math.round(accuracy)} ม.)`);
    }

    const prev = antiCheatTripState.lastPoint;
    antiCheatTripState.lastPoint = { lat, lng, timestampMs: nowMs, accuracy };

    if (!prev || !map || typeof map.distance !== 'function') {
        return { allowDistance: true, segmentKm: 0 };
    }

    const dtSec = Math.max(0.25, (nowMs - prev.timestampMs) / 1000);
    const distMeters = map.distance([prev.lat, prev.lng], [lat, lng]);
    const segmentKm = distMeters / 1000;
    const speedKmh = (segmentKm / dtSec) * 3600;

    // 1. เช็กจุดกระโดดข้ามไกลเกินจริงในเวลาสั้น (GPS Teleport / Jitter)
    const maxAllowedMeters = Math.max(25, ANTI_CHEAT_CONFIG.maxJumpMetersPerSec * dtSec);
    if (dtSec <= 5 && distMeters > maxAllowedMeters && speedKmh > 30) {
        antiCheatTripState.jumpRejectedSegments += 1;
        addAntiCheatFlag('GPS_TELEPORT_JUMP', `พิกัดกระโดด ${Math.round(distMeters)} ม. ใน ${dtSec.toFixed(1)} วิ`);
        return { allowDistance: false, segmentKm: 0 };
    }

    // 2. เช็กความเร็วช่วงสั้น ๆ (เดิน ~1-7 กม./ชม., วิ่ง ~6-20+ กม./ชม., ยานพาหนะมักเกิน 24 กม./ชม.)
    if (distMeters >= 3 && dtSec >= 1) {
        antiCheatTripState.totalSegments += 1;
        if (speedKmh > ANTI_CHEAT_CONFIG.maxSegmentSpeedKmh) {
            antiCheatTripState.highSpeedSegments += 1;
            if (antiCheatTripState.highSpeedSegments >= ANTI_CHEAT_CONFIG.maxVehicleFlagsToBlock) {
                addAntiCheatFlag(
                    'HIGH_SEGMENT_SPEED',
                    `ตรวจพบความเร็วช่วงสั้น ๆ สูงผิดปกติ (${speedKmh.toFixed(1)} กม./ชม. จำนวน ${antiCheatTripState.highSpeedSegments} ช่วง)`
                );
            }
        }
    }

    return { allowDistance: true, segmentKm };
}

// ประเมินภาพรวมทั้งทริปก่อนจ่ายรางวัล / ยึดพื้นที่ / บันทึกแต้ม
function evaluateJourneyFairPlay({ distanceKm = 0, elapsedSec = 0, stepsCount = 0 }) {
    const safeDistKm = Math.max(0, Number(distanceKm) || 0);
    const safeSec = Math.max(0, Number(elapsedSec) || 0);
    const safeSteps = Math.max(0, Number(stepsCount) || 0);

    const flags = [...antiCheatTripState.flags];
    const reasons = [...antiCheatTripState.reasons];

    const avgSpeedKmh = safeSec > 0 ? (safeDistKm / (safeSec / 3600)) : 0;

    // เช็กความเร็วเฉลี่ยรวมทั้งทริป
    if (safeDistKm >= 0.2 && avgSpeedKmh > ANTI_CHEAT_CONFIG.maxAvgSpeedKmh) {
        if (!flags.includes('HIGH_AVG_SPEED')) flags.push('HIGH_AVG_SPEED');
        reasons.push(`ความเร็วเฉลี่ยสูงเกินเกณฑ์ (${avgSpeedKmh.toFixed(1)} กม./ชม.)`);
    }

    // เช็กความสอดคล้องระหว่าง "ระยะทาง GPS" กับ "จำนวนก้าว / เวลา"
    const distMeters = safeDistKm * 1000;
    // ระยะทางขยับหลายร้อยเมตรขึ้นไป แต่จำนวนก้าวแทบไม่ขยับ (ปกติเดิน/วิ่ง 1 กม. ~ 900-1,600 ก้าว)
    if (distMeters >= 300 && safeSteps < distMeters * 0.2) {
        if (!flags.includes('LOW_STEPS_FOR_DISTANCE')) flags.push('LOW_STEPS_FOR_DISTANCE');
        reasons.push(`ระยะทาง ${safeDistKm.toFixed(2)} กม. แต่จำนวนก้าวต่ำผิดปกติ (${safeSteps} ก้าว)`);
    }

    // อยู่กับที่หรือแทบไม่ขยับพิกัด แต่ก้าวขึ้นเอง (เช่น นั่งเขย่ามือ/นั่งรถติด)
    if (safeSteps >= 150 && distMeters < 20) {
        if (!flags.includes('STATIONARY_GPS_WITH_STEPS')) flags.push('STATIONARY_GPS_WITH_STEPS');
        reasons.push(`จำนวนก้าวเพิ่มขึ้น (${safeSteps} ก้าว) แต่พิกัด GPS ขยับน้อยมาก`);
    }

    const isFair = flags.length === 0;
    return {
        passed: isFair,
        rewardMultiplier: isFair ? 1 : 0,
        allowCapture: isFair,
        avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
        flags,
        reasons,
        logSummary: {
            checkedAt: new Date().toISOString(),
            distanceKm: Number(safeDistKm.toFixed(3)),
            elapsedSec: safeSec,
            steps: safeSteps,
            avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
            highSpeedSegments: antiCheatTripState.highSpeedSegments,
            jumpRejectedSegments: antiCheatTripState.jumpRejectedSegments,
            flags,
            reasons
        }
    };
}

// ==========================================
// 🪙 ระบบคำนวณพอยต์แลกรางวัล (อิงเรต 10 พอยต์ ≈ 1 บาท & คุมเพดานรายวัน)
// ==========================================
const REWARD_POINTS_CONFIG = {
    pointsPerBaht: 10,          // เรตอ้างอิง: 10 พอยต์ ≈ 1 บาท
    pointsPerKm: 8,             // เดิน/วิ่ง 1 กม. = 8 พอยต์
    captureBonusPoints: 15,     // ยึดพื้นที่สำเร็จ = +15 พอยต์
    dailyCapPoints: 100,        // เพดานพอยต์สูงสุดต่อวัน (ป้องกันพอยต์เฟ้อ)
    minDistanceForPointsKm: 0.1 // ระยะทางขั้นต่ำ 100 เมตรจึงเริ่มคิดพอยต์
};

function getTodayPointsStorageKey(userId) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return `kaokhet_daily_pts_${userId || 'guest'}_${todayKey}`;
}

function getEarnedPointsToday(userId) {
    try {
        return Math.max(0, Math.floor(Number(localStorage.getItem(getTodayPointsStorageKey(userId)) || 0)));
    } catch (_) {
        return 0;
    }
}

function recordEarnedPointsToday(userId, addedPoints) {
    try {
        const current = getEarnedPointsToday(userId);
        localStorage.setItem(getTodayPointsStorageKey(userId), String(current + Math.max(0, Math.floor(addedPoints))));
    } catch (_) { }
}

function calculateEarnedRewardPoints({ distanceKm = 0, isCaptured = false, isFairPlay = true, userId = null }) {
    if (!isFairPlay) {
        return { awardedPoints: 0, rawPoints: 0, cappedOut: false, remainingDailyCap: 0 };
    }

    const safeKm = Math.max(0, Number(distanceKm) || 0);
    if (safeKm < REWARD_POINTS_CONFIG.minDistanceForPointsKm && !isCaptured) {
        return { awardedPoints: 0, rawPoints: 0, cappedOut: false, remainingDailyCap: REWARD_POINTS_CONFIG.dailyCapPoints };
    }

    const distPts = Math.floor(safeKm * REWARD_POINTS_CONFIG.pointsPerKm);
    const capturePts = isCaptured ? REWARD_POINTS_CONFIG.captureBonusPoints : 0;
    const rawPoints = Math.max(0, distPts + capturePts);

    const earnedToday = getEarnedPointsToday(userId);
    const remainingDailyCap = Math.max(0, REWARD_POINTS_CONFIG.dailyCapPoints - earnedToday);
    const awardedPoints = Math.min(rawPoints, remainingDailyCap);

    return {
        awardedPoints,
        rawPoints,
        cappedOut: rawPoints > remainingDailyCap,
        remainingDailyCap: Math.max(0, remainingDailyCap - awardedPoints)
    };
}

async function grantRewardPointsAndSync({ distanceKm = 0, isCaptured = false, isFairPlay = true }) {
    if (!currentUser || !supabaseClient) return 0;

    const calc = calculateEarnedRewardPoints({
        distanceKm,
        isCaptured,
        isFairPlay,
        userId: currentUser.id
    });

    if (calc.awardedPoints <= 0) {
        if (isFairPlay && calc.cappedOut && typeof showToast === 'function') {
            showToast(`ℹ️ วันนี้คุณเก็บพอยต์แลกรางวัลครบเพดาน ${REWARD_POINTS_CONFIG.dailyCapPoints} พอยต์แล้ว (ยังเก็บ XP และแต้มแคลนได้ต่อ)`);
        }
        return 0;
    }

    try {
        const { data: row } = await supabaseClient
            .from('profiles')
            .select('points')
            .eq('id', currentUser.id)
            .maybeSingle();

        const basePoints = typeof row?.points === 'number' ? row.points : (Number(currentProfile?.points) || 0);
        const nextPoints = Math.max(0, Math.floor(basePoints)) + calc.awardedPoints;

        const { error } = await supabaseClient
            .from('profiles')
            .update({ points: nextPoints })
            .eq('id', currentUser.id);

        if (!error) {
            currentProfile.points = nextPoints;
            recordEarnedPointsToday(currentUser.id, calc.awardedPoints);
            if (typeof updateProfileUI === 'function') {
                updateProfileUI();
            }
            const bahtApprox = (calc.awardedPoints / REWARD_POINTS_CONFIG.pointsPerBaht).toFixed(1);
            if (typeof showToast === 'function') {
                showToast(`🪙 ได้รับ +${calc.awardedPoints} Points (~${bahtApprox} บาท) • คงเหลือโควตาวันนี้ ${calc.remainingDailyCap} Pts`);
            }
        }

        return calc.awardedPoints;
    } catch (err) {
        console.error('grantRewardPointsAndSync error:', err);
        return 0;
    }
}