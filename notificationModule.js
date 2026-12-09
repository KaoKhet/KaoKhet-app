// ============================================================================
// 🔔 notificationModule.js — กล่องจดหมายแจ้งเตือน พอยต์ ฟิลด์พิเศษ และเหตุการณ์จริงในเกม
// ============================================================================

let notificationRealtimeChannel = null;
let cachedUserNotifications = [];
let currentNotifFilter = 'all'; // 'all' | 'appeal' | 'territory' | 'social' | 'reward' | 'system'
let selectedNotifId = null;

function getNotifClient() {
    return (typeof supabaseClient !== 'undefined' && supabaseClient) ? supabaseClient : null;
}

function escapeNotifHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showInAppNotifConfirm({ title, message, confirmText = 'ยืนยันลบ', onConfirm }) {
    let overlay = document.getElementById('notif-confirm-dialog');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'notif-confirm-dialog';
        overlay.style.cssText = [
            'display:none',
            'position:fixed',
            'inset:0',
            'background:rgba(15, 23, 42, 0.62)',
            'backdrop-filter:blur(4px)',
            'z-index:100001',
            'align-items:center',
            'justify-content:center',
            'padding:20px'
        ].join(';');

        overlay.innerHTML = `
            <div style="background:#ffffff; width:100%; max-width:332px; border-radius:22px; padding:22px; box-shadow:0 24px 48px rgba(15,23,42,0.28); border:1px solid #e2e8f0; text-align:center;">
                <div style="width:48px; height:48px; margin:0 auto 12px; border-radius:14px; background:#fef2f2; color:#dc2626; display:flex; align-items:center; justify-content:center; font-size:22px; border:1px solid #fecaca;">
                    🗑️
                </div>
                <div id="notif-confirm-title" style="font-size:15.5px; font-weight:800; color:#0f172a; margin-bottom:6px;"></div>
                <div id="notif-confirm-message" style="font-size:12.5px; color:#475569; line-height:1.55; margin-bottom:18px;"></div>
                <div style="display:flex; gap:8px;">
                    <button id="notif-confirm-cancel-btn" type="button"
                        style="flex:1; padding:10px 12px; border-radius:12px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; font-size:13px; font-weight:700; cursor:pointer;">
                        ยกเลิก
                    </button>
                    <button id="notif-confirm-ok-btn" type="button"
                        style="flex:1; padding:10px 12px; border-radius:12px; border:none; background:#dc2626; color:#ffffff; font-size:13px; font-weight:700; cursor:pointer;">
                        ยืนยันลบ
                    </button>
                </div>
            </div>
        `;

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                closeInAppNotifConfirm();
            }
        });

        document.body.appendChild(overlay);
    } else if (overlay.parentElement !== document.body) {
        document.body.appendChild(overlay);
    }

    const titleEl = document.getElementById('notif-confirm-title');
    const msgEl = document.getElementById('notif-confirm-message');
    const cancelBtn = document.getElementById('notif-confirm-cancel-btn');
    const okBtn = document.getElementById('notif-confirm-ok-btn');

    if (titleEl) titleEl.textContent = title || 'ยืนยันการลบข้อความ';
    if (msgEl) msgEl.textContent = message || 'ต้องการลบรายการแจ้งเตือนนี้ใช่หรือไม่?';
    if (okBtn) {
        okBtn.textContent = confirmText;
        okBtn.disabled = false;
        okBtn.style.opacity = '1';
    }

    if (cancelBtn) {
        cancelBtn.onclick = () => closeInAppNotifConfirm();
    }

    if (okBtn) {
        okBtn.onclick = async () => {
            okBtn.disabled = true;
            okBtn.style.opacity = '0.65';
            okBtn.textContent = 'กำลังลบ...';
            try {
                if (typeof onConfirm === 'function') {
                    await onConfirm();
                }
            } finally {
                closeInAppNotifConfirm();
            }
        };
    }

    overlay.style.display = 'flex';
}

function closeInAppNotifConfirm() {
    const overlay = document.getElementById('notif-confirm-dialog');
    if (overlay) overlay.style.display = 'none';
}

async function resolveActiveNotifUserId() {
    const client = getNotifClient();
    if (typeof currentUser !== 'undefined' && currentUser?.id) {
        return currentUser.id;
    }
    if (typeof ensureCurrentUser === 'function') {
        try {
            await ensureCurrentUser();
            if (typeof currentUser !== 'undefined' && currentUser?.id) {
                return currentUser.id;
            }
        } catch (_) { }
    }
    if (client?.auth) {
        try {
            const { data } = await client.auth.getSession();
            return data?.session?.user?.id || null;
        } catch (_) { }
    }
    return null;
}

function bindNotificationBellTriggers() {
    const candidates = [
        document.getElementById('notification-bell-btn'),
        document.getElementById('btn-notifications'),
        document.getElementById('bell-btn'),
        document.getElementById('notification-badge')?.parentElement,
        ...document.querySelectorAll('[data-open-notifications], .notification-bell, .bell-btn')
    ].filter(Boolean);

    const uniqueEls = [...new Set(candidates)];
    uniqueEls.forEach((el) => {
        if (el.dataset.notifBound === '1') return;
        el.dataset.notifBound = '1';
        el.style.cursor = 'pointer';
        el.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openNotificationsModal();
        });
    });
}

function subscribeNotificationsRealtime(userId) {
    const client = getNotifClient();
    if (!client || !userId || typeof client.channel !== 'function') return;

    try {
        if (notificationRealtimeChannel && typeof client.removeChannel === 'function') {
            client.removeChannel(notificationRealtimeChannel);
        }
        notificationRealtimeChannel = client
            .channel(`user-notifs-${userId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${userId}`
                },
                async () => {
                    await Promise.all([
                        updateNotificationBadge(),
                        refreshUserPointsUI(),
                        typeof loadMyCoupons === 'function' ? loadMyCoupons(userId) : Promise.resolve()
                    ]);
                    const modal = document.getElementById('notifications-modal');
                    if (modal && modal.style.display !== 'none') {
                        await loadUserNotifications();
                    }
                }
            )
            .subscribe();
    } catch (err) {
        console.warn('Realtime notifications subscribe warning:', err);
    }
}

async function updateNotificationBadge() {
    const badge = document.getElementById('notification-badge');
    if (!badge) return;

    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) {
        badge.style.display = 'none';
        return;
    }

    try {
        const { count, error } = await client
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('is_read', false);

        if (error) throw error;

        if (count && count > 0) {
            badge.innerText = count > 99 ? '99+' : String(count);
            badge.style.display = 'flex';
        } else {
            badge.style.display = 'none';
        }
    } catch (err) {
        console.error('Error updating notification badge:', err);
    }
}

