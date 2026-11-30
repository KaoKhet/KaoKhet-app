// ============================================================================
// 🔔 notificationModule.js — กล่องจดหมายแจ้งเตือน พอยต์ ฟิลด์พิเศษ และเหตุการณ์จริงในเกม
// ============================================================================

let notificationRealtimeChannel = null;
let cachedUserNotifications = [];
let currentNotifFilter = 'all'; // 'all' | 'territory' | 'social' | 'reward' | 'system'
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
                    await updateNotificationBadge();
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

        const latestPoints = profileData?.points || 0;
        const pointsDisplay = document.getElementById('user-points-val');
        if (pointsDisplay) pointsDisplay.innerText = `${latestPoints} Points`;

        const sponsorPointsDisplay = document.getElementById('sponsor-user-points');
        if (sponsorPointsDisplay) sponsorPointsDisplay.innerText = `${latestPoints} Points`;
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
        if (dedupeKey) {
            const windowMs = Math.max(1, Number(dedupeWindowMinutes) || 30) * 60 * 1000;
            const sinceIso = new Date(Date.now() - windowMs).toISOString();
            const { data: existingRows, error: checkErr } = await client
                .from('notifications')
                .select('id, title, message, created_at')
                .eq('user_id', resolvedTargetId)
                .gte('created_at', sinceIso)
                .order('created_at', { ascending: false })
                .limit(15);

            if (!checkErr && Array.isArray(existingRows)) {
                const duplicated = existingRows.some((row) => {
                    const hay = `${row?.title || ''} ${row?.message || ''}`;
                    return hay.includes(String(dedupeKey));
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
            is_read: false
        };

        const { data: inserted, error: insertErr } = await client
            .from('notifications')
            .insert(payload)
            .select()
            .single();

        if (insertErr) throw insertErr;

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
    if (cat === 'territory') {
        return { label: '⚔️ พื้นที่', bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' };
    }
    if (cat === 'social') {
        return { label: '👥 เพื่อน & สิทธิ์', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
    }
    if (cat === 'reward') {
        return { label: '🎁 รางวัล', bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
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

    let cleanText = rawMsg;
    if (proofUrl) {
        cleanText = cleanText
            .replace(proofUrl, '')
            .replace(/\|\s*ดูหลักฐานการโอน\s*:\s*/g, '')
            .replace(/ดูหลักฐานการโอน\s*:\s*/g, '')
            .replace(/\|\s*ลิงก์\s*:\s*/g, '')
            .trim();
    }
    cleanText = cleanText.replace(/\|\s*\|/g, '|').replace(/\|\s*$/g, '').trim();

    return {
        cleanText,
        proofUrl,
        claimCode,
        coords,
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
    const valid = ['all', 'territory', 'social', 'reward', 'system'];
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

document.addEventListener('DOMContentLoaded', async () => {
    bindNotificationBellTriggers();
    await updateNotificationBadge();
});