// ==========================================
// 🛡️ ระบบกันโกง (Client Pre-check) & 🪙 เชื่อม RPC หลังบ้าน
// มาตรฐานสากล: แยกชั้นตรวจจับ/เก็บหลักฐาน ออกจากชั้นแจ้งเตือน + Cooldown/Dedupe/Audit
// ==========================================
const ANTI_CHEAT_CONFIG = {
    maxSegmentSpeedKmh: 24,
    maxAvgSpeedKmh: 20,
    maxJumpMetersPerSec: 12,
    maxGpsAccuracyMeters: 60,
    softAccuracyWarningMeters: 35,
    minValidDistanceKm: 0.05,
    maxVehicleFlagsToBlock: 2,
    minJumpMetersToFlag: 85,
    anchorConfirmSamples: 2,
    maxRawTrackPoints: 4000,
    minPointIntervalMs: 600
};

const REWARD_POINTS_CONFIG = {
    pointsPerBaht: 10,
    pointsPerKm: 8,
    captureBonusPoints: 15,
    dailyCapPoints: 100,
    minDistanceForPointsKm: 0.1
};

const LINE_NOTIFY_CONFIG = {
    enableRealtimeSegmentAlerts: false, // ห้ามยิง LINE รายจุด GPS
    enableJourneyRejectedAlert: false,  // ให้ทริกเกอร์ DB (notify_line_anti_cheat + Vault) ยิงหลักแทน
    cooldownMs: 30 * 60 * 1000,         // คูลดาวน์ 30 นาทีต่อ user + event_type
    failureBackoffMs: 10 * 60 * 1000,   // พักการยิง 10 นาทีหาก webhook ล้มเหลว
    storageKeyPrefix: 'kaokhet_ac_line_'
};

const EVIDENCE_STORAGE_CONFIG = {
    draftKey: 'kaokhet_ac_draft_evidence_v1',
    archiveKey: 'kaokhet_ac_appeal_evidence_v1',
    maxArchivedTrips: 25,
    ttlMs: 30 * 24 * 60 * 60 * 1000 // เก็บหลักฐานชั่วคราว/อุทธรณ์สูงสุด 30 วัน
};

const ANTI_CHEAT_WEBHOOK_URL = 'https://gnkfvgikmbbudvkblcnx.supabase.co/functions/v1/anti-cheat';

const antiCheatMemoryCooldown = new Map();

let antiCheatTripState = {
    tripId: null,
    startedAtMs: null,
    lastPoint: null,
    pendingAnchor: null,
    consecutiveJumpCount: 0,
    poorAccuracySamples: 0,
    highSpeedSegments: 0,
    totalSegments: 0,
    jumpRejectedSegments: 0,
    flags: [],
    reasons: [],
    rawTrackPoints: [] // [{ lat, lng, ts, acc, rejected }]
};

function resolveSupabaseClient() {
    if (typeof getSupabaseClient === 'function') {
        const c = getSupabaseClient();
        if (c) return c;
    }
    return typeof supabaseClient !== 'undefined' ? supabaseClient : null;
}

function resolveCurrentUserId() {
    if (typeof currentUser !== 'undefined' && currentUser?.id) {
        return String(currentUser.id);
    }
    return null;
}

function isValidLatLng(lat, lng) {
    return (
        typeof lat === 'number' &&
        typeof lng === 'number' &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
    );
}

function computeDistanceMetersFallback(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeSegmentMeters(prev, lat, lng) {
    if (typeof map !== 'undefined' && map && typeof map.distance === 'function') {
        const d = map.distance([prev.lat, prev.lng], [lat, lng]);
        if (typeof d === 'number' && Number.isFinite(d)) return d;
    }
    return computeDistanceMetersFallback(prev.lat, prev.lng, lat, lng);
}

// ------------------------------------------
// 🗄️ หลักฐานชั่วคราว (Draft & Appeal Audit)
// ------------------------------------------
function resetAntiCheatSegmentAnchorForResume() {
    antiCheatTripState.lastPoint = null;
    antiCheatTripState.pendingAnchor = null;
    antiCheatTripState.consecutiveJumpCount = 0;
    persistDraftEvidenceSnapshot();
}

function safeReadJsonStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        return JSON.parse(raw);
    } catch (_) {
        return fallback;
    }
}

function safeWriteJsonStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (_) { }
}

function appendRawTrackPointBounded(point) {
    const list = antiCheatTripState.rawTrackPoints;
    const last = list[list.length - 1];
    if (last && point.ts - last.ts < ANTI_CHEAT_CONFIG.minPointIntervalMs && !point.rejected) {
        return;
    }
    list.push(point);
    if (list.length > ANTI_CHEAT_CONFIG.maxRawTrackPoints) {
        list.splice(0, list.length - ANTI_CHEAT_CONFIG.maxRawTrackPoints);
    }
}

function persistDraftEvidenceSnapshot() {
    const snapshot = {
        tripId: antiCheatTripState.tripId,
        userId: resolveCurrentUserId(),
        startedAtMs: antiCheatTripState.startedAtMs,
        updatedAtMs: Date.now(),
        highSpeedSegments: antiCheatTripState.highSpeedSegments,
        totalSegments: antiCheatTripState.totalSegments,
        jumpRejectedSegments: antiCheatTripState.jumpRejectedSegments,
        poorAccuracySamples: antiCheatTripState.poorAccuracySamples,
        flags: [...antiCheatTripState.flags],
        reasons: [...antiCheatTripState.reasons],
        pointsCount: antiCheatTripState.rawTrackPoints.length,
        rawTrackPoints: antiCheatTripState.rawTrackPoints.slice(-1500)
    };
    safeWriteJsonStorage(EVIDENCE_STORAGE_CONFIG.draftKey, snapshot);
}

function archiveAppealEvidenceSnapshot(journeyId, evaluationSummary, extraMeta = {}) {
    const now = Date.now();
    const existing = safeReadJsonStorage(EVIDENCE_STORAGE_CONFIG.archiveKey, []);
    const pruned = (Array.isArray(existing) ? existing : []).filter(
        (item) => item && (now - (item.savedAtMs || 0)) < EVIDENCE_STORAGE_CONFIG.ttlMs
    );

    const record = {
        id: journeyId || antiCheatTripState.tripId || `trip_${now}`,
        journeyId: journeyId || null,
        antiCheatLogId: extraMeta?.antiCheatLogId || null,
        userId: resolveCurrentUserId(),
        savedAtMs: now,
        flags: [...antiCheatTripState.flags],
        reasons: [...antiCheatTripState.reasons],
        summary: evaluationSummary || null,
        meta: extraMeta,
        rawTrackPoints: antiCheatTripState.rawTrackPoints.slice(-1500)
    };

    const deduped = pruned.filter((item) => item.id !== record.id);
    deduped.unshift(record);
    safeWriteJsonStorage(
        EVIDENCE_STORAGE_CONFIG.archiveKey,
        deduped.slice(0, EVIDENCE_STORAGE_CONFIG.maxArchivedTrips)
    );
}

function getAppealEvidenceArchive() {
    const now = Date.now();
    const list = safeReadJsonStorage(EVIDENCE_STORAGE_CONFIG.archiveKey, []);
    return (Array.isArray(list) ? list : []).filter(
        (item) => item && (now - (item.savedAtMs || 0)) < EVIDENCE_STORAGE_CONFIG.ttlMs
    );
}

// ------------------------------------------
// 📣 แจ้งเตือน LINE สำรองฝั่ง Client (ปิดค่าเริ่มต้นเพื่อกันยิงซ้ำกับ DB Trigger)
// ------------------------------------------
function getLineStorageKey(eventType, userId) {
    return `${LINE_NOTIFY_CONFIG.storageKeyPrefix}${userId || 'anon'}_${eventType}`;
}