async function refreshUserPointsUI() {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) return;

    try {
        const { data: profileData, error } = await client
            .from('profiles')
            .select('points')
            .eq('id', userId)
            .single();

        if (error) throw error;

        const latestPoints = Number(profileData?.points) || 0;
        if (typeof currentProfile === 'object' && currentProfile) {
            currentProfile.points = latestPoints;
        }

        if (typeof updateProfileUI === 'function') {
            updateProfileUI();
        } else {
            const pointsDisplay = document.getElementById('user-points-val');
            if (pointsDisplay) pointsDisplay.innerText = `${latestPoints} Points`;

            const sponsorPointsDisplay = document.getElementById('sponsor-user-points');
            if (sponsorPointsDisplay) sponsorPointsDisplay.innerText = `${latestPoints} Points`;
        }
    } catch (err) {
        console.error('Error refreshing user points UI:', err);
    }
}

async function openNotificationsModal() {
    const modal = document.getElementById('notifications-modal');
    if (modal) {
        if (modal.parentElement !== document.body) {
            document.body.appendChild(modal);
        }
        modal.style.display = 'flex';
        modal.style.position = 'fixed';
        modal.style.inset = '0';
        modal.style.zIndex = '99999';
    }
    selectedNotifId = null;
    await Promise.all([
        loadUserNotifications(),
        refreshUserPointsUI(),
        updateNotificationBadge()
    ]);
}

function closeNotificationsModal() {
    closeInAppNotifConfirm();
    const modal = document.getElementById('notifications-modal');
    if (modal) modal.style.display = 'none';
    selectedNotifId = null;
}

// ============================================================================
// 📡 ฟังก์ชันสร้างแจ้งเตือนจริงจากแอปลงตาราง notifications
// ============================================================================
async function createAppNotification({
    targetUserId = null,
    title = 'แจ้งเตือนระบบ',
    message = '',
    category = null,
    dedupeKey = null,
    dedupeWindowMinutes = 30,
    linkUrl = null,
    coords = null
}) {
    const client = getNotifClient();
    const resolvedTargetId = targetUserId || await resolveActiveNotifUserId();
    const cleanTitle = String(title || '').trim();
    const cleanMessage = String(message || '').trim();
    const cleanDedupeKey = dedupeKey ? String(dedupeKey).trim() : null;

    if (!client || !resolvedTargetId || (!cleanTitle && !cleanMessage)) {
        return { ok: false, skipped: true, reason: 'missing_client_or_payload' };
    }

    let formattedMessage = cleanMessage;
    if (coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng))) {
        const latNum = Number(coords.lat).toFixed(5);
        const lngNum = Number(coords.lng).toFixed(5);
        if (!formattedMessage.includes(`${latNum},`) && !formattedMessage.includes('พิกัด:')) {
            formattedMessage = `${formattedMessage} | พิกัด: ${latNum}, ${lngNum}`.trim();
        }
    }
    if (linkUrl && !formattedMessage.includes(String(linkUrl))) {
        formattedMessage = `${formattedMessage} | ลิงก์: ${String(linkUrl).trim()}`.trim();
    }

    try {
        if (cleanDedupeKey) {
            const windowMs = Math.max(1, Number(dedupeWindowMinutes) || 30) * 60 * 1000;
            const sinceIso = new Date(Date.now() - windowMs).toISOString();
            const { data: existingRows, error: checkErr } = await client
                .from('notifications')
                .select('id, title, message, dedupe_key, created_at')
                .eq('user_id', resolvedTargetId)
                .gte('created_at', sinceIso)
                .order('created_at', { ascending: false })
                .limit(20);

            if (!checkErr && Array.isArray(existingRows)) {
                const duplicated = existingRows.some((row) => {
                    if (row?.dedupe_key && String(row.dedupe_key) === cleanDedupeKey) {
                        return true;
                    }
                    const hay = `${row?.title || ''} ${row?.message || ''}`;
                    return hay.includes(cleanDedupeKey);
                });
                if (duplicated) {
                    return { ok: true, skipped: true, reason: 'duplicate_within_window' };
                }
            }
        }

        const payload = {
            user_id: resolvedTargetId,
            title: cleanTitle || 'แจ้งเตือนระบบ',
            message: formattedMessage,
            dedupe_key: cleanDedupeKey,
            is_read: false
        };

        const { data: inserted, error: insertErr } = await client
            .from('notifications')
            .insert(payload)
            .select()
            .single();

        if (insertErr) {
            // หากชน Unique Index ของ dedupe_key ให้ถือว่าข้ามรายการซ้ำอย่างปลอดภัย
            if (insertErr.code === '23505') {
                return { ok: true, skipped: true, reason: 'duplicate_unique_index' };
            }
            throw insertErr;
        }

        const currentActiveId = await resolveActiveNotifUserId();
        if (currentActiveId && String(currentActiveId) === String(resolvedTargetId)) {
            await updateNotificationBadge();
            const modal = document.getElementById('notifications-modal');
            if (modal && modal.style.display !== 'none') {
                await loadUserNotifications();
            }
        }

        return { ok: true, data: inserted, category: category || classifyNotificationCategory(payload) };
    } catch (err) {
        console.warn('createAppNotification error:', err);
        return { ok: false, error: err };
    }
}

async function notifyTerritoryCaptureAlert({
    targetUserId = null,
    attackerName = 'ผู้เล่นอื่น',
    distanceMeters = null,
    lat = null,
    lng = null
}) {
    const distText = Number.isFinite(Number(distanceMeters))
        ? `ห่างจากโซนของคุณประมาณ ${Math.round(Number(distanceMeters))} เมตร`
        : 'ในระยะใกล้โซนที่คุณครอบครอง';

    const title = '⚔️ แจ้งเตือนการยึดพื้นที่ใกล้โซนของคุณ';
    const message = `${attackerName} มีกิจกรรมการยึดพื้นที่ ${distText} ภายใน 24 ชม. ที่ผ่านมา`;
    const dedupeKey = `TERRITORY_ALERT:${targetUserId || 'self'}:${Number.isFinite(Number(lat)) ? Number(lat).toFixed(3) : 'area'}:${Number.isFinite(Number(lng)) ? Number(lng).toFixed(3) : 'zone'}`;

    return createAppNotification({
        targetUserId,
        title,
        message,
        category: 'territory',
        dedupeKey,
        dedupeWindowMinutes: 180,
        coords: (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) ? { lat: Number(lat), lng: Number(lng) } : null
    });
}

async function notifyFriendOrCouponEvent({
    targetUserId,
    title,
    message,
    dedupeKey = null
}) {
    if (!targetUserId) return { ok: false, skipped: true, reason: 'missing_target_user_id' };
    return createAppNotification({
        targetUserId,
        title: title || '👥 อัปเดตเพื่อนและสิทธิ์รางวัล',
        message: message || '',
        category: 'social',
        dedupeKey,
        dedupeWindowMinutes: 5
    });
}

