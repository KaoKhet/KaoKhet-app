// ============================================================================
// journeyAppea.js — หน้าแอดมินตรวจสอบคำอุทธรณ์ทริป (journey_appeals)
// ============================================================================

const APPEAL_SUPABASE_URL = 'https://gnkfvgikmbbudvkblcnx.supabase.co';
const APPEAL_SUPABASE_ANON_KEY = 'sb_publishable_y7mJl9_LvLkKPOrInpoucg_BN7xR3UI';
const APPEAL_MAX_ATTEMPTS_PER_JOURNEY = 2; // ยื่นครั้งแรก + ยื่นซ้ำได้อีก 1 ครั้งเมื่อไม่ผ่าน

const APPEAL_ADMIN_EMAILS = [
    // 'admin@example.com'
];

const appealSupabaseClient = window.supabase
    ? window.supabase.createClient(APPEAL_SUPABASE_URL, APPEAL_SUPABASE_ANON_KEY)
    : null;

let currentAppealAdminUser = null;
let isAppealAdminVerified = false;

let appealsCache = [];
let currentAppealFilter = 'pending';
let appealSearchQuery = '';
let pendingDecisionState = null; // { appeal, mode: 'approve' | 'reject' }

function escapeAppealHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatAppealDate(isoString) {
    if (!isoString) return '-';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function showAppealBanner(type, text) {
    const el = document.getElementById('status-banner');
    if (!el) return;
    el.className = `status-banner show ${type || ''}`.trim();
    el.textContent = text;
}

function hideAppealBanner() {
    const el = document.getElementById('status-banner');
    if (!el) return;
    el.className = 'status-banner';
    el.textContent = '';
}

function getSelectedRewardMode() {
    const checked = document.querySelector('input[name="approve-reward-mode"]:checked');
    return checked?.value === 'custom_override' ? 'custom_override' : 'journey_default';
}

function syncApproveRewardModeUI() {
    const isCustom = getSelectedRewardMode() === 'custom_override';
    const customBox = document.getElementById('custom-reward-inputs');
    const ptsInput = document.getElementById('override-points-input');
    const xpInput = document.getElementById('override-xp-input');

    if (customBox) {
        customBox.style.display = isCustom ? 'grid' : 'none';
    }
    if (!isCustom) {
        if (ptsInput) ptsInput.value = '';
        if (xpInput) xpInput.value = '';
    }
}

function parseOptionalNonNegativeInt(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const trimmed = String(rawValue).trim();
    if (trimmed === '') return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.trunc(num);
}

async function verifyAppealAdminAccess() {
    isAppealAdminVerified = false;
    currentAppealAdminUser = null;

    const statusEl = document.getElementById('admin-status-text');
    if (!appealSupabaseClient?.auth) {
        if (statusEl) statusEl.textContent = 'ไม่พบ Supabase Auth';
        showAppealBanner('error', 'ไม่สามารถเริ่มต้นการเชื่อมต่อ Supabase ได้');
        return false;
    }

    const { data, error } = await appealSupabaseClient.auth.getSession();
    const user = data?.session?.user || null;
    currentAppealAdminUser = user;

    if (error || !user) {
        if (statusEl) statusEl.textContent = 'กรุณาล็อกอินด้วยบัญชีแอดมิน';
        showAppealBanner('warn', 'กรุณาเข้าสู่ระบบด้วยบัญชีแอดมินก่อนใช้งานหน้าตรวจสอบคำอุทธรณ์');
        return false;
    }

    const emailLower = String(user.email || '').trim().toLowerCase();
    const allowedByEmail = APPEAL_ADMIN_EMAILS
        .map((e) => String(e).trim().toLowerCase())
        .includes(emailLower);

    let allowedByRole = false;
    try {
        const { data: profile, error: profErr } = await appealSupabaseClient
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle();

        if (!profErr && profile && ['admin', 'super_admin'].includes(profile.role)) {
            allowedByRole = true;
        }
    } catch (err) {
        console.warn('Check profile role error:', err);
    }

    isAppealAdminVerified = allowedByEmail || allowedByRole;

    if (statusEl) {
        statusEl.textContent = isAppealAdminVerified
            ? `แอดมิน: ${user.email || user.id.slice(0, 8)}`
            : `ไม่มีสิทธิ์แอดมิน (${user.email || user.id.slice(0, 8)})`;
    }

    if (!isAppealAdminVerified) {
        showAppealBanner('error', 'บัญชีนี้ไม่มีสิทธิ์แอดมิน (ต้องมี role = admin ในตาราง profiles)');
    }

    return isAppealAdminVerified;
}

function ensureAppealAdminOrBlock() {
    if (!isAppealAdminVerified) {
        showAppealBanner('error', 'บัญชีนี้ไม่มีสิทธิ์ใช้งานส่วนจัดการคำอุทธรณ์ของแอดมิน');
        return false;
    }
    return true;
}

function normalizeEvidenceUrls(raw) {
    if (Array.isArray(raw)) return raw.filter((u) => typeof u === 'string' && u.trim());
    if (typeof raw === 'string' && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.filter((u) => typeof u === 'string' && u.trim());
        } catch (_) { }
        return raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [];
}

function getAttemptCountForAppeal(appeal) {
    const journeyId = appeal?.journey_id;
    const userId = appeal?.user_id;
    if (!journeyId) return 1;

    const sameTrip = appealsCache.filter(
        (item) => String(item.journey_id) === String(journeyId) && String(item.user_id) === String(userId)
    );
    return Math.max(1, sameTrip.length);
}

function updateAppealTabCounts() {
    const pendingCount = appealsCache.filter(
        (r) => String(r.status || 'pending').toLowerCase() === 'pending'
    ).length;
    const approvedCount = appealsCache.filter(
        (r) => String(r.status || '').toLowerCase() === 'approved'
    ).length;
    const rejectedCount = appealsCache.filter(
        (r) => String(r.status || '').toLowerCase() === 'rejected'
    ).length;
    const allCount = appealsCache.length;

    const pEl = document.getElementById('count-appeal-pending');
    const aEl = document.getElementById('count-appeal-approved');
    const rEl = document.getElementById('count-appeal-rejected');
    const allEl = document.getElementById('count-appeal-all');

    if (pEl) pEl.textContent = String(pendingCount);
    if (aEl) aEl.textContent = String(approvedCount);
    if (rEl) rEl.textContent = String(rejectedCount);
    if (allEl) allEl.textContent = String(allCount);
}

async function loadJourneyAppeals() {
    const container = document.getElementById('appeals-list-container');
    if (!appealSupabaseClient || !container) return;

    const isAdmin = await verifyAppealAdminAccess();
    if (!isAdmin) {
        container.innerHTML = `<div class="empty">ไม่สามารถแสดงรายการได้เนื่องจากยังไม่ได้ยืนยันสิทธิ์แอดมิน</div>`;
        return;
    }

    container.innerHTML = `<div class="empty">กำลังโหลดรายการคำอุทธรณ์...</div>`;

    try {
        const { data, error } = await appealSupabaseClient
            .from('journey_appeals')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;

        appealsCache = Array.isArray(data) ? data : [];
        updateAppealTabCounts();
        renderAppealsList();
    } catch (err) {
        console.error('loadJourneyAppeals error:', err);
        container.innerHTML = `<div class="empty">โหลดข้อมูลไม่สำเร็จ: ${escapeAppealHtml(err.message || '')}</div>`;
        showAppealBanner('error', `โหลดรายการคำอุทธรณ์ไม่สำเร็จ: ${err.message || 'Unknown error'}`);
    }
}

function getStatusBadgeHtml(status) {
    const s = String(status || 'pending').toLowerCase();
    if (s === 'approved') {
        return `<span class="badge badge-approved">✅ อนุมัติแล้ว (Approved)</span>`;
    }
    if (s === 'rejected') {
        return `<span class="badge badge-rejected">❌ ไม่ผ่าน (Rejected)</span>`;
    }
    return `<span class="badge badge-pending">⏳ รอดำเนินการ (Pending)</span>`;
}

function renderAppealsList() {
    const container = document.getElementById('appeals-list-container');
    if (!container) return;

    const q = appealSearchQuery.trim().toLowerCase();

    const filtered = appealsCache.filter((item) => {
        const st = String(item.status || 'pending').toLowerCase();
        const matchesStatus = currentAppealFilter === 'all' || st === currentAppealFilter;
        if (!matchesStatus) return false;

        if (!q) return true;
        const hay = [
            item.id,
            item.user_id,
            item.journey_id,
            item.anti_cheat_log_id,
            item.reason,
            item.admin_note
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();

        return hay.includes(q);
    });

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty">ไม่พบรายการคำอุทธรณ์ในหมวดที่เลือก</div>`;
        return;
    }

    container.innerHTML = filtered
        .map((appeal) => {
            const st = String(appeal.status || 'pending').toLowerCase();
            const attemptNo = getAttemptCountForAppeal(appeal);
            const canResubmitMore = attemptNo < APPEAL_MAX_ATTEMPTS_PER_JOURNEY;
            const evidenceList = normalizeEvidenceUrls(appeal.evidence_urls);
            const createdText = formatAppealDate(appeal.created_at);

            const evidenceHtml =
                evidenceList.length > 0
                    ? `<div class="evidence-row">${evidenceList
                        .map(
                            (url) =>
                                `<a href="${escapeAppealHtml(url)}" target="_blank" rel="noopener noreferrer">
                    <img src="${escapeAppealHtml(url)}" alt="หลักฐานคำอุทธรณ์" class="thumb" />
                  </a>`
                        )
                        .join('')}</div>`
                    : '';

            const noteHtml = appeal.admin_note
                ? `<div class="info-line"><strong>หมายเหตุแอดมิน:</strong> ${escapeAppealHtml(appeal.admin_note)}</div>`
                : '';

            const resubmitInfoHtml =
                st === 'rejected'
                    ? `<div class="info-line"><strong>สิทธิ์ยื่นซ้ำ:</strong> ${canResubmitMore
                        ? `ยื่นแล้ว ${attemptNo}/${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้ง (ยื่นซ้ำได้อีก ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY - attemptNo} ครั้ง)`
                        : `ครบโควตายื่นซ้ำสูงสุด ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้งต่อทริปแล้ว`
                    }</div>`
                    : `<div class="info-line"><strong>รอบที่ยื่น:</strong> ครั้งที่ ${attemptNo}/${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ต่อทริป</div>`;

            const actionButtonsHtml =
                st === 'pending'
                    ? `<div class="card-actions">
              <button type="button" class="btn btn-reject" data-action="reject" data-appeal-id="${escapeAppealHtml(appeal.id)}">
                ❌ ไม่ผ่าน
              </button>
              <button type="button" class="btn btn-approve" data-action="approve" data-appeal-id="${escapeAppealHtml(appeal.id)}">
                ✅ อนุมัติผ่าน
              </button>
            </div>`
                    : '';

            return `
        <article class="appeal-card" data-id="${escapeAppealHtml(appeal.id)}">
          <div class="card-top">
            <div>
              ${getStatusBadgeHtml(st)}
              <span style="margin-left:8px; font-size:12px; color:#6b7280;">Appeal ID: <span class="mono">${escapeAppealHtml(appeal.id)}</span></span>
            </div>
            <span style="font-size:12px; color:#6b7280;">ส่งเมื่อ: ${escapeAppealHtml(createdText)}</span>
          </div>

          <div class="meta-grid">
            <div><strong>User ID:</strong> <span class="mono">${escapeAppealHtml(appeal.user_id || '-')}</span></div>
            <div><strong>Journey ID:</strong> <span class="mono">${escapeAppealHtml(appeal.journey_id || '-')}</span></div>
            <div><strong>Anti-Cheat Log:</strong> <span class="mono">${escapeAppealHtml(appeal.anti_cheat_log_id || '-')}</span></div>
          </div>

          <div class="reason-box">${escapeAppealHtml(appeal.reason || 'ไม่ได้ระบุเหตุผล')}</div>
          ${evidenceHtml}
          ${resubmitInfoHtml}
          ${noteHtml}
          ${actionButtonsHtml}
        </article>
      `;
        })
        .join('');

    container.querySelectorAll('button[data-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!ensureAppealAdminOrBlock()) return;
            const id = btn.getAttribute('data-appeal-id');
            const mode = btn.getAttribute('data-action');
            const appeal = appealsCache.find((item) => String(item.id) === String(id));
            if (appeal) {
                openDecisionModal(appeal, mode);
            }
        });
    });
}

