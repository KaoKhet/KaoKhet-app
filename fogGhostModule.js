// ==========================================
// 🌫️ fogGhostModule.js — ระบบหมอกสำรวจ (Fog of War) Canvas Overlay รองรับ ตัวเอง + เพื่อน + แคลน
// ==========================================

let fogCanvasEl = null;
let fogCanvasCtx = null;
let fogMapBound = false;
let isFogOfWarActive = true; // เปิดใช้งานหมอกสำรวจเป็นค่าเริ่มต้น
let fogRefreshTimer = null;
let fogFetchInFlight = false;
let cachedExploredEntries = [];
let lastFogDataSignature = '';
let lastFogDrawKey = '';

const FOG_CLEAR_RADII = {
    self: 100,   // รัศมีเปิดหมอกรอบจุดของตัวเอง (เมตร)
    friend: 90,  // รัศมีเปิดหมอกรอบจุดที่เพื่อนไปสำรวจ (เมตร)
    clan: 110    // รัศมีเปิดหมอกรอบจุดที่สมาชิกแคลนไปสำรวจ (เมตร)
};

function getFogClient() {
    return (typeof supabaseClient !== 'undefined' && supabaseClient) ? supabaseClient : null;
}

async function resolveFogUserId() {
    if (typeof currentUser !== 'undefined' && currentUser?.id) return currentUser.id;
    if (typeof ensureCurrentUser === 'function') {
        try {
            await ensureCurrentUser();
            if (typeof currentUser !== 'undefined' && currentUser?.id) return currentUser.id;
        } catch (_) { }
    }
    const client = getFogClient();
    if (client?.auth) {
        try {
            const { data } = await client.auth.getSession();
            return data?.session?.user?.id || null;
        } catch (_) { }
    }
    return null;
}

function getCurrentLivePositionPoint() {
    if (typeof lastPosition !== 'undefined' && lastPosition) {
        const lat = Number(lastPosition.lat);
        const lng = Number(lastPosition.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            return [lat, lng];
        }
    }
    if (typeof userMarker !== 'undefined' && userMarker && typeof userMarker.getLatLng === 'function') {
        const ll = userMarker.getLatLng();
        if (ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng)) {
            return [ll.lat, ll.lng];
        }
    }
    return null;
}

function isPointInsideCustomPrivacyZone(lat, lng, zone) {
    if (!zone || !zone.enabled) return false;
    const zLat = Number(zone.lat);
    const zLng = Number(zone.lng);
    const radius = Number(zone.radiusMeters) > 0 ? Number(zone.radiusMeters) : 150;
    if (!Number.isFinite(zLat) || !Number.isFinite(zLng)) return false;
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return false;

    if (typeof map !== 'undefined' && map && typeof map.distance === 'function') {
        return map.distance([Number(lat), Number(lng)], [zLat, zLng]) <= radius;
    }
    if (typeof L !== 'undefined' && L.latLng) {
        return L.latLng(Number(lat), Number(lng)).distanceTo(L.latLng(zLat, zLng)) <= radius;
    }
    return false;
}

async function fetchPrivacyZonesMap(userIds = []) {
    const client = getFogClient();
    const zoneMap = {};
    const cleanIds = [...new Set((userIds || []).filter(Boolean))];
    if (!client || cleanIds.length === 0) return zoneMap;

    try {
        const { data, error } = await client
            .from('profiles')
            .select('id, privacy_zone_enabled, privacy_zone_lat, privacy_zone_lng, privacy_zone_radius')
            .in('id', cleanIds);

        if (!error && Array.isArray(data)) {
            for (const row of data) {
                zoneMap[row.id] = {
                    enabled: Boolean(row.privacy_zone_enabled),
                    lat: row.privacy_zone_lat !== null && row.privacy_zone_lat !== undefined ? Number(row.privacy_zone_lat) : null,
                    lng: row.privacy_zone_lng !== null && row.privacy_zone_lng !== undefined ? Number(row.privacy_zone_lng) : null,
                    radiusMeters: Number(row.privacy_zone_radius) > 0 ? Number(row.privacy_zone_radius) : 150
                };
            }
        }
    } catch (_) { }

    return zoneMap;
}

