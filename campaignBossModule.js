// ==========================================
// 👑 ระบบแคมเปญ ป้อมปราการ เรดบอส เช็กอินจุด และ Realtime
// ==========================================

// สถานะสำหรับ Supabase Realtime และการรักษาป๊อปอัปที่เปิดอยู่
let sponsorRealtimeChannel = null;
let sponsorRealtimeDebounceTimer = null;
let activeSponsorPopupKey = null;
let currentSponsorFilterType = 'all';

function isNodeCheckedInToday(campaignId, userId) {
    if (!campaignId) return false;
    const uid = userId || (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || 'guest';
    const todayKey = new Date().toISOString().slice(0, 10);
    const checkedKey = `checked_node_${uid}_${campaignId}_${todayKey}`;
    return Boolean(localStorage.getItem(checkedKey));
}

function getCurrentPositionPromise(options = {}) {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('อุปกรณ์นี้ไม่รองรับ GPS'));
            return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 12000,
            maximumAge: 0,
            ...options
        });
    });
}

function extractCampaignOwnerId(camp) {
    if (!camp || typeof camp !== 'object') return null;
    return camp.sponsor_id || camp.merchant_id || camp.user_id || camp.owner_id || camp.created_by || null;
}

async function fetchApprovedMerchantSet(client) {
    const approvedIds = new Set();
    if (!client) return approvedIds;

    try {
        const { data: reqRows, error: reqErr } = await client
            .from('merchant_requests')
            .select('user_id, status')
            .eq('status', 'approved');

        if (!reqErr && Array.isArray(reqRows)) {
            reqRows.forEach((row) => {
                if (row?.user_id) approvedIds.add(String(row.user_id));
            });
        }
    } catch (err) {
        console.warn('Error checking merchant_requests:', err);
    }

    return approvedIds;
}

async function fetchActiveSponsorIdSet(client) {
    const sponsorIds = new Set();
    if (!client) return sponsorIds;

    try {
        const { data: sponsorRows, error: spErr } = await client
            .from('sponsors')
            .select('*');

        if (!spErr && Array.isArray(sponsorRows)) {
            sponsorRows.forEach((row) => {
                const statusVal = String(row?.status || 'active').toLowerCase();
                const isActiveVal = row?.is_active !== false;
                if (!isActiveVal || ['revoked', 'suspended', 'inactive', 'deleted'].includes(statusVal)) {
                    return;
                }
                const keys = [row.id, row.user_id, row.owner_id, row.merchant_id].filter(Boolean);
                keys.forEach((k) => sponsorIds.add(String(k)));
            });
        }
    } catch (err) {
        console.warn('Error checking sponsors:', err);
    }

    return sponsorIds;
}

async function isCampaignMerchantApproved(client, camp) {
    const ownerId = extractCampaignOwnerId(camp);
    if (!ownerId) return false;

    const approvedSet = await fetchApprovedMerchantSet(client);
    if (!approvedSet.has(String(ownerId))) {
        return false;
    }

    const activeSponsorSet = await fetchActiveSponsorIdSet(client);
    if (activeSponsorSet.size > 0 && !activeSponsorSet.has(String(ownerId))) {
        return false;
    }

    return true;
}

