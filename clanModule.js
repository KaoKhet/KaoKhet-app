// ============================================================================
// 🛡️ clanModule.js — ระบบแคลน การสร้าง/จัดการแคลน เลเวลแคลน Lv.1-30 และตารางอันดับสงครามแคลน
// ============================================================================

const CLAN_CREATE_RULES = {
    minLevel: 10,           // เลเวลขั้นต่ำในการสร้างแคลน
    minDistanceKm: 10.0,   // ระยะทางสะสมขั้นต่ำ (กม.)
    minJourneys: 5         // จำนวนครั้งที่บันทึกกิจกรรมขั้นต่ำ
};

const CLAN_MAX_LEVEL = 30;

const CLAN_RANK_TIERS = [
    {
        tier: 1,
        name: 'หน่วยลาดตระเวน',
        mythicName: 'กิเลนปฐมบท',
        minLevel: 1,
        maxLevel: 5,
        xpPerLevel: 2000,
        color: '#10b981',
        bgSoft: 'rgba(16, 185, 129, 0.14)',
        borderColor: 'rgba(16, 185, 129, 0.45)',
        beast: 'qilin'
    },
    {
        tier: 2,
        name: 'กองกำลังท้องถิ่น',
        mythicName: 'ครุฑพญาเวหา',
        minLevel: 6,
        maxLevel: 12,
        xpPerLevel: 3500,
        color: '#0284c7',
        bgSoft: 'rgba(2, 132, 199, 0.14)',
        borderColor: 'rgba(2, 132, 199, 0.45)',
        beast: 'garuda'
    },
    {
        tier: 3,
        name: 'พิทักษ์อาณาเขต',
        mythicName: 'พญานาคเจ้าสมุทร',
        minLevel: 13,
        maxLevel: 20,
        xpPerLevel: 5500,
        color: '#7c3aed',
        bgSoft: 'rgba(124, 58, 237, 0.14)',
        borderColor: 'rgba(124, 58, 237, 0.45)',
        beast: 'naga'
    },
    {
        tier: 4,
        name: 'จอมทัพชิงพื้นที่',
        mythicName: 'มังกรราชันย์ตำนาน',
        minLevel: 21,
        maxLevel: 30,
        xpPerLevel: 8000,
        color: '#f59e0b',
        bgSoft: 'rgba(245, 158, 11, 0.16)',
        borderColor: 'rgba(245, 158, 11, 0.55)',
        beast: 'dragon'
    }
];

let userClanMembership = null; // { ...clan_members, clan: { ...clans } }
let activeClanSubTab = 'leaderboard'; // 'leaderboard' | 'my-clan' | 'discover'
let activeWarSortMode = 'score';      // 'score' | 'distance'
let cachedEligibleStats = null;

// ============================================================================
// 0. ระบบคำนวณเลเวลแคลน (Lv.1-Lv.30) และตราสัญลักษณ์สัตว์ในตำนาน (SVG มีมิติ)
// ============================================================================
function getClanTierByLevel(level) {
    const lv = Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(level) || 1));
    return (
        CLAN_RANK_TIERS.find(t => lv >= t.minLevel && lv <= t.maxLevel) ||
        CLAN_RANK_TIERS[CLAN_RANK_TIERS.length - 1]
    );
}

function getClanLevelThresholdRange(level) {
    const lv = Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(level) || 1));
    if (lv === 1) {
        return { level: 1, startXp: 0, endXp: 0, reqXp: 0 };
    }

    let cumulative = 0;
    for (let current = 2; current <= lv; current++) {
        const tierInfo = getClanTierByLevel(current);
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

function calculateClanLevelState(totalXp) {
    const safeXp = Math.max(0, Math.floor(Number(totalXp) || 0));
    let level = 1;

    while (level < CLAN_MAX_LEVEL) {
        const nextRange = getClanLevelThresholdRange(level + 1);
        if (safeXp >= nextRange.endXp) {
            level += 1;
        } else {
            break;
        }
    }

    const tier = getClanTierByLevel(level);
    const currentRange = getClanLevelThresholdRange(level);

    if (level >= CLAN_MAX_LEVEL) {
        return {
            level: CLAN_MAX_LEVEL,
            isMaxLevel: true,
            totalXp: safeXp,
            tier,
            currentLevelXp: safeXp - currentRange.startXp,
            nextLevelXp: 0,
            nextLevelTotalXp: currentRange.endXp,
            progressPct: 100
        };
    }

    const nextRange = getClanLevelThresholdRange(level + 1);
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
        nextLevelTotalXp: nextRange.endXp,
        progressPct
    };
}