function openDecisionModal(appeal, mode) {
    pendingDecisionState = { appeal, mode };

    const modal = document.getElementById('decision-modal');
    const titleEl = document.getElementById('decision-modal-title');
    const subEl = document.getElementById('decision-modal-sub');
    const noteEl = document.getElementById('decision-admin-note');
    const overrideBox = document.getElementById('approve-override-fields');
    const confirmBtn = document.getElementById('confirm-decision-btn');
    const defaultRadio = document.querySelector('input[name="approve-reward-mode"][value="journey_default"]');
    const ptsInput = document.getElementById('override-points-input');
    const xpInput = document.getElementById('override-xp-input');
    const forceCapBox = document.getElementById('force-captured-checkbox');

    if (noteEl) noteEl.value = appeal.admin_note || '';
    if (defaultRadio) defaultRadio.checked = true;
    if (ptsInput) ptsInput.value = '';
    if (xpInput) xpInput.value = '';
    if (forceCapBox) forceCapBox.checked = true;
    syncApproveRewardModeUI();

    const attemptNo = getAttemptCountForAppeal(appeal);

    if (mode === 'approve') {
        if (titleEl) titleEl.textContent = '✅ อนุมัติคำอุทธรณ์ (คืนสิทธิ์และรางวัลกิจกรรม)';
        if (subEl) {
            subEl.innerHTML = `
        <div><strong>Appeal ID:</strong> <span class="mono">${escapeAppealHtml(appeal.id)}</span></div>
        <div><strong>Journey ID:</strong> <span class="mono">${escapeAppealHtml(appeal.journey_id || '-')}</span></div>
        <div><strong>รอบการยื่น:</strong> ครั้งที่ ${attemptNo}/${APPEAL_MAX_ATTEMPTS_PER_JOURNEY}</div>
      `;
        }
        if (overrideBox) overrideBox.style.display = 'block';
        if (confirmBtn) {
            confirmBtn.className = 'btn btn-approve';
            confirmBtn.textContent = '✅ ยืนยันอนุมัติ';
        }
    } else {
        const remainingAfterReject = Math.max(0, APPEAL_MAX_ATTEMPTS_PER_JOURNEY - attemptNo);
        if (titleEl) titleEl.textContent = '❌ ปฏิเสธคำอุทธรณ์ (อัปเดตสถานะไม่ผ่าน)';
        if (subEl) {
            subEl.innerHTML = `
        <div><strong>Appeal ID:</strong> <span class="mono">${escapeAppealHtml(appeal.id)}</span></div>
        <div><strong>Journey ID:</strong> <span class="mono">${escapeAppealHtml(appeal.journey_id || '-')}</span></div>
        <div><strong>สิทธิ์ยื่นซ้ำหลังผลไม่ผ่าน:</strong> ยื่นซ้ำได้อีก ${remainingAfterReject} ครั้ง (สูงสุด ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้ง/ทริป)</div>
      `;
        }
        if (overrideBox) overrideBox.style.display = 'none';
        if (confirmBtn) {
            confirmBtn.className = 'btn btn-reject';
            confirmBtn.textContent = '❌ ยืนยันไม่ผ่าน';
        }
    }

    if (modal) {
        modal.classList.add('open');
        modal.setAttribute('aria-hidden', 'false');
    }
}