async function handleManualNodeCheckIn(campaignId) {
    if (!campaignId) return;

    if (typeof ensureCurrentUser === 'function') {
        await ensureCurrentUser();
    }

    const uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || null;
    if (!uid) {
        if (typeof showToast === 'function') showToast('⚠️ กรุณาล็อกอินก่อนกดเช็กอินครับ');
        return;
    }

    const client = typeof getCampaignClient === 'function' ? getCampaignClient() : supabaseClient;
    if (!client) {
        if (typeof showToast === 'function') showToast('❌ ไม่พบการเชื่อมต่อระบบแคมเปญ');
        return;
    }

    try {
        if (typeof showToast === 'function') showToast('📡 กำลังตรวจสอบตำแหน่ง GPS...');

        const { data: camp, error } = await client
            .from('campaigns')
            .select('*')
            .eq('id', campaignId)
            .single();

        if (error || !camp) {
            throw new Error('ไม่พบข้อมูลจุดกิจกรรมนี้');
        }

        if (camp.is_active === false) {
            if (typeof showToast === 'function') showToast('⚠️ แคมเปญนี้ปิดรับกิจกรรมแล้วครับ');
            return;
        }

        const isMerchantValid = await isCampaignMerchantApproved(client, camp);
        if (!isMerchantValid) {
            if (typeof showToast === 'function') showToast('⚠️ ผู้ประกอบการของจุดนี้ถูกยกเลิกสิทธิ์หรือถูกลบแล้วครับ');
            if (typeof loadSponsorNodesOnMap === 'function') {
                await loadSponsorNodesOnMap(currentSponsorFilterType || 'all');
            }
            return;
        }

        const latNum = Number(camp.lat);
        const lngNum = Number(camp.lng);
        if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
            throw new Error('จุดกิจกรรมนี้ยังไม่ได้ตั้งค่าพิกัดบนแผนที่');
        }

        const radius = Number(camp.node_radius) > 0 ? Number(camp.node_radius) : 50;
        const pos = await getCurrentPositionPromise();
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;

        let distanceMeters = Infinity;
        if (typeof map !== 'undefined' && map && typeof map.distance === 'function') {
            distanceMeters = map.distance([userLat, userLng], [latNum, lngNum]);
        } else if (typeof L !== 'undefined' && L.latLng) {
            distanceMeters = L.latLng(userLat, userLng).distanceTo(L.latLng(latNum, lngNum));
        }

        if (distanceMeters > radius) {
            const diffMeters = Math.ceil(distanceMeters - radius);
            if (typeof showToast === 'function') {
                showToast(
                    `📍 คุณอยู่ห่างจากจุด "${camp.title || 'กิจกรรม'}" ${Math.round(distanceMeters)} ม. (รัศมี ${radius} ม. — ขาดอีก ~${diffMeters} ม.)`
                );
            }
            return;
        }

        const checkedAtIso = new Date().toISOString();
        const todayKey = checkedAtIso.slice(0, 10);
        const checkedKey = `checked_node_${uid}_${camp.id}_${todayKey}`;
        localStorage.setItem(
            checkedKey,
            JSON.stringify({
                checkedAt: checkedAtIso,
                lat: userLat,
                lng: userLng,
                distanceMeters: Math.round(distanceMeters)
            })
        );

        // บันทึกเวลาเช็กอินลงคอลัมน์ checked_in_at ในตาราง campaigns
        await recordCampaignCheckInTimestamp(camp.id, checkedAtIso);

        const isRaid = camp.campaign_type === 'raid_boss' || Boolean(camp.is_raid_boss);
        if (typeof showToast === 'function') {
            showToast(
                isRaid
                    ? `✅ เช็กอินจุดเรดบอส "${camp.title || 'บอส'}" สำเร็จ! กดเริ่มเดิน/วิ่งเพื่อสะสมระยะทางได้เลย`
                    : `✅ เช็กอินป้อมปราการ "${camp.title || 'หน้าร้าน'}" สำเร็จ! พร้อมกดรับสิทธิ์แล้ว`
            );
        }

        if (typeof scheduleFogRefresh === 'function') {
            scheduleFogRefresh(200);
        }

        if (typeof loadSponsorNodesOnMap === 'function') {
            await loadSponsorNodesOnMap(
                activeSideMode === 'sponsors' || activeSideMode === 'boss' ? activeSideMode : 'all',
                { preserveOpenPopup: true }
            );
        }
    } catch (err) {
        console.error('Manual node check-in error:', err);
        if (typeof showToast === 'function') {
            showToast('❌ เช็กอินไม่สำเร็จ: ' + (err.message || 'กรุณาอนุญาตการเข้าถึงตำแหน่ง GPS'));
        }
    }
}

function buildSponsorNodeKey(camp) {
    const lat = Number(camp.lat);
    const lng = Number(camp.lng);
    return `${camp.id ?? ''}::${lat.toFixed(6)}::${lng.toFixed(6)}`;
}

