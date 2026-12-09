// ==========================================
// 👤 profileModule.js — โมดูลโปรไฟล์ การตั้งค่า เลเวล/โล่เกียรติยศ อวาตาร์/อัปโหลดรูป และคำขอสิทธิ์ผู้ประกอบการ
// ==========================================

const USER_MAX_LEVEL = 50;
const AVATAR_BUCKET_NAME = 'avatars';
const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const AVATAR_CANVAS_SIZE = 300;
const AVATAR_JPEG_QUALITY = 0.82;

const PRESET_AVATARS = [
    '🏃', '🏃‍♂️', '🏃‍♀️', '⚡', '🔥', '🛡️',
    '👑', '🧭', '🥾', '🐉', '🦁', '🌟'
];

const USER_RANK_TIERS = [
    {
        tier: 1,
        name: 'มือใหม่หัดก้าว',
        minLevel: 1,
        maxLevel: 5,
        xpPerLevel: 300,
        shieldStyle: 'recruit',
        emblem: '🌱',
        color: '#22c55e',
        bgSoft: 'rgba(34, 197, 94, 0.14)'
    },
    {
        tier: 2,
        name: 'นักสำรวจท้องถิ่น',
        minLevel: 6,
        maxLevel: 12,
        xpPerLevel: 600,
        shieldStyle: 'scout',
        emblem: '🧭',
        color: '#0ea5e9',
        bgSoft: 'rgba(14, 165, 233, 0.14)'
    },
    {
        tier: 3,
        name: 'ผู้พิชิตเส้นทาง',
        minLevel: 13,
        maxLevel: 22,
        xpPerLevel: 1100,
        shieldStyle: 'wayfarer',
        emblem: '🥾',
        color: '#6366f1',
        bgSoft: 'rgba(99, 102, 241, 0.14)'
    },
    {
        tier: 4,
        name: 'เจ้าแห่งอาณาเขต',
        minLevel: 23,
        maxLevel: 34,
        xpPerLevel: 1800,
        shieldStyle: 'warden',
        emblem: '🏴',
        color: '#f59e0b',
        bgSoft: 'rgba(245, 158, 11, 0.16)'
    },
    {
        tier: 5,
        name: 'จ้าวแห่งสนามวิ่ง',
        minLevel: 35,
        maxLevel: 44,
        xpPerLevel: 2600,
        shieldStyle: 'vanguard',
        emblem: '🔥',
        color: '#ef4444',
        bgSoft: 'rgba(239, 68, 68, 0.16)'
    },
    {
        tier: 6,
        name: 'ตำนานผู้ไร้พ่าย',
        minLevel: 45,
        maxLevel: 50,
        xpPerLevel: 3500,
        shieldStyle: 'sovereign',
        emblem: '👑',
        color: '#eab308',
        bgSoft: 'rgba(234, 179, 8, 0.18)'
    }
];

let profileFullUserId = '';
let profileCurrentDisplayName = '';
let profileCurrentRole = 'user';
let profileCurrentXp = 0;
let profileCurrentLevel = 1;
let profileCurrentPoints = 0;

let profileAvatarType = 'preset'; // 'preset' | 'upload'
let profileAvatarPreset = '🏃';
let profileAvatarUrl = '';
let pendingAvatarBlob = null;
let pendingAvatarPreviewUrl = '';
let isProfileSaving = false;
let authListenerAttached = false;

function getProfileClient() {
    if (typeof supabaseClient !== 'undefined' && supabaseClient) return supabaseClient;
    if (typeof window !== 'undefined' && window.supabaseClient) return window.supabaseClient;
    return null;
}

function escapeProfileHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function notifyProfile(message) {
    if (typeof showToast === 'function') {
        showToast(message);
    } else if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast(message);
    } else {
        alert(message);
    }
}

function formatShortUserId(uid) {
    if (!uid) return 'ยังไม่เข้าสู่ระบบ';
    const str = String(uid);
    if (str.length <= 14) return str;
    return `${str.slice(0, 8)}...${str.slice(-4)}`;
}

function resetLocalProfileCache() {
    profileFullUserId = '';
    profileCurrentDisplayName = '';
    profileCurrentRole = 'user';
    profileCurrentXp = 0;
    profileCurrentLevel = 1;
    profileCurrentPoints = 0;
    profileAvatarType = 'preset';
    profileAvatarPreset = '🏃';
    profileAvatarUrl = '';
    clearPendingAvatarPreview();
}

function syncGlobalProfileCache(patch = {}) {
    if (typeof currentProfile !== 'undefined' && currentProfile && typeof currentProfile === 'object') {
        Object.assign(currentProfile, patch);
    }
    if (typeof window !== 'undefined') {
        if (window.currentProfile && typeof window.currentProfile === 'object') {
            Object.assign(window.currentProfile, patch);
        }
        window.kaokhetProfileState = {
            ...(window.kaokhetProfileState || {}),
            userId: profileFullUserId,
            displayName: profileCurrentDisplayName,
            role: profileCurrentRole,
            xp: profileCurrentXp,
            level: profileCurrentLevel,
            points: profileCurrentPoints,
            avatarType: profileAvatarType,
            avatarPreset: profileAvatarPreset,
            avatarUrl: profileAvatarUrl,
            ...patch
        };
    }
}

// ==========================================
// 🎖️ ระบบคำนวณเลเวล โล่เกียรติยศ และชั้นยศผู้ใช้งาน (Lv.1 - Lv.50 ถาวร)
// ==========================================
function getTierByLevel(level) {
    const lv = Math.max(1, Math.min(USER_MAX_LEVEL, Number(level) || 1));
    return (
        USER_RANK_TIERS.find((t) => lv >= t.minLevel && lv <= t.maxLevel) ||
        USER_RANK_TIERS[USER_RANK_TIERS.length - 1]
    );
}

function getLevelThresholdRange(level) {
    const lv = Math.max(1, Math.min(USER_MAX_LEVEL, Number(level) || 1));
    if (lv === 1) {
        return { level: 1, startXp: 0, endXp: 0, reqXp: 0 };
    }

    let cumulative = 0;
    for (let current = 2; current <= lv; current++) {
        const tierInfo = getTierByLevel(current);
        const prevCumulative = cumulative;
        cumulative += tierInfo.xpPerLevel;
        if (current === lv) {
            return {
                level: lv,
                startXp: prevCumulative,
                endXp: cumulative,
                reqXp: tierInfo.xpPerLevel
            };
        }
    }
    return { level: 1, startXp: 0, endXp: 0, reqXp: 0 };
}

function calculateUserLevelState(totalXp) {
    const safeXp = Math.max(0, Math.floor(Number(totalXp) || 0));
    let level = 1;

    while (level < USER_MAX_LEVEL) {
        const nextRange = getLevelThresholdRange(level + 1);
        if (safeXp >= nextRange.endXp) {
            level += 1;
        } else {
            break;
        }
    }

    const tier = getTierByLevel(level);
    const currentRange = getLevelThresholdRange(level);

    if (level >= USER_MAX_LEVEL) {
        return {
            level: USER_MAX_LEVEL,
            isMaxLevel: true,
            totalXp: safeXp,
            tier,
            currentLevelXp: Math.max(0, safeXp - currentRange.startXp),
            nextLevelXp: 0,
            progressPct: 100
        };
    }

    const nextRange = getLevelThresholdRange(level + 1);
    const span = Math.max(1, nextRange.endXp - currentRange.startXp);
    const earnedInSpan = Math.max(0, safeXp - currentRange.startXp);
    const progressPct = Math.min(100, Math.max(0, Math.round((earnedInSpan / span) * 100)));

    return {
        level,
        isMaxLevel: false,
        totalXp: safeXp,
        tier,
        currentLevelXp: earnedInSpan,
        nextLevelXp: span,
        progressPct
    };
}

function calculateEarnedUserXp({ distanceMeters = 0, steps = 0, isCaptured = false, isFairPlay = true }) {
    if (!isFairPlay) return 0;
    const distXp = Math.floor((Number(distanceMeters) || 0) / 10);
    const stepXp = Math.floor((Number(steps) || 0) / 100);
    const captureXp = isCaptured ? 250 : 0;
    return Math.max(0, distXp + stepXp + captureXp);
}