function closeDecisionModal() {
    const modal = document.getElementById('decision-modal');
    if (modal) {
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
    }
    const defaultRadio = document.querySelector('input[name="approve-reward-mode"][value="journey_default"]');
    if (defaultRadio) defaultRadio.checked = true;
    syncApproveRewardModeUI();
    pendingDecisionState = null;
}

async function sendAppealResultNotification({ appealId, userId, journeyId, approved, adminNote, rpcResult, attemptNo }) {
    if (!appealSupabaseClient || !userId) return;

    const noteLine = adminNote ? `หมายเหตุจากแอดมิน: ${adminNote}` : '';
    const tripTag = journeyId ? `JOURNEY_ID:${journeyId}` : '';
    const statusKey = approved ? 'approved' : 'rejected';
    // ผูก dedupe_key กับ appealId + สถานะผลลัพธ์ เพื่อกันการส่งจดหมายผลลัพธ์ฉบับเดิมซ้ำ
    // โดยไม่ไปปิดกั้นการยื่นอุทธรณ์รอบใหม่ในทริปเดียวกัน
    const dedupeKey = appealId ? `APPEAL_RESULT:${appealId}:${statusKey}` : null;

    let title = '';
    let message = '';

    if (approved) {
        const ptsText = rpcResult?.awarded_points ?? rpcResult?.points_awarded ?? 'คืนสิทธิ์ตามจริงของทริป';
        const xpText = rpcResult?.awarded_xp ?? rpcResult?.xp_awarded ?? 'คืนสิทธิ์ตามจริงของทริป';
        const capText =
            rpcResult?.is_captured === true || rpcResult?.force_captured === true
                ? 'คืนสถานะยึดพื้นที่สำเร็จ (นับเควสรายสัปดาห์ได้)'
                : 'อัปเดตสถานะกิจกรรมเรียบร้อย';

        title = '✅ คำอุทธรณ์ทริปของคุณได้รับการอนุมัติแล้ว';
        message = [
            `คำอุทธรณ์สำหรับทริป ${journeyId || '-'} ผ่านการตรวจสอบแล้ว`,
            `สิ่งที่ได้รับคืน: ${capText}, แต้ม (Points): ${ptsText}, XP: ${xpText} (รวมคำนวณเลเวลตามจริง)`,
            noteLine,
            tripTag
        ]
            .filter(Boolean)
            .join('\n');
    } else {
        const leftResubmit = Math.max(0, APPEAL_MAX_ATTEMPTS_PER_JOURNEY - attemptNo);
        const resubmitLine =
            leftResubmit > 0
                ? `คุณสามารถยื่นอุทธรณ์ทริปนี้ซ้ำได้อีก ${leftResubmit} ครั้ง (จำกัดไม่เกิน ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้ง/ทริป) หากมีหลักฐานเพิ่มเติม`
                : `ทริปนี้ใช้สิทธิ์ยื่นอุทธรณ์ครบ ${APPEAL_MAX_ATTEMPTS_PER_JOURNEY} ครั้งแล้ว`;

        title = '❌ คำอุทธรณ์ทริปของคุณไม่ผ่านการอนุมัติ';
        message = [
            `คำอุทธรณ์สำหรับทริป ${journeyId || '-'} (ครั้งที่ ${attemptNo}/${APPEAL_MAX_ATTEMPTS_PER_JOURNEY}) ไม่ผ่านเกณฑ์การพิจารณา`,
            resubmitLine,
            noteLine,
            tripTag
        ]
            .filter(Boolean)
            .join('\n');
    }

    const { error } = await appealSupabaseClient.from('notifications').insert({
        user_id: userId,
        title,
        message,
        dedupe_key: dedupeKey,
        is_read: false
    });

    if (error) {
        // หากชน Unique Index ของ dedupe_key แปลว่าจดหมายผลลัพธ์ของคำอุทธรณ์ฉบับนี้เคยถูกส่งไปแล้ว
        if (error.code === '23505') {
            return;
        }
        console.warn('sendAppealResultNotification warning:', error);
    }
}