function readLineState(eventType, userId) {
    const mem = antiCheatMemoryCooldown.get(`${userId || 'anon'}:${eventType}`);
    const disk = safeReadJsonStorage(getLineStorageKey(eventType, userId), null);
    return {
        lastSentAt: Math.max(mem?.lastSentAt || 0, disk?.lastSentAt || 0),
        backoffUntil: Math.max(mem?.backoffUntil || 0, disk?.backoffUntil || 0)
    };
}

function writeLineState(eventType, userId, nextState) {
    const key = `${userId || 'anon'}:${eventType}`;
    antiCheatMemoryCooldown.set(key, nextState);
    safeWriteJsonStorage(getLineStorageKey(eventType, userId), nextState);
}

function canSendAntiCheatLine(eventType, userId, { bypassCooldown = false } = {}) {
    const now = Date.now();
    const state = readLineState(eventType, userId);
    if (now < state.backoffUntil) {
        return false;
    }
    if (!bypassCooldown && (now - state.lastSentAt) < LINE_NOTIFY_CONFIG.cooldownMs) {
        return false;
    }
    return true;
}

async function notifyAntiCheatLine(eventType, reason, details = {}, options = {}) {
    if (eventType !== 'journey_rejected' && !LINE_NOTIFY_CONFIG.enableRealtimeSegmentAlerts) {
        return;
    }
    if (eventType === 'journey_rejected' && !LINE_NOTIFY_CONFIG.enableJourneyRejectedAlert) {
        return;
    }

    const userId = resolveCurrentUserId();
    if (!canSendAntiCheatLine(eventType, userId, options)) {
        return;
    }

    const prevState = readLineState(eventType, userId);
    writeLineState(eventType, userId, {
        lastSentAt: Date.now(),
        backoffUntil: prevState.backoffUntil
    });

    try {
        const res = await fetch(ANTI_CHEAT_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                event_type: eventType,
                reason: String(reason || '').slice(0, 500),
                user_id: userId,
                ...details
            })
        });

        if (!res.ok) {
            writeLineState(eventType, userId, {
                lastSentAt: Date.now(),
                backoffUntil: Date.now() + LINE_NOTIFY_CONFIG.failureBackoffMs
            });
        }
    } catch (err) {
        writeLineState(eventType, userId, {
            lastSentAt: Date.now(),
            backoffUntil: Date.now() + LINE_NOTIFY_CONFIG.failureBackoffMs
        });
        console.warn('แจ้งเตือน LINE anti-cheat ไม่สำเร็จ:', err);
    }
}

// ------------------------------------------
// 🧭 วงจรตรวจจับ GPS ฝั่ง Client
// ------------------------------------------
function resetAntiCheatState() {
    const now = Date.now();
    antiCheatTripState = {
        tripId: `trip_${now}_${Math.random().toString(36).slice(2, 8)}`,
        startedAtMs: now,
        lastPoint: null,
        pendingAnchor: null,
        consecutiveJumpCount: 0,
        poorAccuracySamples: 0,
        highSpeedSegments: 0,
        totalSegments: 0,
        jumpRejectedSegments: 0,
        flags: [],
        reasons: [],
        rawTrackPoints: []
    };
    persistDraftEvidenceSnapshot();
}

function addAntiCheatFlag(flagCode, reasonText) {
    if (!antiCheatTripState.flags.includes(flagCode)) {
        antiCheatTripState.flags.push(flagCode);
    }
    if (reasonText && !antiCheatTripState.reasons.includes(reasonText)) {
        antiCheatTripState.reasons.push(reasonText);
    }
}

function getRecordedTrackPoints() {
    return antiCheatTripState.rawTrackPoints.map((pt) => ({ ...pt }));
}