function bindSponsorPopupPersistence(marker, nodeKey) {
    marker.on('popupopen', () => {
        activeSponsorPopupKey = nodeKey;
    });

    marker.on('popupclose', (e) => {
        if (e && e.popup && sponsorNodesLayerGroup && map && map.hasLayer(sponsorNodesLayerGroup)) {
            if (activeSponsorPopupKey === nodeKey) {
                activeSponsorPopupKey = null;
            }
        }
    });
}

function scheduleSponsorNodesRealtimeReload(filterType = 'all', delayMs = 350) {
    if (sponsorRealtimeDebounceTimer) {
        clearTimeout(sponsorRealtimeDebounceTimer);
    }
    sponsorRealtimeDebounceTimer = setTimeout(() => {
        sponsorRealtimeDebounceTimer = null;
        loadSponsorNodesOnMap(filterType || currentSponsorFilterType || 'all', {
            preserveOpenPopup: true
        });
    }, delayMs);
}

async function subscribeSponsorNodesRealtime(filterType = 'all') {
    currentSponsorFilterType = filterType || 'all';
    const client = typeof getCampaignClient === 'function' ? getCampaignClient() : supabaseClient;
    if (!client || typeof client.channel !== 'function') return;

    if (typeof ensureCurrentUser === 'function') {
        await ensureCurrentUser();
    }
    const uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || null;

    if (sponsorRealtimeChannel) {
        try {
            await client.removeChannel(sponsorRealtimeChannel);
        } catch (err) {
            console.warn('ถอด Realtime channel เดิมไม่สำเร็จ:', err);
        }
        sponsorRealtimeChannel = null;
    }

    const channelName = `sponsor-nodes-realtime-${uid || 'guest'}-${currentSponsorFilterType}`;
    const channel = client.channel(channelName);

    // รับอัปเดตสดจากตาราง campaigns
    channel.on(
        'postgres_changes',
        {
            event: '*',
            schema: 'public',
            table: 'campaigns'
        },
        () => {
            scheduleSponsorNodesRealtimeReload(currentSponsorFilterType);
        }
    );

    // รับอัปเดตสดเมื่อแอดมินอนุมัติ ยกเลิก หรือลบคำขอผู้ประกอบการ
    channel.on(
        'postgres_changes',
        {
            event: '*',
            schema: 'public',
            table: 'merchant_requests'
        },
        () => {
            scheduleSponsorNodesRealtimeReload(currentSponsorFilterType);
        }
    );

    // รับอัปเดตสดเมื่อแถวในตาราง sponsors เปลี่ยนแปลงหรือถูกลบ
    channel.on(
        'postgres_changes',
        {
            event: '*',
            schema: 'public',
            table: 'sponsors'
        },
        () => {
            scheduleSponsorNodesRealtimeReload(currentSponsorFilterType);
        }
    );

    // รับอัปเดตสดจากตาราง journeys เฉพาะของผู้ใช้คนนี้ (ระยะส่วนตัว)
    if (uid) {
        channel.on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'journeys',
                filter: `user_id=eq.${uid}`
            },
            () => {
                scheduleSponsorNodesRealtimeReload(currentSponsorFilterType);
            }
        );
    }

    channel.subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn('สถานะ Sponsor Realtime:', status);
        }
    });

    sponsorRealtimeChannel = channel;
}

function getRedBossState(camp) {
    const current = Number(camp.current_distance_km || 0);
    const target = Math.max(0.1, Number(camp.target_distance_km || 10));
    const pct = Math.min(100, Math.max(0, (current / target) * 100));

    // สถานะ 3: พิชิตสำเร็จ / ปลดล็อกรางวัล
    if (pct >= 100 || camp.status === 'completed') {
        return {
            code: 3,
            className: 'redboss-state-3',
            icon: '🏆',
            mapLabel: 'RED BOSS (สำเร็จ! รับรางวัลได้)',
            statusLabel: '🟢 พิชิตสำเร็จ / ปลดล็อกรางวัล',
            pct: 100,
            current,
            target
        };
    }

    // สถานะ 2: กำลังต่อสู้ / กำลังสะสมคะแนน
    if (current > 0) {
        return {
            code: 2,
            className: 'redboss-state-2',
            icon: '🐲',
            mapLabel: `RED BOSS (กำลังโจมตี! ${pct.toFixed(0)}%)`,
            statusLabel: '🟠 กำลังต่อสู้ / กำลังสะสมคะแนน',
            pct,
            current,
            target
        };
    }

    // สถานะ 1: รอเควสต์ / ยังไม่เริ่มสะสมเป้าหมาย
    return {
        code: 1,
        className: 'redboss-state-1',
        icon: '👾',
        mapLabel: 'RED BOSS (รอพลังชุมชน)',
        statusLabel: '🔴 รอเควสต์ / ยังไม่เริ่มสะสมเป้าหมาย',
        pct: 0,
        current,
        target
    };
}

