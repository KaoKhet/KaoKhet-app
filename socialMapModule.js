// ==========================================
// 👥 ระบบแสดงอวาตาร์ตัวเอง + เพื่อน + คนในแคลนบนแผนที่ & การ์ดข้อมูลลอยเหนือหมอก
// ==========================================
let socialAvatarsLayerGroup = null;
let isSocialAvatarsLoading = false;
let pendingSocialAvatarsRefresh = false;
const SOCIAL_AVATAR_VISIBLE_RADIUS_METERS = 3000;

let selfAvatarMarker = null;
let selfVisibilityCircle = null;
const peerAvatarMarkers = new Map();

function escapeSocialHtml(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function getClanThemeColor(clanName) {
    const key = String(clanName || '').toLowerCase();
    if (key.includes('blue') || key.includes('ฟ้า') || key.includes('น้ำเงิน')) return '#3b82f6';
    if (key.includes('red') || key.includes('แดง')) return '#ef4444';
    if (key.includes('gold') || key.includes('yellow') || key.includes('ทอง')) return '#f59e0b';
    return '#22c55e';
}

function ensureAvatarInfoCard() {
    let card = document.getElementById('kaokhet-avatar-info-card');
    if (!card) {
        card = document.createElement('div');
        card.id = 'kaokhet-avatar-info-card';
        card.style.cssText = [
            'position:fixed',
            'left:50%',
            'top:120px',
            'transform:translateX(-50%)',
            'width:min(86vw,290px)',
            'background:#0f172a',
            'color:#f8fafc',
            'border:1.5px solid rgba(148,163,184,0.45)',
            'border-radius:14px',
            'padding:11px 13px',
            'box-shadow:0 12px 28px rgba(0,0,0,0.45)',
            'z-index:2500',
            'display:none',
            'font-family:inherit'
        ].join(';');
        document.body.appendChild(card);
    }
    return card;
}

function positionAvatarInfoCardNearLatLng(card, latLng) {
    const mapEl = document.getElementById('map');
    if (!card || !mapEl || typeof map === 'undefined' || !map || !latLng) return;

    const mapRect = mapEl.getBoundingClientRect();
    const pt = map.latLngToContainerPoint(latLng);
    const cardWidth = Math.min(window.innerWidth * 0.86, 290);
    const cardHeight = 135;

    const rawCenterX = mapRect.left + pt.x;
    const clampedCenterX = Math.max(
        cardWidth / 2 + 12,
        Math.min(window.innerWidth - cardWidth / 2 - 12, rawCenterX)
    );

    const maxBottomY = window.innerHeight - 235;
    let targetTop = mapRect.top + pt.y - cardHeight - 28;
    if (targetTop < mapRect.top + 12) {
        targetTop = mapRect.top + pt.y + 34;
    }
    targetTop = Math.max(16, Math.min(maxBottomY, targetTop));

    card.style.left = `${Math.round(clampedCenterX)}px`;
    card.style.top = `${Math.round(targetTop)}px`;
    card.style.transform = 'translateX(-50%)';
}

function resolvePopupClanFrameSrc(explicitFrameSrc = '') {
    if (explicitFrameSrc) return explicitFrameSrc;

    // 1. ลำดับแรก: กรอบโปรไฟล์ส่วนตัว (ถ้ากำลังสวมใส่อยู่)
    if (typeof resolveActiveProfileFrameAsset === 'function') {
        const activeProfileFrame = resolveActiveProfileFrameAsset();
        if (activeProfileFrame && typeof activeProfileFrame === 'object' && activeProfileFrame.src) {
            return activeProfileFrame.src;
        }
        if (typeof activeProfileFrame === 'string' && activeProfileFrame) {
            return activeProfileFrame;
        }
    }

    if (typeof resolveActivePersonalFrameAsset === 'function') {
        const personalSrc = resolveActivePersonalFrameAsset();
        if (personalSrc) return personalSrc;
    }

    // 2. ลำดับถัดมา: กรอบประจำแคลน
    if (typeof resolveActiveClanFrameAsset === 'function') {
        return resolveActiveClanFrameAsset() || '';
    }

    if (typeof getActiveEquippedClanFrameTier === 'function' && typeof getClanFramePathByTier === 'function') {
        const tier = getActiveEquippedClanFrameTier();
        return tier ? (getClanFramePathByTier(tier) || '') : '';
    }

    const mem = (typeof userClanMembership !== 'undefined' && userClanMembership)
        ? userClanMembership
        : (typeof window !== 'undefined' ? window.userClanMembership : null);
    const tier = Number(mem?.equipped_clan_frame_tier) || 0;
    if (mem?.clan && tier >= 1 && tier <= 4) {
        return `assets-frames-clan/clan-${tier}.png`;
    }

    return '';
}

function showAvatarInfoCard({
    title,
    subtitle,
    detail,
    meta,
    borderColor = '#22c55e',
    latLng = null,
    avatarUrl = '',
    clanLabel = '',
    frameSrc = '',
    targetUserId = ''
}) {
    const card = ensureAvatarInfoCard();
    card.style.borderColor = borderColor;

    const resolvedFrameSrc = resolvePopupClanFrameSrc(frameSrc);
    const safeTitle = escapeSocialHtml(title || 'นักสำรวจ');
    const fallbackInitial = safeTitle.trim().charAt(0).toUpperCase() || '🧭';
    const avatarThumbHtml = avatarUrl
        ? `<img src="${escapeSocialHtml(avatarUrl)}" alt="${safeTitle}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
       <span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;font-weight:800;font-size:13px;color:#fff;">${fallbackInitial}</span>`
        : `<span style="display:flex;width:100%;height:100%;align-items:center;justify-content:center;font-weight:800;font-size:13px;color:#fff;">${fallbackInitial}</span>`;

    const clanBadgeHtml = clanLabel
        ? `<span style="display:inline-block;margin-top:4px;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(255,255,255,0.08);color:#e2e8f0;border:1px solid ${borderColor};">🛡️ แคลน: ${escapeSocialHtml(clanLabel)}</span>`
        : '';

    const frameOverlayHtml = resolvedFrameSrc
        ? (typeof buildFrameMediaHtml === 'function'
            ? buildFrameMediaHtml(resolvedFrameSrc, {
                alt: 'กรอบโปรไฟล์',
                styleExtra: 'width:136%; height:136%; z-index:2;'
            })
            : (/\.webm(\?.*)?$/i.test(resolvedFrameSrc)
                ? `<video src="${escapeSocialHtml(resolvedFrameSrc)}" autoplay loop muted playsinline style="position:absolute;left:50%;top:50%;width:136%;height:136%;transform:translate(-50%,-50%);object-fit:contain;pointer-events:none;z-index:2;"></video>`
                : `<img src="${escapeSocialHtml(resolvedFrameSrc)}" alt="กรอบโปรไฟล์" style="position:absolute;left:50%;top:50%;width:136%;height:136%;transform:translate(-50%,-50%);object-fit:contain;pointer-events:none;z-index:2;" />`))
        : '';

    const safeTargetUserId = escapeSocialHtml(targetUserId || '');
    const viewProfileBtnHtml = safeTargetUserId
        ? `<div style="margin-top:9px;display:flex;justify-content:flex-end;">
             <button type="button" onclick="hideAvatarInfoCard(); if (typeof openDynamicUserProfileModal === 'function') openDynamicUserProfileModal('${safeTargetUserId}');"
               style="background:#16a34a;color:#ffffff;border:none;border-radius:8px;padding:5px 11px;font-size:11px;font-weight:700;cursor:pointer;">
               ดูโปรไฟล์เต็ม ›
             </button>
           </div>`
        : '';

    card.innerHTML = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
      <div style="display:flex;align-items:flex-start;gap:11px;min-width:0;">
        <div style="position:relative;width:42px;height:42px;flex-shrink:0;display:flex;align-items:center;justify-content:center;margin-top:2px;">
          <div style="width:36px;height:36px;border-radius:50%;background:#1e293b;border:2px solid ${borderColor};overflow:hidden;display:flex;align-items:center;justify-content:center;position:relative;z-index:1;">
            ${avatarThumbHtml}
          </div>
          ${frameOverlayHtml}
        </div>
        <div style="min-width:0;">
          <div style="font-size:10px;font-weight:700;color:#38bdf8;">🧭 ข้อมูลจากอวาตาร์บนแผนที่</div>
          <div style="font-size:11px;font-weight:700;color:#94a3b8;margin-top:1px;">${escapeSocialHtml(subtitle || '')}</div>
          <div style="font-size:15px;font-weight:800;margin-top:2px;color:#fff;word-break:break-word;">${safeTitle}</div>
          ${clanBadgeHtml}
        </div>
      </div>
      <button type="button" onclick="hideAvatarInfoCard()" aria-label="ปิด"
        style="background:rgba(255,255,255,0.1);color:#f8fafc;border:none;border-radius:8px;width:26px;height:26px;font-size:14px;font-weight:700;cursor:pointer;line-height:1;flex-shrink:0;">
        ✕
      </button>
    </div>
    ${detail ? `<div style="margin-top:7px;font-size:12px;color:#e2e8f0;">${escapeSocialHtml(detail)}</div>` : ''}
    ${meta ? `<div style="margin-top:4px;font-size:11px;color:#94a3b8;">${escapeSocialHtml(meta)}</div>` : ''}
    ${viewProfileBtnHtml}
  `;
    card.style.display = 'block';
    positionAvatarInfoCardNearLatLng(card, latLng);
}

function hideAvatarInfoCard() {
    const card = document.getElementById('kaokhet-avatar-info-card');
    if (card) card.style.display = 'none';
}

function buildAvatarBadgeHtml({ avatarUrl, label, borderColor, roleBadge, isSelf = false }) {
    const safeName = escapeSocialHtml(label || 'นักสำรวจ');
    const safeRole = escapeSocialHtml(roleBadge || '');
    const fallbackInitial = safeName.trim().charAt(0).toUpperCase() || '🧭';
    const sizePx = isSelf ? 44 : 38;
    const ringPx = isSelf ? 52 : 44;

    const mediaHtml = avatarUrl
        ? `<img src="${escapeSocialHtml(avatarUrl)}" alt="${safeName}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
       <span style="display:none;width:100%;height:100%;align-items:center;justify-content:center;font-weight:800;font-size:14px;color:#fff;">${fallbackInitial}</span>`
        : `<span style="display:flex;width:100%;height:100%;align-items:center;justify-content:center;font-weight:800;font-size:14px;color:#fff;">${fallbackInitial}</span>`;

    return `
    <div style="position:relative;width:${ringPx}px;height:${ringPx + 14}px;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div style="position:relative;width:${ringPx}px;height:${ringPx}px;display:flex;align-items:center;justify-content:center;">
        <div style="position:absolute;inset:0;border-radius:50%;background:${borderColor};opacity:${isSelf ? '0.24' : '0.16'};"></div>
        <div style="position:relative;width:${sizePx}px;height:${sizePx}px;border-radius:50%;background:#0f172a;border:3px solid ${borderColor};box-shadow:0 4px 12px rgba(0,0,0,0.35);overflow:hidden;">
          ${mediaHtml}
        </div>
        ${safeRole ? `<span style="position:absolute;bottom:-2px;right:1px;background:#0f172a;color:#fff;border:1.5px solid ${borderColor};border-radius:999px;padding:0 4px;font-size:9px;line-height:1.3;font-weight:700;">${safeRole}</span>` : ''}
      </div>
      <div style="margin-top:2px;max-width:86px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(15,23,42,0.86);color:#f8fafc;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;line-height:1.3;">
        ${isSelf ? 'ฉัน' : safeName}
      </div>
    </div>
  `;
}

function extractLatestCoordFromJourney(row) {
    const coords = Array.isArray(row?.path_coordinates) ? row.path_coordinates : [];
    for (let i = coords.length - 1; i >= 0; i--) {
        const pt = coords[i];
        let lat = null;
        let lng = null;
        if (Array.isArray(pt) && pt.length >= 2) {
            lat = Number(pt[0]);
            lng = Number(pt[1]);
        } else if (pt && typeof pt === 'object') {
            lat = Number(pt.lat);
            lng = Number(pt.lng);
        }
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            return {
                lat,
                lng,
                updatedAt: row?.ended_at || row?.started_at || null,
                isCaptured: Boolean(row?.is_captured),
                activityTitle: row?.activity_title || (row?.is_captured ? 'ยึดพื้นที่สำเร็จ' : 'สำรวจเส้นทาง')
            };
        }
    }
    return null;
}

// เจ้าของบัญชีเห็นอวาตาร์ของตัวเองได้เสมอ ส่วนผู้เล่นอื่นจะถูกกรองตามโซนส่วนตัวและการมองเห็นสด
function isAllowedByPrivacy(lat, lng, profileRow, isSelf = false, relation = { isFriend: false, isClan: false }) {
    if (isSelf) return true;

    const visibility = String(profileRow?.live_visibility || 'all').toLowerCase();
    if (visibility === 'hidden') return false;
    if (visibility === 'friends' && !relation.isFriend) return false;
    if (visibility === 'clan' && !relation.isClan) return false;

    if (profileRow && typeof isPointInsideCustomPrivacyZone === 'function') {
        const zone = {
            enabled: Boolean(profileRow.privacy_zone_enabled),
            lat: profileRow.privacy_zone_lat,
            lng: profileRow.privacy_zone_lng,
            radiusMeters: profileRow.privacy_zone_radius
        };
        if (isPointInsideCustomPrivacyZone(lat, lng, zone)) return false;
    }
    return true;
}

async function fetchClansLookup(client) {
    if (!client) return [];
    try {
        const { data, error } = await client
            .from('clans')
            .select('id, name, tag');
        if (!error && Array.isArray(data)) {
            return data;
        }
    } catch (err) {
        console.warn('โหลดตาราง clans ไม่สำเร็จ:', err);
    }
    return [];
}

function resolveClanBadgeText(rawClan, clansList = []) {
    const raw = String(rawClan || '').trim();
    if (!raw || ['none', 'empty', 'null', 'undefined'].includes(raw.toLowerCase())) {
        return '';
    }

    const lower = raw.toLowerCase();
    const matched = clansList.find((c) => {
        const id = String(c?.id || '').toLowerCase();
        const name = String(c?.name || '').toLowerCase();
        const tag = String(c?.tag || '').toLowerCase();
        return id === lower || name === lower || tag === lower || tag.includes(lower);
    });

    if (matched) {
        return matched.tag ? `${matched.name} (${matched.tag})` : matched.name;
    }

    const isColorWord = ['green', 'blue', 'red', 'gold', 'yellow'].includes(lower);
    if (isColorWord && Array.isArray(clansList) && clansList.length > 0) {
        const fallbackClan = clansList[0];
        return fallbackClan.tag ? `${fallbackClan.name} (${fallbackClan.tag})` : fallbackClan.name;
    }

    return raw;
}

async function fetchSocialProfilesMap(client, userIds = []) {
    const cleanIds = [...new Set((userIds || []).filter(Boolean))];
    const profileMap = {};
    if (!client || cleanIds.length === 0) return profileMap;

    try {
        let { data, error } = await client
            .from('profiles')
            .select('id, display_name, avatar_url, clan, level, privacy_zone_enabled, privacy_zone_lat, privacy_zone_lng, privacy_zone_radius, live_visibility')
            .in('id', cleanIds);

        if (error && /live_visibility/i.test(error.message || '')) {
            const fallback = await client
                .from('profiles')
                .select('id, display_name, avatar_url, clan, level, privacy_zone_enabled, privacy_zone_lat, privacy_zone_lng, privacy_zone_radius')
                .in('id', cleanIds);
            data = fallback.data;
            error = fallback.error;
        }

        if (!error && Array.isArray(data)) {
            for (const row of data) {
                profileMap[row.id] = row;
            }
        }
    } catch (err) {
        console.warn('โหลดโปรไฟล์เพื่อน/แคลนไม่สำเร็จ:', err);
    }
    return profileMap;
}

async function refreshSocialAvatarsOnMap(force = false) {
    if (typeof map === 'undefined' || !map || typeof L === 'undefined') return;
    if (isSocialAvatarsLoading) {
        pendingSocialAvatarsRefresh = true;
        return;
    }
    isSocialAvatarsLoading = true;

    try {
        const forceMode = String(force ?? '');
        let retryOnce = forceMode === 'retry';

        do {
            pendingSocialAvatarsRefresh = false;

            if (!socialAvatarsLayerGroup) {
                socialAvatarsLayerGroup = L.layerGroup();
            }
            if (!map.hasLayer(socialAvatarsLayerGroup)) {
                socialAvatarsLayerGroup.addTo(map);
            }

            const client = typeof getFogClient === 'function' ? getFogClient() : supabaseClient;
            const myId = typeof resolveFogUserId === 'function' ? await resolveFogUserId() : (currentUser?.id || null);
            const livePt = typeof getCurrentLivePositionPoint === 'function' ? getCurrentLivePositionPoint() : null;

            const clansList = await fetchClansLookup(client);

            let friendIds = [];
            let clanIds = [];
            let recentJourneys = null;
            let profileMap = {};

            if (client && myId) {
                friendIds = typeof resolveFriendUserIds === 'function' ? await resolveFriendUserIds(client, myId) : [];
                clanIds = typeof resolveClanMemberUserIds === 'function' ? await resolveClanMemberUserIds(client, myId) : [];
                const peerIds = [...new Set([...friendIds, ...clanIds].filter((id) => id && id !== myId))];

                if (peerIds.length > 0) {
                    const [profilesRes, journeysRes] = await Promise.all([
                        fetchSocialProfilesMap(client, peerIds),
                        client
                            .from('journeys')
                            .select('user_id, path_coordinates, started_at, ended_at, is_captured, activity_title')
                            .in('user_id', peerIds)
                            .order('started_at', { ascending: false })
                            .limit(200)
                    ]);

                    profileMap = profilesRes || {};
                    if (!journeysRes.error && Array.isArray(journeysRes.data)) {
                        recentJourneys = journeysRes.data;
                    }
                }
            }

            // 1. อัปเดตอวาตาร์และวงกลมของตัวเองแบบนิ่ง ๆ ด้วย setLatLng
            const canShowSelf = Boolean(livePt && isAllowedByPrivacy(livePt[0], livePt[1], currentProfile, true));
            if (canShowSelf) {
                const rawSelfClan = currentProfile?.clan || currentClan || '';
                const selfColor = getClanThemeColor(rawSelfClan);
                const selfName = currentProfile?.display_name || currentUser?.email?.split('@')[0] || 'ฉัน';
                const selfAvatar = currentProfile?.avatar_url || '';
                const selfClanLabel = resolveClanBadgeText(rawSelfClan, clansList);
                const nextRoleBadge = (typeof isTracking !== 'undefined' && isTracking) ? '🏃' : '★';
                const nextSelfHtml = buildAvatarBadgeHtml({
                    avatarUrl: selfAvatar,
                    label: selfName,
                    borderColor: selfColor,
                    roleBadge: nextRoleBadge,
                    isSelf: true
                });

                if (!selfAvatarMarker) {
                    selfAvatarMarker = L.marker([livePt[0], livePt[1]], {
                        icon: L.divIcon({
                            className: 'kaokhet-social-avatar-icon',
                            html: nextSelfHtml,
                            iconSize: [52, 66],
                            iconAnchor: [26, 26],
                            popupAnchor: [0, -24]
                        }),
                        zIndexOffset: 600
                    });

                    selfAvatarMarker.on('click', () => {
                        const latestPt = typeof getCurrentLivePositionPoint === 'function'
                            ? (getCurrentLivePositionPoint() || livePt)
                            : livePt;
                        const activeColor = getClanThemeColor(currentProfile?.clan || currentClan || '');
                        const activeName = currentProfile?.display_name || currentUser?.email?.split('@')[0] || 'ฉัน';
                        const activeAvatar = currentProfile?.avatar_url || '';
                        const activeClanLabel = resolveClanBadgeText(currentProfile?.clan || currentClan || '', clansList);
                        const inPrivateZone = typeof isPointInsidePrivacyZone === 'function' && isPointInsidePrivacyZone(latestPt[0], latestPt[1]);
                        const visibilityMode = String(currentProfile?.live_visibility || 'all').toLowerCase();

                        let statusMeta = 'อยู่นอกโซนส่วนตัว · แชร์พิกัดสาธารณะ';
                        if (inPrivateZone) {
                            statusMeta = 'อยู่ในโซนส่วนตัว (ซ่อนจากผู้อื่น)';
                        } else if (visibilityMode === 'hidden') {
                            statusMeta = 'ซ่อนพิกัดสดจากผู้อื่น (โหมดส่วนตัว)';
                        } else if (visibilityMode === 'friends') {
                            statusMeta = 'อยู่นอกโซนส่วนตัว · แชร์พิกัดเฉพาะเพื่อน';
                        } else if (visibilityMode === 'clan') {
                            statusMeta = 'อยู่นอกโซนส่วนตัว · แชร์พิกัดเฉพาะคนในแคลน';
                        }

                        showAvatarInfoCard({
                            title: `${activeName} (คุณ)`,
                            subtitle: `โปรไฟล์ของคุณ · Lv.${Number(currentProfile?.level || 1)}`,
                            detail: `สถานะ: ${(typeof isTracking !== 'undefined' && isTracking) ? 'กำลังออกสำรวจ/วิ่ง' : 'พร้อมออกสำรวจ'}`,
                            meta: statusMeta,
                            borderColor: activeColor,
                            latLng: [latestPt[0], latestPt[1]],
                            avatarUrl: activeAvatar,
                            clanLabel: activeClanLabel
                        });
                    });
                    selfAvatarMarker.addTo(socialAvatarsLayerGroup);
                } else {
                    selfAvatarMarker.setLatLng([livePt[0], livePt[1]]);
                    if (!socialAvatarsLayerGroup.hasLayer(selfAvatarMarker)) {
                        selfAvatarMarker.addTo(socialAvatarsLayerGroup);
                    }
                    const iconEl = selfAvatarMarker.getElement();
                    if (iconEl && selfAvatarMarker.dataset?.lastHtml !== nextSelfHtml) {
                        iconEl.innerHTML = nextSelfHtml;
                        if (selfAvatarMarker.dataset) selfAvatarMarker.dataset.lastHtml = nextSelfHtml;
                    }
                }
                if (!selfAvatarMarker.dataset) selfAvatarMarker.dataset = { lastHtml: nextSelfHtml };

                if (!selfVisibilityCircle) {
                    selfVisibilityCircle = L.circle([livePt[0], livePt[1]], {
                        radius: SOCIAL_AVATAR_VISIBLE_RADIUS_METERS,
                        color: selfColor,
                        weight: 1,
                        opacity: 0.22,
                        fillColor: selfColor,
                        fillOpacity: 0.03,
                        interactive: false
                    }).addTo(socialAvatarsLayerGroup);
                } else {
                    selfVisibilityCircle.setLatLng([livePt[0], livePt[1]]);
                    selfVisibilityCircle.setStyle({ color: selfColor, fillColor: selfColor });
                    if (!socialAvatarsLayerGroup.hasLayer(selfVisibilityCircle)) {
                        selfVisibilityCircle.addTo(socialAvatarsLayerGroup);
                    }
                }
            } else {
                if (selfAvatarMarker && socialAvatarsLayerGroup.hasLayer(selfAvatarMarker)) {
                    socialAvatarsLayerGroup.removeLayer(selfAvatarMarker);
                }
                if (selfVisibilityCircle && socialAvatarsLayerGroup.hasLayer(selfVisibilityCircle)) {
                    socialAvatarsLayerGroup.removeLayer(selfVisibilityCircle);
                }
            }

            // 2. อัปเดต marker ของเพื่อนและคนในแคลนเฉพาะรายที่เปลี่ยน/หลุดระยะ
            const activePeerIds = new Set();

            if (client && myId && Array.isArray(recentJourneys)) {
                const friendSet = new Set(friendIds);
                const clanSet = new Set(clanIds);
                const latestByUser = new Map();

                for (const row of recentJourneys) {
                    if (!row?.user_id || latestByUser.has(row.user_id)) continue;
                    const coordInfo = extractLatestCoordFromJourney(row);
                    if (coordInfo) {
                        latestByUser.set(row.user_id, coordInfo);
                    }
                }

                const anchorLatLng = livePt || (map.getCenter ? [map.getCenter().lat, map.getCenter().lng] : null);

                for (const [peerId, info] of latestByUser.entries()) {
                    const prof = (profileMap && profileMap[peerId]) || {};
                    const isFriend = friendSet.has(peerId);
                    const isClan = clanSet.has(peerId);

                    if (!isAllowedByPrivacy(info.lat, info.lng, prof, false, { isFriend, isClan })) continue;

                    if (anchorLatLng && typeof map.distance === 'function') {
                        const distMeters = map.distance(anchorLatLng, [info.lat, info.lng]);
                        if (distMeters > SOCIAL_AVATAR_VISIBLE_RADIUS_METERS) continue;
                    }

                    activePeerIds.add(peerId);

                    const relationLabel = isFriend && isClan ? 'เพื่อน & คนในแคลน' : isFriend ? 'เพื่อน' : 'คนในแคลน';
                    const roleBadge = isFriend && isClan ? '🤝⚔️' : isFriend ? '🤝' : '⚔️';
                    const borderColor = getClanThemeColor(prof.clan || (isClan ? 'gold' : 'blue'));
                    const displayName = prof.display_name || 'นักสำรวจ';
                    const peerClanLabel = resolveClanBadgeText(prof.clan, clansList);
                    const peerHtml = buildAvatarBadgeHtml({
                        avatarUrl: prof.avatar_url || '',
                        label: displayName,
                        borderColor,
                        roleBadge,
                        isSelf: false
                    });

                    let peerMarker = peerAvatarMarkers.get(peerId);
                    if (!peerMarker) {
                        peerMarker = L.marker([info.lat, info.lng], {
                            icon: L.divIcon({
                                className: 'kaokhet-social-avatar-icon',
                                html: peerHtml,
                                iconSize: [44, 58],
                                iconAnchor: [22, 22],
                                popupAnchor: [0, -20]
                            }),
                            zIndexOffset: 500
                        });
                        peerMarker.addTo(socialAvatarsLayerGroup);
                        peerAvatarMarkers.set(peerId, peerMarker);
                    } else {
                        peerMarker.setLatLng([info.lat, info.lng]);
                        if (!socialAvatarsLayerGroup.hasLayer(peerMarker)) {
                            peerMarker.addTo(socialAvatarsLayerGroup);
                        }
                        const pEl = peerMarker.getElement();
                        if (pEl && peerMarker._lastHtml !== peerHtml) {
                            pEl.innerHTML = peerHtml;
                        }
                    }
                    peerMarker._lastHtml = peerHtml;

                    peerMarker.off('click');
                    peerMarker.on('click', () => {
                        const timeText = info.updatedAt
                            ? new Date(info.updatedAt).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                            : 'ล่าสุด';

                        showAvatarInfoCard({
                            title: displayName,
                            subtitle: `โปรไฟล์${relationLabel} · Lv.${Number(prof.level || 1)}`,
                            detail: `กิจกรรมล่าสุด: ${info.activityTitle}`,
                            meta: `อัปเดต: ${timeText}`,
                            borderColor,
                            latLng: [info.lat, info.lng],
                            avatarUrl: prof.avatar_url || '',
                            clanLabel: peerClanLabel,
                            frameSrc: '',
                            targetUserId: peerId
                        });
                    });
                }
            }

            for (const [existingPeerId, existingMarker] of peerAvatarMarkers.entries()) {
                if (!activePeerIds.has(existingPeerId)) {
                    if (existingMarker && socialAvatarsLayerGroup.hasLayer(existingMarker)) {
                        socialAvatarsLayerGroup.removeLayer(existingMarker);
                    }
                    peerAvatarMarkers.delete(existingPeerId);
                }
            }
            if (retryOnce) {
                retryOnce = false;
            }
        } while (pendingSocialAvatarsRefresh);
    } finally {
        isSocialAvatarsLoading = false;
    }
}