function inspectGpsSegmentAntiCheat(lat, lng, accuracy = null, nowMs = Date.now()) {
    if (!isValidLatLng(lat, lng)) {
        return { allowDistance: false, segmentKm: 0 };
    }

    const cleanAcc = typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null;
    const timestampMs = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();

    if (cleanAcc !== null && cleanAcc > ANTI_CHEAT_CONFIG.softAccuracyWarningMeters) {
        antiCheatTripState.poorAccuracySamples += 1;
    }
    if (cleanAcc !== null && cleanAcc > ANTI_CHEAT_CONFIG.maxGpsAccuracyMeters && antiCheatTripState.poorAccuracySamples >= 3) {
        addAntiCheatFlag('POOR_GPS_ACCURACY', `ความแม่นยำ GPS คลาดเคลื่อนต่อเนื่อง (${Math.round(cleanAcc)} ม.)`);
    }

    const prev = antiCheatTripState.lastPoint;
    const currentPoint = { lat, lng, timestampMs, accuracy: cleanAcc };

    if (!prev) {
        antiCheatTripState.lastPoint = currentPoint;
        appendRawTrackPointBounded({ lat, lng, ts: timestampMs, acc: cleanAcc, rejected: false });
        persistDraftEvidenceSnapshot();
        return { allowDistance: true, segmentKm: 0 };
    }

    const dtSec = Math.max(0.25, (timestampMs - prev.timestampMs) / 1000);
    const distMeters = computeSegmentMeters(prev, lat, lng);
    const segmentKm = distMeters / 1000;
    const speedKmh = (segmentKm / dtSec) * 3600;

    const maxAllowedMeters = Math.max(
        ANTI_CHEAT_CONFIG.minJumpMetersToFlag,
        ANTI_CHEAT_CONFIG.maxJumpMetersPerSec * dtSec
    );

    const isTeleportJump = dtSec <= 8 && distMeters > maxAllowedMeters && speedKmh > 30;
    if (isTeleportJump) {
        antiCheatTripState.jumpRejectedSegments += 1;
        antiCheatTripState.consecutiveJumpCount += 1;
        appendRawTrackPointBounded({ lat, lng, ts: timestampMs, acc: cleanAcc, rejected: true });

        // ยืนยัน anchor ใหม่เมื่อจุดกระโดดเริ่มต่อเนื่อง เพื่อไม่ให้เทียบกับจุดเก่าค้างไม่รู้จบ
        const pending = antiCheatTripState.pendingAnchor;
        if (pending && computeDistanceMetersFallback(pending.lat, pending.lng, lat, lng) <= 35) {
            pending.hits += 1;
            if (pending.hits >= ANTI_CHEAT_CONFIG.anchorConfirmSamples) {
                antiCheatTripState.lastPoint = currentPoint;
                antiCheatTripState.pendingAnchor = null;
            }
        } else {
            antiCheatTripState.pendingAnchor = { lat, lng, hits: 1 };
        }

        if (antiCheatTripState.consecutiveJumpCount >= 2) {
            const jumpReason = `พิกัดกระโดดต่อเนื่อง ${Math.round(distMeters)} ม. ใน ${dtSec.toFixed(1)} วิ`;
            addAntiCheatFlag('GPS_TELEPORT_JUMP', jumpReason);
        }
        persistDraftEvidenceSnapshot();
        return { allowDistance: false, segmentKm: 0 };
    }

    antiCheatTripState.consecutiveJumpCount = 0;
    antiCheatTripState.pendingAnchor = null;
    antiCheatTripState.lastPoint = currentPoint;
    appendRawTrackPointBounded({ lat, lng, ts: timestampMs, acc: cleanAcc, rejected: false });

    if (distMeters >= 3 && dtSec >= 1) {
        antiCheatTripState.totalSegments += 1;
        if (speedKmh > ANTI_CHEAT_CONFIG.maxSegmentSpeedKmh) {
            antiCheatTripState.highSpeedSegments += 1;
            if (antiCheatTripState.highSpeedSegments >= ANTI_CHEAT_CONFIG.maxVehicleFlagsToBlock) {
                const speedReason = `ตรวจพบความเร็วช่วงสั้น ๆ สูงผิดปกติ (${speedKmh.toFixed(1)} กม./ชม. จำนวน ${antiCheatTripState.highSpeedSegments} ช่วง)`;
                addAntiCheatFlag('HIGH_SEGMENT_SPEED', speedReason);
            }
        }
    }

    persistDraftEvidenceSnapshot();
    return { allowDistance: true, segmentKm };
}