function getMythicBeastSvg(beast, primaryColor) {
    const uid = `${beast}-${String(primaryColor || 'accent').replace(/[^a-zA-Z0-9]/g, '')}`;

    if (beast === 'qilin') {
        return `
          <svg viewBox="0 0 56 56" width="30" height="30" aria-hidden="true" style="overflow:visible;">
            <defs>
              <linearGradient id="qilin-frame-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#a7f3d0"/>
                <stop offset="50%" stop-color="${primaryColor}"/>
                <stop offset="100%" stop-color="#065f46"/>
              </linearGradient>
              <radialGradient id="qilin-bg-${uid}" cx="50%" cy="35%" r="65%">
                <stop offset="0%" stop-color="#1e293b"/>
                <stop offset="100%" stop-color="#090d16"/>
              </radialGradient>
            </defs>
            <g class="mythic-aura">
              <polygon points="28,3 48,14 48,42 28,53 8,42 8,14" fill="url(#qilin-bg-${uid})" stroke="url(#qilin-frame-${uid})" stroke-width="2.6"/>
              <polygon points="28,7.5 44,16.5 44,39.5 28,48.5 12,39.5 12,16.5" fill="none" stroke="rgba(167,243,208,0.28)" stroke-width="1"/>
            </g>
            <g class="mythic-body">
              <path d="M28 10.5 L30.8 16.5" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>
              <path d="M17 32 C17 23, 23 18, 30 18 C35 18, 39 21, 40 24.5 L35 27 C34 24.5, 32 23, 29 23 C25.5 23, 23 25.5, 23 29 H30.5 L28.2 33.5 H22.5 L21 41 H16.5 Z" fill="url(#qilin-frame-${uid})"/>
              <circle cx="32.5" cy="22" r="1.6" fill="#ffffff"/>
              <circle cx="33" cy="22" r="0.7" fill="#0f172a"/>
            </g>
          </svg>
        `;
    }

    if (beast === 'garuda') {
        return `
          <svg viewBox="0 0 56 56" width="30" height="30" aria-hidden="true" style="overflow:visible;">
            <defs>
              <linearGradient id="garuda-frame-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#bae6fd"/>
                <stop offset="50%" stop-color="${primaryColor}"/>
                <stop offset="100%" stop-color="#075985"/>
              </linearGradient>
              <radialGradient id="garuda-bg-${uid}" cx="50%" cy="35%" r="65%">
                <stop offset="0%" stop-color="#172554"/>
                <stop offset="100%" stop-color="#090d16"/>
              </radialGradient>
            </defs>
            <g class="mythic-aura">
              <path d="M28 3 L49 12.5 L45.5 36.5 L28 53 L10.5 36.5 L7 12.5 Z" fill="url(#garuda-bg-${uid})" stroke="url(#garuda-frame-${uid})" stroke-width="2.6"/>
              <path d="M28 7.5 L44.5 15 L41.8 34.5 L28 48 L14.2 34.5 L11.5 15 Z" fill="none" stroke="rgba(186,230,253,0.28)" stroke-width="1"/>
            </g>
            <g class="mythic-wing-left">
              <path d="M11 23 C16 16, 22 18, 27 23 C22 27, 17 27, 11 23 Z" fill="#38bdf8"/>
            </g>
            <g class="mythic-wing-right">
              <path d="M45 23 C40 16, 34 18, 29 23 C34 27, 39 27, 45 23 Z" fill="#38bdf8"/>
            </g>
            <g class="mythic-body">
              <path d="M28 12.5 L32 20.5 L28 41.5 L24 20.5 Z" fill="url(#garuda-frame-${uid})"/>
              <path d="M28 20.5 L33.5 23 L28 25.5 Z" fill="#fde047"/>
              <circle cx="28" cy="18" r="1.4" fill="#ffffff"/>
            </g>
          </svg>
        `;
    }

    if (beast === 'naga') {
        return `
          <svg viewBox="0 0 56 56" width="30" height="30" aria-hidden="true" style="overflow:visible;">
            <defs>
              <linearGradient id="naga-frame-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#ddd6fe"/>
                <stop offset="50%" stop-color="${primaryColor}"/>
                <stop offset="100%" stop-color="#4c1d95"/>
              </linearGradient>
              <radialGradient id="naga-bg-${uid}" cx="50%" cy="35%" r="65%">
                <stop offset="0%" stop-color="#2e1065"/>
                <stop offset="100%" stop-color="#090d16"/>
              </radialGradient>
            </defs>
            <g class="mythic-aura">
              <polygon points="28,2.5 50,17.5 44,43 28,53.5 12,43 6,17.5" fill="url(#naga-bg-${uid})" stroke="url(#naga-frame-${uid})" stroke-width="2.6"/>
              <polygon points="28,7.5 45,19.5 40.2,40.5 28,48.8 15.8,40.5 11,19.5" fill="none" stroke="rgba(221,214,254,0.28)" stroke-width="1"/>
            </g>
            <g class="mythic-body">
              <path d="M28 13 C33.5 13, 36 16.5, 34.5 20.5 C33 24, 21.5 24, 20 28.5 C18.5 33, 34.5 33, 36 38 C37.2 41.5, 32 44, 26.5 44" fill="none" stroke="url(#naga-frame-${uid})" stroke-width="3.2" stroke-linecap="round"/>
              <path d="M28 13 C33.5 13, 36 16.5, 34.5 20.5 C33 24, 21.5 24, 20 28.5 C18.5 33, 34.5 33, 36 38 C37.2 41.5, 32 44, 26.5 44" fill="none" stroke="#f3e8ff" stroke-width="0.9" stroke-linecap="round" opacity="0.7"/>
              <polygon points="28,8.5 31.8,14.5 28,18.5 24.2,14.5" fill="#fde047"/>
            </g>
          </svg>
        `;
    }

    return `
      <svg viewBox="0 0 56 56" width="30" height="30" aria-hidden="true" style="overflow:visible;">
        <defs>
          <linearGradient id="dragon-gold-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fef08a"/>
            <stop offset="48%" stop-color="#f59e0b"/>
            <stop offset="100%" stop-color="#dc2626"/>
          </linearGradient>
          <radialGradient id="dragon-bg-${uid}" cx="50%" cy="32%" r="70%">
            <stop offset="0%" stop-color="#451a03"/>
            <stop offset="60%" stop-color="#1c1917"/>
            <stop offset="100%" stop-color="#09090b"/>
          </radialGradient>
        </defs>
        <g class="mythic-aura">
          <path d="M28 2.5 L50 13.5 L47.5 38 L28 53.5 L8.5 38 L6 13.5 Z" fill="url(#dragon-bg-${uid})" stroke="url(#dragon-gold-${uid})" stroke-width="2.8"/>
          <path d="M28 7.5 L45 16 L43 35.5 L28 48 L13 35.5 L11 16 Z" fill="none" stroke="rgba(254,240,138,0.35)" stroke-width="1.1"/>
        </g>
        <g class="mythic-crown">
          <path d="M16.5 13 L21.5 18.5 L28 12 L34.5 18.5 L39.5 13 L36 21 H20 Z" fill="#fde047"/>
          <circle cx="28" cy="11" r="1.7" fill="#ffffff"/>
        </g>
        <g class="mythic-body">
          <path d="M18 30 C19.5 23.5, 27 22.5, 32.5 26 C37.5 29.5, 37.5 37, 30 40.5 C23.5 43, 17.5 39, 18.5 33" fill="none" stroke="url(#dragon-gold-${uid})" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="30.5" cy="28.5" r="1.9" fill="#ffffff"/>
          <circle cx="31" cy="28.5" r="0.8" fill="#991b1b"/>
        </g>
      </svg>
    `;
}

function renderClanMythicBadge(level, options = {}) {
    const lv = Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(level) || 1));
    const tier = getClanTierByLevel(lv);
    const size = options.size || 40;
    const showLabel = Boolean(options.showLabel);
    const accent = options.accentColor || tier.color;

    const badgeHtml = `
      <div class="clan-mythic-badge clan-tier-${tier.tier}"
        title="ขั้น ${tier.tier}: ${escapeHtmlClan(tier.name)} (${escapeHtmlClan(tier.mythicName)}) • Lv.${lv}"
        style="width:${size}px; height:${size}px; border-radius:13px; background:${tier.bgSoft}; border:1.5px solid ${accent}; display:flex; align-items:center; justify-content:center; flex-shrink:0; box-shadow:0 4px 12px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.22);">
        ${getMythicBeastSvg(tier.beast, accent)}
      </div>
    `;

    if (!showLabel) return badgeHtml;

    return `
      <div style="display:inline-flex; align-items:center; gap:8px;">
        ${badgeHtml}
        <div>
          <div style="font-size:11.5px; font-weight:800; color:${tier.color};">ขั้น ${tier.tier}: ${escapeHtmlClan(tier.name)}</div>
          <div style="font-size:10.5px; color:#64748b;">ตรา${escapeHtmlClan(tier.mythicName)} • Lv.${lv}/${CLAN_MAX_LEVEL}</div>
        </div>
      </div>
    `;
}