function getHonorShieldSvg(shieldStyle, primaryColor) {
    const uid = `${shieldStyle}-${String(primaryColor || 'accent').replace(/[^a-zA-Z0-9]/g, '')}`;

    if (shieldStyle === 'recruit') {
        return `
      <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="sh-recruit-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#bbf7d0"/>
            <stop offset="55%" stop-color="${primaryColor}"/>
            <stop offset="100%" stop-color="#166534"/>
          </linearGradient>
        </defs>
        <g class="shield-base">
          <path d="M28 5 L46 12.5 V26.5 C46 38 38.2 46.5 28 50.5 C17.8 46.5 10 38 10 26.5 V12.5 Z" fill="rgba(15,23,42,0.8)" stroke="url(#sh-recruit-${uid})" stroke-width="2.5"/>
          <path d="M28 9.5 L42 15.2 V26.2 C42 35.4 35.8 42.3 28 45.6 C20.2 42.3 14 35.4 14 26.2 V15.2 Z" fill="none" stroke="rgba(187,247,208,0.25)" stroke-width="1"/>
        </g>
        <g class="shield-emblem">
          <path d="M28 16.5 V38.5 M19.5 27.5 H36.5" stroke="#86efac" stroke-width="2.3" stroke-linecap="round"/>
          <circle cx="28" cy="27.5" r="3" fill="${primaryColor}"/>
        </g>
      </svg>
    `;
    }

    if (shieldStyle === 'scout') {
        return `
      <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="sh-scout-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#bae6fd"/>
            <stop offset="55%" stop-color="${primaryColor}"/>
            <stop offset="100%" stop-color="#0369a1"/>
          </linearGradient>
        </defs>
        <g class="shield-base">
          <path d="M28 4.5 L47 12 V27 C47 38.5 39 47 28 51 C17 47 9 38.5 9 27 V12 Z" fill="rgba(15,23,42,0.84)" stroke="url(#sh-scout-${uid})" stroke-width="2.5"/>
          <path d="M28 9.2 L42.8 15 V26.8 C42.8 35.8 36.5 42.7 28 46 C19.5 42.7 13.2 35.8 13.2 26.8 V15 Z" fill="none" stroke="rgba(186,230,253,0.28)" stroke-width="1"/>
        </g>
        <g class="shield-emblem">
          <circle cx="28" cy="27.5" r="9" fill="none" stroke="#7dd3fc" stroke-width="1.9"/>
          <polygon points="28,20.5 31.2,27.5 28,34.5 24.8,27.5" fill="url(#sh-scout-${uid})"/>
          <circle cx="28" cy="27.5" r="1.8" fill="#ffffff"/>
        </g>
      </svg>
    `;
    }

    if (shieldStyle === 'wayfarer') {
        return `
      <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="sh-way-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#c7d2fe"/>
            <stop offset="55%" stop-color="${primaryColor}"/>
            <stop offset="100%" stop-color="#3730a3"/>
          </linearGradient>
        </defs>
        <g class="shield-base">
          <path d="M28 4.5 L48 12 V27.5 C48 39 39.8 47.4 28 51.2 C16.2 47.4 8 39 8 27.5 V12 Z" fill="rgba(15,23,42,0.86)" stroke="url(#sh-way-${uid})" stroke-width="2.6"/>
          <path d="M14.5 15 L28 9.2 L41.5 15" fill="none" stroke="#c7d2fe" stroke-width="1.9" stroke-linecap="round"/>
        </g>
        <g class="shield-emblem">
          <path d="M20.5 35.5 L28 18.5 L35.5 35.5 M23 30.5 H33" fill="none" stroke="#e0e7ff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="28" cy="17.5" r="2" fill="#fde047"/>
        </g>
      </svg>
    `;
    }

    if (shieldStyle === 'warden') {
        return `
      <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="sh-ward-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fde68a"/>
            <stop offset="55%" stop-color="${primaryColor}"/>
            <stop offset="100%" stop-color="#92400e"/>
          </linearGradient>
        </defs>
        <g class="shield-wing-left">
          <path d="M5 15 L12.5 18.5 L12.5 27.5 L5 23.5 Z" fill="url(#sh-ward-${uid})" opacity="0.9"/>
        </g>
        <g class="shield-wing-right">
          <path d="M51 15 L43.5 18.5 L43.5 27.5 L51 23.5 Z" fill="url(#sh-ward-${uid})" opacity="0.9"/>
        </g>
        <g class="shield-base">
          <path d="M28 4.5 L45.5 11.5 V27.5 C45.5 38.8 38 47.2 28 51.2 C18 47.2 10.5 38.8 10.5 27.5 V11.5 Z" fill="rgba(15,23,42,0.88)" stroke="url(#sh-ward-${uid})" stroke-width="2.6"/>
        </g>
        <g class="shield-emblem">
          <polygon points="28,15.5 36.5,27.5 28,39.5 19.5,27.5" fill="none" stroke="#fde68a" stroke-width="2.1"/>
          <circle cx="28" cy="27.5" r="3.6" fill="url(#sh-ward-${uid})"/>
        </g>
      </svg>
    `;
    }

    if (shieldStyle === 'vanguard') {
        return `
      <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="sh-vang-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fecaca"/>
            <stop offset="50%" stop-color="${primaryColor}"/>
            <stop offset="100%" stop-color="#7f1d1d"/>
          </linearGradient>
        </defs>
        <g class="shield-base">
          <path d="M28 4 L48.5 11.5 L46.5 28.5 C45.2 39.5 38 47.2 28 51.2 C18 47.2 10.8 39.5 9.5 28.5 L7.5 11.5 Z" fill="rgba(15,23,42,0.9)" stroke="url(#sh-vang-${uid})" stroke-width="2.7"/>
          <path d="M28 8.8 L44 14.6 L42.4 28 C41.3 36.8 35.6 43 28 46.2 C20.4 43 14.7 36.8 13.6 28 L12 14.6 Z" fill="none" stroke="rgba(254,202,202,0.3)" stroke-width="1"/>
        </g>
        <g class="shield-emblem">
          <path d="M28 14.5 C33 20.5 36.5 24.5 36.5 30.5 C36.5 35.5 32.8 39.2 28 39.2 C23.2 39.2 19.5 35.5 19.5 30.5 C19.5 25.8 23.8 21.5 28 14.5 Z" fill="none" stroke="#fca5a5" stroke-width="2.1"/>
          <circle cx="28" cy="30.5" r="3.8" fill="#fb923c"/>
        </g>
      </svg>
    `;
    }

    return `
    <svg viewBox="0 0 56 56" width="28" height="28" aria-hidden="true" style="overflow:visible;">
      <defs>
        <linearGradient id="sh-sov-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fef9c3"/>
          <stop offset="50%" stop-color="#eab308"/>
          <stop offset="100%" stop-color="#b45309"/>
        </linearGradient>
      </defs>
      <g class="shield-base">
        <path d="M28 3.5 L49 11 L47.2 29 C46 39.8 38.5 47.5 28 51.5 C17.5 47.5 10 39.8 8.8 29 L7 11 Z" fill="rgba(15,23,42,0.92)" stroke="url(#sh-sov-${uid})" stroke-width="2.8"/>
        <path d="M28 8.2 L44.5 14 L43 28.5 C42 37.2 36 43.4 28 46.6 C20 43.4 14 37.2 13 28.5 L11.5 14 Z" fill="none" stroke="rgba(254,249,195,0.4)" stroke-width="1.1"/>
      </g>
      <g class="shield-crown">
        <path d="M17.5 18.5 L22 24.5 L28 17 L34 24.5 L38.5 18.5 L36.2 28 H19.8 Z" fill="#fde047"/>
        <circle cx="28" cy="15.5" r="1.8" fill="#ffffff"/>
      </g>
      <g class="shield-emblem">
        <polygon points="28,31.5 32.8,37 28,42.5 23.2,37" fill="url(#sh-sov-${uid})"/>
      </g>
    </svg>
  `;
}

