// ==========================================
// 🛡️ ระบบกันโกง (Client Pre-check) & 🪙 เชื่อม RPC หลังบ้าน
// ==========================================
const ANTI_CHEAT_CONFIG = {
    maxSegmentSpeedKmh: 24,
    maxAvgSpeedKmh: 20,
    maxJumpMetersPerSec: 12,
    maxGpsAccuracyMeters: 60,
    minValidDistanceKm: 0.05,
    maxVehicleFlagsToBlock: 2
};

const REWARD_POINTS_CONFIG = {
    pointsPerBaht: 10,
    pointsPerKm: 8,
    captureBonusPoints: 15,
    dailyCapPoints: 100,
    minDistanceForPointsKm: 0.1
};

const ANTI_CHEAT_WEBHOOK_URL = 'https://gnkfvgikmbbudvkblcnx.supabase.co/functions/v1/anti-cheat';

let antiCheatTripState = {
    lastPoint: null,
    highSpeedSegments: 0,
    totalSegments: 0,
    jumpRejectedSegments: 0,
    flags: [],
    reasons: [],
    rawTrackPoints: [] // เก็บ { lat, lng, ts, acc } สำหรับส่งให้หลังบ้านตรวจซ้ำ
};

async function notifyAntiCheatLine(eventType, reason, details = {}) {
    try {
        const headers = {
            'Content-Type': 'application/json'
        };
        if (typeof ANTI_CHEAT_WEBHOOK_SECRET === 'string' && ANTI_CHEAT_WEBHOOK_SECRET) {
            headers['x-webhook-secret'] = ANTI_CHEAT_WEBHOOK_SECRET;
        }

        await fetch(ANTI_CHEAT_WEBHOOK_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                event_type: eventType,
                reason,
                user_id: typeof currentUser !== 'undefined' ? (currentUser?.id || null) : null,
                ...details
            })
        });
    } catch (err) {
        console.warn('แจ้งเตือน LINE anti-cheat ไม่สำเร็จ:', err);
    }
}

