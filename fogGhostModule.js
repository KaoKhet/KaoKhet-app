// ==========================================
// 🌫️ fogGhostModule.js — ระบบหมอกสำรวจ (Fog of War) รองรับ ตัวเอง + เพื่อน + แคลน
// ==========================================

let fogLayerGroup = null;
let isFogOfWarActive = true; // เปิดใช้งานหมอกสำรวจเป็นค่าเริ่มต้น
let fogRefreshTimer = null;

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

    for (const row of journeys) {
        const ownerZone = row?.user_id ? zoneMap[row.user_id] : null;
        const coords = Array.isArray(row?.path_coordinates) ? row.path_coordinates : [];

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
                source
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
            .select('user_id, path_coordinates')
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
                source: 'self'
            });
        }
    }

    // 2. เส้นทางที่กำลังเดินอยู่ในรอบปัจจุบัน
    if (typeof pathCoordinates !== 'undefined' && Array.isArray(pathCoordinates)) {
        for (let i = pathCoordinates.length - 1; i >= 0; i--) {
            const pt = pathCoordinates[i];
            if (Array.isArray(pt) && pt.length >= 2) {
                const lat = Number(pt[0]);
                const lng = Number(pt[1]);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
                if (typeof isPointInsidePrivacyZone === 'function' && isPointInsidePrivacyZone(lat, lng)) continue;
                entries.push({
                    latLng: [lat, lng],
                    radius: FOG_CLEAR_RADII.self,
                    source: 'self'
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

    // 4. เส้นทางของเพื่อน (เปิดพื้นที่ที่เพื่อนทำภารกิจ/เดินทางในต่างถิ่น)
    if (friendIds.length > 0) {
        const friendJourneys = await fetchJourneysForUserIds(client, friendIds, 120);
        entries.push(...collectExploredEntriesFromJourneys(friendJourneys, 'friend', zoneMap));
    }

    // 5. เส้นทางของสมาชิกในแคลนเดียวกัน (เปิดพื้นที่เครือข่ายสำรวจของแคลน)
    if (clanMemberIds.length > 0) {
        const clanJourneys = await fetchJourneysForUserIds(client, clanMemberIds, 150);
        entries.push(...collectExploredEntriesFromJourneys(clanJourneys, 'clan', zoneMap));
    }

    return entries;
}

function buildWorldOuterRing(exploredEntries) {
    let minLat = -85;
    let maxLat = 85;
    let minLng = -180;
    let maxLng = 180;

    if (Array.isArray(exploredEntries) && exploredEntries.length > 0) {
        for (const item of exploredEntries) {
            const [lat, lng] = item.latLng || [];
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            if (lat - 1 < minLat) minLat = Math.max(-85, lat - 1);
            if (lat + 1 > maxLat) maxLat = Math.min(85, lat + 1);
            if (lng - 1 < minLng) minLng = Math.max(-180, lng - 1);
            if (lng + 1 > maxLng) maxLng = Math.min(180, lng + 1);
        }
    }

    return [
        [maxLat, minLng],
        [maxLat, maxLng],
        [minLat, maxLng],
        [minLat, minLng]
    ];
}

function sampleExploredEntries(exploredEntries, minSpacingMeters = 35, maxPoints = 260) {
    if (typeof map === 'undefined' || !map) return [];
    const sampled = [];

    for (const item of exploredEntries) {
        const pt = item.latLng;
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const tooClose = sampled.some((s) => map.distance(s.latLng, pt) < minSpacingMeters);
        if (!tooClose) {
            sampled.push({
                latLng: pt,
                radius: item.radius || FOG_CLEAR_RADII.self,
                source: item.source || 'self'
            });
        }
        if (sampled.length >= maxPoints) break;
    }

    return sampled;
}

function buildFogMaskPolygon(sampledEntries) {
    if (typeof map === 'undefined' || !map || typeof L === 'undefined') return null;

    const outerRing = buildWorldOuterRing(sampledEntries);

    if (!Array.isArray(sampledEntries) || sampledEntries.length === 0) {
        return L.polygon(outerRing, {
            color: '#1e293b',
            fillColor: '#0f172a',
            fillOpacity: 0.78,
            weight: 0,
            interactive: false
        });
    }

    // เจาะรูเปิดหมอก (hole) รอบจุดที่สำรวจแล้วตามแหล่ง (ตัวเอง / เพื่อน / แคลน)
    const holes = sampledEntries.map((item) => {
        const [lat, lng] = item.latLng;
        const clearRadiusMeters = item.radius || FOG_CLEAR_RADII.self;
        const rLat = clearRadiusMeters / 111320;
        const rLng = clearRadiusMeters / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
        const ring = [];
        const stepsCount = 16;
        for (let i = stepsCount - 1; i >= 0; i--) {
            const angle = (i / stepsCount) * Math.PI * 2;
            ring.push([lat + rLat * Math.sin(angle), lng + rLng * Math.cos(angle)]);
        }
        return ring;
    });

    return L.polygon([outerRing, ...holes], {
        color: '#1e293b',
        fillColor: '#0f172a',
        fillOpacity: 0.78,
        weight: 0,
        interactive: false
    });
}

function getSourceRingStyle(source) {
    if (source === 'friend') {
        return { color: '#34d399', fillColor: '#34d399' }; // เขียวมรกตสำหรับโซนเพื่อน
    }
    if (source === 'clan') {
        return { color: '#fbbf24', fillColor: '#fbbf24' }; // ทองสำหรับโซนแคลน
    }
    return { color: '#38bdf8', fillColor: '#38bdf8' };     // ฟ้าสำหรับโซนของฉัน
}

async function renderFogOfWarLayer() {
    if (typeof map === 'undefined' || !map || typeof L === 'undefined') return;

    if (!fogLayerGroup) {
        fogLayerGroup = L.layerGroup();
    } else {
        fogLayerGroup.clearLayers();
    }

    if (!isFogOfWarActive) {
        if (map.hasLayer(fogLayerGroup)) {
            map.removeLayer(fogLayerGroup);
        }
        return;
    }

    const rawEntries = await fetchExploredEntriesFromSupabase();
    const sampled = sampleExploredEntries(rawEntries, 35, 260);

    const fogPoly = buildFogMaskPolygon(sampled);
    if (fogPoly) {
        fogLayerGroup.addLayer(fogPoly);
    }

    // วาดขอบเขตที่เปิดหมอกแล้ว แยกโทนสีอ่อน ๆ ตามแหล่ง (ตัวเอง / เพื่อน / แคลน)
    sampled.slice(0, 140).forEach((item) => {
        const [lat, lng] = item.latLng;
        const style = getSourceRingStyle(item.source);
        L.circle([lat, lng], {
            radius: item.radius || FOG_CLEAR_RADII.self,
            color: style.color,
            weight: 1,
            opacity: 0.25,
            fillColor: style.fillColor,
            fillOpacity: 0.04,
            interactive: false
        }).addTo(fogLayerGroup);
    });

    if (!map.hasLayer(fogLayerGroup)) {
        fogLayerGroup.addTo(map);
    }
}

async function initDefaultFogOfWar() {
    isFogOfWarActive = true;
    await renderFogOfWarLayer();
}

async function toggleFogOfWar() {
    isFogOfWarActive = !isFogOfWarActive;
    if (typeof isFogActive !== 'undefined') {
        isFogActive = isFogOfWarActive;
    }

    if (!isFogOfWarActive) {
        if (fogLayerGroup && typeof map !== 'undefined' && map && map.hasLayer(fogLayerGroup)) {
            map.removeLayer(fogLayerGroup);
        }
        if (typeof showToast === 'function') showToast('ปิดหมอกสำรวจชั่วคราว');
        return;
    }

    if (typeof showToast === 'function') {
        showToast('🌫️ กำลังอัปเดตพื้นที่สำรวจจากตัวคุณ เพื่อน และแคลน...');
    }
    await renderFogOfWarLayer();
    if (typeof showToast === 'function') {
        showToast('🌫️ เปิดใช้งานหมอกสำรวจพื้นที่แล้ว');
    }
}

function scheduleFogRefresh(delayMs = 400) {
    if (!isFogOfWarActive) return;
    if (fogRefreshTimer) clearTimeout(fogRefreshTimer);
    fogRefreshTimer = setTimeout(() => {
        fogRefreshTimer = null;
        renderFogOfWarLayer();
    }, delayMs);
}