async function handleDecisionSubmit(event) {
    event.preventDefault();
    if (!ensureAppealAdminOrBlock()) return;
    if (!pendingDecisionState || !appealSupabaseClient) return;

    const { appeal, mode } = pendingDecisionState;
    const noteEl = document.getElementById('decision-admin-note');
    const confirmBtn = document.getElementById('confirm-decision-btn');
    const adminNote = (noteEl?.value || '').trim();
    const attemptNo = getAttemptCountForAppeal(appeal);

    if (confirmBtn) confirmBtn.disabled = true;

    try {
        if (mode === 'approve') {
            const isCustomMode = getSelectedRewardMode() === 'custom_override';
            const ptsRaw = isCustomMode ? document.getElementById('override-points-input')?.value : '';
            const xpRaw = isCustomMode ? document.getElementById('override-xp-input')?.value : '';
            const forceCap = Boolean(document.getElementById('force-captured-checkbox')?.checked);

            const rpcParams = {
                p_appeal_id: appeal.id,
                p_admin_note: adminNote || null,
                p_override_points: isCustomMode ? parseOptionalNonNegativeInt(ptsRaw) : null,
                p_override_xp: isCustomMode ? parseOptionalNonNegativeInt(xpRaw) : null,
                p_force_captured: forceCap
            };

            const { data: rpcData, error: rpcError } = await appealSupabaseClient.rpc(
                'approve_journey_appeal',
                rpcParams
            );
            if (rpcError) throw rpcError;

            const parsedRpc = typeof rpcData === 'string' ? JSON.parse(rpcData) : rpcData || {};
            if (parsedRpc.status === 'already_approved' || parsedRpc.already_approved === true) {
                showAppealBanner('warn', 'คำอุทธรณ์นี้ถูกอนุมัติไปแล้วก่อนหน้า (already_approved)');
            } else {
                await sendAppealResultNotification({
                    appealId: appeal.id,
                    userId: appeal.user_id,
                    journeyId: appeal.journey_id,
                    approved: true,
                    adminNote,
                    rpcResult: parsedRpc,
                    attemptNo
                });
                const modeLabel = isCustomMode ? 'ตามค่าที่กำหนดเอง' : 'ตามจริงของทริป';
                showAppealBanner(
                    'success',
                    `อนุมัติคำอุทธรณ์ ${appeal.id} (${modeLabel}) สำเร็จ และส่งจดหมายแจ้งเตือนผู้ใช้แล้ว`
                );
            }
        } else {
            const { error: updateErr } = await appealSupabaseClient
                .from('journey_appeals')
                .update({
                    status: 'rejected',
                    admin_note: adminNote || null
                })
                .eq('id', appeal.id);

            if (updateErr) throw updateErr;

            await sendAppealResultNotification({
                appealId: appeal.id,
                userId: appeal.user_id,
                journeyId: appeal.journey_id,
                approved: false,
                adminNote,
                rpcResult: null,
                attemptNo
            });

            showAppealBanner('success', `บันทึกผล "ไม่ผ่าน" สำหรับ ${appeal.id} และส่งจดหมายแจ้งเตือนผู้ใช้แล้ว`);
        }

        closeDecisionModal();
        await loadJourneyAppeals();
    } catch (err) {
        console.error('handleDecisionSubmit error:', err);
        showAppealBanner('error', `ดำเนินการไม่สำเร็จ: ${err.message || 'Unknown error'}`);
    } finally {
        if (confirmBtn) confirmBtn.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    hideAppealBanner();
    syncApproveRewardModeUI();

    document.getElementById('refresh-appeals-btn')?.addEventListener('click', () => {
        hideAppealBanner();
        loadJourneyAppeals();
    });

    document.querySelectorAll('#status-tabs .tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#status-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            currentAppealFilter = btn.getAttribute('data-status') || 'pending';
            renderAppealsList();
        });
    });

    document.getElementById('appeal-search-input')?.addEventListener('input', (e) => {
        appealSearchQuery = e.target.value || '';
        renderAppealsList();
    });

    document.querySelectorAll('input[name="approve-reward-mode"]').forEach((radio) => {
        radio.addEventListener('change', syncApproveRewardModeUI);
    });

    document.getElementById('cancel-decision-btn')?.addEventListener('click', closeDecisionModal);
    document.getElementById('close-decision-x-btn')?.addEventListener('click', closeDecisionModal);
    document.getElementById('decision-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'decision-modal') closeDecisionModal();
    });
    document.getElementById('decision-form')?.addEventListener('submit', handleDecisionSubmit);

    loadJourneyAppeals();
});