function renderHonorShieldBadge(level, options = {}) {
    const lv = Math.max(1, Math.min(USER_MAX_LEVEL, Number(level) || 1));
    const tier = getTierByLevel(lv);
    const size = options.size || 34;

    return `
    <span class="user-honor-shield user-tier-${tier.tier}"
      title="โล่เกียรติยศขั้น ${tier.tier}: ${escapeProfileHtml(tier.name)} • Lv.${lv}/${USER_MAX_LEVEL}"
      style="width:${size}px; height:${size}px; border-radius:12px; background:${tier.bgSoft}; border:1.5px solid ${tier.color}; display:inline-flex; align-items:center; justify-content:center; vertical-align:middle; flex-shrink:0; box-shadow:0 3px 10px rgba(0,0,0,0.1), inset 0 1px 0 rgba(255,255,255,0.22);">
      ${getHonorShieldSvg(tier.shieldStyle, tier.color)}
    </span>
  `;
}

function renderUserLevelAndRankUi(totalXp) {
    const state = calculateUserLevelState(totalXp);
    profileCurrentXp = state.totalXp;
    profileCurrentLevel = state.level;
    syncGlobalProfileCache({ level: state.level, xp: state.totalXp });

    const lvEl = document.getElementById('profile-level-display') || document.getElementById('user-level-val');
    if (lvEl) {
        lvEl.innerHTML = `
      <span style="display:inline-flex; align-items:center; gap:7px; vertical-align:middle;">
        ${renderHonorShieldBadge(state.level, { size: 28 })}
        <span>เลเวล ${state.level} (ขั้น ${state.tier.tier}): ${escapeProfileHtml(state.tier.name)}</span>
      </span>
    `;
    }

    const xpEl = document.getElementById('profile-xp-display') || document.getElementById('profile-xp-text');
    if (xpEl) {
        if (state.isMaxLevel) {
            xpEl.textContent = `👑 เลเวลสูงสุด Lv.${USER_MAX_LEVEL} • สะสม ${state.totalXp.toLocaleString()} XP`;
        } else {
            xpEl.textContent = `⭐ สะสม ${state.currentLevelXp.toLocaleString()} / ${state.nextLevelXp.toLocaleString()} XP (รวม ${state.totalXp.toLocaleString()} XP)`;
        }
    }

    const rankBadgeEl = document.getElementById('profile-rank-badge');
    if (rankBadgeEl) {
        rankBadgeEl.innerHTML = `
      <span style="display:inline-flex; align-items:center; gap:6px; vertical-align:middle;">
        ${renderHonorShieldBadge(state.level, { size: 22 })}
        <span>ขั้น ${state.tier.tier}: ${escapeProfileHtml(state.tier.name)}</span>
      </span>
    `;
        rankBadgeEl.style.borderColor = state.tier.color;
    }

    const xpBarEl = document.getElementById('profile-xp-fill');
    if (xpBarEl) {
        xpBarEl.style.width = `${state.progressPct}%`;
        xpBarEl.style.background = state.tier.color;
    }

    return state;
}

async function grantUserXpAndSync({ distanceMeters = 0, steps = 0, isCaptured = false, isFairPlay = true, bonusXp = 0 }) {
    const earnedXp =
        calculateEarnedUserXp({ distanceMeters, steps, isCaptured, isFairPlay }) +
        (isFairPlay ? Math.max(0, Math.floor(Number(bonusXp) || 0)) : 0);

    if (earnedXp <= 0) {
        return renderUserLevelAndRankUi(profileCurrentXp);
    }

    const user = await resolveProfileUser();
    const client = getProfileClient();

    let baseXp = profileCurrentXp;
    if (client && user?.id) {
        try {
            const { data: row } = await client
                .from('profiles')
                .select('xp')
                .eq('id', user.id)
                .maybeSingle();
            if (row && typeof row.xp === 'number') {
                baseXp = row.xp;
            }
        } catch (err) {
            console.warn('Unable to read latest xp before grant:', err);
        }
    }

    const nextTotalXp = Math.max(0, Math.floor(baseXp)) + earnedXp;
    const prevLevel = profileCurrentLevel;
    const nextState = renderUserLevelAndRankUi(nextTotalXp);

    if (client && user?.id) {
        try {
            await client
                .from('profiles')
                .upsert(
                    {
                        id: user.id,
                        xp: nextState.totalXp,
                        level: nextState.level
                    },
                    { onConflict: 'id' }
                );
        } catch (err) {
            console.error('Error updating user xp/level:', err);
        }
    }

    if (nextState.level > prevLevel) {
        notifyProfile(`🎉 ยินดีด้วย! เลเวลอัปเป็น Lv.${nextState.level} (โล่เกียรติยศขั้น ${nextState.tier.tier}: ${nextState.tier.name})`);
        if (typeof window !== 'undefined' && typeof window.syncLevelFrameNotifications === 'function') {
            await window.syncLevelFrameNotifications({ currentLevel: nextState.level });
        }
    } else {
        notifyProfile(`✨ ได้รับ +${earnedXp.toLocaleString()} XP`);
    }

    return nextState;
}

// ==========================================
// 🖼️ ระบบอวาตาร์สำเร็จรูป + บีบอัดรูปด้วย Canvas + อัปโหลดขึ้น Storage
// ==========================================
function clearPendingAvatarPreview() {
    if (pendingAvatarPreviewUrl) {
        try {
            URL.revokeObjectURL(pendingAvatarPreviewUrl);
        } catch (_) { }
        pendingAvatarPreviewUrl = '';
    }
    pendingAvatarBlob = null;
}

function getUserAvatarDisplayHtml({ avatarType = 'preset', avatarPreset = '🏃', avatarUrl = '', size = 40, clanFrameSrc = undefined } = {}) {
    if (typeof window !== 'undefined' && typeof window.userFrameRenderAvatarDisplayHtml === 'function') {
        return window.userFrameRenderAvatarDisplayHtml({
            avatarType,
            avatarPreset,
            avatarUrl,
            size,
            clanFrameSrc,
            escapeHtml: escapeProfileHtml
        });
    }

    const px = Math.max(24, Number(size) || 40);
    const fontSize = Math.round(px * 0.52);
    const type = avatarType === 'upload' && avatarUrl ? 'upload' : 'preset';
    const safePreset = String(avatarPreset || '🏃').trim() || '🏃';
    const safeUrl = String(avatarUrl || '').trim();

    if (type === 'upload' && safeUrl) {
        return `
      <span style="width:${px}px; height:${px}px; border-radius:50%; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; background:#f1f5f9; border:1.5px solid #e2e8f0; flex-shrink:0;">
        <img src="${escapeProfileHtml(safeUrl)}" alt="อวาตาร์"
          style="width:100%; height:100%; object-fit:cover; display:block;"
          onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';" />
        <span style="display:none; font-size:${fontSize}px; line-height:1;">${escapeProfileHtml(safePreset)}</span>
      </span>
    `;
    }

    return `
    <span style="width:${px}px; height:${px}px; border-radius:50%; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; background:#dcfce7; color:#15803d; border:1.5px solid #bbf7d0; font-size:${fontSize}px; line-height:1; flex-shrink:0;">
      ${escapeProfileHtml(safePreset)}
    </span>
  `;
}

function renderProfileClanFrameUi() {
    if (typeof window !== 'undefined' && typeof window.renderUserProfileFrameOverlay === 'function') {
        window.renderUserProfileFrameOverlay();
    }
}

function renderProfileAvatarUi({ avatarType = 'preset', avatarPreset = '🏃', avatarUrl = '' } = {}) {
    const type = avatarType === 'upload' && avatarUrl ? 'upload' : 'preset';
    const safePreset = String(avatarPreset || '🏃').trim() || '🏃';
    const safeUrl = String(avatarUrl || '').trim();

    profileAvatarType = type;
    profileAvatarPreset = safePreset;
    profileAvatarUrl = safeUrl;

    syncGlobalProfileCache({
        avatar_type: type,
        avatar_preset: safePreset,
        avatar_url: safeUrl || null
    });

    const imgEl = document.getElementById('profile-avatar-img');
    const presetEl = document.getElementById('profile-avatar-preset');

    if (imgEl && presetEl) {
        if (type === 'upload' && safeUrl) {
            const cacheBustedUrl = safeUrl.includes('?')
                ? `${safeUrl}&t=${Date.now()}`
                : `${safeUrl}?t=${Date.now()}`;

            imgEl.onload = () => {
                imgEl.style.display = 'block';
                presetEl.style.display = 'none';
            };
            imgEl.onerror = () => {
                imgEl.style.display = 'none';
                presetEl.textContent = safePreset;
                presetEl.style.display = 'inline';
            };
            imgEl.src = cacheBustedUrl;
        } else {
            imgEl.style.display = 'none';
            imgEl.removeAttribute('src');
            presetEl.textContent = safePreset;
            presetEl.style.display = 'inline';
        }
    }

    renderProfileClanFrameUi();
}