async function notifyClanOrRaidEvent({
    targetUserId = null,
    title,
    message,
    dedupeKey = null
}) {
    return createAppNotification({
        targetUserId,
        title: title || '🛡️ อัปเดตแคลนและแคมเปญ',
        message: message || '',
        category: 'system',
        dedupeKey,
        dedupeWindowMinutes: 15
    });
}

// ============================================================================
// 🏷️ การจำแนกหมวดหมู่และแยกข้อมูลรายละเอียดแจ้งเตือน
// ============================================================================
function classifyNotificationCategory(notif) {
    const text = `${notif?.title || ''} ${notif?.message || ''}`.toLowerCase();
    if (
        text.includes('อุทธรณ์') ||
        text.includes('ไม่ผ่านเกณฑ์') ||
        text.includes('พบความผิดปกติ') ||
        text.includes('journey_id:') ||
        text.includes('anti_cheat_log_id:')
    ) {
        return 'appeal';
    }
    if (
        text.includes('ยึดพื้นที่') ||
        text.includes('รุกราน') ||
        text.includes('อาณาเขต') ||
        text.includes('แย่งชิง')
    ) {
        return 'territory';
    }
    if (
        text.includes('เพื่อน') ||
        text.includes('คำขอเป็นเพื่อน') ||
        text.includes('โอนสิทธิ์') ||
        text.includes('ของขวัญ')
    ) {
        return 'social';
    }
    if (
        text.includes('รางวัล') ||
        text.includes('หลักฐาน') ||
        text.includes('#clm-') ||
        text.includes('truemoney') ||
        text.includes('store-banners') ||
        text.includes('คูปอง') ||
        text.includes('พอยต์')
    ) {
        return 'reward';
    }
    return 'system';
}