// ============================================================================
// 1. คำนวณรอบสงครามแคลนประจำสัปดาห์ (ISO Week Key)
// ============================================================================
function getCurrentClanWarPeriod() {
    const now = new Date();
    const utcDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayNum = utcDate.getUTCDay() || 7;
    utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);

    const monday = new Date(now);
    const diffToMonday = (now.getDay() + 6) % 7;
    monday.setDate(now.getDate() - diffToMonday);
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    return {
        warKey: `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
        warTitle: `สงครามชิงอาณาเขต สัปดาห์ที่ ${weekNo}/${utcDate.getUTCFullYear()}`,
        startsAt: monday.toISOString(),
        endsAt: sunday.toISOString()
    };
}

// ============================================================================
// 2. โหลดสถานะแคลนของผู้ใช้ & ซิงก์ UI
// ============================================================================
async function initClanSystem() {
    if (!supabaseClient || !currentUser) return;

    try {
        const { data: memberRow, error } = await supabaseClient
            .from('clan_members')
            .select('*, clans(*)')
            .eq('user_id', currentUser.id)
            .maybeSingle();

        if (!error && memberRow && memberRow.clans && memberRow.clans.is_active) {
            const levelState = calculateClanLevelState(memberRow.clans.total_xp || 0);
            userClanMembership = {
                ...memberRow,
                clan: {
                    ...memberRow.clans,
                    level: levelState.level,
                    tier: levelState.tier
                }
            };
            currentClan = memberRow.clans.tag || memberRow.clans.name;
        } else {
            userClanMembership = null;
            currentClan = 'none';
        }

        syncUserClanSummaryBanner();
    } catch (err) {
        console.error('initClanSystem error:', err);
    }
}

function syncUserClanSummaryBanner() {
    const displayEl = document.getElementById('user-clan-display');
    const subEl = document.getElementById('user-clan-subtext');
    const actionBtn = document.getElementById('btn-clan-header-action');

    if (!displayEl) return;

    if (userClanMembership && userClanMembership.clan) {
        const c = userClanMembership.clan;
        const levelState = calculateClanLevelState(c.total_xp || 0);
        const roleLabel = userClanMembership.role === 'leader'
            ? 'หัวแคลน'
            : userClanMembership.role === 'co_leader'
                ? 'รองหัวแคลน'
                : 'สมาชิก';
        const tagStr = c.tag ? ` [${c.tag}]` : '';
        displayEl.innerHTML = `
          <span class="cw-banner-clan-inner">
            ${renderClanMythicBadge(levelState.level, { size: 28, accentColor: c.accent_color || levelState.tier.color })}
            <span>${escapeHtmlClan(c.name)}${escapeHtmlClan(tagStr)}</span>
          </span>
        `;
        displayEl.style.color = '#15803d';
        if (subEl) {
            subEl.textContent = `Lv.${levelState.level} (${levelState.tier.mythicName}) • ${roleLabel} • แต้มช่วยทีม ${Number(userClanMembership.contribution_score || 0).toLocaleString()}`;
        }
        if (actionBtn) {
            actionBtn.textContent = 'จัดการแคลน';
            actionBtn.onclick = () => switchClanSectionTab('my-clan');
        }
    } else {
        displayEl.innerHTML = '🚩 ยังไม่มีสังกัดแคลน';
        displayEl.style.color = '#64748b';
        if (subEl) subEl.textContent = 'เข้าร่วมแคลนหรือสร้างแคลนของตัวเองฟรีเพื่อร่วมศึกสงคราม';
        if (actionBtn) {
            actionBtn.textContent = '+ สร้าง/หาแคลน';
            actionBtn.onclick = () => switchClanSectionTab('discover');
        }
    }
}

function escapeHtmlClan(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ============================================================================
// 3. การสลับแท็บหน้าจอตารางอันดับ / แคลนของฉัน / ค้นหาและสร้างแคลน
// ============================================================================
async function switchClanSectionTab(tabName) {
    activeClanSubTab = tabName;

    const tabs = ['leaderboard', 'my-clan', 'discover'];
    tabs.forEach(t => {
        const btn = document.getElementById(`clan-nav-${t}`);
        if (!btn) return;
        const isActive = t === tabName;
        btn.classList.toggle('cw-tab-active', isActive);
        btn.style.background = isActive ? '#168039' : '#ffffff';
        btn.style.color = isActive ? '#ffffff' : '#4b5563';
        btn.style.borderColor = isActive ? '#168039' : '#e5e7eb';
    });

    const sortBar = document.getElementById('clan-war-sort-bar');
    if (sortBar) {
        sortBar.style.display = tabName === 'leaderboard' ? 'flex' : 'none';
    }

    await initClanSystem();

    if (tabName === 'leaderboard') {
        await loadClanWarLeaderboard(activeWarSortMode);
    } else if (tabName === 'my-clan') {
        await renderMyClanSection();
    } else if (tabName === 'discover') {
        await renderDiscoverAndCreateClanSection();
    }
}

function switchLeaderboardTab(sortMode) {
    activeWarSortMode = sortMode === 'distance' ? 'distance' : 'score';
    const areaBtn = document.getElementById('lb-tab-area');
    const distBtn = document.getElementById('lb-tab-dist');

    if (areaBtn) {
        areaBtn.classList.toggle('cw-sort-active', activeWarSortMode === 'score');
        areaBtn.style.background = activeWarSortMode === 'score' ? '#dcfce7' : '#ffffff';
        areaBtn.style.color = activeWarSortMode === 'score' ? '#15803d' : '#475569';
        areaBtn.style.borderColor = activeWarSortMode === 'score' ? '#86efac' : '#e2e8f0';
    }
    if (distBtn) {
        distBtn.classList.toggle('cw-sort-active', activeWarSortMode === 'distance');
        distBtn.style.background = activeWarSortMode === 'distance' ? '#dcfce7' : '#ffffff';
        distBtn.style.color = activeWarSortMode === 'distance' ? '#15803d' : '#475569';
        distBtn.style.borderColor = activeWarSortMode === 'distance' ? '#86efac' : '#e2e8f0';
    }

    loadClanWarLeaderboard(activeWarSortMode);
}

// ============================================================================
// 4. ตารางอันดับสงครามแคลน (Clan War Leaderboard — โทนสว่างกลมกลืนกับแอป)
// ============================================================================
async function loadClanWarLeaderboard(sortMode = 'score') {
    const container = document.getElementById('leaderboard-list-container');
    if (!container || !supabaseClient) return;

    const war = getCurrentClanWarPeriod();
    const warTitleEl = document.getElementById('clan-war-period-title');
    if (warTitleEl) warTitleEl.textContent = war.warTitle;

    container.innerHTML = '<div class="cw-loading-box">⏳ กำลังโหลดตารางอันดับสงครามแคลน...</div>';

    try {
        const orderCol = sortMode === 'distance' ? 'distance_meters' : 'score';
        const { data: rows, error } = await supabaseClient
            .from('clan_war_scores')
            .select('*, clans(id, name, tag, emblem, accent_color, level, total_xp, is_active)')
            .eq('war_key', war.warKey)
            .order(orderCol, { ascending: false })
            .limit(30);

        if (error) throw error;

        const validRows = (rows || []).filter(r => r.clans && r.clans.is_active);

        if (validRows.length === 0) {
            container.innerHTML = `
        <div class="cw-light-card cw-empty-state">
          <div class="cw-empty-icon">⚔️</div>
          <div class="cw-empty-title">ยังไม่มีแคลนทำคะแนนในรอบนี้</div>
          <div class="cw-empty-sub">สร้างแคลนหรือเข้าร่วมแคลนแล้วออกไปเดิน/วิ่งเพื่อเปิดศึกแรกของสัปดาห์!</div>
          <button type="button" onclick="switchClanSectionTab('discover')" class="cw-btn-primary-sm">
            ค้นหา / สร้างแคลนเลย
          </button>
        </div>
      `;
            return;
        }

        const myClanId = userClanMembership?.clan_id || null;

        container.innerHTML = validRows.map((item, idx) => {
            const c = item.clans;
            const levelState = calculateClanLevelState(c.total_xp || 0);
            const displayLevel = c.total_xp !== undefined && c.total_xp !== null
                ? levelState.level
                : Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(c.level) || 1));
            const tierInfo = getClanTierByLevel(displayLevel);

            const isMyClan = myClanId && c.id === myClanId;
            const rankBadge = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
            const distKm = ((item.distance_meters || 0) / 1000).toFixed(2);
            const mainMetric = sortMode === 'distance'
                ? `${distKm} กม.`
                : `${Number(item.score || 0).toLocaleString()} แต้ม`;
            const subMetric = sortMode === 'distance'
                ? `${Number(item.score || 0).toLocaleString()} แต้ม • ยึด ${item.captured_count || 0} โซน`
                : `${distKm} กม. • ยึด ${item.captured_count || 0} โซน`;

            const cardStateClass = [
                'cw-light-card',
                'cw-rank-card',
                idx === 0 ? 'cw-top-1' : '',
                isMyClan ? 'cw-is-mine' : ''
            ].filter(Boolean).join(' ');

            return `
        <div class="${cardStateClass}">
          <div class="cw-row-between">
            <div class="cw-row-left">
              <span class="cw-rank-pos">${rankBadge}</span>
              ${renderClanMythicBadge(displayLevel, { size: 42, accentColor: c.accent_color || tierInfo.color })}
              <div class="cw-minw-0">
                <div class="cw-item-title">
                  <span>${escapeHtmlClan(c.name)}</span>
                  ${c.tag ? `<span class="cw-tag-muted">[${escapeHtmlClan(c.tag)}]</span>` : ''}
                  ${isMyClan ? '<span class="cw-badge-green">ทีมคุณ</span>' : ''}
                </div>
                <div class="cw-item-sub">Lv.${displayLevel} • ${escapeHtmlClan(tierInfo.mythicName)} • ${subMetric}</div>
              </div>
            </div>
            <div class="cw-metric-val">${mainMetric}</div>
          </div>
        </div>
      `;
        }).join('');
    } catch (err) {
        console.error('loadClanWarLeaderboard error:', err);
        container.innerHTML = '<div class="cw-error-box">❌ โหลดตารางอันดับไม่สำเร็จ</div>';
    }
}

// ============================================================================
// 5. ตรวจสอบคุณสมบัติการสร้างแคลนแบบฟรี (ไม่เติมเงิน)
// ============================================================================
async function checkClanCreationEligibility() {
    if (!supabaseClient || !currentUser) {
        return { eligible: false, level: 1, totalDistKm: 0, totalJourneys: 0, hasClan: false };
    }

    const userLevel = Number(currentProfile?.level || 1);
    const hasClan = Boolean(userClanMembership && userClanMembership.clan);

    let totalDistKm = 0;
    let totalJourneys = 0;

    try {
        const { data: journeys } = await supabaseClient
            .from('journeys')
            .select('distance_meters')
            .eq('user_id', currentUser.id);

        if (Array.isArray(journeys)) {
            totalJourneys = journeys.length;
            const totalMeters = journeys.reduce((sum, j) => sum + (Number(j.distance_meters) || 0), 0);
            totalDistKm = totalMeters / 1000;
        }
    } catch (err) {
        console.error('checkClanCreationEligibility error:', err);
    }

    const passLevel = userLevel >= CLAN_CREATE_RULES.minLevel;
    const passDist = totalDistKm >= CLAN_CREATE_RULES.minDistanceKm;
    const passCount = totalJourneys >= CLAN_CREATE_RULES.minJourneys;

    cachedEligibleStats = {
        eligible: !hasClan && passLevel && passDist && passCount,
        hasClan,
        level: userLevel,
        totalDistKm,
        totalJourneys,
        passLevel,
        passDist,
        passCount
    };

    return cachedEligibleStats;
}

// ============================================================================
// 6. หน้าค้นหาแคลน & สร้างแคลนใหม่
// ============================================================================
async function renderDiscoverAndCreateClanSection() {
    const container = document.getElementById('leaderboard-list-container');
    if (!container || !supabaseClient) return;

    container.innerHTML = '<div class="cw-loading-box">⏳ กำลังตรวจสอบคุณสมบัติและรายชื่อแคลน...</div>';

    const status = await checkClanCreationEligibility();
    const { data: clansList } = await supabaseClient
        .from('clans')
        .select('*, clan_members(count)')
        .eq('is_active', true)
        .order('level', { ascending: false })
        .order('total_xp', { ascending: false })
        .limit(25);

    const { data: myPendingReqs } = currentUser
        ? await supabaseClient
            .from('clan_join_requests')
            .select('clan_id')
            .eq('user_id', currentUser.id)
            .eq('status', 'pending')
        : { data: [] };

    const pendingClanIds = new Set((myPendingReqs || []).map(r => r.clan_id));

    let createBoxHtml = '';
    if (status.hasClan) {
        createBoxHtml = `
      <div class="cw-already-joined-banner">
        ✅ คุณมีสังกัดแคลน <b>${escapeHtmlClan(userClanMembership.clan.name)}</b> อยู่แล้ว (หากต้องการสร้างหรือย้ายแคลน ต้องออกจากแคลนเดิมก่อน)
      </div>
    `;
    } else {
        createBoxHtml = `
      <div class="cw-light-card cw-create-box">
        <div class="cw-row-between">
          <div class="cw-item-title" style="font-size:15px;">🏰 ก่อตั้งแคลนของคุณ (ฟรี 100%)</div>
          <span class="${status.eligible ? 'cw-badge-green' : 'cw-badge-amber'}">
            ${status.eligible ? 'ผ่านเกณฑ์ครบแล้ว' : 'ยังไม่ครบเกณฑ์'}
          </span>
        </div>

        <div class="cw-req-grid">
          <div class="cw-req-box ${status.passLevel ? 'is-pass' : ''}">
            <div class="cw-req-label">เลเวล ≥ ${CLAN_CREATE_RULES.minLevel}</div>
            <div class="cw-req-val">Lv.${status.level} ${status.passLevel ? '✓' : ''}</div>
          </div>
          <div class="cw-req-box ${status.passDist ? 'is-pass' : ''}">
            <div class="cw-req-label">ระยะ ≥ ${CLAN_CREATE_RULES.minDistanceKm} กม.</div>
            <div class="cw-req-val">${status.totalDistKm.toFixed(1)} กม. ${status.passDist ? '✓' : ''}</div>
          </div>
          <div class="cw-req-box ${status.passCount ? 'is-pass' : ''}">
            <div class="cw-req-label">กิจกรรม ≥ ${CLAN_CREATE_RULES.minJourneys} ครั้ง</div>
            <div class="cw-req-val">${status.totalJourneys} ครั้ง ${status.passCount ? '✓' : ''}</div>
          </div>
        </div>

        <button type="button" onclick="openCreateClanModal()" ${status.eligible ? '' : 'disabled'}
          class="cw-btn-create ${status.eligible ? 'is-ready' : 'is-locked'}">
          ${status.eligible ? '✨ สร้างแคลนของฉันเลย' : '🔒 วิ่งสะสมให้ครบตามเกณฑ์เพื่อปลดล็อกการสร้างแคลน'}
        </button>
      </div>
    `;
    }

    const clansHtml = (clansList || []).length === 0
        ? '<div class="cw-loading-box">ยังไม่มีแคลนเปิดรับสมัครในขณะนี้</div>'
        : (clansList || []).map(c => {
            const levelState = calculateClanLevelState(c.total_xp || 0);
            const displayLevel = c.total_xp !== undefined && c.total_xp !== null
                ? levelState.level
                : Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(c.level) || 1));
            const tierInfo = getClanTierByLevel(displayLevel);

            const memberCount = c.clan_members?.[0]?.count || 0;
            const isFull = memberCount >= (c.max_members || 25);
            const isPending = pendingClanIds.has(c.id);
            const isMine = userClanMembership?.clan_id === c.id;

            let btnHtml = '';
            if (isMine) {
                btnHtml = `<span class="cw-badge-green">แคลนของคุณ</span>`;
            } else if (status.hasClan) {
                btnHtml = `<span class="cw-muted-status">มีแคลนแล้ว</span>`;
            } else if (c.join_mode === 'closed' || isFull) {
                btnHtml = `<span class="cw-badge-red">${isFull ? 'เต็มแล้ว' : 'ปิดรับ'}</span>`;
            } else if (isPending) {
                btnHtml = `<span class="cw-badge-amber">รออนุมัติ</span>`;
            } else {
                const btnText = c.join_mode === 'open' ? 'เข้าร่วม' : 'ขอเข้าร่วม';
                btnHtml = `
            <button type="button" onclick="joinOrRequestClan('${c.id}', '${c.join_mode}')" class="cw-btn-join">
              ${btnText}
            </button>
          `;
            }

            return `
          <div class="cw-light-card">
            <div class="cw-row-between">
              <div class="cw-row-left">
                ${renderClanMythicBadge(displayLevel, { size: 42, accentColor: c.accent_color || tierInfo.color })}
                <div class="cw-minw-0">
                  <div class="cw-item-title">
                    <span>${escapeHtmlClan(c.name)}</span>
                    ${c.tag ? `<span class="cw-tag-muted">[${escapeHtmlClan(c.tag)}]</span>` : ''}
                  </div>
                  <div class="cw-item-sub">Lv.${displayLevel} • ${escapeHtmlClan(tierInfo.mythicName)} • สมาชิก ${memberCount}/${c.max_members} คน • ${c.join_mode === 'open' ? 'เปิดรับทันที' : c.join_mode === 'approval' ? 'รออนุมัติ' : 'ปิดรับ'}</div>
                  ${c.motto ? `<div class="cw-motto-quote">"${escapeHtmlClan(c.motto)}"</div>` : ''}
                </div>
              </div>
              <div class="cw-shrink-0">${btnHtml}</div>
            </div>
          </div>
        `;
        }).join('');

    container.innerHTML = `
    ${createBoxHtml}
    <div class="cw-section-heading">🔎 รายชื่อแคลนทั้งหมด</div>
    ${clansHtml}
  `;
}

function openCreateClanModal() {
    if (!cachedEligibleStats || !cachedEligibleStats.eligible) {
        showToast('⚠️ คุณสมบัติยังไม่ครบตามเกณฑ์การสร้างแคลน');
        return;
    }
    openTopLayer('create-clan-modal', 'flex');
}

function closeCreateClanModal() {
    closeTopLayer('create-clan-modal');
}

async function handleCreateClanSubmit(event) {
    event.preventDefault();
    if (!supabaseClient || !currentUser) return;

    const status = await checkClanCreationEligibility();
    if (!status.eligible) {
        showToast('⚠️ คุณไม่สามารถสร้างแคลนได้ในขณะนี้');
        return;
    }

    const name = document.getElementById('new-clan-name')?.value.trim() || '';
    const tag = document.getElementById('new-clan-tag')?.value.trim().toUpperCase() || null;
    const emblem = document.getElementById('new-clan-emblem')?.value || '🛡️';
    const accentColor = document.getElementById('new-clan-color')?.value || '#168039';
    const joinMode = document.getElementById('new-clan-join-mode')?.value || 'open';
    const motto = document.getElementById('new-clan-motto')?.value.trim() || '';

    if (name.length < 2 || name.length > 32) {
        showToast('⚠️ ชื่อแคลนต้องมีความยาว 2–32 ตัวอักษร');
        return;
    }

    try {
        const { data: createdClan, error: clanErr } = await supabaseClient
            .from('clans')
            .insert([{
                name,
                tag: tag || null,
                emblem,
                accent_color: accentColor,
                join_mode: joinMode,
                motto,
                leader_id: currentUser.id,
                level: 1,
                total_xp: 0
            }])
            .select()
            .single();

        if (clanErr) {
            if (clanErr.code === '23505') {
                showToast('❌ ชื่อแคลนนี้มีผู้ใช้งานแล้ว กรุณาใช้ชื่ออื่น');
            } else {
                showToast('❌ สร้างแคลนไม่สำเร็จ: ' + clanErr.message);
            }
            return;
        }

        const { error: memberErr } = await supabaseClient
            .from('clan_members')
            .insert([{
                clan_id: createdClan.id,
                user_id: currentUser.id,
                role: 'leader'
            }]);

        if (memberErr) {
            showToast('❌ เพิ่มหัวแคลนไม่สำเร็จ: ' + memberErr.message);
            return;
        }

        const war = getCurrentClanWarPeriod();
        await supabaseClient.from('clan_war_scores').upsert([{
            war_key: war.warKey,
            war_title: war.warTitle,
            starts_at: war.startsAt,
            ends_at: war.endsAt,
            clan_id: createdClan.id,
            score: 0,
            distance_meters: 0,
            steps: 0,
            captured_count: 0
        }], { onConflict: 'war_key,clan_id' });

        closeCreateClanModal();
        showToast(`🎉 ก่อตั้งแคลน "${createdClan.name}" สำเร็จ!`);
        await switchClanSectionTab('my-clan');
    } catch (err) {
        console.error('handleCreateClanSubmit error:', err);
        showToast('❌ เกิดข้อผิดพลาดในการสร้างแคลน');
    }
}

async function joinOrRequestClan(clanId, joinMode) {
    if (!supabaseClient || !currentUser) return;
    if (userClanMembership && userClanMembership.clan) {
        showToast('⚠️ คุณมีแคลนสังกัดอยู่แล้ว');
        return;
    }

    try {
        if (joinMode === 'open') {
            const { error } = await supabaseClient
                .from('clan_members')
                .insert([{
                    clan_id: clanId,
                    user_id: currentUser.id,
                    role: 'member'
                }]);

            if (error) {
                showToast('❌ เข้าร่วมแคลนไม่สำเร็จ: ' + error.message);
                return;
            }

            showToast('🎉 เข้าร่วมแคลนเรียบร้อยแล้ว!');
            await switchClanSectionTab('my-clan');
        } else {
            const { error } = await supabaseClient
                .from('clan_join_requests')
                .insert([{
                    clan_id: clanId,
                    user_id: currentUser.id,
                    request_type: 'join',
                    status: 'pending',
                    message: 'ขอเข้าร่วมแคลนเพื่อร่วมศึกสงคราม'
                }]);

            if (error) {
                if (error.code === '23505') {
                    showToast('⏳ คุณส่งคำขอเข้าแคลนนี้ไว้แล้ว กรุณารอหัวแคลนอนุมัติ');
                } else {
                    showToast('❌ ส่งคำขอไม่สำเร็จ: ' + error.message);
                }
                return;
            }

            showToast('📩 ส่งคำขอเข้าร่วมแคลนแล้ว รอหัวแคลนอนุมัติ');
            await renderDiscoverAndCreateClanSection();
        }
    } catch (err) {
        console.error('joinOrRequestClan error:', err);
    }
}

// ============================================================================
// 7. หน้าจัดการแคลนของฉัน (โปรไฟล์ + กรอบรายบุคคลของสมาชิก + โทนสว่าง)
// ============================================================================
async function renderMyClanSection() {
    const container = document.getElementById('leaderboard-list-container');
    if (!container || !supabaseClient) return;

    if (!userClanMembership || !userClanMembership.clan) {
        container.innerHTML = `
      <div class="cw-light-card cw-empty-state">
        <div class="cw-empty-icon">🛡️</div>
        <div class="cw-empty-title">คุณยังไม่ได้สังกัดแคลน</div>
        <div class="cw-empty-sub">เลือกเข้าร่วมแคลนที่เปิดรับ หรือสะสมระยะทางให้ครบเกณฑ์เพื่อก่อตั้งแคลนของตัวเอง</div>
        <button type="button" onclick="switchClanSectionTab('discover')" class="cw-btn-primary-sm">
          ไปหน้าค้นหา & สร้างแคลน
        </button>
      </div>
    `;
        return;
    }

    const clan = userClanMembership.clan;
    const levelState = calculateClanLevelState(clan.total_xp || 0);
    const myRole = userClanMembership.role;
    const isOfficer = myRole === 'leader' || myRole === 'co_leader';
    const isLeader = myRole === 'leader';

    container.innerHTML = '<div class="cw-loading-box">⏳ กำลังโหลดข้อมูลแคลนและสมาชิก...</div>';

    try {
        const formatMemberLabel = (p, fallback = 'นักวิ่ง KaoKhet') => {
            const name = (p?.display_name || '').trim();
            if (name) return name;
            return p?.email || fallback;
        };

        const { data: members } = await supabaseClient
            .from('clan_members')
            .select('*')
            .eq('clan_id', clan.id)
            .order('contribution_score', { ascending: false });

        const memberIds = (members || []).map(m => m.user_id);

        // ดึงข้อมูลโปรไฟล์และกรอบส่วนตัวของสมาชิกทุกคนในแคลนพร้อมกัน
        const [{ data: profilesData }, { data: ownedPersonalRows }, { data: personalFramesCatalog }] = await Promise.all([
            memberIds.length > 0
                ? supabaseClient
                    .from('profiles')
                    .select('id, email, display_name, level, avatar_type, avatar_preset, avatar_url, equipped_personal_frame_id')
                    .in('id', memberIds)
                : Promise.resolve({ data: [] }),
            memberIds.length > 0
                ? supabaseClient
                    .from('user_personal_frames')
                    .select('*')
                    .in('user_id', memberIds)
                : Promise.resolve({ data: [] }),
            supabaseClient
                .from('personal_frames')
                .select('*')
        ]);

        const profileMap = {};
        (profilesData || []).forEach(p => { profileMap[p.id] = p; });

        // จับคู่ (user_id + frame_id) -> แถวการครอบครองกรอบส่วนตัวเพื่อตรวจวันหมดอายุของแต่ละคน
        const memberOwnedFrameLookup = new Map();
        (ownedPersonalRows || []).forEach(row => {
            const fId = row.frame_id || row.item_id;
            if (row.user_id && fId) {
                memberOwnedFrameLookup.set(`${row.user_id}::${fId}`, row);
            }
        });

        let pendingSectionHtml = '';
        if (isOfficer) {
            const { data: pendingReqs } = await supabaseClient
                .from('clan_join_requests')
                .select('*')
                .eq('clan_id', clan.id)
                .eq('status', 'pending')
                .order('created_at', { ascending: true });

            const reqIds = (pendingReqs || []).map(r => r.user_id);
            const { data: reqProfiles } = reqIds.length > 0
                ? await supabaseClient.from('profiles').select('id, email, display_name, level').in('id', reqIds)
                : { data: [] };
            const reqProfileMap = {};
            (reqProfiles || []).forEach(p => { reqProfileMap[p.id] = p; });

            if (pendingReqs && pendingReqs.length > 0) {
                pendingSectionHtml = `
          <div class="cw-pending-card">
            <div class="cw-pending-title">📩 คำขอเข้าร่วมแคลน (${pendingReqs.length})</div>
            ${pendingReqs.map(req => {
                    const p = reqProfileMap[req.user_id] || {};
                    return `
                <div class="cw-pending-row">
                  <div class="cw-minw-0">
                    <div class="cw-pending-name">${escapeHtmlClan(formatMemberLabel(p, req.user_id))}</div>
                    <div class="cw-item-sub">Lv.${p.level || 1}</div>
                  </div>
                  <div class="cw-action-mini-row">
                    <button type="button" onclick="reviewClanJoinRequest('${req.id}', '${req.user_id}', 'approved')" class="cw-btn-approve">รับเข้าทีม</button>
                    <button type="button" onclick="reviewClanJoinRequest('${req.id}', '${req.user_id}', 'rejected')" class="cw-btn-reject">ปฏิเสธ</button>
                  </div>
                </div>
              `;
                }).join('')}
          </div>
        `;
            }
        }

        const clanFrames = getUnlockedClanFramesForLevel(levelState.level);
        const currentEquippedTier = Number(userClanMembership?.equipped_clan_frame_tier) || null;
        const previewAvatar =
            profileMap[currentUser?.id]?.avatar_url ||
            currentProfile?.avatar_url ||
            'assets/default-avatar.png';

        const clanFrameVaultHtml = `
      <div class="cw-light-card cw-vault-card">
        <div class="cw-row-between" style="margin-bottom:10px;">
          <div class="cw-item-title">🖼️ คลังกรอบประจำแคลน</div>
          <button type="button" onclick="equipClanFrameTier(null).then(() => renderMyClanSection())" class="cw-btn-unequip">
            ถอดกรอบแคลน
          </button>
        </div>

        <div class="cw-vault-grid">
          ${clanFrames.map(f => {
            const isEquipped = currentEquippedTier === f.tier;
            return `
                <div class="cw-vault-item ${isEquipped ? 'is-equipped' : ''} ${f.unlocked ? '' : 'is-locked'}">
                  ${renderAvatarWithClanFrame({
                avatarUrl: previewAvatar,
                frameTier: f.tier,
                size: 64,
                alt: f.mythicName
            })}
                  <div class="cw-vault-name">ขั้น ${f.tier}: ${escapeHtmlClan(f.mythicName)}</div>
                  <div class="cw-vault-lv">แคลน Lv.${f.minLevel}+</div>
                  <button type="button" ${f.unlocked ? '' : 'disabled'}
                    onclick="equipClanFrameTier(${f.tier}).then(() => renderMyClanSection())"
                    class="cw-vault-btn ${isEquipped ? 'is-equipped' : f.unlocked ? 'is-ready' : 'is-disabled'}">
                    ${isEquipped ? '✓ กำลังใส่อยู่' : f.unlocked ? 'สวมใส่' : 'ยังไม่ปลดล็อก'}
                  </button>
                </div>
              `;
        }).join('')}
        </div>
      </div>
    `;

        const xpLabelRight = levelState.isMaxLevel
            ? `Lv.${CLAN_MAX_LEVEL} (สูงสุด) • ${levelState.totalXp.toLocaleString()} XP`
            : `${levelState.currentLevelXp.toLocaleString()} / ${levelState.nextLevelXp.toLocaleString()} XP (รวม ${levelState.totalXp.toLocaleString()})`;

        const membersHtml = (members || []).map((m, idx) => {
            const p = profileMap[m.user_id] || {};
            const isMe = m.user_id === currentUser.id;
            const roleBadge = m.role === 'leader'
                ? '<span class="cw-badge-amber">👑 หัวแคลน</span>'
                : m.role === 'co_leader'
                    ? '<span class="cw-badge-green">⭐ รองหัวแคลน</span>'
                    : '<span class="cw-badge-neutral">สมาชิก</span>';

            const ownedPersonalRow = p.equipped_personal_frame_id
                ? memberOwnedFrameLookup.get(`${m.user_id}::${p.equipped_personal_frame_id}`) || null
                : null;

            const avatarHtml = typeof renderMemberAvatarWithFrameHtml === 'function'
                ? renderMemberAvatarWithFrameHtml({
                    profile: p,
                    memberRow: m,
                    ownedPersonalFrameRow: ownedPersonalRow,
                    clanLevel: levelState.level,
                    catalog: personalFramesCatalog,
                    size: 42,
                    escapeHtml: escapeHtmlClan
                })
                : `<span class="cw-avatar-fallback">🏃</span>`;

            let manageBtns = '';
            if (!isMe && m.role !== 'leader') {
                if (isLeader) {
                    const nextRole = m.role === 'co_leader' ? 'member' : 'co_leader';
                    const roleBtnLabel = m.role === 'co_leader' ? 'ลดขั้น' : 'ตั้งรองฯ';
                    manageBtns += `
            <button type="button" onclick="changeClanMemberRole('${m.id}', '${nextRole}')" class="cw-btn-role">
              ${roleBtnLabel}
            </button>
          `;
                }
                if (isOfficer) {
                    manageBtns += `
            <button type="button" onclick="kickClanMember('${m.id}')" class="cw-btn-kick">
              เตะ
            </button>
          `;
                }
            }

            return `
        <div class="cw-member-card">
          <div class="cw-row-left">
            ${avatarHtml}
            <div class="cw-minw-0">
              <div class="cw-item-title">
                <span>#${idx + 1} ${escapeHtmlClan(formatMemberLabel(p, 'นักวิ่ง KaoKhet'))}</span>
                ${roleBadge}
              </div>
              <div class="cw-item-sub">
                ช่วยทีม ${Number(m.contribution_score || 0).toLocaleString()} แต้ม • ${((m.contribution_meters || 0) / 1000).toFixed(2)} กม. • ยึด ${m.contribution_captures || 0} โซน
              </div>
            </div>
          </div>
          <div class="cw-action-mini-row">${manageBtns}</div>
        </div>
      `;
        }).join('');

        container.innerHTML = `
      <div class="cw-clan-hero" style="background:linear-gradient(135deg, ${clan.accent_color || '#14532d'} 0%, #166534 58%, #0f172a 100%);">
        <div class="cw-row-between" style="align-items:flex-start;">
          <div class="cw-row-left">
            ${renderClanMythicBadge(levelState.level, { size: 48, accentColor: clan.accent_color || levelState.tier.color })}
            <div>
              <div class="cw-clan-hero-title">${escapeHtmlClan(clan.name)} ${clan.tag ? `[${escapeHtmlClan(clan.tag)}]` : ''}</div>
              <div class="cw-clan-hero-sub">Lv.${levelState.level}/${CLAN_MAX_LEVEL} • ขั้น ${levelState.tier.tier}: ${escapeHtmlClan(levelState.tier.name)} (${escapeHtmlClan(levelState.tier.mythicName)})</div>
              <div class="cw-clan-hero-meta">สมาชิก ${(members || []).length}/${clan.max_members} คน • โหมด: ${clan.join_mode === 'open' ? 'เปิดรับทุกคน' : clan.join_mode === 'approval' ? 'รออนุมัติ' : 'ปิดรับ'}</div>
            </div>
          </div>
          <button type="button" onclick="leaveOrDisbandClan()" class="cw-btn-disband">
            ${isLeader ? 'สลายแคลน' : 'ออกจากแคลน'}
          </button>
        </div>
        ${clan.motto ? `<div class="cw-clan-motto">"${escapeHtmlClan(clan.motto)}"</div>` : ''}
        <div class="cw-xp-wrap">
          <div class="cw-xp-label-row">
            <span>ค่าประสบการณ์แคลน (Clan XP)</span>
            <span>${xpLabelRight}</span>
          </div>
          <div class="cw-xp-track">
            <div class="cw-xp-fill" style="width:${levelState.progressPct}%; background:${levelState.tier.color};"></div>
          </div>
        </div>
      </div>

      ${pendingSectionHtml}
      ${clanFrameVaultHtml}

      <div class="cw-section-heading">
        <span>👥 สมาชิกและผลงานสมทบในแคลน</span>
        <span class="cw-section-hint">กรอบ: ส่วนตัว → แคลน</span>
      </div>
      ${membersHtml}
    `;
    } catch (err) {
        console.error('renderMyClanSection error:', err);
        container.innerHTML = '<div class="cw-error-box">❌ โหลดข้อมูลแคลนไม่สำเร็จ</div>';
    }
}

async function reviewClanJoinRequest(requestId, applicantUserId, decision) {
    if (!supabaseClient || !currentUser || !userClanMembership) return;

    try {
        const clan = userClanMembership.clan;

        if (decision === 'approved') {
            const { count } = await supabaseClient
                .from('clan_members')
                .select('id', { count: 'exact', head: true })
                .eq('clan_id', clan.id);

            if ((count || 0) >= (clan.max_members || 25)) {
                showToast('⚠️ จำนวนสมาชิกแคลนเต็มโควตาแล้ว');
                return;
            }

            const { error: insertErr } = await supabaseClient
                .from('clan_members')
                .insert([{
                    clan_id: clan.id,
                    user_id: applicantUserId,
                    role: 'member'
                }]);

            if (insertErr) {
                showToast('❌ ไม่สามารถรับสมาชิกได้ (ผู้ใช้อาจเข้าแคลนอื่นแล้ว)');
                return;
            }
        }

        await supabaseClient
            .from('clan_join_requests')
            .update({
                status: decision,
                reviewed_by: currentUser.id,
                reviewed_at: new Date().toISOString()
            })
            .eq('id', requestId);

        showToast(decision === 'approved' ? '✅ รับสมาชิกเข้าแคลนเรียบร้อย' : 'ปฏิเสธคำขอแล้ว');
        await renderMyClanSection();
    } catch (err) {
        console.error('reviewClanJoinRequest error:', err);
    }
}

async function changeClanMemberRole(memberRowId, newRole) {
    if (!supabaseClient) return;
    const { error } = await supabaseClient
        .from('clan_members')
        .update({ role: newRole })
        .eq('id', memberRowId);

    if (error) {
        showToast('❌ เปลี่ยนตำแหน่งไม่สำเร็จ: ' + error.message);
        return;
    }
    showToast(newRole === 'co_leader' ? '⭐ แต่งตั้งเป็นรองหัวแคลนแล้ว' : 'ปรับตำแหน่งเป็นสมาชิกแล้ว');
    await renderMyClanSection();
}

async function kickClanMember(memberRowId) {
    if (!supabaseClient) return;
    const { error } = await supabaseClient
        .from('clan_members')
        .delete()
        .eq('id', memberRowId);

    if (error) {
        showToast('❌ ลบสมาชิกไม่สำเร็จ: ' + error.message);
        return;
    }
    showToast('นำสมาชิกออกจากแคลนเรียบร้อย');
    await renderMyClanSection();
}

async function leaveOrDisbandClan() {
    if (!supabaseClient || !currentUser || !userClanMembership) return;
    const clan = userClanMembership.clan;
    const isLeader = userClanMembership.role === 'leader';

    if (isLeader) {
        const { error } = await supabaseClient
            .from('clans')
            .delete()
            .eq('id', clan.id)
            .eq('leader_id', currentUser.id);

        if (error) {
            showToast('❌ สลายแคลนไม่สำเร็จ: ' + error.message);
            return;
        }
        showToast('สลายแคลนเรียบร้อยแล้ว');
    } else {
        const { error } = await supabaseClient
            .from('clan_members')
            .delete()
            .eq('id', userClanMembership.id)
            .eq('user_id', currentUser.id);

        if (error) {
            showToast('❌ ออกจากแคลนไม่สำเร็จ: ' + error.message);
            return;
        }
        showToast('ออกจากแคลนเรียบร้อยแล้ว');
    }

    userClanMembership = null;
    await switchClanSectionTab('leaderboard');
}

// ============================================================================
// 8. บันทึกแต้มสงครามแคลนอัตโนมัติหลังวิ่งเสร็จ (เรียกจาก executeDatabaseInsert)
// ============================================================================
function calculateClanWarPoints({ distanceMeters = 0, steps = 0, isCaptured = false, isFairPlay = true }) {
    if (!isFairPlay) return 0;
    const distPoints = Math.floor((Number(distanceMeters) || 0) / 10);
    const stepPoints = Math.floor((Number(steps) || 0) / 100);
    const captureBonus = isCaptured ? 250 : 0;
    return Math.max(0, distPoints + stepPoints + captureBonus);
}

async function recordClanWarContribution({ distanceMeters = 0, steps = 0, isCaptured = false }) {
    if (!supabaseClient || !currentUser) return;

    if (!userClanMembership) {
        await initClanSystem();
    }
    if (!userClanMembership || !userClanMembership.clan) return;

    const earnedPoints = calculateClanWarPoints({ distanceMeters, steps, isCaptured });
    if (earnedPoints <= 0 && distanceMeters <= 0 && steps <= 0) return;

    const clan = userClanMembership.clan;
    const war = getCurrentClanWarPeriod();

    try {
        const nextMemberScore = (Number(userClanMembership.contribution_score) || 0) + earnedPoints;
        const nextMemberMeters = (Number(userClanMembership.contribution_meters) || 0) + Math.round(distanceMeters);
        const nextMemberSteps = (Number(userClanMembership.contribution_steps) || 0) + Math.round(steps);
        const nextMemberCaptures = (Number(userClanMembership.contribution_captures) || 0) + (isCaptured ? 1 : 0);

        await supabaseClient
            .from('clan_members')
            .update({
                contribution_score: nextMemberScore,
                contribution_meters: nextMemberMeters,
                contribution_steps: nextMemberSteps,
                contribution_captures: nextMemberCaptures
            })
            .eq('id', userClanMembership.id);

        const nextClanXp = (Number(clan.total_xp) || 0) + earnedPoints;
        const nextLevelState = calculateClanLevelState(nextClanXp);
        await supabaseClient
            .from('clans')
            .update({
                total_xp: nextClanXp,
                level: nextLevelState.level
            })
            .eq('id', clan.id);

        const { data: existingWarRow } = await supabaseClient
            .from('clan_war_scores')
            .select('*')
            .eq('war_key', war.warKey)
            .eq('clan_id', clan.id)
            .maybeSingle();

        if (existingWarRow) {
            await supabaseClient
                .from('clan_war_scores')
                .update({
                    score: (Number(existingWarRow.score) || 0) + earnedPoints,
                    distance_meters: (Number(existingWarRow.distance_meters) || 0) + Math.round(distanceMeters),
                    steps: (Number(existingWarRow.steps) || 0) + Math.round(steps),
                    captured_count: (Number(existingWarRow.captured_count) || 0) + (isCaptured ? 1 : 0)
                })
                .eq('id', existingWarRow.id);
        } else {
            await supabaseClient
                .from('clan_war_scores')
                .insert([{
                    war_key: war.warKey,
                    war_title: war.warTitle,
                    starts_at: war.startsAt,
                    ends_at: war.endsAt,
                    clan_id: clan.id,
                    score: earnedPoints,
                    distance_meters: Math.round(distanceMeters),
                    steps: Math.round(steps),
                    captured_count: isCaptured ? 1 : 0
                }]);
        }

        await initClanSystem();
        if (earnedPoints > 0) {
            showToast(`⚔️ สมทบแต้มให้แคลน ${clan.name} +${earnedPoints.toLocaleString()} แต้ม!`);
        }
    } catch (err) {
        console.error('recordClanWarContribution error:', err);
    }
}

const CLAN_FRAME_ASSETS = {
    1: 'assets-frames-clan/clan-1.png',
    2: 'assets-frames-clan/clan-2.png',
    3: 'assets-frames-clan/clan-3.png',
    4: 'assets-frames-clan/clan-4.png'
};

function getClanFramePathByTier(tier) {
    const t = Number(tier);
    const matchedTier = CLAN_RANK_TIERS.find(item => item.tier === t);
    return matchedTier?.frameImage || CLAN_FRAME_ASSETS[t] || null;
}

function getUnlockedClanFramesForLevel(clanLevel) {
    const lv = Math.max(1, Math.min(CLAN_MAX_LEVEL, Number(clanLevel) || 1));
    return CLAN_RANK_TIERS.map(tierInfo => ({
        tier: tierInfo.tier,
        name: tierInfo.name,
        mythicName: tierInfo.mythicName,
        beast: tierInfo.beast,
        minLevel: tierInfo.minLevel,
        maxLevel: tierInfo.maxLevel,
        color: tierInfo.color,
        frameImage: getClanFramePathByTier(tierInfo.tier),
        unlocked: lv >= tierInfo.minLevel
    }));
}

async function equipClanFrameTier(targetTier) {
    if (!supabaseClient || !currentUser || !userClanMembership) {
        showToast('⚠️ ต้องสังกัดแคลนก่อนจึงจะใช้กรอบแคลนได้');
        return false;
    }

    const clanLevel = calculateClanLevelState(userClanMembership.clan?.total_xp || 0).level;
    const normalizedTier = targetTier === null || targetTier === undefined || targetTier === ''
        ? null
        : Number(targetTier);

    if (normalizedTier !== null) {
        const frameInfo = getUnlockedClanFramesForLevel(clanLevel).find(f => f.tier === normalizedTier);
        if (!frameInfo || !frameInfo.unlocked) {
            showToast('🔒 แคลนยังไม่ถึงเลเวลที่ปลดล็อกกรอบขั้นนี้');
            return false;
        }
    }

    try {
        const { error } = await supabaseClient
            .from('clan_members')
            .update({ equipped_clan_frame_tier: normalizedTier })
            .eq('id', userClanMembership.id)
            .eq('user_id', currentUser.id);

        if (error) {
            showToast('❌ เปลี่ยนกรอบแคลนไม่สำเร็จ: ' + error.message);
            return false;
        }

        userClanMembership.equipped_clan_frame_tier = normalizedTier;
        syncUserClanSummaryBanner();
        showToast(normalizedTier ? `✨ สวมใส่กรอบแคลนขั้นที่ ${normalizedTier} แล้ว` : 'ถอดกรอบแคลนออกแล้ว');
        return true;
    } catch (err) {
        console.error('equipClanFrameTier error:', err);
        showToast('❌ เกิดข้อผิดพลาดในการเปลี่ยนกรอบแคลน');
        return false;
    }
}

function renderAvatarWithClanFrame({ avatarUrl, frameTier = null, size = 56, alt = 'Profile' }) {
    const safeAvatar = escapeHtmlClan(avatarUrl || 'assets/default-avatar.png');
    const safeAlt = escapeHtmlClan(alt);
    const frameSrc = frameTier ? getClanFramePathByTier(frameTier) : null;
    const avatarSize = Math.round(size * 0.72);
    const frameSize = size;

    const frameHtml = frameSrc
        ? `<img src="${escapeHtmlClan(frameSrc)}" alt="กรอบแคลนขั้น ${Number(frameTier)}"
            style="position:absolute; inset:0; width:${frameSize}px; height:${frameSize}px; object-fit:contain; pointer-events:none; z-index:2;" />`
        : '';

    return `
      <div class="clan-avatar-frame-wrap"
        style="position:relative; width:${frameSize}px; height:${frameSize}px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;">
        <img src="${safeAvatar}" alt="${safeAlt}"
          style="width:${avatarSize}px; height:${avatarSize}px; border-radius:50%; object-fit:cover; display:block; z-index:1;" />
        ${frameHtml}
      </div>
    `;
}