function compressAvatarImageToBlob(file, maxSize = AVATAR_CANVAS_SIZE, quality = AVATAR_JPEG_QUALITY) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            reject(new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น (JPG, PNG หรือ WebP)'));
            return;
        }

        const reader = new FileReader();
        reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
        reader.onload = (ev) => {
            const img = new Image();
            img.onerror = () => reject(new Error('ไม่สามารถโหลดรูปภาพเพื่อบีบอัดได้'));
            img.onload = () => {
                const srcW = Number(img.naturalWidth || img.width || 0);
                const srcH = Number(img.naturalHeight || img.height || 0);
                if (!srcW || !srcH) {
                    reject(new Error('ขนาดรูปภาพไม่ถูกต้อง'));
                    return;
                }

                const side = Math.min(srcW, srcH);
                const sx = Math.floor((srcW - side) / 2);
                const sy = Math.floor((srcH - side) / 2);

                const canvas = document.createElement('canvas');
                canvas.width = maxSize;
                canvas.height = maxSize;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('ไม่รองรับ Canvas บนเบราว์เซอร์นี้'));
                    return;
                }

                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, maxSize, maxSize);
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSize, maxSize);

                canvas.toBlob(
                    (blob) => {
                        if (!blob) {
                            reject(new Error('บีบอัดรูปภาพไม่สำเร็จ'));
                            return;
                        }
                        resolve(blob);
                    },
                    'image/jpeg',
                    quality
                );
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

// ==========================================
// 🧩 ตัวช่วยอัปเดต UI ใน Modal แก้ไขโปรไฟล์
// ==========================================
function refreshAvatarModalPreviewUi(infoText = '') {
    const circleEl = document.getElementById('avatar-modal-preview-circle');
    const captionEl = document.getElementById('avatar-modal-preview-caption');
    const infoEl = document.getElementById('avatar-compress-info');
    const gridEl = document.getElementById('avatar-preset-grid');

    if (circleEl) {
        if (profileAvatarType === 'upload') {
            const previewSrc = pendingAvatarPreviewUrl || profileAvatarUrl;
            if (previewSrc) {
                circleEl.innerHTML = `<img src="${escapeProfileHtml(previewSrc)}" alt="ตัวอย่าง" style="width:100%; height:100%; object-fit:cover;" />`;
            } else {
                circleEl.innerHTML = `<span>${escapeProfileHtml(profileAvatarPreset || '🏃')}</span>`;
            }
        } else {
            circleEl.innerHTML = `<span>${escapeProfileHtml(profileAvatarPreset || '🏃')}</span>`;
        }
    }

    if (captionEl) {
        if (profileAvatarType === 'upload') {
            captionEl.textContent = pendingAvatarBlob
                ? 'ใช้รูปใหม่ที่อัปโหลด (รอการบันทึก)'
                : 'ใช้รูปภาพที่อัปโหลด';
        } else {
            captionEl.textContent = `อวาตาร์สำเร็จรูป: ${profileAvatarPreset || '🏃'}`;
        }
    }

    if (gridEl) {
        gridEl.querySelectorAll('[data-preset]').forEach((btn) => {
            const btnPreset = btn.getAttribute('data-preset');
            const isActive = profileAvatarType === 'preset' && btnPreset === profileAvatarPreset;
            btn.style.border = isActive ? '2px solid #16a34a' : '1px solid #e5e7eb';
            btn.style.background = isActive ? '#dcfce7' : '#f9fafb';
        });
    }

    if (infoEl && infoText) {
        infoEl.textContent = infoText;
    }
}

function selectPresetAvatarInModal(btnEl) {
    const chosenPreset = btnEl?.getAttribute('data-preset') || btnEl?.textContent?.trim() || '🏃';
    clearPendingAvatarPreview();
    profileAvatarType = 'preset';
    profileAvatarPreset = chosenPreset;
    refreshAvatarModalPreviewUi(`เลือกอวาตาร์ "${chosenPreset}" แล้ว กดบันทึกเพื่อยืนยัน`);
}

async function handleAvatarFileSelected(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;

    if (file.size > AVATAR_MAX_BYTES) {
        notifyProfile('⚠️ ขนาดไฟล์ใหญ่เกิน 2 MB กรุณาเลือกรูปที่ขนาดเล็กกว่านี้ครับ');
        if (event?.target) event.target.value = '';
        return;
    }

    try {
        refreshAvatarModalPreviewUi('กำลังบีบอัดรูปภาพ...');
        const compressedBlob = await compressAvatarImageToBlob(file, AVATAR_CANVAS_SIZE, AVATAR_JPEG_QUALITY);
        clearPendingAvatarPreview();
        pendingAvatarBlob = compressedBlob;
        pendingAvatarPreviewUrl = URL.createObjectURL(compressedBlob);
        profileAvatarType = 'upload';

        const kbSize = Math.max(1, Math.round(compressedBlob.size / 1024));
        refreshAvatarModalPreviewUi(`พร้อมอัปโหลด (${AVATAR_CANVAS_SIZE}x${AVATAR_CANVAS_SIZE}px • ~${kbSize} KB)`);
    } catch (err) {
        notifyProfile('❌ ' + (err.message || 'ไม่สามารถประมวลผลรูปภาพได้'));
        refreshAvatarModalPreviewUi('');
    } finally {
        if (event?.target) event.target.value = '';
    }
}

function useExistingUploadedAvatarInModal() {
    if (!profileAvatarUrl) {
        notifyProfile('⚠️ ยังไม่มีรูปโปรไฟล์ที่อัปโหลดไว้ก่อนหน้าครับ');
        return;
    }
    clearPendingAvatarPreview();
    profileAvatarType = 'upload';
    refreshAvatarModalPreviewUi('กลับไปใช้รูปโปรไฟล์เดิมที่บันทึกไว้');
}

// ==========================================
// ✏️🖼️ Modal รวมแก้ไขชื่อที่แสดง + รูปโปรไฟล์/อวาตาร์
// ==========================================
let editorCurrentTab = 'all'; // 'all' | 'name' | 'avatar'