function evaluateJourneyFairPlay({ distanceKm = 0, elapsedSec = 0, stepsCount = 0 }) {
    const safeDistKm = Math.max(0, Number(distanceKm) || 0);
    const safeSec = Math.max(0, Number(elapsedSec) || 0);
    const safeSteps = Math.max(0, Number(stepsCount) || 0);

    const flags = [...antiCheatTripState.flags];
    const reasons = [...antiCheatTripState.reasons];
    const avgSpeedKmh = safeSec > 0 ? (safeDistKm / (safeSec / 3600)) : 0;

    if (safeDistKm >= 0.2 && avgSpeedKmh > ANTI_CHEAT_CONFIG.maxAvgSpeedKmh) {
        if (!flags.includes('HIGH_AVG_SPEED')) flags.push('HIGH_AVG_SPEED');
        reasons.push(`ความเร็วเฉลี่ยสูงเกินเกณฑ์ (${avgSpeedKmh.toFixed(1)} กม./ชม.)`);
    }

    const distMeters = safeDistKm * 1000;
    if (distMeters >= 300 && safeSteps < distMeters * 0.2) {
        if (!flags.includes('LOW_STEPS_FOR_DISTANCE')) flags.push('LOW_STEPS_FOR_DISTANCE');
        reasons.push(`ระยะทาง ${safeDistKm.toFixed(2)} กม. แต่จำนวนก้าวต่ำผิดปกติ (${safeSteps} ก้าว)`);
    }

    if (safeSteps >= 150 && distMeters < 20) {
        if (!flags.includes('STATIONARY_GPS_WITH_STEPS')) flags.push('STATIONARY_GPS_WITH_STEPS');
        reasons.push(`จำนวนก้าวเพิ่มขึ้น (${safeSteps} ก้าว) แต่พิกัด GPS ขยับน้อยมาก`);
    }

    const isFair = flags.length === 0;
    const logSummary = {
        tripId: antiCheatTripState.tripId,
        checkedAt: new Date().toISOString(),
        distanceKm: Number(safeDistKm.toFixed(3)),
        elapsedSec: safeSec,
        steps: safeSteps,
        avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
        highSpeedSegments: antiCheatTripState.highSpeedSegments,
        jumpRejectedSegments: antiCheatTripState.jumpRejectedSegments,
        poorAccuracySamples: antiCheatTripState.poorAccuracySamples,
        flags,
        reasons
    };

    return {
        passed: isFair,
        rewardMultiplier: isFair ? 1 : 0,
        allowCapture: isFair,
        avgSpeedKmh: Number(avgSpeedKmh.toFixed(2)),
        flags,
        reasons,
        logSummary
    };
}