function resetAntiCheatState() {
    antiCheatTripState = {
        lastPoint: null,
        highSpeedSegments: 0,
        totalSegments: 0,
        jumpRejectedSegments: 0,
        flags: [],
        reasons: [],
        rawTrackPoints: []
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

function getRecordedTrackPoints() {
    return antiCheatTripState.rawTrackPoints.map((pt) => ({ ...pt }));
}

function inspectGpsSegmentAntiCheat(lat, lng, accuracy = null, nowMs = Date.now()) {
    const cleanAcc = typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null;

    if (cleanAcc !== null && cleanAcc > ANTI_CHEAT_CONFIG.maxGpsAccuracyMeters) {
        addAntiCheatFlag('POOR_GPS_ACCURACY', `ความแม่นยำ GPS คลาดเคลื่อน (${Math.round(cleanAcc)} ม.)`);
    }

    const prev = antiCheatTripState.lastPoint;
    const currentPoint = { lat, lng, timestampMs: nowMs, accuracy: cleanAcc };

    if (!prev || typeof map === 'undefined' || !map || typeof map.distance !== 'function') {
        antiCheatTripState.lastPoint = currentPoint;
        antiCheatTripState.rawTrackPoints.push({ lat, lng, ts: nowMs, acc: cleanAcc });
        return { allowDistance: true, segmentKm: 0 };
    }

    const dtSec = Math.max(0.25, (nowMs - prev.timestampMs) / 1000);
    const distMeters = map.distance([prev.lat, prev.lng], [lat, lng]);
    const segmentKm = distMeters / 1000;
    const speedKmh = (segmentKm / dtSec) * 3600;

    const maxAllowedMeters = Math.max(25, ANTI_CHEAT_CONFIG.maxJumpMetersPerSec * dtSec);
    if (dtSec <= 5 && distMeters > maxAllowedMeters && speedKmh > 30) {
        const jumpReason = `พิกัดกระโดด ${Math.round(distMeters)} ม. ใน ${dtSec.toFixed(1)} วิ`;
        antiCheatTripState.jumpRejectedSegments += 1;
        addAntiCheatFlag('GPS_TELEPORT_JUMP', jumpReason);
        notifyAntiCheatLine('gps_teleport_jump', jumpReason, {
            lat,
            lng,
            speed_kmh: Number(speedKmh.toFixed(1)),
            accuracy: cleanAcc
        });
        return { allowDistance: false, segmentKm: 0 };
    }

    antiCheatTripState.lastPoint = currentPoint;
    antiCheatTripState.rawTrackPoints.push({ lat, lng, ts: nowMs, acc: cleanAcc });

    if (distMeters >= 3 && dtSec >= 1) {
        antiCheatTripState.totalSegments += 1;
        if (speedKmh > ANTI_CHEAT_CONFIG.maxSegmentSpeedKmh) {
            antiCheatTripState.highSpeedSegments += 1;
            if (antiCheatTripState.highSpeedSegments >= ANTI_CHEAT_CONFIG.maxVehicleFlagsToBlock) {
                const speedReason = `ตรวจพบความเร็วช่วงสั้น ๆ สูงผิดปกติ (${speedKmh.toFixed(1)} กม./ชม. จำนวน ${antiCheatTripState.highSpeedSegments} ช่วง)`;
                addAntiCheatFlag('HIGH_SEGMENT_SPEED', speedReason);
                notifyAntiCheatLine('high_segment_speed', speedReason, {
                    lat,
                    lng,
                    speed_kmh: Number(speedKmh.toFixed(1)),
                    high_speed_segments: antiCheatTripState.highSpeedSegments
                });
            }
        }
    }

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

async function syncSensorSummaryToJourney(journeyId, sensorSummary) {
    const client = (typeof getSupabaseClient === 'function' ? getSupabaseClient() : null)
        || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
    if (!journeyId || !sensorSummary || typeof sensorSummary !== 'object' || !client) return;

    const updatePayload = {};
    const avgHr = sensorSummary.avg_heart_rate ?? sensorSummary.heart_rate;
    if (typeof avgHr === 'number' && Number.isFinite(avgHr)) {
        updatePayload.avg_heart_rate = avgHr;
    }
    if (typeof sensorSummary.cadence === 'number' && Number.isFinite(sensorSummary.cadence)) {
        updatePayload.cadence = sensorSummary.cadence;
    }
    const skinTemp = sensorSummary.skin_temp_avg ?? sensorSummary.skin_temp;
    if (typeof skinTemp === 'number' && Number.isFinite(skinTemp)) {
        updatePayload.skin_temp_avg = skinTemp;
    }
    const spo2 = sensorSummary.spo2_avg ?? sensorSummary.spo2;
    if (typeof spo2 === 'number' && Number.isFinite(spo2)) {
        updatePayload.spo2_avg = spo2;
    }
    if (typeof sensorSummary.hrv_ms === 'number' && Number.isFinite(sensorSummary.hrv_ms)) {
        updatePayload.hrv_ms = sensorSummary.hrv_ms;
    }
    const sources = sensorSummary.sensor_sources ?? sensorSummary.sources;
    if (sources && typeof sources === 'object') {
        updatePayload.sensor_sources = sources;
    }

    if (Object.keys(updatePayload).length === 0) return;

    try {
        await client
            .from('journeys')
            .update(updatePayload)
            .eq('id', journeyId);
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
    if (!currentUser || !supabaseClient) return null;

    const recorded = getRecordedTrackPoints();
    const pointsPayload = recorded.length > 0
        ? recorded
        : (Array.isArray(fallbackPoints) ? fallbackPoints : []).map((pt, idx) => ({
            lat: Number(pt?.[0]),
            lng: Number(pt?.[1]),
            ts: Date.now() - ((fallbackPoints.length - idx) * 2000),
            acc: null
        })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

    const { data, error } = await supabaseClient.rpc('submit_validated_journey', {
        p_points: pointsPayload,
        p_steps: Math.max(0, Math.floor(Number(stepsCount) || 0)),
        p_started_at: startedAtISO || new Date().toISOString(),
        p_ended_at: endedAtISO || new Date().toISOString(),
        p_client_claimed_captured: Boolean(claimedCaptured)
    });

    if (error) {
        console.error('submit_validated_journey RPC error:', error);
        throw error;
    }

    if (data?.journey_id && sensorSummary) {
        await syncSensorSummaryToJourney(data.journey_id, sensorSummary);
    }

    // ดึงยอด points, xp, level ล่าสุดจาก profiles หลังหลังบ้านอัปเดตเสร็จ
    const { data: freshProfile } = await supabaseClient
        .from('profiles')
        .select('points, xp, level')
        .eq('id', currentUser.id)
        .maybeSingle();

    if (freshProfile && typeof currentProfile === 'object' && currentProfile) {
        currentProfile.points = Number(freshProfile.points) || 0;
        currentProfile.xp = Number(freshProfile.xp) || 0;
        currentProfile.level = Number(freshProfile.level) || 1;
        if (typeof updateProfileUI === 'function') {
            updateProfileUI();
        }
    }

    if (data && typeof showToast === 'function') {
        if (!data.passed) {
            await notifyRejectedJourneyToInbox(data, {
                startedAtISO,
                endedAtISO,
                stepsCount
            });
            notifyAntiCheatLine(
                'journey_rejected',
                (Array.isArray(antiCheatTripState.reasons) && antiCheatTripState.reasons.join(', ')) || 'ไม่ผ่านการตรวจสอบเส้นทาง/ความเร็ว',
                {
                    flags: antiCheatTripState.flags,
                    awarded_points: Number(data.awarded_points) || 0,
                    steps: Math.max(0, Math.floor(Number(stepsCount) || 0))
                }
            );
            showToast('⚠️ รอบนี้เข้าข่ายพิกัด/ความเร็วผิดปกติ ระบบงดนับพอยต์และ XP ชั่วคราว');
        } else if ((Number(data.awarded_points) || 0) > 0) {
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

    const journeyId = data?.journey_id || null;
    let antiCheatLogId = data?.anti_cheat_log_id || data?.log_id || null;

    if (!antiCheatLogId && journeyId && typeof supabaseClient !== 'undefined' && supabaseClient) {
        try {
            const { data: logRow } = await supabaseClient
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
    const distText = Number.isFinite(distKm) ? distKm.toFixed(2) : (Number(totalDistance) || 0).toFixed(2);
    const safeSteps = Math.max(0, Math.floor(Number(stepsCount) || 0)).toLocaleString();

    const message = [
        `เวลาเกิดเหตุ: ${eventTimeText} น.`,
        `สถานะ: ไม่ผ่านเกณฑ์ / พบความผิดปกติ (งดนับพอยต์และ XP ชั่วคราว)`,
        `รายละเอียด: ${reasonText}`,
        `ระยะทาง/ก้าวที่บันทึก: ${distText} กม. / ${safeSteps} ก้าว`,
        metaTags
    ].filter(Boolean).join('\n');

    await createAppNotification({
        targetUserId: currentUser?.id || null,
        title: '⚠️ ทริปไม่ผ่านเกณฑ์ / พบความผิดปกติ',
        message,
        category: 'appeal',
        dedupeKey: journeyId ? `APPEAL_JOURNEY:${journeyId}` : `APPEAL_TIME:${endedAtISO || ''}`,
        dedupeWindowMinutes: 60
    });
}