async function openProfileEditorModal(focusTarget = 'all') {
    const user = await resolveProfileUser();
    if (!user || !user.id) {
        notifyProfile('⚠️ กรุณาล็อกอินก่อนแก้ไขโปรไฟล์ครับ');
        return;
    }

    await loadProfileModuleData();
    clearPendingAvatarPreview();
    editorCurrentTab = focusTarget === 'name' ? 'name' : focusTarget === 'avatar' ? 'avatar' : 'all';

    const modal = ensureProfileModalOverlay();
    const presetButtonsHtml = PRESET_AVATARS.map((emoji) => {
        const isSelected = profileAvatarType === 'preset' && profileAvatarPreset === emoji;
        return `
      <button type="button" data-preset="${escapeProfileHtml(emoji)}" onclick="selectPresetAvatarInModal(this)"
        style="height:42px; border-radius:12px; border:${isSelected ? '2px solid #16a34a' : '1px solid #e5e7eb'}; background:${isSelected ? '#dcfce7' : '#f9fafb'}; font-size:21px; cursor:pointer; display:flex; align-items:center; justify-content:center;">
        ${escapeProfileHtml(emoji)}
      </button>
    `;
    }).join('');

    const hasUploadedPhoto = Boolean(profileAvatarUrl);

    modal.innerHTML = `
    <div style="background:#fff; width:100%; max-width:410px; max-height:92vh; overflow-y:auto; border-radius:22px; padding:20px; box-shadow:0 16px 38px rgba(0,0,0,0.28); color:#0f172a;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
        <h3 style="margin:0; font-size:16px; font-weight:800; color:#111827;">✏️ แก้ไขโปรไฟล์ผู้ใช้งาน</h3>
        <button type="button" onclick="clearPendingAvatarPreview(); closeProfileModal();"
          style="background:#f3f4f6; border:none; width:30px; height:30px; border-radius:50%; font-size:15px; font-weight:700; color:#4b5563; cursor:pointer;">✕</button>
      </div>

      <!-- ส่วนที่ 1: แก้ไขชื่อที่แสดง -->
      <div id="editor-section-name" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:16px; padding:12px 14px; margin-bottom:14px;">
        <label for="input-edit-display-name" style="display:block; font-size:12px; font-weight:800; color:#1e293b; margin-bottom:6px;">
          🏷️ ชื่อที่แสดงในแอป (สูงสุด 40 ตัวอักษร)
        </label>
        <input id="input-edit-display-name" type="text" maxlength="40"
          value="${escapeProfileHtml(profileCurrentDisplayName)}"
          placeholder="กรอกชื่อเล่นหรือชื่อที่ต้องการแสดง"
          style="width:100%; box-sizing:border-box; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:12px; font-size:14px; background:#fff; color:#0f172a;" />
      </div>

      <!-- ส่วนที่ 2: รูปโปรไฟล์ / อวาตาร์ -->
      <div id="editor-section-avatar" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:16px; padding:12px 14px; margin-bottom:16px;">
        <div style="font-size:12px; font-weight:800; color:#1e293b; margin-bottom:8px;">🖼️ รูปโปรไฟล์ / อวาตาร์</div>

        <div style="display:flex; align-items:center; gap:12px; background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:10px; margin-bottom:10px;">
          <div id="avatar-modal-preview-circle"
            style="width:58px; height:58px; border-radius:50%; background:#dcfce7; color:#15803d; border:2px solid #16a34a; display:flex; align-items:center; justify-content:center; font-size:28px; overflow:hidden; flex-shrink:0;">
            ${profileAvatarType === 'upload' && profileAvatarUrl
            ? `<img src="${escapeProfileHtml(profileAvatarUrl)}" alt="ตัวอย่าง" style="width:100%; height:100%; object-fit:cover;" />`
            : `<span>${escapeProfileHtml(profileAvatarPreset || '🏃')}</span>`
        }
          </div>
          <div style="flex:1; min-width:0;">
            <div id="avatar-modal-preview-caption" style="font-size:12.5px; font-weight:700; color:#0f172a;">
              ${profileAvatarType === 'upload' && profileAvatarUrl
            ? 'ใช้รูปภาพที่อัปโหลด'
            : `อวาตาร์สำเร็จรูป: ${escapeProfileHtml(profileAvatarPreset || '🏃')}`
        }
            </div>
            <div style="font-size:10.5px; color:#64748b; margin-top:2px;">
              ย่อและบีบอัดรูปอัตโนมัติ (สูงสุด 2 MB)
            </div>
          </div>
        </div>

        <input id="avatar-upload-file-input" type="file" accept="image/jpeg,image/png,image/webp"
          style="display:none;" onchange="handleAvatarFileSelected(event)" />
        <div style="display:flex; gap:8px; margin-bottom:10px;">
          <button type="button" onclick="document.getElementById('avatar-upload-file-input').click()"
            style="flex:1; padding:9px 12px; border-radius:11px; border:1px dashed #16a34a; background:#f0fdf4; color:#15803d; font-size:12px; font-weight:700; cursor:pointer;">
            📤 เลือกรูป / ถ่ายรูปโปรไฟล์
          </button>
          ${hasUploadedPhoto
            ? `<button type="button" onclick="useExistingUploadedAvatarInModal()"
                  style="padding:9px 11px; border-radius:11px; border:1px solid #cbd5e1; background:#fff; color:#334155; font-size:11.5px; font-weight:700; cursor:pointer;">
                  ใช้รูปเดิม
                </button>`
            : ''
        }
        </div>
        <div id="avatar-compress-info" style="font-size:11px; color:#64748b; margin-bottom:8px;"></div>

        <div style="font-size:11.5px; font-weight:700; color:#374151; margin-bottom:6px;">✨ หรือเลือกอวาตาร์สำเร็จรูป</div>
        <div id="avatar-preset-grid" style="display:grid; grid-template-columns:repeat(6, 1fr); gap:6px;">
          ${presetButtonsHtml}
        </div>
      </div>

      <div style="display:flex; gap:8px; justify-content:flex-end;">
        <button type="button" onclick="clearPendingAvatarPreview(); closeProfileModal();"
          style="padding:10px 14px; border-radius:12px; border:1px solid #e5e7eb; background:#fff; color:#374155; font-size:12.5px; font-weight:700; cursor:pointer;">
          ยกเลิก
        </button>
        <button type="button" id="btn-save-profile-editor" onclick="saveProfileEditorChanges()"
          style="padding:10px 18px; border-radius:12px; border:none; background:linear-gradient(135deg,#16a34a,#15803d); color:#fff; font-size:12.5px; font-weight:800; cursor:pointer; box-shadow:0 4px 12px rgba(22,163,74,0.28);">
          บันทึกการเปลี่ยนแปลง
        </button>
      </div>
    </div>
  `;
    modal.style.display = 'flex';

    if (editorCurrentTab === 'name') {
        const nameInput = document.getElementById('input-edit-display-name');
        if (nameInput) {
            setTimeout(() => {
                nameInput.focus();
                nameInput.select();
            }, 40);
        }
    } else if (editorCurrentTab === 'avatar') {
        const avatarSec = document.getElementById('editor-section-avatar');
        if (avatarSec) {
            setTimeout(() => avatarSec.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
        }
    }
}

async function openAvatarPickerModal() {
    return openProfileEditorModal('avatar');
}

async function openEditDisplayNameModal() {
    return openProfileEditorModal('name');
}

async function saveProfileEditorChanges() {
    if (isProfileSaving) return;

    const nameInput = document.getElementById('input-edit-display-name');
    const saveBtn = document.getElementById('btn-save-profile-editor');
    const nextName = (nameInput?.value ?? profileCurrentDisplayName).trim();

    if (!nextName) {
        notifyProfile('⚠️ กรุณากรอกชื่อที่แสดงก่อนครับ');
        return;
    }

    const user = await resolveProfileUser();
    const client = getProfileClient();
    if (!user || !user.id) {
        notifyProfile('⚠️ กรุณาล็อกอินก่อนบันทึกโปรไฟล์ครับ');
        return;
    }

    isProfileSaving = true;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'กำลังบันทึก...';
    }

    try {
        let nextType = profileAvatarType === 'upload' ? 'upload' : 'preset';
        let nextUrl = profileAvatarUrl || null;
        const nextPreset = profileAvatarPreset || '🏃';

        if (nextType === 'upload') {
            if (pendingAvatarBlob) {
                if (!client || !client.storage) {
                    throw new Error('ไม่พบระบบจัดเก็บไฟล์ Supabase Storage');
                }
                const filePath = `${user.id}/avatar.jpg`;
                const { error: uploadError } = await client.storage
                    .from(AVATAR_BUCKET_NAME)
                    .upload(filePath, pendingAvatarBlob, {
                        contentType: 'image/jpeg',
                        upsert: true
                    });
                if (uploadError) throw uploadError;

                const { data: pubData } = client.storage
                    .from(AVATAR_BUCKET_NAME)
                    .getPublicUrl(filePath);
                if (!pubData?.publicUrl) {
                    throw new Error('ไม่สามารถสร้างลิงก์รูปโปรไฟล์ได้');
                }
                nextUrl = pubData.publicUrl;
            } else if (!nextUrl) {
                nextType = 'preset';
                nextUrl = null;
            }
        }

        if (client) {
            const { error: dbError } = await client
                .from('profiles')
                .upsert(
                    {
                        id: user.id,
                        display_name: nextName,
                        avatar_type: nextType,
                        avatar_preset: nextPreset,
                        avatar_url: nextUrl
                    },
                    { onConflict: 'id' }
                );
            if (dbError) throw dbError;
        }

        profileCurrentDisplayName = nextName;
        const nameEl = document.getElementById('profile-email-display');
        if (nameEl) nameEl.textContent = nextName;

        renderProfileAvatarUi({
            avatarType: nextType,
            avatarPreset: nextPreset,
            avatarUrl: nextUrl || ''
        });

        syncGlobalProfileCache({ display_name: nextName });
        clearPendingAvatarPreview();
        closeProfileModal();
        notifyProfile('✅ บันทึกข้อมูลโปรไฟล์เรียบร้อยแล้ว');
    } catch (err) {
        console.error('Error saving profile editor changes:', err);
        notifyProfile('❌ บันทึกไม่สำเร็จ: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isProfileSaving = false;
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'บันทึกการเปลี่ยนแปลง';
        }
    }
}