function getNotificationEventBadge(notif) {
    const cat = classifyNotificationCategory(notif);
    if (cat === 'appeal') {
        return { label: '📝 อุทธรณ์ทริป', bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
    }
    if (cat === 'territory') {
        return { label: '⚔️ พื้นที่', bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' };
    }
    if (cat === 'social') {
        return { label: '👥 เพื่อน & สิทธิ์', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
    }
    if (cat === 'reward') {
        return { label: '🎁 รางวัล', bg: '#fefce8', color: '#a16207', border: '#fef08a' };
    }
    return { label: '🛡️ ระบบ/แคลน', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' };
}

function parseNotificationDetails(notif) {
    const rawMsg = String(notif?.message || '');
    const urlMatch = rawMsg.match(/(https?:\/\/[^\s|]+)/);
    const proofUrl = urlMatch ? urlMatch[1].trim() : null;
    const claimMatch = rawMsg.match(/(#CLM-[A-Z0-9]+)/i);
    const claimCode = claimMatch ? claimMatch[1].toUpperCase() : null;
    const coordMatch = rawMsg.match(/พิกัด:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    const coords = coordMatch
        ? { lat: Number(coordMatch[1]), lng: Number(coordMatch[2]) }
        : null;

    const journeyMatch = rawMsg.match(/JOURNEY_ID:([0-9a-fA-F-]{36})/i);
    const logMatch = rawMsg.match(/ANTI_CHEAT_LOG_ID:([0-9a-fA-F-]{36})/i);
    const journeyId = journeyMatch ? journeyMatch[1] : null;
    const antiCheatLogId = logMatch ? logMatch[1] : null;

    let cleanText = rawMsg
        .replace(/JOURNEY_ID:[0-9a-fA-F-]{36}/gi, '')
        .replace(/ANTI_CHEAT_LOG_ID:[0-9a-fA-F-]{36}/gi, '');

    if (proofUrl) {
        cleanText = cleanText
            .replace(proofUrl, '')
            .replace(/\|\s*ดูหลักฐานการโอน\s*:\s*/g, '')
            .replace(/ดูหลักฐานการโอน\s*:\s*/g, '')
            .replace(/\|\s*ลิงก์\s*:\s*/g, '')
            .trim();
    }
    cleanText = cleanText
        .replace(/\|\s*\|/g, '|')
        .replace(/^\s*\|\s*|\s*\|\s*$/gm, '')
        .replace(/\n{2,}/g, '\n')
        .trim();

    return {
        cleanText,
        proofUrl,
        claimCode,
        coords,
        journeyId,
        antiCheatLogId,
        category: classifyNotificationCategory(notif)
    };
}

function focusMapFromNotificationCoords(lat, lng) {
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;

    closeNotificationsModal();

    if (typeof closeAllModals === 'function') {
        try { closeAllModals(); } catch (_) { }
    }

    if (typeof map !== 'undefined' && map && typeof map.setView === 'function') {
        map.setView([latNum, lngNum], Math.max(map.getZoom ? map.getZoom() : 16, 16), { animate: true });
        if (typeof showToast === 'function') {
            showToast(`📍 เลื่อนแผนที่ไปยังพิกัด ${latNum.toFixed(5)}, ${lngNum.toFixed(5)}`);
        }
    }
}

function setNotificationFilter(filterKey) {
    const valid = ['all', 'appeal', 'territory', 'social', 'reward', 'system'];
    currentNotifFilter = valid.includes(filterKey) ? filterKey : 'all';
    selectedNotifId = null;
    renderNotificationsInbox();
}

async function openNotificationDetail(notifId) {
    selectedNotifId = notifId;
    const target = cachedUserNotifications.find((n) => String(n.id) === String(notifId));
    renderNotificationsInbox();

    if (target && !target.is_read) {
        target.is_read = true;
        const client = getNotifClient();
        if (client) {
            await client
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notifId);
            await updateNotificationBadge();
        }
    }
}

function backToNotificationList() {
    selectedNotifId = null;
    renderNotificationsInbox();
}

async function loadUserNotifications() {
    const container = document.getElementById('notifications-list-container');
    if (!container) return;

    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();

    if (!client || !userId) {
        container.innerHTML = `
            <div style="text-align:center; color:#dc2626; padding:28px 14px; background:#fef2f2; border:1px solid #fecaca; border-radius:16px; font-size:13px; font-weight:600;">
                🔒 กรุณาล็อกอินก่อนเปิดดูกล่องจดหมายแจ้งเตือน
            </div>
        `;
        return;
    }

    subscribeNotificationsRealtime(userId);

    try {
        const { data: notifs, error } = await client
            .from('notifications')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        cachedUserNotifications = Array.isArray(notifs) ? notifs : [];
        renderNotificationsInbox();
    } catch (err) {
        console.error('Error loading notifications:', err);
        container.innerHTML = `
            <div style="text-align:center; color:#dc2626; padding:26px 14px; background:#fef2f2; border:1px solid #fecaca; border-radius:16px; font-size:13px; font-weight:600;">
                ❌ ไม่สามารถโหลดรายการแจ้งเตือนได้
            </div>
        `;
    }
}

function renderNotificationsInbox() {
    const container = document.getElementById('notifications-list-container');
    if (!container) return;

    if (selectedNotifId) {
        const item = cachedUserNotifications.find((n) => String(n.id) === String(selectedNotifId));
        if (item) {
            renderNotificationDetailView(container, item);
            return;
        }
        selectedNotifId = null;
    }

    const totalCount = cachedUserNotifications.length;
    const unreadCount = cachedUserNotifications.filter((n) => !n.is_read).length;
    const readCount = totalCount - unreadCount;

    const filteredList = cachedUserNotifications.filter((n) => {
        if (currentNotifFilter === 'all') return true;
        return classifyNotificationCategory(n) === currentNotifFilter;
    });

    const pillStyle = (key) => {
        const active = currentNotifFilter === key;
        return active
            ? 'background:#0f766e; color:#ffffff; border:1px solid #0f766e; font-weight:700; box-shadow:0 2px 6px rgba(15,118,110,0.22);'
            : 'background:#f8fafc; color:#475569; border:1px solid #e2e8f0; font-weight:600;';
    };

    let html = `
        <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:16px; padding:11px 12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    <span style="font-size:11.5px; color:#0f172a; font-weight:800;">กล่องจดหมาย</span>
                    <span style="font-size:11px; color:#64748b; font-weight:600;">
                        (${totalCount} รายการ${unreadCount > 0 ? ` • ยังไม่อ่าน ${unreadCount}` : ''})
                    </span>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${unreadCount > 0 ? `
                        <button type="button" onclick="markAllNotificationsAsRead()"
                            style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:5px 10px; border-radius:9px; font-size:11px; font-weight:700; cursor:pointer;">
                            ✓ อ่านทั้งหมด
                        </button>
                    ` : ''}
                    ${readCount > 0 ? `
                        <button type="button" onclick="deleteReadNotifications()"
                            style="background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:5px 10px; border-radius:9px; font-size:11px; font-weight:700; cursor:pointer;">
                            🗑️ ลบที่อ่านแล้ว
                        </button>
                    ` : ''}
                </div>
            </div>

            <div style="display:flex; gap:6px; overflow-x:auto; padding-bottom:2px;">
                <button type="button" onclick="setNotificationFilter('all')"
                    style="${pillStyle('all')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    ทั้งหมด
                </button>
                <button type="button" onclick="setNotificationFilter('territory')"
                    style="${pillStyle('territory')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    ⚔️ พื้นที่
                </button>
                <button type="button" onclick="setNotificationFilter('social')"
                    style="${pillStyle('social')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    👥 เพื่อน & สิทธิ์
                </button>
                <button type="button" onclick="setNotificationFilter('reward')"
                    style="${pillStyle('reward')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    🎁 รางวัล & หลักฐาน
                </button>
                <button type="button" onclick="setNotificationFilter('system')"
                    style="${pillStyle('system')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    🛡️ ระบบ / แคลน
                </button>
                <button type="button" onclick="setNotificationFilter('appeal')"
                    style="${pillStyle('appeal')} padding:5px 11px; border-radius:999px; font-size:11px; cursor:pointer; white-space:nowrap;">
                    📝 อุทธรณ์ทริป
                </button>
            </div>
        </div>
    `;

    if (filteredList.length === 0) {
        html += `
            <div style="text-align:center; color:#64748b; padding:34px 14px; font-size:13px; background:#f8fafc; border-radius:16px; border:1px dashed #cbd5e1;">
                <div style="font-size:26px; margin-bottom:6px;">📭</div>
                <div style="font-weight:700; color:#334155;">ไม่มีรายการแจ้งเตือนในหมวดหมู่นี้</div>
            </div>
        `;
        container.innerHTML = html;
        return;
    }

    filteredList.forEach((n) => {
        const parsed = parseNotificationDetails(n);
        const badgeInfo = getNotificationEventBadge(n);
        const dateStr = new Date(n.created_at).toLocaleString('th-TH', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });

        const isUnread = !n.is_read;
        const cardStyle = isUnread
            ? 'background:linear-gradient(180deg, #f0fdfa 0%, #ffffff 100%); border:1px solid #99f6e4; border-left:4px solid #0f766e;'
            : 'background:#ffffff; border:1px solid #e2e8f0; border-left:4px solid #cbd5e1;';

        const iconBadge = parsed.category === 'territory'
            ? '⚔️'
            : parsed.category === 'social'
                ? '👥'
                : parsed.category === 'reward'
                    ? (isUnread ? '🎁' : '📩')
                    : (isUnread ? '🔔' : '✉️');

        const safeId = escapeNotifHtml(n.id);

        html += `
            <div onclick="openNotificationDetail('${safeId}')"
                style="${cardStyle} border-radius:14px; padding:12px; margin-bottom:8px; display:flex; align-items:flex-start; gap:10px; cursor:pointer; box-shadow:0 2px 8px rgba(15,23,42,0.04);">
                <div style="width:38px; height:38px; border-radius:12px; background:${isUnread ? '#ccfbf1' : '#f1f5f9'}; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0;">
                    ${iconBadge}
                </div>

                <div style="flex:1; min-width:0;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px;">
                        <span style="font-size:13px; font-weight:${isUnread ? '800' : '600'}; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                            ${escapeNotifHtml(n.title || 'แจ้งเตือนระบบ')}
                        </span>
                        <span style="font-size:10.5px; color:#64748b; white-space:nowrap; flex-shrink:0;">
                            ${escapeNotifHtml(dateStr)}
                        </span>
                    </div>

                    <div style="font-size:12px; color:#475569; line-height:1.45; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">
                        ${escapeNotifHtml(parsed.cleanText)}
                    </div>

                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; gap:6px;">
                        <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
                            ${isUnread ? `<span style="background:#0f766e; color:#fff; font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px;">ใหม่</span>` : ''}
                            <span style="background:${badgeInfo.bg}; color:${badgeInfo.color}; border:1px solid ${badgeInfo.border}; font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px;">
                                ${escapeNotifHtml(badgeInfo.label)}
                            </span>
                            ${parsed.proofUrl ? `<span style="background:#fef3c7; color:#92400e; font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px;">📎 หลักฐาน</span>` : ''}
                            ${parsed.coords ? `<span style="background:#eff6ff; color:#1d4ed8; font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px;">📍 พิกัด</span>` : ''}
                        </div>

                        <button type="button"
                            onclick="event.stopPropagation(); deleteSingleNotification('${safeId}')"
                            title="ลบข้อความนี้"
                            style="background:#fff1f2; color:#e11d48; border:1px solid #fecdd3; border-radius:8px; padding:4px 8px; font-size:11px; font-weight:700; cursor:pointer; flex-shrink:0;">
                            🗑️ ลบ
                        </button>
                    </div>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
}

function renderNotificationDetailView(container, notif) {
    const parsed = parseNotificationDetails(notif);
    const badgeInfo = getNotificationEventBadge(notif);
    const fullDateStr = new Date(notif.created_at).toLocaleString('th-TH', {
        dateStyle: 'medium',
        timeStyle: 'short'
    });
    const safeId = escapeNotifHtml(notif.id);

    container.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <button type="button" onclick="backToNotificationList()"
                    style="background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; padding:6px 12px; border-radius:10px; font-size:12px; font-weight:700; cursor:pointer;">
                    ← กลับหน้ารายการ
                </button>
                <button type="button" onclick="deleteSingleNotification('${safeId}')"
                    style="background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:6px 12px; border-radius:10px; font-size:12px; font-weight:700; cursor:pointer;">
                    🗑️ ลบข้อความนี้
                </button>
            </div>

            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:16px; padding:15px;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
                    <div style="font-size:15px; font-weight:800; color:#0f172a;">
                        ${escapeNotifHtml(notif.title || 'แจ้งเตือนระบบ')}
                    </div>
                    <span style="background:${badgeInfo.bg}; color:${badgeInfo.color}; border:1px solid ${badgeInfo.border}; font-size:10.5px; font-weight:700; padding:3px 9px; border-radius:999px;">
                        ${escapeNotifHtml(badgeInfo.label)}
                    </span>
                </div>

                <div style="font-size:11px; color:#64748b; margin-bottom:10px;">
                    ได้รับเมื่อ: ${escapeNotifHtml(fullDateStr)}
                </div>

                ${parsed.claimCode ? `
                    <div style="display:inline-block; background:#dcfce7; color:#166534; font-size:11px; font-weight:700; padding:4px 10px; border-radius:8px; margin-bottom:10px;">
                        รหัสคำขอ: ${escapeNotifHtml(parsed.claimCode)}
                    </div>
                ` : ''}

                <div style="font-size:13px; color:#1e293b; line-height:1.65; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:12px; white-space:pre-line;">
                    ${escapeNotifHtml(parsed.cleanText)}
                </div>

                ${parsed.coords ? `
                    <button type="button" onclick="focusMapFromNotificationCoords(${parsed.coords.lat}, ${parsed.coords.lng})"
                        style="margin-top:10px; width:100%; background:#0f766e; color:#ffffff; border:none; padding:9px 12px; border-radius:11px; font-size:12px; font-weight:700; cursor:pointer;">
                        📍 ไปยังพิกัดบนแผนที่ (${parsed.coords.lat.toFixed(4)}, ${parsed.coords.lng.toFixed(4)})
                    </button>
                ` : ''}

                ${parsed.proofUrl ? `
                    <div style="margin-top:12px; background:#ffffff; border:1px solid #a7f3d0; border-radius:14px; padding:11px;">
                        <div style="font-size:12px; font-weight:700; color:#047857; margin-bottom:8px;">
                            📎 หลักฐานการจัดส่งรางวัล / สลิปการโอน
                        </div>
                        <a href="${escapeNotifHtml(parsed.proofUrl)}" target="_blank" rel="noopener" style="display:block;">
                            <img src="${escapeNotifHtml(parsed.proofUrl)}" alt="หลักฐานการโอน"
                                style="width:100%; max-height:240px; object-fit:contain; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;" />
                        </a>
                        <a href="${escapeNotifHtml(parsed.proofUrl)}" target="_blank" rel="noopener"
                            style="display:block; text-align:center; margin-top:8px; background:#0f766e; color:#ffffff; text-decoration:none; padding:8px 12px; border-radius:10px; font-size:12px; font-weight:700;">
                            🔍 เปิดดูรูปหลักฐานขนาดเต็ม
                        </a>
                    </div>
                ` : ''}

                ${buildFrameClaimActionHtml(notif, parsed)}

                ${buildJourneyAppealActionHtml(notif, parsed)}
            </div>
        </div>
    `;
}

async function deleteSingleNotification(notifId) {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId || !notifId) return;

    const target = cachedUserNotifications.find((n) => String(n.id) === String(notifId));
    const targetTitle = target?.title ? `"${target.title}"` : 'ข้อความแจ้งเตือนนี้';

    showInAppNotifConfirm({
        title: 'ลบข้อความแจ้งเตือน?',
        message: `ต้องการลบ ${targetTitle} ออกจากกล่องจดหมายใช่หรือไม่? (ประวัติคำขอหรือคูปองของคุณจะไม่ถูกลบ)`,
        confirmText: 'ลบข้อความ',
        onConfirm: async () => {
            try {
                const { error } = await client
                    .from('notifications')
                    .delete()
                    .eq('id', notifId)
                    .eq('user_id', userId);

                if (error) throw error;

                cachedUserNotifications = cachedUserNotifications.filter((n) => String(n.id) !== String(notifId));
                if (String(selectedNotifId) === String(notifId)) {
                    selectedNotifId = null;
                }

                renderNotificationsInbox();
                await updateNotificationBadge();

                if (typeof showToast === 'function') {
                    showToast('🗑️ ลบข้อความแจ้งเตือนเรียบร้อยแล้ว');
                }
            } catch (err) {
                console.error('Error deleting notification:', err);
                if (typeof showToast === 'function') {
                    showToast('❌ ลบข้อความไม่สำเร็จ: ' + (err.message || ''));
                }
            }
        }
    });
}

async function deleteReadNotifications() {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) return;

    const readIds = cachedUserNotifications.filter((n) => n.is_read).map((n) => n.id);
    if (readIds.length === 0) return;

    showInAppNotifConfirm({
        title: 'ลบข้อความที่อ่านแล้วทั้งหมด?',
        message: `ระบบจะลบข้อความที่อ่านแล้วจำนวน ${readIds.length} รายการออกจากกล่องจดหมายของคุณทันที`,
        confirmText: `ลบ ${readIds.length} รายการ`,
        onConfirm: async () => {
            try {
                const { error } = await client
                    .from('notifications')
                    .delete()
                    .eq('user_id', userId)
                    .eq('is_read', true);

                if (error) throw error;

                cachedUserNotifications = cachedUserNotifications.filter((n) => !n.is_read);
                selectedNotifId = null;
                renderNotificationsInbox();
                await updateNotificationBadge();

                if (typeof showToast === 'function') {
                    showToast('🗑️ ลบข้อความที่อ่านแล้วทั้งหมดเรียบร้อยแล้ว');
                }
            } catch (err) {
                console.error('Error deleting read notifications:', err);
                if (typeof showToast === 'function') {
                    showToast('❌ ลบข้อความที่อ่านแล้วไม่สำเร็จ: ' + (err.message || ''));
                }
            }
        }
    });
}

async function markNotificationAsRead(notifId) {
    const client = getNotifClient();
    if (!client || !notifId) return;

    try {
        const { error } = await client
            .from('notifications')
            .update({ is_read: true })
            .eq('id', notifId);

        if (error) throw error;
        await Promise.all([
            loadUserNotifications(),
            updateNotificationBadge()
        ]);
    } catch (err) {
        console.error('Error marking notification as read:', err);
    }
}

async function markAllNotificationsAsRead() {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) return;

    try {
        const { error } = await client
            .from('notifications')
            .update({ is_read: true })
            .eq('user_id', userId)
            .eq('is_read', false);

        if (error) throw error;

        if (typeof showToast === 'function') {
            showToast('✓ ทำเครื่องหมายว่าอ่านทั้งหมดแล้ว');
        }
        await Promise.all([
            loadUserNotifications(),
            updateNotificationBadge()
        ]);
    } catch (err) {
        console.error('Error marking all notifications as read:', err);
        if (typeof showToast === 'function') {
            showToast('❌ ไม่สามารถอัปเดตสถานะแจ้งเตือนได้');
        }
    }
}

// ============================================================================
// 🎖️ ระบบจดหมายแจ้งสิทธิ์กรอบตามขั้นเลเวล & กดรับเข้ากระเป๋าส่วนตัว
// ============================================================================
const LEVEL_FRAME_MILESTONES = [
    { tier: 1, minLevel: 1, frameId: 'user-frame-tier-1', label: 'กรอบขั้น 1 (Lv.1+)' },
    { tier: 2, minLevel: 6, frameId: 'user-frame-tier-2', label: 'กรอบขั้น 2 (Lv.6+)' },
    { tier: 3, minLevel: 13, frameId: 'user-frame-tier-3', label: 'กรอบขั้น 3 (Lv.13+)' },
    { tier: 4, minLevel: 23, frameId: 'user-frame-tier-4', label: 'กรอบขั้น 4 (Lv.23+)' },
    { tier: 5, minLevel: 35, frameId: 'user-frame-tier-5', label: 'กรอบขั้น 5 (Lv.35+)' },
    { tier: 6, minLevel: 45, frameId: 'user-frame-tier-6', label: 'กรอบขั้น 6 (Lv.45+)' }
];

function extractFrameIdFromNotification(notif, parsed) {
    const raw = `${notif?.title || ''} ${notif?.message || ''} ${parsed?.cleanText || ''}`;
    const match = raw.match(/(?:FRAME_ID|กรอบรหัส)\s*:\s*([a-zA-Z0-9_-]+)/i);
    if (match && match[1]) return match[1].trim();

    const tierMatch = raw.match(/ขั้น\s*([1-6])/);
    if (tierMatch && tierMatch[1]) {
        const found = LEVEL_FRAME_MILESTONES.find((m) => String(m.tier) === String(tierMatch[1]));
        if (found) return found.frameId;
    }
    return null;
}

function buildFrameClaimActionHtml(notif, parsed) {
    const frameId = extractFrameIdFromNotification(notif, parsed);
    if (!frameId) return '';

    const claimedKey = `kaokhet_frame_claimed_${notif?.id || frameId}`;
    const alreadyClaimed = localStorage.getItem(claimedKey) === 'true';

    if (alreadyClaimed) {
        return `
            <div style="margin-top:12px; padding:10px 12px; border-radius:12px; background:#ecfdf5; border:1px solid #a7f3d0; color:#047857; font-size:12px; font-weight:700; text-align:center;">
                ✅ รับกรอบเข้ากระเป๋าส่วนตัวแล้ว (${escapeNotifHtml(frameId)})
            </div>
        `;
    }

    return `
        <button type="button" onclick="claimFrameFromNotification('${escapeNotifHtml(notif.id)}', '${escapeNotifHtml(frameId)}')"
            style="margin-top:12px; width:100%; background:#0f766e; color:#ffffff; border:none; padding:10px 14px; border-radius:12px; font-size:12.5px; font-weight:800; cursor:pointer;">
            🎁 กดรับกรอบเข้ากระเป๋าส่วนตัว (อายุ 30 วัน)
        </button>
    `;
}

async function claimFrameFromNotification(notifId, frameId) {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId || !frameId) {
        if (typeof showToast === 'function') showToast('⚠️ กรุณาล็อกอินก่อนรับกรอบครับ');
        return;
    }

    try {
        const expiresAtIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const { error: upsertErr } = await client
            .from('user_personal_frames')
            .upsert(
                {
                    user_id: userId,
                    frame_id: frameId,
                    expires_at: expiresAtIso,
                    acquired_from: 'level_mail'
                },
                { onConflict: 'user_id,frame_id' }
            );

        if (upsertErr) throw upsertErr;

        localStorage.setItem(`kaokhet_frame_claimed_${notifId || frameId}`, 'true');

        if (notifId) {
            await client
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notifId)
                .eq('user_id', userId);
        }

        if (typeof window.syncUserFrameModuleState === 'function') {
            await window.syncUserFrameModuleState();
        }
        await Promise.all([loadUserNotifications(), updateNotificationBadge()]);

        if (typeof showToast === 'function') {
            showToast('🎉 รับกรอบเข้ากระเป๋าส่วนตัวเรียบร้อยแล้ว (ใช้งานได้ 30 วัน)');
        }
    } catch (err) {
        console.warn('claimFrameFromNotification error:', err);
        if (typeof showToast === 'function') {
            showToast('❌ ไม่สามารถรับกรอบจากจดหมายได้: ' + (err.message || ''));
        }
    }
}

async function syncLevelFrameNotifications({ currentLevel = 1 } = {}) {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) return;

    const lv = Math.max(1, Number(currentLevel) || 1);
    const unlocked = LEVEL_FRAME_MILESTONES.filter((m) => lv >= m.minLevel);
    if (unlocked.length === 0) return;

    try {
        const { data: existingNotifs, error: notifErr } = await client
            .from('notifications')
            .select('id, title, message, dedupe_key')
            .eq('user_id', userId);

        if (notifErr) {
            console.warn('syncLevelFrameNotifications fetch error:', notifErr);
            return;
        }

        const existingList = Array.isArray(existingNotifs) ? existingNotifs : [];

        const { data: ownedFrames } = await client
            .from('user_personal_frames')
            .select('frame_id')
            .eq('user_id', userId);

        const ownedFrameIds = new Set(
            (Array.isArray(ownedFrames) ? ownedFrames : []).map((r) => String(r.frame_id || '').trim())
        );

        for (const m of unlocked) {
            if (ownedFrameIds.has(m.frameId)) {
                continue;
            }

            const expectedDedupeKey = `LEVEL_FRAME_MAIL:${userId}:${m.frameId}`;
            const alreadyExists = existingList.some((row) => {
                if (row?.dedupe_key && String(row.dedupe_key) === expectedDedupeKey) {
                    return true;
                }
                const combined = `${row?.title || ''} ${row?.message || ''}`;
                return (
                    combined.includes(`FRAME_ID:${m.frameId}`) ||
                    combined.includes(expectedDedupeKey) ||
                    combined.includes(m.label)
                );
            });

            if (alreadyExists) {
                continue;
            }

            await createAppNotification({
                targetUserId: userId,
                title: `🎖️ แจ้งสิทธิ์กรอบโปรไฟล์ ${m.label}`,
                message: `คุณปลดล็อกสิทธิ์ ${m.label} แล้ว กดเปิดดูรายละเอียดเพื่อรับกรอบเข้ากระเป๋าส่วนตัว (อายุ 30 วัน) | FRAME_ID:${m.frameId}`,
                category: 'reward',
                dedupeKey: expectedDedupeKey,
                dedupeWindowMinutes: 60 * 24 * 365
            });

            existingList.push({
                title: `🎖️ แจ้งสิทธิ์กรอบโปรไฟล์ ${m.label}`,
                message: `FRAME_ID:${m.frameId}`,
                dedupe_key: expectedDedupeKey
            });
        }
    } catch (err) {
        console.warn('syncLevelFrameNotifications error:', err);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    bindNotificationBellTriggers();
    await updateNotificationBadge();
});

if (typeof window !== 'undefined') {
    window.syncLevelFrameNotifications = syncLevelFrameNotifications;
    window.claimFrameFromNotification = claimFrameFromNotification;
}

// ============================================================================
// 📝 ฟอร์มยื่นอุทธรณ์ทริปไม่ผ่านเกณฑ์ / พบความผิดปกติ (journey_appeals)
// ============================================================================
const APPEAL_STORAGE_BUCKET = (typeof STORE_BANNERS_BUCKET !== 'undefined' && STORE_BANNERS_BUCKET)
    ? STORE_BANNERS_BUCKET
    : 'store-banners';
const APPEAL_MAX_ATTEMPTS_PER_JOURNEY = 2;

function buildJourneyAppealActionHtml(notif, parsed) {
    const combinedText = `${notif?.title || ''} ${notif?.message || ''} ${parsed?.cleanText || ''}`;

    // ซ่อนปุ่มยื่นอุทธรณ์ทันที หากเป็นจดหมายแจ้งผลที่อนุมัติผ่านแล้ว
    const isApprovedNotice =
        /อนุมัติแล้ว|ได้รับการอนุมัติ|อนุมัติคำอุทธรณ์|คืนสิทธิ์เรียบร้อย/i.test(combinedText) &&
        !/ไม่ผ่าน|ไม่อนุมัติ|พบความผิดปกติ/i.test(combinedText);

    if (isApprovedNotice) {
        return '';
    }

    if (parsed.category !== 'appeal' && !parsed.journeyId && !parsed.antiCheatLogId) {
        return '';
    }

    const safeNotifId = escapeNotifHtml(notif?.id || '');
    const safeJourneyId = escapeNotifHtml(parsed.journeyId || '');
    const safeLogId = escapeNotifHtml(parsed.antiCheatLogId || '');

    return `
        <div id="appeal-section-${safeNotifId}" style="margin-top:12px; background:#fffbeb; border:1px solid #fde68a; border-radius:14px; padding:12px;">
            <div style="font-size:12px; font-weight:800; color:#92400e; margin-bottom:4px;">
                ⚖️ ไม่เห็นด้วยกับผลการตรวจสอบรอบนี้?
            </div>
            <div style="font-size:11.5px; color:#78350f; line-height:1.5; margin-bottom:10px;">
                อธิบายสภาพแวดล้อมขณะทำกิจกรรมพร้อมแนบรูปหลักฐานประกอบเพื่อให้แอดมินตรวจสอบ (ยื่นซ้ำได้สูงสุด ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้ง/ทริป หากผลก่อนหน้าไม่ผ่าน)
            </div>
            <div id="appeal-status-box-${safeNotifId}" style="margin-bottom:8px; font-size:11.5px; color:#475569;"></div>
            <button type="button"
                onclick="openJourneyAppealModal('${safeNotifId}', '${safeJourneyId}', '${safeLogId}')"
                style="width:100%; background:#d97706; color:#ffffff; border:none; padding:10px 14px; border-radius:11px; font-size:12.5px; font-weight:800; cursor:pointer;">
                📝 ยื่นอุทธรณ์ทริปนี้
            </button>
        </div>
    `;
}

function ensureJourneyAppealModal() {
    let modal = document.getElementById('journey-appeal-modal');
    if (modal) {
        if (modal.parentElement !== document.body) {
            document.body.appendChild(modal);
        }
        return modal;
    }

    modal = document.createElement('div');
    modal.id = 'journey-appeal-modal';
    modal.style.cssText = [
        'display:none',
        'position:fixed',
        'inset:0',
        'background:rgba(15, 23, 42, 0.65)',
        'backdrop-filter:blur(4px)',
        'z-index:100002',
        'align-items:center',
        'justify-content:center',
        'padding:18px'
    ].join(';');

    modal.innerHTML = `
        <div style="background:#ffffff; width:100%; max-width:440px; border-radius:20px; padding:20px; box-shadow:0 24px 48px rgba(15,23,42,0.3); max-height:90vh; overflow-y:auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                <div style="font-size:15.5px; font-weight:800; color:#0f172a;">📝 แบบฟอร์มยื่นอุทธรณ์ทริป</div>
                <button type="button" onclick="closeJourneyAppealModal()"
                    style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:9px; padding:4px 10px; font-size:12px; font-weight:700; cursor:pointer;">
                    ✕
                </button>
            </div>

            <div id="appeal-target-info" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:10px 12px; font-size:11.5px; color:#475569; margin-bottom:12px; line-height:1.55;"></div>

            <form id="journey-appeal-form" onsubmit="submitJourneyAppealForm(event)">
                <input type="hidden" id="appeal-notif-id" />
                <input type="hidden" id="appeal-journey-id" />
                <input type="hidden" id="appeal-log-id" />

                <div style="margin-bottom:12px;">
                    <label for="appeal-reason-input" style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:5px;">
                        เหตุผล / สภาพแวดล้อมที่เกิดขึ้น *
                    </label>
                    <textarea id="appeal-reason-input" rows="4" required
                        placeholder="เช่น เดินในพื้นที่อาคารสูง/ต้นไม้ทึบทำให้ GPS กระโดด หรือสมาร์ตวอตช์ส่งข้อมูลก้าวช้ากว่าปกติ"
                        style="width:100%; box-sizing:border-box; padding:10px 12px; border:1px solid #cbd5e1; border-radius:12px; font-size:12.5px; font-family:inherit; color:#0f172a;"></textarea>
                </div>

                <div style="margin-bottom:14px;">
                    <label for="appeal-evidence-files" style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:5px;">
                        แนบรูปหลักฐาน (เช่น ภาพหน้าจอจากแอปอื่นหรืออุปกรณ์สวมใส่ — เลือกได้หลายรูป)
                    </label>
                    <input id="appeal-evidence-files" type="file" accept="image/*" multiple
                        style="width:100%; font-size:12px; color:#334155;" />
                </div>

                <div style="display:flex; gap:8px; justify-content:flex-end;">
                    <button type="button" onclick="closeJourneyAppealModal()"
                        style="padding:10px 14px; border-radius:11px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155; font-size:12.5px; font-weight:700; cursor:pointer;">
                        ยกเลิก
                    </button>
                    <button id="appeal-submit-btn" type="submit"
                        style="padding:10px 16px; border-radius:11px; border:none; background:#0f766e; color:#ffffff; font-size:12.5px; font-weight:800; cursor:pointer;">
                        ส่งคำอุทธรณ์
                    </button>
                </div>
            </form>
        </div>
    `;

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeJourneyAppealModal();
    });

    document.body.appendChild(modal);
    return modal;
}