async function syncSensorSummaryToJourney(journeyId, sensorSummary) {
    const client = resolveSupabaseClient();
    if (!journeyId || !sensorSummary || typeof sensorSummary !== 'object' || !client) return;

    const updatePayload = {};
    const avgHr = sensorSummary.avg_heart_rate ?? sensorSummary.heart_rate;
    if (typeof avgHr === 'number' && Number.isFinite(avgHr)) updatePayload.avg_heart_rate = avgHr;
    if (typeof sensorSummary.cadence === 'number' && Number.isFinite(sensorSummary.cadence)) updatePayload.cadence = sensorSummary.cadence;
    const skinTemp = sensorSummary.skin_temp_avg ?? sensorSummary.skin_temp;
    if (typeof skinTemp === 'number' && Number.isFinite(skinTemp)) updatePayload.skin_temp_avg = skinTemp;
    const spo2 = sensorSummary.spo2_avg ?? sensorSummary.spo2;
    if (typeof spo2 === 'number' && Number.isFinite(spo2)) updatePayload.spo2_avg = spo2;
    if (typeof sensorSummary.hrv_ms === 'number' && Number.isFinite(sensorSummary.hrv_ms)) updatePayload.hrv_ms = sensorSummary.hrv_ms;
    const sources = sensorSummary.sensor_sources ?? sensorSummary.sources;
    if (sources && typeof sources === 'object') updatePayload.sensor_sources = sources;

    if (Object.keys(updatePayload).length === 0) return;

    try {
        await client.from('journeys').update(updatePayload).eq('id', journeyId);
    } catch (err) {
        console.warn('อัปเดตข้อมูลเซนเซอร์ลง journeys ไม่สำเร็จ:', err);
    }
}

// ส่งข้อมูลดิบของทริปไปให้หลังบ้าน (submit_validated_journey) บันทึก + ตรวจ + จ่ายพอยต์/XP
async function submitJourneyToBackendAndSync({
    stepsCount = 0,
    startedAtISO = null,
    endedAtISO = null,
    claimedCaptured = false,
    fallbackPoints = [],
    sensorSummary = null
} = {}) {
    const client = resolveSupabaseClient();
    const userId = resolveCurrentUserId();
    if (!userId || !client) return null;

    const recorded = getRecordedTrackPoints();
    const pointsPayload = recorded.length > 0
        ? recorded.map(({ lat, lng, ts, acc }) => ({ lat, lng, ts, acc }))
        : (Array.isArray(fallbackPoints) ? fallbackPoints : [])
            .map((pt, idx) => ({
                lat: Number(pt?.[0]),
                lng: Number(pt?.[1]),
                ts: Date.now() - ((fallbackPoints.length - idx) * 2000),
                acc: null
            }))
            .filter((p) => isValidLatLng(p.lat, p.lng));

    const safeSteps = Math.max(0, Math.floor(Number(stepsCount) || 0));
    const safeStart = startedAtISO || new Date().toISOString();
    const safeEnd = endedAtISO || new Date().toISOString();

    const { data, error } = await client.rpc('submit_validated_journey', {
        p_points: pointsPayload,
        p_steps: safeSteps,
        p_started_at: safeStart,
        p_ended_at: safeEnd,
        p_client_claimed_captured: Boolean(claimedCaptured)
    });

    if (error) {
        archiveAppealEvidenceSnapshot(null, null, {
            rpcError: error.message || String(error),
            startedAtISO: safeStart,
            endedAtISO: safeEnd,
            stepsCount: safeSteps
        });
        console.error('submit_validated_journey RPC error:', error);
        throw error;
    }

    if (data?.journey_id && sensorSummary) {
        await syncSensorSummaryToJourney(data.journey_id, sensorSummary);
    }

    const { data: freshProfile } = await client
        .from('profiles')
        .select('points, xp, level')
        .eq('id', userId)
        .maybeSingle();

    if (freshProfile && typeof currentProfile === 'object' && currentProfile) {
        currentProfile.points = Number(freshProfile.points) || 0;
        currentProfile.xp = Number(freshProfile.xp) || 0;
        currentProfile.level = Number(freshProfile.level) || 1;
        if (typeof updateProfileUI === 'function') {
            updateProfileUI();
        }
    }

    if (data) {
        if (!data.passed) {
            const evalSnap = evaluateJourneyFairPlay({
                distanceKm: Number(data?.computed_distance_km) || 0,
                elapsedSec: Math.max(0, Math.round((new Date(safeEnd) - new Date(safeStart)) / 1000)),
                stepsCount: safeSteps
            });
            archiveAppealEvidenceSnapshot(data?.journey_id || null, evalSnap.logSummary, {
                antiCheatLogId: data?.anti_cheat_log_id || data?.log_id || null,
                startedAtISO: safeStart,
                endedAtISO: safeEnd,
                stepsCount: safeSteps
            });

            await notifyRejectedJourneyToInbox(data, {
                startedAtISO: safeStart,
                endedAtISO: safeEnd,
                stepsCount: safeSteps
            });

            if (typeof showToast === 'function') {
                showToast('⚠️ รอบนี้เข้าข่ายพิกัด/ความเร็วผิดปกติ ระบบงดนับพอยต์และ XP ชั่วคราว');
            }
        } else if ((Number(data.awarded_points) || 0) > 0 && typeof showToast === 'function') {
            const pts = Number(data.awarded_points) || 0;
            const bahtApprox = (pts / REWARD_POINTS_CONFIG.pointsPerBaht).toFixed(1);
            const remCap = Number(data.remaining_daily_cap) || 0;
            showToast(`🪙 ได้รับ +${pts} Points (~${bahtApprox} บาท) • คงเหลือโควตาวันนี้ ${remCap} Pts`);
        }
    }

    return data;
}