function collectExploredEntriesFromJourneys(journeys = [], source = 'self', zoneMap = {}) {
    const entries = [];
    const radius = FOG_CLEAR_RADII[source] || 100;

    for (let jIdx = 0; jIdx < journeys.length; jIdx++) {
        const row = journeys[jIdx];
        const ownerZone = row?.user_id ? zoneMap[row.user_id] : null;
        const coords = Array.isArray(row?.path_coordinates) ? row.path_coordinates : [];
        const trackKey = `${source}_${row?.id ?? jIdx}_${row?.user_id ?? ''}`;

        for (const pt of coords) {
            let lat = null;
            let lng = null;

            if (Array.isArray(pt) && pt.length >= 2) {
                lat = Number(pt[0]);
                lng = Number(pt[1]);
            } else if (pt && typeof pt === 'object') {
                lat = Number(pt.lat);
                lng = Number(pt.lng);
            }

            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

            if (source === 'self' && typeof isPointInsidePrivacyZone === 'function') {
                if (isPointInsidePrivacyZone(lat, lng)) continue;
            }
            if (ownerZone && isPointInsideCustomPrivacyZone(lat, lng, ownerZone)) {
                continue;
            }

            entries.push({
                latLng: [lat, lng],
                radius,
                source,
                trackKey
            });
        }
    }

    return entries;
}

async function resolveFriendUserIds(client, myId) {
    if (Array.isArray(typeof cachedAcceptedFriends !== 'undefined' ? cachedAcceptedFriends : null) && cachedAcceptedFriends.length > 0) {
        return [...new Set(cachedAcceptedFriends.map((f) => f.friendUserId).filter(Boolean))];
    }
    if (typeof refreshFriendLists === 'function') {
        try {
            await refreshFriendLists();
            if (Array.isArray(typeof cachedAcceptedFriends !== 'undefined' ? cachedAcceptedFriends : null)) {
                return [...new Set(cachedAcceptedFriends.map((f) => f.friendUserId).filter(Boolean))];
            }
        } catch (_) { }
    }
    if (!client || !myId) return [];

    try {
        const { data, error } = await client
            .from('friendships')
            .select('user_id, friend_id, status')
            .eq('status', 'accepted')
            .or(`user_id.eq.${myId},friend_id.eq.${myId}`);

        if (error || !Array.isArray(data)) return [];
        return [...new Set(
            data.map((r) => (r.user_id === myId ? r.friend_id : r.user_id)).filter(Boolean)
        )];
    } catch (_) {
        return [];
    }
}

async function resolveClanMemberUserIds(client, myId) {
    let clanId = null;
    if (typeof userClanMembership !== 'undefined' && userClanMembership?.clan_id) {
        clanId = userClanMembership.clan_id;
    } else if (typeof initClanSystem === 'function' && client && myId) {
        try {
            await initClanSystem();
            if (typeof userClanMembership !== 'undefined' && userClanMembership?.clan_id) {
                clanId = userClanMembership.clan_id;
            }
        } catch (_) { }
    }

    if (!client || !clanId) return [];

    try {
        const { data, error } = await client
            .from('clan_members')
            .select('user_id')
            .eq('clan_id', clanId);

        if (error || !Array.isArray(data)) return [];
        return [...new Set(data.map((m) => m.user_id).filter((id) => id && id !== myId))];
    } catch (_) {
        return [];
    }
}

async function fetchJourneysForUserIds(client, userIds = [], limitPerBatch = 120) {
    const cleanIds = [...new Set((userIds || []).filter(Boolean))];
    if (!client || cleanIds.length === 0) return [];

    try {
        const { data, error } = await client
            .from('journeys')
            .select('id, user_id, path_coordinates')
            .in('user_id', cleanIds)
            .order('started_at', { ascending: false })
            .limit(limitPerBatch);

        if (error || !Array.isArray(data)) return [];
        return data;
    } catch (_) {
        return [];
    }
}

async function fetchExploredEntriesFromSupabase() {
    const entries = [];
    const client = getFogClient();
    const myId = await resolveFogUserId();

    // 1. ตำแหน่งปัจจุบันของผู้เล่น (เปิดรอบตัวทันทีแม้ยังไม่เคยเดิน)
    const livePt = getCurrentLivePositionPoint();
    if (livePt) {
        const hiddenBySelfZone = (typeof isPointInsidePrivacyZone === 'function')
            ? isPointInsidePrivacyZone(livePt[0], livePt[1])
            : false;
        if (!hiddenBySelfZone) {
            entries.push({
                latLng: livePt,
                radius: FOG_CLEAR_RADII.self,
                source: 'self',
                trackKey: 'live_self'
            });
        }
    }

    // 2. เส้นทางที่กำลังเดินอยู่ในรอบปัจจุบัน
    if (typeof pathCoordinates !== 'undefined' && Array.isArray(pathCoordinates)) {
        for (let i = 0; i < pathCoordinates.length; i++) {
            const pt = pathCoordinates[i];
            if (Array.isArray(pt) && pt.length >= 2) {
                const lat = Number(pt[0]);
                const lng = Number(pt[1]);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
                if (typeof isPointInsidePrivacyZone === 'function' && isPointInsidePrivacyZone(lat, lng)) continue;
                entries.push({
                    latLng: [lat, lng],
                    radius: FOG_CLEAR_RADII.self,
                    source: 'self',
                    trackKey: 'active_self_run'
                });
            }
        }
    }

    if (!client || !myId) return entries;

    const friendIds = await resolveFriendUserIds(client, myId);
    const clanMemberIds = await resolveClanMemberUserIds(client, myId);
    const allRelatedIds = [...new Set([myId, ...friendIds, ...clanMemberIds])];
    const zoneMap = await fetchPrivacyZonesMap(allRelatedIds);

    // 3. เส้นทางย้อนหลังของตัวเอง
    const myJourneys = await fetchJourneysForUserIds(client, [myId], 120);
    entries.push(...collectExploredEntriesFromJourneys(myJourneys, 'self', zoneMap));

    // 4. เส้นทางของเพื่อน
    if (friendIds.length > 0) {
        const friendJourneys = await fetchJourneysForUserIds(client, friendIds, 120);
        entries.push(...collectExploredEntriesFromJourneys(friendJourneys, 'friend', zoneMap));
    }

    // 5. เส้นทางของสมาชิกในแคลนเดียวกัน
    if (clanMemberIds.length > 0) {
        const clanJourneys = await fetchJourneysForUserIds(client, clanMemberIds, 150);
        entries.push(...collectExploredEntriesFromJourneys(clanJourneys, 'clan', zoneMap));
    }

    return entries;
}