// ==========================================
// 🪪 Badge บทบาทผู้ใช้งาน & โหลดข้อมูลโปรไฟล์
// ==========================================
function ensureProfileRoleBadge() {
    const nameEl = document.getElementById('profile-email-display');
    if (!nameEl || !nameEl.parentElement) return null;

    let badge = document.getElementById('profile-role-badge');
    if (!badge) {
        badge = document.createElement('span');
        badge.id = 'profile-role-badge';
        badge.style.cssText = [
            'display:inline-flex',
            'align-items:center',
            'padding:2px 8px',
            'border-radius:999px',
            'font-size:10px',
            'font-weight:700',
            'flex-shrink:0'
        ].join(';');
        nameEl.parentElement.appendChild(badge);
    }
    return badge;
}

function renderProfileRoleUi(roleValue) {
    const normalizedRole = String(roleValue || 'user').toLowerCase();
    profileCurrentRole = normalizedRole;
    syncGlobalProfileCache({ role: normalizedRole });
    const isMerchant = normalizedRole === 'merchant';

    const badge = ensureProfileRoleBadge();
    if (badge) {
        if (isMerchant) {
            badge.textContent = '🏪 ผู้ประกอบการ';
            badge.style.background = '#fef08a';
            badge.style.color = '#854d0e';
        } else {
            badge.textContent = 'ผู้ใช้งานทั่วไป';
            badge.style.background = 'rgba(255,255,255,0.22)';
            badge.style.color = '#ffffff';
        }
    }

    const merchantMenuRow =
        document.querySelector('[data-menu-action="merchant-request"]') ||
        document.querySelector('[onclick*="openMerchantRequestModal"]');
    if (merchantMenuRow) {
        const titleDiv =
            merchantMenuRow.querySelector('.menu-title') ||
            merchantMenuRow.querySelector('div > div:first-child');
        const subDiv =
            merchantMenuRow.querySelector('.menu-sub') ||
            merchantMenuRow.querySelector('div > div:nth-child(2)');
        const actionSpan =
            merchantMenuRow.querySelector('.menu-action-pill') ||
            merchantMenuRow.lastElementChild;

        if (isMerchant) {
            if (titleDiv) titleDiv.textContent = 'สถานะผู้ประกอบการ / ติดต่อทีมงาน';
            if (subDiv) subDiv.textContent = 'บัญชีของคุณได้รับสิทธิ์ผู้ประกอบการแล้ว สามารถส่งคำขอหรือติดต่อเพิ่มเติมได้';
            if (actionSpan) actionSpan.textContent = 'ติดต่อ ›';
        } else {
            if (titleDiv) titleDiv.textContent = 'สมัครเป็นผู้ประกอบการ / ติดต่อทีมงาน';
            if (subDiv) subDiv.textContent = 'ขอเปิดสิทธิ์ร้านค้า สร้างแคมเปญ และแจ้ง User ID ยืนยันตัวตน';
            if (actionSpan) actionSpan.textContent = 'สมัคร ›';
        }
    }
}

async function resolveProfileUser() {
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.id) {
        return currentUser;
    }
    if (typeof window !== 'undefined' && window.currentUser && window.currentUser.id) {
        return window.currentUser;
    }

    const client = getProfileClient();
    if (!client || !client.auth) return null;

    try {
        const { data, error } = await client.auth.getSession();
        if (error) return null;
        if (data?.session?.user) {
            if (typeof currentUser !== 'undefined') {
                currentUser = data.session.user;
            }
            if (typeof window !== 'undefined') {
                window.currentUser = data.session.user;
            }
            return data.session.user;
        }
    } catch (err) {
        console.warn('Error resolving profile user:', err);
    }
    return null;
}

async function loadProfileModuleData() {
    const user = await resolveProfileUser();
    const client = getProfileClient();

    const nameEl = document.getElementById('profile-email-display');
    const uidEl = document.getElementById('profile-userid-display');
    const ptsEl = document.getElementById('user-points-val');

    if (!user || !user.id) {
        resetLocalProfileCache();
        if (uidEl) uidEl.textContent = 'ID: ยังไม่ได้ล็อกอิน';
        if (ptsEl) ptsEl.textContent = '0 Points';
        renderProfileAvatarUi({ avatarType: 'preset', avatarPreset: '🏃', avatarUrl: '' });
        renderProfileRoleUi('user');
        renderUserLevelAndRankUi(0);
        syncGlobalProfileCache({ id: null, points: 0 });
        ensureProfileFrameInventoryButton();
        if (typeof window !== 'undefined' && typeof window.syncUserFrameModuleState === 'function') {
            await window.syncUserFrameModuleState();
        }
        return;
    }

    profileFullUserId = String(user.id);
    if (uidEl) {
        uidEl.textContent = `ID: ${formatShortUserId(profileFullUserId)}`;
        uidEl.title = profileFullUserId;
    }

    let displayName =
        user.user_metadata?.display_name ||
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        (user.email ? user.email.split('@')[0] : 'ผู้ใช้งาน');

    let roleVal = 'user';
    let xpVal = 0;
    let pointsVal = profileCurrentPoints;
    let avatarTypeVal = 'preset';
    let avatarPresetVal = '🏃';
    let avatarUrlVal = '';

    if (client) {
        try {
            const { data: profileRow, error } = await client
                .from('profiles')
                .select('display_name, role, points, xp, level, avatar_url, avatar_type, avatar_preset')
                .eq('id', user.id)
                .maybeSingle();

            if (!error && profileRow) {
                if (profileRow.display_name && String(profileRow.display_name).trim() !== '') {
                    displayName = String(profileRow.display_name).trim();
                }
                if (profileRow.role && String(profileRow.role).trim() !== '') {
                    roleVal = String(profileRow.role).trim();
                }
                if (typeof profileRow.points === 'number') {
                    pointsVal = Math.max(0, Math.floor(profileRow.points));
                }
                if (typeof profileRow.xp === 'number') {
                    xpVal = Math.max(0, Math.floor(profileRow.xp));
                }
                if (profileRow.avatar_type) avatarTypeVal = String(profileRow.avatar_type);
                if (profileRow.avatar_preset) avatarPresetVal = String(profileRow.avatar_preset);
                if (profileRow.avatar_url) avatarUrlVal = String(profileRow.avatar_url);
            }
        } catch (err) {
            console.warn('Unable to fetch profile data:', err);
        }
    }

    profileCurrentDisplayName = displayName;
    profileCurrentPoints = pointsVal;

    if (nameEl) {
        nameEl.textContent = profileCurrentDisplayName;
    }
    if (ptsEl) {
        ptsEl.textContent = `${profileCurrentPoints.toLocaleString()} Points`;
    }

    renderProfileAvatarUi({
        avatarType: avatarTypeVal,
        avatarPreset: avatarPresetVal,
        avatarUrl: avatarUrlVal
    });
    renderProfileRoleUi(roleVal);
    renderUserLevelAndRankUi(xpVal);
    syncGlobalProfileCache({
        id: user.id,
        display_name: profileCurrentDisplayName,
        points: profileCurrentPoints
    });

    ensureProfileFrameInventoryButton();

    if (typeof window !== 'undefined' && typeof window.syncUserFrameModuleState === 'function') {
        await window.syncUserFrameModuleState();
    }

    if (typeof window !== 'undefined' && typeof window.syncLevelFrameNotifications === 'function') {
        await window.syncLevelFrameNotifications({ currentLevel: profileCurrentLevel });
    }
}