async function openJourneyAppealModal(notifId, journeyId = '', antiCheatLogId = '') {
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) {
        if (typeof showToast === 'function') showToast('⚠️ กรุณาล็อกอินก่อนยื่นอุทธรณ์ครับ');
        return;
    }

    let attemptNumber = 1;
    let isResubmitAfterReject = false;

    if (journeyId) {
        const { data: existingAppeals } = await client
            .from('journey_appeals')
            .select('id, status, created_at')
            .eq('user_id', userId)
            .eq('journey_id', journeyId)
            .order('created_at', { ascending: false });

        const rows = Array.isArray(existingAppeals) ? existingAppeals : [];
        const latest = rows[0] || null;

        if (latest && (latest.status === 'pending' || latest.status === 'approved')) {
            const statusText = latest.status === 'approved'
                ? 'ทริปนี้ได้รับการอนุมัติคำอุทธรณ์แล้ว'
                : 'ทริปนี้อยู่ระหว่างรอแอดมินตรวจสอบคำอุทธรณ์อยู่แล้วครับ';
            if (typeof showToast === 'function') showToast(`ℹ️ ${statusText}`);
            return;
        }

        if (rows.length >= APPEAL_MAX_ATTEMPTS_PER_JOURNEY) {
            if (typeof showToast === 'function') {
                showToast(`⚠️ ทริปนี้ยื่นอุทธรณ์ครบ ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้งแล้ว ไม่สามารถยื่นซ้ำได้อีก`);
            }
            return;
        }

        attemptNumber = rows.length + 1;
        isResubmitAfterReject = latest?.status === 'rejected';
    }

    const modal = ensureJourneyAppealModal();
    document.getElementById('appeal-notif-id').value = notifId || '';
    document.getElementById('appeal-journey-id').value = journeyId || '';
    document.getElementById('appeal-log-id').value = antiCheatLogId || '';
    document.getElementById('appeal-reason-input').value = '';
    document.getElementById('appeal-evidence-files').value = '';

    const infoEl = document.getElementById('appeal-target-info');
    if (infoEl) {
        infoEl.innerHTML = `
            <div><strong>รหัสทริป (Journey ID):</strong> <code>${escapeNotifHtml(journeyId || 'ไม่ระบุ')}</code></div>
            <div><strong>รหัส Log (Anti-Cheat Log ID):</strong> <code>${escapeNotifHtml(antiCheatLogId || 'ไม่ระบุ')}</code></div>
            <div><strong>รอบการยื่น:</strong> ครั้งที่ ${attemptNumber} / ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY}${isResubmitAfterReject ? ' (ยื่นซ้ำหลังผลไม่ผ่าน — กรุณาแนบหลักฐานเพิ่มเติม)' : ''
            }</div>
        `;
    }

    modal.style.display = 'flex';
}