function createRedBossMarkerIcon(camp, state) {
    return L.divIcon({
        className: '',
        html: `
      <div class="redboss-marker-wrap ${state.className}">
        <div class="redboss-avatar">${state.icon}</div>
        <div class="redboss-badge">
          <div>${state.mapLabel}</div>
          <div class="redboss-mini-bar">
            <div class="redboss-mini-fill" style="width:${state.pct.toFixed(1)}%;"></div>
          </div>
        </div>
      </div>
    `,
        iconSize: [150, 72],
        iconAnchor: [75, 24],
        popupAnchor: [0, -24]
    });
}

async function loadSponsorNodesOnMap(filterType = 'all', options = {}) {
    const preserveOpenPopup = Boolean(options.preserveOpenPopup);
    const previousOpenKey = preserveOpenPopup ? activeSponsorPopupKey : null;

    if (typeof map === 'undefined' || !map) return;

    if (!sponsorNodesLayerGroup) {
        sponsorNodesLayerGroup = L.layerGroup();
    } else {
        sponsorNodesLayerGroup.clearLayers();
    }
    if (!map.hasLayer(sponsorNodesLayerGroup)) {
        sponsorNodesLayerGroup.addTo(map);
    }

    const client = typeof getCampaignClient === 'function' ? getCampaignClient() : supabaseClient;
    if (!client) return;

    if (typeof ensureCurrentUser === 'function') {
        await ensureCurrentUser();
    }
    const uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || null;

    const [approvedMerchantIds, activeSponsorIds, campaignsResult] = await Promise.all([
        fetchApprovedMerchantSet(client),
        fetchActiveSponsorIdSet(client),
        client.from('campaigns').select('*').eq('is_active', true)
    ]);

    const { data: campaigns, error } = campaignsResult;
    if (error || !Array.isArray(campaigns)) return;

    const visibleCampaigns = campaigns.filter((camp) => {
        const ownerId = extractCampaignOwnerId(camp);
        if (!ownerId) return false;
        if (!approvedMerchantIds.has(String(ownerId))) return false;
        if (activeSponsorIds.size > 0 && !activeSponsorIds.has(String(ownerId))) return false;
        return true;
    });

    const escapeAttr = (val) =>
        String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

    const formatKm = (num) => {
        const n = Number(num) || 0;
        return Number.isInteger(n) ? String(n) : n.toFixed(1);
    };

    let userJourneys = [];
    if (uid) {
        const { data: journeysData, error: journeysError } = await client
            .from('journeys')
            .select('distance_meters, started_at, created_at')
            .eq('user_id', uid);

        if (!journeysError && Array.isArray(journeysData)) {
            userJourneys = journeysData;
        }
    }

    const getPersonalDistanceKmAfterCheckIn = (camp) => {
        if (!uid || !camp.checked_in_at) return 0;
        const checkInMs = new Date(camp.checked_in_at).getTime();
        if (!Number.isFinite(checkInMs)) return 0;

        const totalMeters = userJourneys.reduce((sum, row) => {
            const journeyTimeRaw = row.started_at || row.created_at;
            if (!journeyTimeRaw) return sum;
            const journeyMs = new Date(journeyTimeRaw).getTime();
            if (!Number.isFinite(journeyMs) || journeyMs < checkInMs) return sum;

            const meters = Number(row.distance_meters || 0);
            return sum + (Number.isFinite(meters) ? meters : 0);
        }, 0);

        return totalMeters / 1000;
    };

    const evaluateBossClaimEligibility = (camp, bossState, checkedIn, personalDistKm, effectiveDefeatedAt) => {
        const minKm = Number(camp.min_distance_km || 0);
        const claimHours = Number(camp.claim_window_hours || 24);

        const defeatedRaw = effectiveDefeatedAt || camp.defeated_at || camp.boss_defeated_at || bossState.defeatedAt || null;
        let isExpired = false;
        if (defeatedRaw && claimHours > 0) {
            const defeatedMs = new Date(defeatedRaw).getTime();
            if (Number.isFinite(defeatedMs)) {
                const deadlineMs = defeatedMs + claimHours * 60 * 60 * 1000;
                isExpired = Date.now() > deadlineMs;
            }
        }

        if (!checkedIn || !camp.checked_in_at) {
            return { eligible: false, reason: 'ต้องเช็กอินในรัศมีร้านค้าก่อนรับสิทธิ์' };
        }
        if (personalDistKm < minKm) {
            return {
                eligible: false,
                reason: `ระยะส่วนตัว ${formatKm(personalDistKm)} / ${formatKm(minKm)} กม. (ยังไม่ถึงเกณฑ์)`
            };
        }
        if (isExpired) {
            return { eligible: false, reason: `เลยกรอบเวลารับสิทธิ์ (${claimHours} ชม. หลังบอสแตก)` };
        }

        return { eligible: true, reason: '' };
    };

    let markerToReopen = null;

    for (const camp of visibleCampaigns) {
        const latNum = Number(camp.lat);
        const lngNum = Number(camp.lng);
        if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) continue;

        const mode =
            camp.campaign_type ||
            (camp.is_raid_boss ? 'raid_boss' : camp.is_secret_node ? 'fortress' : 'normal');

        if (filterType === 'boss' && mode !== 'raid_boss') continue;
        if (filterType === 'sponsors' && mode === 'raid_boss') continue;

        const requiresManualCheckIn = mode === 'fortress' || mode === 'raid_boss';
        const radius = Number(camp.node_radius) > 0 ? Number(camp.node_radius) : 50;
        const alreadyChecked = requiresManualCheckIn
            ? isNodeCheckedInToday(camp.id, uid) || Boolean(camp.checked_in_at)
            : false;

        const radiusCircle = L.circle([latNum, lngNum], {
            radius,
            color: mode === 'raid_boss' ? '#dc2626' : mode === 'fortress' ? '#d97706' : '#2563eb',
            fillOpacity: 0.12,
            weight: 2
        });

        const rawTitle = camp.title || 'แคมเปญกิจกรรม';
        const rawMerchant = camp.merchant_name || camp.shop_name || rawTitle || 'ร้านค้าพันธมิตร';
        const safeTitle = escapeAttr(rawTitle);
        const safeMerchant = escapeAttr(rawMerchant);
        const safeId = escapeAttr(camp.id);
        const nodeKey = buildSponsorNodeKey(camp);

        if (mode === 'raid_boss') {
            const bossState = getRedBossState(camp);
            let effectiveDefeatedAt = camp.defeated_at || null;

            // หากบอสแตกแล้ว (สถานะ 3) แต่ยังไม่มีเวลา defeated_at ในตาราง ให้บันทึกอัตโนมัติ
            if (bossState.code === 3 && !effectiveDefeatedAt) {
                effectiveDefeatedAt = new Date().toISOString();
                recordCampaignDefeatedTimestamp(camp.id, effectiveDefeatedAt);
            }

            const bossIcon = createRedBossMarkerIcon(camp, bossState);
            const marker = L.marker([latNum, lngNum], { icon: bossIcon });

            const minKm = Number(camp.min_distance_km || 0);
            const claimHours = Number(camp.claim_window_hours || 24);
            const pointsCost = Number(camp.points_cost ?? 0);

            const targetText = formatKm(bossState.target);
            const currentText = formatKm(bossState.current);
            const pctNum = Math.max(0, Math.min(100, Number(bossState.pct || 0)));

            const personalDistKm = getPersonalDistanceKmAfterCheckIn(camp);
            const personalText = formatKm(personalDistKm);
            const minKmText = formatKm(minKm);
            const personalPct =
                minKm > 0
                    ? Math.max(0, Math.min(100, (personalDistKm / minKm) * 100))
                    : alreadyChecked
                        ? 100
                        : 0;
            const personalDone = personalDistKm >= minKm && alreadyChecked;
            const personalBarBg = personalDone
                ? 'linear-gradient(90deg,#16a34a,#22c55e)'
                : 'linear-gradient(90deg,#0284c7,#38bdf8)';
            const personalColor = personalDone ? '#86efac' : '#7dd3fc';

            let actionSectionHtml = '';

            if (bossState.code === 3) {
                const claimCheck = evaluateBossClaimEligibility(
                    camp,
                    bossState,
                    alreadyChecked,
                    personalDistKm,
                    effectiveDefeatedAt
                );
                if (claimCheck.eligible) {
                    actionSectionHtml = `
            <button type="button" onclick="handleClaimCampaign('${safeId}', '${safeTitle}')" style="margin-top:8px;padding:8px 10px;border:none;border-radius:8px;background:#16a34a;color:#fff;font-size:12px;font-weight:700;cursor:pointer;width:100%;">
              🎁 รับคูปองเข้ากระเป๋า (${pointsCost} Pts)
            </button>
            <div style="margin-top:4px;font-size:10px;color:#a1a1aa;text-align:center;">
              รับแล้วเก็บในกระเป๋า เพื่อนำไปใช้ที่ร้านค้า
            </div>
          `;
                } else {
                    actionSectionHtml = `
            <div style="margin-top:8px;padding:6px 8px;border-radius:8px;background:rgba(239,68,68,0.14);border:1px solid rgba(248,113,113,0.35);color:#fca5a5;font-size:11px;font-weight:600;text-align:center;">
              🔒 ยังรับสิทธิ์ไม่ได้: ${escapeAttr(claimCheck.reason)}
            </div>
          `;
                }
            } else {
                actionSectionHtml = alreadyChecked
                    ? `<div style="margin-top:8px;padding:6px 8px;border-radius:8px;background:rgba(34,197,94,0.16);color:#86efac;font-size:11px;font-weight:700;text-align:center;">
               ✅ เช็กอินในรัศมีจุดร้านค้าแล้ว
             </div>`
                    : `<button type="button" onclick="handleManualNodeCheckIn('${safeId}')" style="margin-top:8px;padding:7px 10px;border:none;border-radius:8px;background:#0284c7;color:#fff;font-size:12px;font-weight:700;cursor:pointer;width:100%;">
               ✅ เช็กอินจุดนี้
             </button>`;
            }

            const bossPopupHtml = `
        <div style="min-width:225px;max-width:255px;background:#18181b;color:#f4f4f5;border:1.5px solid #ef4444;border-radius:12px;padding:11px;font-family:inherit;line-height:1.4;">
          <div style="font-size:10px;font-weight:700;color:#fca5a5;">${escapeAttr(bossState.statusLabel || '')}</div>
          <div style="font-size:14px;font-weight:800;margin-top:2px;color:#fff;">🔴 RED BOSS · ${safeTitle}</div>
          <div style="margin-top:4px;font-size:11px;color:#d4d4d8;">
            📍 ร้าน <b>${safeMerchant}</b> · รัศมี ${radius} ม.
          </div>

          <div style="margin-top:8px;background:rgba(255,255,255,0.06);padding:7px 8px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
            <div>
              <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                <span>🔥 เป้าหมายชุมชน</span>
                <b style="color:#fde047;">${currentText} / ${targetText} กม. (${pctNum.toFixed(0)}%)</b>
              </div>
              <div style="width:100%;height:6px;background:#3f3f46;border-radius:999px;overflow:hidden;">
                <div style="width:${pctNum.toFixed(1)}%;height:100%;background:linear-gradient(90deg,#f97316,#ef4444);"></div>
              </div>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                <span>🏃 ระยะของคุณ</span>
                <b style="color:${personalColor};">${personalText} / ${minKmText} กม. (${personalPct.toFixed(0)}%)</b>
              </div>
              <div style="width:100%;height:6px;background:#3f3f46;border-radius:999px;overflow:hidden;">
                <div style="width:${personalPct.toFixed(1)}%;height:100%;background:${personalBarBg};"></div>
              </div>
            </div>
          </div>

          <div style="margin-top:7px;font-size:10.5px;color:#a1a1aa;text-align:center;">
            เช็กอินโซน · ขั้นต่ำ ${minKmText} กม. · รับใน ${claimHours} ชม.
          </div>

          ${actionSectionHtml}
        </div>
      `;

            marker.bindPopup(bossPopupHtml);
            bindSponsorPopupPersistence(marker, nodeKey);
            if (previousOpenKey && previousOpenKey === nodeKey) {
                markerToReopen = marker;
            }

            radiusCircle.addTo(sponsorNodesLayerGroup);
            marker.addTo(sponsorNodesLayerGroup);
            continue;
        }

        const badgeText =
            mode === 'fortress'
                ? '🏰 ป้อมปราการหน้าร้าน'
                : '🎁 แคมเปญพิเศษ';

        const marker = L.marker([latNum, lngNum]);
        const claimBtnHtml = `<button type="button" onclick="handleClaimCampaign('${safeId}', '${safeTitle}')" style="margin-top:6px;padding:6px 10px;border:none;border-radius:8px;background:#16a34a;color:#fff;font-weight:600;cursor:pointer;width:100%;">🎟️ แลกรับสิทธิ์ (${camp.points_cost ?? 0} Pts)</button>`;

        const checkInBtnHtml = requiresManualCheckIn
            ? alreadyChecked
                ? `<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:#dcfce7;color:#166534;font-weight:600;text-align:center;">✅ เช็กอินวันนี้แล้ว</div>`
                : `<button type="button" onclick="handleManualNodeCheckIn('${safeId}')" style="margin-top:6px;padding:6px 10px;border:none;border-radius:8px;background:#0284c7;color:#fff;font-weight:600;cursor:pointer;width:100%;">📍 กดเช็กอินจุดนี้ (รัศมี ${radius} ม.)</button>`
            : '';

        const popupHtml = `
      <div style="min-width:190px;font-family:inherit;">
        <div style="font-size:11px;font-weight:700;color:#4b5563;">${badgeText}</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px;">${safeTitle}</div>
        <div style="font-size:11px;color:#6b7280;margin-top:2px;">🏪 ${safeMerchant}</div>
        ${checkInBtnHtml}
        ${claimBtnHtml}
      </div>
    `;

        marker.bindPopup(popupHtml);
        bindSponsorPopupPersistence(marker, nodeKey);
        if (previousOpenKey && previousOpenKey === nodeKey) {
            markerToReopen = marker;
        }

        radiusCircle.addTo(sponsorNodesLayerGroup);
        marker.addTo(sponsorNodesLayerGroup);
    }

    if (markerToReopen) {
        markerToReopen.openPopup();
        activeSponsorPopupKey = previousOpenKey;
    }
}

async function recordCampaignCheckInTimestamp(campaignId, customIso = null) {
    const client = typeof getCampaignClient === 'function' ? getCampaignClient() : supabaseClient;
    if (!client || !campaignId) return;

    const nowIso = customIso || new Date().toISOString();
    const { error } = await client
        .from('campaigns')
        .update({ checked_in_at: nowIso })
        .eq('id', campaignId)
        .is('checked_in_at', null);

    if (error) {
        console.warn('อัปเดต checked_in_at ไม่สำเร็จ:', error.message);
    }
}

async function recordCampaignDefeatedTimestamp(campaignId, customIso = null) {
    const client = typeof getCampaignClient === 'function' ? getCampaignClient() : supabaseClient;
    if (!client || !campaignId) return;

    const nowIso = customIso || new Date().toISOString();
    const { error } = await client
        .from('campaigns')
        .update({ defeated_at: nowIso })
        .eq('id', campaignId)
        .is('defeated_at', null);

    if (error) {
        console.warn('อัปเดต defeated_at ไม่สำเร็จ:', error.message);
    }
}