function metersToScreenRadiusPx(lat, lng, radiusMeters) {
    if (typeof map === 'undefined' || !map || typeof map.latLngToContainerPoint !== 'function') {
        return 60;
    }
    const centerPt = map.latLngToContainerPoint([lat, lng]);
    const rLat = radiusMeters / 111320;
    const edgePt = map.latLngToContainerPoint([lat + rLat, lng]);
    const px = Math.hypot(edgePt.x - centerPt.x, edgePt.y - centerPt.y);
    return Math.max(8, px);
}

function ensureFogCanvas() {
    if (typeof map === 'undefined' || !map || typeof map.getContainer !== 'function') return null;
    const container = map.getContainer();
    const targetParent = (typeof map.getPanes === 'function' && map.getPanes()?.overlayPane) || container;
    if (!targetParent) return null;

    if (!fogCanvasEl) {
        fogCanvasEl = document.createElement('canvas');
        fogCanvasEl.id = 'kaokhet-fog-canvas';
        fogCanvasEl.style.position = 'absolute';
        fogCanvasEl.style.top = '0';
        fogCanvasEl.style.left = '0';
        fogCanvasEl.style.width = '100%';
        fogCanvasEl.style.height = '100%';
        fogCanvasEl.style.pointerEvents = 'none';
        fogCanvasEl.style.zIndex = '400';
        fogCanvasCtx = fogCanvasEl.getContext('2d');
    }

    if (fogCanvasEl.parentElement !== container) {
        container.appendChild(fogCanvasEl);
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || container.clientWidth || 1));
    const cssH = Math.max(1, Math.round(rect.height || container.clientHeight || 1));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);

    if (fogCanvasEl.width !== targetW || fogCanvasEl.height !== targetH) {
        fogCanvasEl.width = targetW;
        fogCanvasEl.height = targetH;
    }

    fogCanvasEl.style.display = isFogOfWarActive ? 'block' : 'none';
    return { ctx: fogCanvasCtx, cssW, cssH, dpr };
}

function bindFogMapEvents() {
    if (fogMapBound || typeof map === 'undefined' || !map || typeof map.on !== 'function') return;
    fogMapBound = true;

    const redrawOnViewportChange = () => {
        if (!isFogOfWarActive) return;
        drawFogCanvasFromCache(cachedExploredEntries, false);
    };

    map.on('move', redrawOnViewportChange);
    map.on('zoom', redrawOnViewportChange);
    map.on('moveend', redrawOnViewportChange);
    map.on('zoomend', redrawOnViewportChange);
    map.on('resize', () => {
        if (!isFogOfWarActive) return;
        drawFogCanvasFromCache(cachedExploredEntries, true);
    });
}

function buildFogDataSignature(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return 'empty';
    const first = entries[0].latLng.map((n) => Number(n).toFixed(4)).join(',');
    const last = entries[entries.length - 1].latLng.map((n) => Number(n).toFixed(4)).join(',');
    return `${entries.length}|${first}|${last}`;
}