function closeJourneyAppealModal() {
    const modal = document.getElementById('journey-appeal-modal');
    if (modal) modal.style.display = 'none';
}

async function uploadAppealEvidenceFiles(files, userId) {
    const client = getNotifClient();
    if (!client?.storage || !Array.isArray(files) || files.length === 0) return [];

    const uploadedUrls = [];
    for (const file of files) {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const path = `journey-appeals/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

        const { error: upErr } = await client.storage
            .from(APPEAL_STORAGE_BUCKET)
            .upload(path, file, { cacheControl: '3600', upsert: false });

        if (upErr) {
            throw new Error(`อัปโหลดหลักฐานไม่สำเร็จ: ${upErr.message}`);
        }

        const { data: pub } = client.storage
            .from(APPEAL_STORAGE_BUCKET)
            .getPublicUrl(path);

        if (pub?.publicUrl) {
            uploadedUrls.push(pub.publicUrl);
        }
    }

    return uploadedUrls;
}

async function submitJourneyAppealForm(event) {
    event.preventDefault();
    const client = getNotifClient();
    const userId = await resolveActiveNotifUserId();
    if (!client || !userId) return;

    const notifId = document.getElementById('appeal-notif-id')?.value || null;
    const journeyId = document.getElementById('appeal-journey-id')?.value || null;
    const antiCheatLogId = document.getElementById('appeal-log-id')?.value || null;
    const reason = document.getElementById('appeal-reason-input')?.value.trim() || '';
    const fileInput = document.getElementById('appeal-evidence-files');
    const files = fileInput?.files ? Array.from(fileInput.files) : [];

    if (!reason) {
        if (typeof showToast === 'function') showToast('⚠️ กรุณากรอกเหตุผลหรือสภาพแวดล้อมก่อนส่งครับ');
        return;
    }

    const submitBtn = document.getElementById('appeal-submit-btn');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'กำลังส่ง...';
    }

    try {
        if (journeyId) {
            const { data: existingRows } = await client
                .from('journey_appeals')
                .select('id, status')
                .eq('user_id', userId)
                .eq('journey_id', journeyId);

            if (Array.isArray(existingRows) && existingRows.length >= APPEAL_MAX_ATTEMPTS_PER_JOURNEY) {
                throw new Error(`ทริปนี้ยื่นอุทธรณ์ครบ ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้งแล้ว`);
            }
        }

        const evidenceUrls = await uploadAppealEvidenceFiles(files, userId);

        const { error: insertErr } = await client
            .from('journey_appeals')
            .insert({
                user_id: userId,
                journey_id: journeyId || null,
                anti_cheat_log_id: antiCheatLogId || null,
                reason,
                evidence_urls: evidenceUrls,
                status: 'pending'
            });

        if (insertErr) throw insertErr;

        if (notifId) {
            await client
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notifId)
                .eq('user_id', userId);
        }

        closeJourneyAppealModal();
        await updateNotificationBadge();
        if (typeof showToast === 'function') {
            showToast('✅ ส่งคำอุทธรณ์เรียบร้อยแล้ว รอแอดมินตรวจสอบครับ');
        }
    } catch (err) {
        console.error('submitJourneyAppealForm error:', err);
        if (typeof showToast === 'function') {
            showToast('❌ ส่งคำอุทธรณ์ไม่สำเร็จ: ' + (err.message || ''));
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'ส่งคำอุทธรณ์';
        }
    }
}