async function copyCurrentUserId() {
    const user = await resolveProfileUser();
    const uid = profileFullUserId || user?.id || '';
    if (!uid) {
        notifyProfile('⚠️ ไม่พบ User ID กรุณาล็อกอินก่อนครับ');
        return;
    }

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(uid);
            notifyProfile('✅ คัดลอก User ID เรียบร้อยแล้ว');
            return;
        }
    } catch (_) { }

    const tempInput = document.createElement('input');
    tempInput.value = uid;
    document.body.appendChild(tempInput);
    tempInput.select();
    document.execCommand('copy');
    document.body.removeChild(tempInput);
    notifyProfile('✅ คัดลอก User ID เรียบร้อยแล้ว');
}

function ensureProfileModalOverlay() {
    let modal = document.getElementById('profile-dynamic-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'profile-dynamic-modal';
        modal.style.cssText = [
            'position:fixed',
            'inset:0',
            'background:rgba(0,0,0,0.55)',
            'display:none',
            'align-items:center',
            'justify-content:center',
            'padding:16px',
            'z-index:9999'
        ].join(';');
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                clearPendingAvatarPreview();
                closeProfileModal();
            }
        });
        document.body.appendChild(modal);
    }
    return modal;
}

function closeProfileModal() {
    clearPendingAvatarPreview();
    const modal = document.getElementById('profile-dynamic-modal');
    if (modal) {
        modal.style.display = 'none';
        modal.innerHTML = '';
    }
}

// ==========================================
// ✏️ Modal แก้ไขชื่อที่แสดงผล (display_name)
// ==========================================
async function saveDisplayName() {
    if (isProfileSaving) return;

    const input = document.getElementById('input-edit-display-name');
    const saveBtn = document.getElementById('btn-save-display-name');

    const nextName = (input?.value || '').trim();

    if (!nextName) {
        notifyProfile('⚠️ กรุณากรอกชื่อที่แสดงก่อนครับ');
        return;
    }

    const user = await resolveProfileUser();
    const client = getProfileClient();
    if (!user || !user.id) {
        notifyProfile('⚠️ กรุณาล็อกอินก่อนเปลี่ยนชื่อครับ');
        return;
    }

    isProfileSaving = true;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'กำลังบันทึก...';
    }

    try {
        if (client) {
            const { error } = await client
                .from('profiles')
                .upsert({ id: user.id, display_name: nextName }, { onConflict: 'id' });

            if (error) throw error;
        }

        profileCurrentDisplayName = nextName;
        syncGlobalProfileCache({ display_name: nextName });

        const nameEl = document.getElementById('profile-email-display');
        if (nameEl) nameEl.textContent = nextName;

        closeProfileModal();
        notifyProfile('✅ บันทึกชื่อที่แสดงเรียบร้อยแล้ว');
    } catch (err) {
        console.error('Error saving display_name:', err);
        notifyProfile('❌ ไม่สามารถบันทึกชื่อได้: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isProfileSaving = false;
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'บันทึกชื่อ';
        }
    }
}

async function fetchLatestMerchantRequest(client, userId) {
    if (!client || !userId) return null;
    try {
        const { data, error } = await client
            .from('merchant_requests')
            .select('id, shop_name, status, created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (!error && data) return data;
    } catch (err) {
        console.warn('Unable to fetch latest merchant request:', err);
    }
    return null;
}

// ==========================================
// 🏪 Modal สมัครเป็นผู้ประกอบการ / ติดต่อทีมงาน
// ==========================================
async function openMerchantRequestModal() {
    await loadProfileModuleData();
    const user = await resolveProfileUser();
    const client = getProfileClient();
    const latestReq = user?.id && client ? await fetchLatestMerchantRequest(client, user.id) : null;

    const modal = ensureProfileModalOverlay();
    const uidText = profileFullUserId || 'ยังไม่ได้ล็อกอิน';

    const statusLabelMap = {
        pending: '⏳ รอตรวจสอบ',
        reviewing: '🔍 กำลังพิจารณา',
        approved: '✅ อนุมัติแล้ว',
        rejected: '❌ ไม่ผ่านเกณฑ์'
    };

    const latestStatusBanner = latestReq
        ? `<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:9px 12px; margin-bottom:12px; font-size:11px; color:#334155;">
         คำขอล่าสุด: <strong>${escapeProfileHtml(latestReq.shop_name)}</strong> — <span>${escapeProfileHtml(statusLabelMap[latestReq.status] || latestReq.status)}</span>
       </div>`
        : '';

    modal.innerHTML = `
    <div style="background:#fff; width:100%; max-width:420px; max-height:90vh; overflow-y:auto; border-radius:20px; padding:20px; box-shadow:0 12px 30px rgba(0,0,0,0.22);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0; font-size:16px; color:#111827;">🏪 สมัครเป็นผู้ประกอบการ / ติดต่อทีมงาน</h3>
        <button type="button" onclick="closeProfileModal()" style="background:none; border:none; font-size:18px; color:#6b7280; cursor:pointer;">✕</button>
      </div>

      ${latestStatusBanner}

      <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; padding:10px 12px; margin-bottom:12px;">
        <div style="font-size:11px; color:#166534; font-weight:700;">User ID สำหรับยืนยันตัวตน</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px;">
          <code style="font-size:11px; color:#14532d; word-break:break-all;">${escapeProfileHtml(uidText)}</code>
          <button type="button" onclick="copyCurrentUserId()" style="background:#16a34a; color:#fff; border:none; border-radius:8px; padding:4px 8px; font-size:11px; font-weight:700; cursor:pointer; flex-shrink:0;">คัดลอก</button>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:14px;">
        <div>
          <label style="display:block; font-size:12px; font-weight:600; color:#374151; margin-bottom:4px;">ชื่อร้านค้า / กิจการ *</label>
          <input id="merchant-req-shop-name" type="text" placeholder="เช่น คาเฟ่บ้านค่าย / ร้านอาหาร..."
            style="width:100%; box-sizing:border-box; padding:9px 12px; border:1px solid #d1d5db; border-radius:10px; font-size:13px;" />
        </div>
        <div>
          <label style="display:block; font-size:12px; font-weight:600; color:#374151; margin-bottom:4px;">ประเภทธุรกิจ / พื้นที่ตั้ง</label>
          <input id="merchant-req-category" type="text" placeholder="เช่น อาหารและเครื่องดื่ม / อ.บ้านค่าย ระยอง"
            style="width:100%; box-sizing:border-box; padding:9px 12px; border:1px solid #d1d5db; border-radius:10px; font-size:13px;" />
        </div>
        <div>
          <label style="display:block; font-size:12px; font-weight:600; color:#374151; margin-bottom:4px;">เบอร์โทร หรือ LINE ID สำหรับติดต่อกลับ *</label>
          <input id="merchant-req-contact" type="text" placeholder="กรอกเบอร์โทร หรือ LINE ID"
            style="width:100%; box-sizing:border-box; padding:9px 12px; border:1px solid #d1d5db; border-radius:10px; font-size:13px;" />
        </div>
        <div>
          <label style="display:block; font-size:12px; font-weight:600; color:#374151; margin-bottom:4px;">วัตถุประสงค์ / รายละเอียดแคมเปญที่สนใจ</label>
          <textarea id="merchant-req-note" rows="3" placeholder="เช่น ขอเปิดสิทธิ์ผู้ประกอบการเพื่อสร้างคูปองส่วนลด หรือสอบถามเงื่อนไขแคมเปญ"
            style="width:100%; box-sizing:border-box; padding:9px 12px; border:1px solid #d1d5db; border-radius:10px; font-size:13px; resize:vertical;"></textarea>
        </div>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end;">
        <button type="button" onclick="copyMerchantRequestSummary()"
          style="padding:9px 12px; border-radius:10px; border:1px solid #d1d5db; background:#f9fafb; color:#374151; font-size:12px; font-weight:700; cursor:pointer;">📋 คัดลอกข้อความส่งแชต</button>
        <button type="button" id="btn-submit-merchant-req" onclick="submitMerchantRequest()"
          style="padding:9px 16px; border-radius:10px; border:none; background:#16a34a; color:#fff; font-size:12px; font-weight:700; cursor:pointer;">ส่งคำขอ</button>
      </div>
    </div>
  `;
    modal.style.display = 'flex';
}

function buildMerchantRequestSummaryText() {
    const shopName = (document.getElementById('merchant-req-shop-name')?.value || '').trim();
    const category = (document.getElementById('merchant-req-category')?.value || '').trim();
    const contact = (document.getElementById('merchant-req-contact')?.value || '').trim();
    const note = (document.getElementById('merchant-req-note')?.value || '').trim();

    return [
        'คำขอสิทธิ์ผู้ประกอบการ / ติดต่อทีมงาน',
        `User ID: ${profileFullUserId || '-'}`,
        `ชื่อที่แสดง: ${profileCurrentDisplayName || '-'}`,
        `สถานะปัจจุบัน: ${profileCurrentRole}`,
        `เลเวลปัจจุบัน: Lv.${profileCurrentLevel} (${profileCurrentXp} XP)`,
        `อวาตาร์: ${profileAvatarType === 'upload' ? profileAvatarUrl || 'upload' : profileAvatarPreset}`,
        `ชื่อร้าน: ${shopName || '-'}`,
        `ประเภท/พื้นที่: ${category || '-'}`,
        `ช่องทางติดต่อ: ${contact || '-'}`,
        `รายละเอียด: ${note || '-'}`
    ].join('\n');
}

async function copyMerchantRequestSummary() {
    const summary = buildMerchantRequestSummaryText();
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(summary);
            notifyProfile('✅ คัดลอกข้อมูลคำขอสำหรับส่งให้ทีมงานแล้ว');
            return;
        }
    } catch (_) { }

    const area = document.createElement('textarea');
    area.value = summary;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    document.body.removeChild(area);
    notifyProfile('✅ คัดลอกข้อมูลคำขอสำหรับส่งให้ทีมงานแล้ว');
}