async function notifyRejectedJourneyToInbox(data, { startedAtISO, endedAtISO, stepsCount } = {}) {
    if (typeof createAppNotification !== 'function') return;

    const client = resolveSupabaseClient();
    const userId = resolveCurrentUserId();
    const journeyId = data?.journey_id || null;
    let antiCheatLogId = data?.anti_cheat_log_id || data?.log_id || null;

    if (!antiCheatLogId && journeyId && client) {
        try {
            const { data: logRow } = await client
                .from('anti_cheat_logs')
                .select('id')
                .eq('journey_id', journeyId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (logRow?.id) {
                antiCheatLogId = logRow.id;
            }
        } catch (_) { }
    }

    const eventTimeText = new Date(endedAtISO || startedAtISO || Date.now()).toLocaleString('th-TH', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
    });

    const serverReasons = Array.isArray(data?.reasons) ? data.reasons : [];
    const clientReasons = Array.isArray(antiCheatTripState.reasons) ? antiCheatTripState.reasons : [];
    const mergedReasons = [...new Set([...serverReasons, ...clientReasons].filter(Boolean))];
    const reasonText = mergedReasons.length > 0
        ? mergedReasons.join(' • ')
        : 'ระบบตรวจพบข้อมูลการเดินทางไม่สอดคล้องกับเกณฑ์มาตรฐานของรอบนี้';

    const metaTags = [
        journeyId ? `JOURNEY_ID:${journeyId}` : null,
        antiCheatLogId ? `ANTI_CHEAT_LOG_ID:${antiCheatLogId}` : null
    ].filter(Boolean).join(' | ');

    const distKm = Number(data?.computed_distance_km);
    const fallbackDist = typeof totalDistance !== 'undefined' ? Number(totalDistance) : 0;
    const distText = Number.isFinite(distKm) ? distKm.toFixed(2) : (Number.isFinite(fallbackDist) ? fallbackDist.toFixed(2) : '0.00');
    const safeSteps = Math.max(0, Math.floor(Number(stepsCount) || 0)).toLocaleString();

    const message = [
        `เวลาเกิดเหตุ: ${eventTimeText} น.`,
        `สถานะ: ไม่ผ่านเกณฑ์ / พบความผิดปกติ (งดนับพอยต์และ XP ชั่วคราว)`,
        `รายละเอียด: ${reasonText}`,
        `ระยะทาง/ก้าวที่บันทึก: ${distText} กม. / ${safeSteps} ก้าว`,
        metaTags
    ].filter(Boolean).join('\n');

    await createAppNotification({
        targetUserId: userId,
        title: '⚠️ ทริปไม่ผ่านเกณฑ์ / พบความผิดปกติ',
        message,
        category: 'appeal',
        dedupeKey: journeyId ? `APPEAL_JOURNEY:${journeyId}` : `APPEAL_TIME:${endedAtISO || ''}`,
        dedupeWindowMinutes: 60
    });
}