function drawFogCanvasFromCache(entries = [], force = false) {
    if (!isFogOfWarActive) {
        if (fogCanvasEl) fogCanvasEl.style.display = 'none';
        return;
    }

    const setup = ensureFogCanvas();
    if (!setup || !setup.ctx || typeof map === 'undefined' || !map) return;

    const { ctx, cssW, cssH, dpr } = setup;
    const center = map.getCenter ? map.getCenter() : null;
    const zoom = map.getZoom ? map.getZoom() : 0;
    const dataSig = buildFogDataSignature(entries);
    const drawKey = `${cssW}x${cssH}@${dpr}|z:${zoom}|c:${center ? `${center.lat.toFixed(5)},${center.lng.toFixed(5)}` : ''}|d:${dataSig}`;

    if (!force && drawKey === lastFogDrawKey) return;
    lastFogDrawKey = drawKey;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // 1. วาดแผ่นหมอกทึบคลุมพื้นที่บนหน้าจอ 1 ชั้น
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. ลบหมอกออก ("destination-out") ตามแถบเส้นทางและรัศมีของแต่ละจุด (ไม่ซ้อนลายตาราง)
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 1)';
    ctx.strokeStyle = 'rgba(0, 0, 0, 1)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const groupedByTrack = new Map();
    for (const item of entries) {
        const [lat, lng] = item.latLng || [];
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const pt = map.latLngToContainerPoint([lat, lng]);
        const radiusPx = metersToScreenRadiusPx(lat, lng, item.radius || FOG_CLEAR_RADII.self);
        const key = item.trackKey || item.source || 'default';

        if (!groupedByTrack.has(key)) {
            groupedByTrack.set(key, []);
        }
        groupedByTrack.get(key).push({ x: pt.x, y: pt.y, radiusPx });
    }

    for (const trackPts of groupedByTrack.values()) {
        if (!Array.isArray(trackPts) || trackPts.length === 0) continue;

        // ลากเส้นเชื่อมจุดในเส้นทางเดียวกันเพื่อเปิดหมอกเป็นแถบต่อเนื่อง
        if (trackPts.length >= 2) {
            for (let i = 0; i < trackPts.length - 1; i++) {
                const a = trackPts[i];
                const b = trackPts[i + 1];
                const avgRadius = (a.radiusPx + b.radiusPx) * 0.5;
                ctx.lineWidth = Math.max(16, avgRadius * 2);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
            }
        }

        // ปิดหัว-ท้ายด้วยวงกลมรัศมีเต็มตามจุดสำรวจ
        for (const p of trackPts) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radiusPx, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    ctx.restore();
}

async function renderFogOfWarLayer(forceRedraw = false) {
    if (typeof map === 'undefined' || !map) return;
    bindFogMapEvents();

    if (!isFogOfWarActive) {
        lastFogDrawKey = '';
        if (fogCanvasEl) fogCanvasEl.style.display = 'none';
        if (typeof refreshSocialAvatarsOnMap === 'function') {
            refreshSocialAvatarsOnMap();
        }
        return;
    }

    if (fogFetchInFlight && !forceRedraw) {
        drawFogCanvasFromCache(cachedExploredEntries, false);
        if (typeof refreshSocialAvatarsOnMap === 'function') {
            refreshSocialAvatarsOnMap();
        }
        return;
    }

    fogFetchInFlight = true;
    try {
        const rawEntries = await fetchExploredEntriesFromSupabase();
        const nextDataSig = buildFogDataSignature(rawEntries);
        cachedExploredEntries = rawEntries;
        const shouldRedraw = forceRedraw || nextDataSig !== lastFogDataSignature;
        lastFogDataSignature = nextDataSig;
        drawFogCanvasFromCache(cachedExploredEntries, shouldRedraw);
        if (typeof refreshSocialAvatarsOnMap === 'function') {
            await refreshSocialAvatarsOnMap();
        }
    } finally {
        fogFetchInFlight = false;
    }
}

async function initDefaultFogOfWar() {
    isFogOfWarActive = true;
    await renderFogOfWarLayer(true);
}

async function toggleFogOfWar() {
    isFogOfWarActive = !isFogOfWarActive;
    if (typeof isFogActive !== 'undefined') {
        isFogActive = isFogOfWarActive;
    }

    if (!isFogOfWarActive) {
        lastFogDrawKey = '';
        if (fogCanvasEl) fogCanvasEl.style.display = 'none';
        if (typeof showToast === 'function') showToast('ปิดหมอกสำรวจชั่วคราว');
        return;
    }

    if (typeof showToast === 'function') {
        showToast('🌫️ กำลังอัปเดตพื้นที่สำรวจจากตัวคุณ เพื่อน และแคลน...');
    }
    await renderFogOfWarLayer(true);
    if (typeof showToast === 'function') {
        showToast('🌫️ เปิดใช้งานหมอกสำรวจพื้นที่แล้ว');
    }
}

function scheduleFogRefresh(delayMs = 800) {
    if (!isFogOfWarActive) return;
    if (fogRefreshTimer) clearTimeout(fogRefreshTimer);
    fogRefreshTimer = setTimeout(() => {
        fogRefreshTimer = null;
        renderFogOfWarLayer(false);
    }, delayMs);
}