async function submitMerchantRequest() {
    if (isProfileSaving) return;

    const submitBtn = document.getElementById('btn-submit-merchant-req');
    const shopName = (document.getElementById('merchant-req-shop-name')?.value || '').trim();
    const category = (document.getElementById('merchant-req-category')?.value || '').trim();
    const contact = (document.getElementById('merchant-req-contact')?.value || '').trim();
    const note = (document.getElementById('merchant-req-note')?.value || '').trim();

    if (!shopName || !contact) {
        notifyProfile('⚠️ กรุณากรอกชื่อร้านค้าและช่องทางติดต่อกลับด้วยครับ');
        return;
    }

    const user = await resolveProfileUser();
    const client = getProfileClient();

    if (!client || !user || !user.id) {
        notifyProfile('⚠️ กรุณาล็อกอินก่อนส่งคำขอครับ');
        return;
    }

    isProfileSaving = true;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'กำลังส่ง...';
    }

    try {
        const { error } = await client
            .from('merchant_requests')
            .insert([
                {
                    user_id: user.id,
                    display_name: profileCurrentDisplayName || null,
                    shop_name: shopName,
                    category_area: category || null,
                    contact_info: contact,
                    note: note || null,
                    status: 'pending'
                }
            ]);

        if (error) throw error;

        closeProfileModal();
        notifyProfile('✅ ส่งคำขอเรียบร้อยแล้ว ทีมงานจะตรวจสอบ User ID และติดต่อกลับครับ');
    } catch (err) {
        console.error('Error inserting merchant_requests:', err);
        notifyProfile('❌ ส่งคำขอไม่สำเร็จ: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isProfileSaving = false;
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'ส่งคำขอ';
        }
    }
}

// ==========================================
// 🎒 จุดเชื่อมกระเป๋าไอเทมส่วนตัว / กรอบโปรไฟล์ (ส่งต่อให้ userFrameModule.js)
// ==========================================
async function loadPersonalInventoryState() {
    if (typeof window !== 'undefined' && typeof window.syncUserFrameModuleState === 'function') {
        return window.syncUserFrameModuleState();
    }
    return { catalog: [], inventoryMap: new Map(), equippedFrameId: null };
}

async function openPersonalInventoryModal() {
    if (typeof window !== 'undefined' && typeof window.openUserFrameInventoryModal === 'function') {
        return window.openUserFrameInventoryModal();
    }
    notifyProfile('🎒 กำลังเตรียมระบบกระเป๋าไอเทมส่วนตัว...');
}

function ensureProfileFrameInventoryButton() {
    if (document.getElementById('btn-open-personal-frame-bag')) return;

    const anchorEl =
        document.getElementById('profile-rank-badge')?.parentElement ||
        document.getElementById('profile-xp-display')?.parentElement ||
        document.getElementById('profile-email-display')?.parentElement;

    if (!anchorEl) return;
}

// ==========================================
// 🚀 Event Listeners, Auth Sync & Fallback Modals
// ==========================================
function attachProfileAuthListener() {
    if (authListenerAttached) return;
    const client = getProfileClient();
    if (!client || !client.auth || typeof client.auth.onAuthStateChange !== 'function') return;

    authListenerAttached = true;
    client.auth.onAuthStateChange((_event, session) => {
        if (typeof currentUser !== 'undefined') {
            currentUser = session?.user || null;
        }
        if (typeof window !== 'undefined') {
            window.currentUser = session?.user || null;
        }
        if (!session?.user) {
            resetLocalProfileCache();
        }
        loadProfileModuleData();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    attachProfileAuthListener();
    loadProfileModuleData();
});

document.addEventListener('click', (e) => {
    const navTarget = e.target.closest('[onclick*="screen-profile"], [data-screen="screen-profile"]');
    if (navTarget) {
        setTimeout(() => {
            attachProfileAuthListener();
            loadProfileModuleData();
        }, 50);
    }
});

if (typeof window !== 'undefined') {
    window.loadProfileModuleData = loadProfileModuleData;
    window.openProfileEditorModal = openProfileEditorModal;
    window.openAvatarPickerModal = openAvatarPickerModal;
    window.openEditDisplayNameModal = openEditDisplayNameModal;
    window.selectPresetAvatarInModal = selectPresetAvatarInModal;
    window.handleAvatarFileSelected = handleAvatarFileSelected;
    window.useExistingUploadedAvatarInModal = useExistingUploadedAvatarInModal;
    window.saveProfileEditorChanges = saveProfileEditorChanges;
    window.saveDisplayName = saveDisplayName;
    window.openMerchantRequestModal = openMerchantRequestModal;
    window.copyMerchantRequestSummary = copyMerchantRequestSummary;
    window.submitMerchantRequest = submitMerchantRequest;
    window.copyCurrentUserId = copyCurrentUserId;
    window.closeProfileModal = closeProfileModal;
    window.grantUserXpAndSync = grantUserXpAndSync;
    window.getUserAvatarDisplayHtml = getUserAvatarDisplayHtml;
    window.renderHonorShieldBadge = renderHonorShieldBadge;
    window.renderProfileClanFrameUi = renderProfileClanFrameUi;
    window.loadPersonalInventoryState = loadPersonalInventoryState;
    window.openPersonalInventoryModal = openPersonalInventoryModal;
    window.ensureProfileFrameInventoryButton = ensureProfileFrameInventoryButton;

    if (typeof window.openPrivacyZoneModal !== 'function') {
        window.openPrivacyZoneModal = function () {
            notifyProfile('🛡️ เมนูตั้งค่า Privacy Zone สามารถปรับแต่งเพิ่มเติมได้ในหน้าตั้งค่าพื้นที่ส่วนตัวครับ');
        };
    }

    if (typeof window.openMusicModal !== 'function') {
        window.openMusicModal = function () {
            notifyProfile('🎵 เมนูตั้งค่าแอปเพลงหลัก พร้อมรองรับการเชื่อมต่อแอปฟังเพลงของคุณ');
        };
    }

    if (typeof window.showHowToPlayModal !== 'function') {
        window.showHowToPlayModal = function () {
            notifyProfile('🗺️ เดินทางเช็กอิน เก็บแต้ม และนำแต้มไปแลกรับสิทธิ์แคมเปญในหน้าสิทธิประโยชน์ได้เลยครับ');
        };
    }
}