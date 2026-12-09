// ==========================================
// 🖼️ userFrameModule.js — ระบบกรอบโปรไฟล์ส่วนตัว (6 ขั้น / .webm & รูปนิ่ง) กระเป๋า 30 วัน ต่ออายุ 2 เรต และลำดับการแสดงผล
// ==========================================

const USER_FRAME_OVERLAY_CONFIG = {
    scalePct: 132,
    offsetYpx: -2
};

const USER_FRAME_DURATION_DAYS = 30;
const USER_FRAME_EXPIRED_SURCHARGE = 0.30; // +30% เมื่อต่ออายุหลังหมดอายุ

let userFramesCatalogCache = [];
let userPersonalFramesMap = new Map();
let equippedPersonalFrameId = null;
let isUserFrameBusy = false;

function getFrameClient() {
    if (typeof supabaseClient !== 'undefined' && supabaseClient) return supabaseClient;
    if (typeof window !== 'undefined' && window.supabaseClient) return window.supabaseClient;
    return null;
}

async function resolveFrameUser() {
    if (typeof resolveProfileUser === 'function') {
        return resolveProfileUser();
    }
    if (typeof currentUser !== 'undefined' && currentUser?.id) return currentUser;
    if (typeof window !== 'undefined' && window.currentUser?.id) return window.currentUser;

    const client = getFrameClient();
    if (!client?.auth?.getSession) return null;
    try {
        const { data } = await client.auth.getSession();
        return data?.session?.user || null;
    } catch (_) {
        return null;
    }
}

function escapeFrameHtml(str) {
    if (typeof escapeProfileHtml === 'function') return escapeProfileHtml(str);
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function notifyFrame(msg) {
    if (typeof notifyProfile === 'function') {
        notifyProfile(msg);
    } else if (typeof showToast === 'function') {
        showToast(msg);
    } else if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast(msg);
    } else {
        alert(msg);
    }
}

function isWebmFrameAsset(src) {
    return /\.webm(\?.*)?$/i.test(String(src || '').trim());
}

function getFrameAssetUrl(frameOrRow) {
    if (!frameOrRow) return '';
    if (typeof frameOrRow === 'string') return String(frameOrRow).trim();
    return String(
        frameOrRow.asset_path ||
        frameOrRow.webm_path ||
        frameOrRow.image_path ||
        frameOrRow.frame_image_path ||
        frameOrRow.frame_url ||
        ''
    ).trim();
}

function buildFrameMediaHtml(src, { alt = 'กรอบโปรไฟล์', className = '', styleExtra = '' } = {}) {
    const cleanSrc = String(src || '').trim();
    if (!cleanSrc) return '';

    const safeSrc = escapeFrameHtml(cleanSrc);
    const safeAlt = escapeFrameHtml(alt);
    const baseStyle = `position:absolute; left:50%; top:50%; width:${USER_FRAME_OVERLAY_CONFIG.scalePct}%; height:${USER_FRAME_OVERLAY_CONFIG.scalePct}%; transform:translate(-50%, calc(-50% + ${USER_FRAME_OVERLAY_CONFIG.offsetYpx}px)); object-fit:contain; pointer-events:none; z-index:2; ${styleExtra}`;

    if (isWebmFrameAsset(cleanSrc)) {
        return `
          <video
            ${className ? `class="${escapeFrameHtml(className)}"` : ''}
            src="${safeSrc}"
            aria-label="${safeAlt}"
            autoplay
            loop
            muted
            playsinline
            style="${baseStyle}"
            onerror="this.style.display='none';"
          ></video>
        `;
    }

    return `
      <img
        ${className ? `class="${escapeFrameHtml(className)}"` : ''}
        src="${safeSrc}"
        alt="${safeAlt}"
        style="${baseStyle}"
        onerror="this.style.display='none';"
      />
    `;
}

function applyFrameMediaToOverlayElement(containerHost, frameSrc, altText = 'กรอบโปรไฟล์') {
    const imgEl = document.getElementById('profile-avatar-img');
    const host =
        containerHost ||
        imgEl?.closest('[data-avatar-frame-host]') ||
        imgEl?.parentElement?.parentElement ||
        imgEl?.parentElement;
    if (!host) return;

    const existing = document.getElementById('profile-clan-frame-overlay');
    const cleanSrc = String(frameSrc || '').trim();

    if (!cleanSrc) {
        if (existing) {
            if (existing.tagName === 'VIDEO') {
                try { existing.pause(); } catch (_) { }
            }
            existing.removeAttribute('src');
            existing.style.display = 'none';
        }
        return;
    }

    const wantVideo = isWebmFrameAsset(cleanSrc);
    let el = existing;

    if (!el || (wantVideo && el.tagName !== 'VIDEO') || (!wantVideo && el.tagName !== 'IMG')) {
        if (existing) existing.remove();
        el = document.createElement(wantVideo ? 'video' : 'img');
        el.id = 'profile-clan-frame-overlay';
        if (wantVideo) {
            el.autoplay = true;
            el.loop = true;
            el.muted = true;
            el.playsInline = true;
            el.setAttribute('playsinline', '');
            el.setAttribute('muted', '');
        }
        host.appendChild(el);
    }

    const extraScale = wantVideo ? 1.15 : 1;
    el.setAttribute('aria-label', altText);
    el.alt = altText;
    el.style.cssText = [
        'position:absolute',
        'left:50%',
        'top:50%',
        `width:${USER_FRAME_OVERLAY_CONFIG.scalePct}%`,
        `height:${USER_FRAME_OVERLAY_CONFIG.scalePct}%`,
        `transform:translate(-50%, calc(-50% + ${USER_FRAME_OVERLAY_CONFIG.offsetYpx}px)) scale(${extraScale})`,
        'transform-origin:center center',
        'object-fit:contain',
        'pointer-events:none',
        'z-index:2',
        'display:block'
    ].join(';');

    if (el.getAttribute('src') !== cleanSrc) {
        el.src = cleanSrc;
    }
    if (wantVideo && typeof el.play === 'function') {
        el.play().catch(() => { });
    }
}

function resolveActiveClanFrameAsset() {
    if (typeof getActiveEquippedClanFrameTier === 'function') {
        const tier = getActiveEquippedClanFrameTier();
        if (tier && typeof getClanFramePathByTier === 'function') {
            return getClanFramePathByTier(tier);
        }
    }

    const mem = (typeof userClanMembership !== 'undefined' && userClanMembership)
        ? userClanMembership
        : (typeof window !== 'undefined' ? window.userClanMembership : null);

    // รองรับการถอด/ปิดกรอบแคลนหากมี flag ชัดเจน
    if (mem?.clan_frame_enabled === false || mem?.is_clan_frame_equipped === false) {
        return '';
    }

    const tier = Number(mem?.equipped_clan_frame_tier) || 0;
    if (!mem?.clan || tier < 1 || tier > 4) return '';

    if (typeof calculateClanLevelState === 'function' && typeof CLAN_RANK_TIERS !== 'undefined') {
        const lv = calculateClanLevelState(mem.clan.total_xp || 0).level;
        const matched = CLAN_RANK_TIERS.find((t) => t.tier === tier);
        if (!matched || lv < matched.minLevel) return '';
    }

    return `assets-frames-clan/clan-${tier}.png`;
}

function getFrameExpiryState(ownedRow) {
    if (!ownedRow) {
        return { owned: false, isExpired: false, expiresAt: null, remainingDays: 0, label: 'ยังไม่มีในกระเป๋า' };
    }

    const rawExpiry = ownedRow.expires_at || ownedRow.expire_at || null;
    if (!rawExpiry) {
        return { owned: true, isExpired: false, expiresAt: null, remainingDays: null, label: 'ใช้งานได้' };
    }

    const expTime = new Date(rawExpiry).getTime();
    if (Number.isNaN(expTime)) {
        return { owned: true, isExpired: false, expiresAt: null, remainingDays: null, label: 'ใช้งานได้' };
    }

    const diffMs = expTime - Date.now();
    if (diffMs <= 0) {
        return { owned: true, isExpired: true, expiresAt: rawExpiry, remainingDays: 0, label: 'หมดอายุแล้ว' };
    }

    const remainingDays = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    return {
        owned: true,
        isExpired: false,
        expiresAt: rawExpiry,
        remainingDays,
        label: `เหลือ ${remainingDays} วัน`
    };
}

function getFrameRenewalPointsCost(frame, isExpired) {
    const baseCost = Math.max(0, Number(frame?.renewal_point_cost ?? frame?.point_cost ?? 0) || 0);
    if (baseCost <= 0) return 0;
    return isExpired ? Math.ceil(baseCost * (1 + USER_FRAME_EXPIRED_SURCHARGE)) : baseCost;
}

function resolveActivePersonalFrameAsset() {
    if (!equippedPersonalFrameId) return '';
    const frame = userFramesCatalogCache.find((f) => String(f.id) === String(equippedPersonalFrameId));
    if (!frame || frame.is_active === false) return '';

    const ownedRow = userPersonalFramesMap.get(String(frame.id));
    const expiry = getFrameExpiryState(ownedRow);
    if (!expiry.owned || expiry.isExpired) return '';

    return getFrameAssetUrl(frame);
}

// ลำดับความสำคัญที่ตกลงกันไว้:
// 1. กรอบส่วนตัวที่สวมใส่อยู่ (และยังไม่หมดอายุ)
// 2. กรอบประจำแคลนที่ใช้งานอยู่
// 3. ไม่มีกรอบ (โปรไฟล์ปกติ)
function resolveActiveProfileFrameAsset() {
    const personalFrame = resolveActivePersonalFrameAsset();
    if (personalFrame) {
        return { src: personalFrame, source: 'personal', frameId: equippedPersonalFrameId };
    }

    const clanFrame = resolveActiveClanFrameAsset();
    if (clanFrame) {
        return { src: clanFrame, source: 'clan', frameId: null };
    }

    return { src: '', source: 'none', frameId: null };
}

function renderUserProfileFrameOverlay() {
    const active = resolveActiveProfileFrameAsset();
    const label = active.source === 'personal' ? 'กรอบโปรไฟล์ส่วนตัว' : 'กรอบประจำแคลน';
    applyFrameMediaToOverlayElement(null, active.src || '', label);
}

function userFrameRenderAvatarDisplayHtml({
    avatarType = 'preset',
    avatarPreset = '🏃',
    avatarUrl = '',
    size = 40,
    clanFrameSrc = undefined,
    escapeHtml = escapeFrameHtml
} = {}) {
    const px = Math.max(24, Number(size) || 40);
    const fontSize = Math.round(px * 0.52);
    const type = avatarType === 'upload' && avatarUrl ? 'upload' : 'preset';
    const safePreset = String(avatarPreset || '🏃').trim() || '🏃';
    const safeUrl = String(avatarUrl || '').trim();

    let resolvedFrame = '';
    if (clanFrameSrc === undefined) {
        resolvedFrame = resolveActiveProfileFrameAsset().src;
    } else if (clanFrameSrc) {
        resolvedFrame = String(clanFrameSrc).trim();
    }

    const innerAvatarHtml = type === 'upload' && safeUrl
        ? `
      <span style="width:${px}px; height:${px}px; border-radius:50%; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; background:#f1f5f9; border:1.5px solid #e2e8f0; flex-shrink:0;">
        <img src="${escapeHtml(safeUrl)}" alt="อวาตาร์"
          style="width:100%; height:100%; object-fit:cover; display:block;"
          onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';" />
        <span style="display:none; font-size:${fontSize}px; line-height:1;">${escapeHtml(safePreset)}</span>
      </span>
    `
        : `
      <span style="width:${px}px; height:${px}px; border-radius:50%; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; background:#dcfce7; color:#15803d; border:1.5px solid #bbf7d0; font-size:${fontSize}px; line-height:1; flex-shrink:0;">
        ${escapeHtml(safePreset)}
      </span>
    `;

    if (!resolvedFrame) return innerAvatarHtml;

    const outerSize = Math.round(px * 1.32);
    const frameHtml = buildFrameMediaHtml(resolvedFrame, {
        alt: 'กรอบโปรไฟล์',
        styleExtra: 'width:115%; height:115%;'
    });

    return `
    <span style="position:relative; width:${outerSize}px; height:${outerSize}px; display:inline-flex; align-items:center; justify-content:center; vertical-align:middle; flex-shrink:0;">
      ${innerAvatarHtml}
      ${frameHtml}
    </span>
  `;
}

async function syncUserFrameModuleState() {
    const user = await resolveFrameUser();
    const client = getFrameClient();

    userFramesCatalogCache = [];
    userPersonalFramesMap = new Map();
    equippedPersonalFrameId = null;

    if (!client) {
        renderUserProfileFrameOverlay();
        return { catalog: [], framesMap: userPersonalFramesMap, equippedFrameId: null };
    }

    try {
        const { data: frameRows, error: catErr } = await client
            .from('personal_frames')
            .select('*')
            .order('tier_level', { ascending: true });

        if (!catErr && Array.isArray(frameRows)) {
            userFramesCatalogCache = frameRows.filter((r) => r.is_active !== false);
        }
    } catch (err) {
        console.warn('โหลดรายการ personal_frames ไม่สำเร็จ:', err);
    }

    if (!user?.id) {
        renderUserProfileFrameOverlay();
        return { catalog: userFramesCatalogCache, framesMap: userPersonalFramesMap, equippedFrameId: null };
    }

    try {
        const [{ data: ownedRows, error: ownErr }, { data: profRow, error: profErr }] = await Promise.all([
            client
                .from('user_personal_frames')
                .select('*')
                .eq('user_id', user.id),
            client
                .from('profiles')
                .select('equipped_personal_frame_id, points')
                .eq('id', user.id)
                .maybeSingle()
        ]);

        if (!ownErr && Array.isArray(ownedRows)) {
            for (const row of ownedRows) {
                const fId = row.frame_id || row.item_id;
                if (fId) {
                    userPersonalFramesMap.set(String(fId), row);
                }
            }
        }

        if (!profErr && profRow) {
            equippedPersonalFrameId = profRow.equipped_personal_frame_id || null;
            if (typeof profRow.points === 'number' && typeof profileCurrentPoints !== 'undefined') {
                profileCurrentPoints = Math.max(0, Math.floor(profRow.points));
                const ptsEl = document.getElementById('user-points-val');
                if (ptsEl) ptsEl.textContent = `${profileCurrentPoints.toLocaleString()} Points`;
            }
        }

        // หากกรอบที่ใส่อยู่หมดอายุ ให้ถอดออกอัตโนมัติในฝั่ง UI
        if (equippedPersonalFrameId) {
            const curRow = userPersonalFramesMap.get(String(equippedPersonalFrameId));
            const st = getFrameExpiryState(curRow);
            if (!st.owned || st.isExpired) {
                equippedPersonalFrameId = null;
            }
        }
    } catch (err) {
        console.warn('โหลดกระเป๋ากรอบส่วนตัวไม่สำเร็จ:', err);
    }

    if (typeof syncGlobalProfileCache === 'function') {
        syncGlobalProfileCache({ equipped_personal_frame_id: equippedPersonalFrameId });
    }

    renderUserProfileFrameOverlay();
    return {
        catalog: userFramesCatalogCache,
        framesMap: userPersonalFramesMap,
        equippedFrameId: equippedPersonalFrameId
    };
}

async function equipUserPersonalFrame(frameIdOrNull) {
    if (isUserFrameBusy) return;
    const user = await resolveFrameUser();
    const client = getFrameClient();

    if (!user?.id || !client) {
        notifyFrame('⚠️ กรุณาล็อกอินก่อนจัดการกรอบโปรไฟล์ครับ');
        return;
    }

    if (frameIdOrNull) {
        const ownedRow = userPersonalFramesMap.get(String(frameIdOrNull));
        const st = getFrameExpiryState(ownedRow);
        if (!st.owned) {
            notifyFrame('⚠️ คุณยังไม่มีกรอบชิ้นนี้ในกระเป๋าส่วนตัวครับ');
            return;
        }
        if (st.isExpired) {
            notifyFrame('⏳ กรอบชิ้นนี้หมดอายุแล้ว กรุณากดต่ออายุก่อนสวมใส่ครับ');
            return;
        }
    }

    isUserFrameBusy = true;
    try {
        const { data, error } = await client.rpc('equip_personal_frame_v2', {
            p_frame_id: frameIdOrNull || null
        });

        if (error) throw error;
        if (data && data.ok === false) {
            throw new Error(data.error || 'ไม่สามารถอัปเดตการสวมใส่กรอบได้');
        }

        equippedPersonalFrameId = frameIdOrNull || null;
        if (typeof syncGlobalProfileCache === 'function') {
            syncGlobalProfileCache({ equipped_personal_frame_id: equippedPersonalFrameId });
        }

        renderUserProfileFrameOverlay();
        if (typeof refreshSocialAvatarsOnMap === 'function') {
            refreshSocialAvatarsOnMap();
        }

        notifyFrame(
            equippedPersonalFrameId
                ? '✅ สวมใส่กรอบโปรไฟล์ส่วนตัวเรียบร้อยแล้ว'
                : '✅ ถอดกรอบโปรไฟล์ส่วนตัวแล้ว'
        );

        await openUserFrameInventoryModal();
    } catch (err) {
        console.error('equipUserPersonalFrame error:', err);
        notifyFrame('❌ เปลี่ยนกรอบไม่สำเร็จ: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isUserFrameBusy = false;
    }
}

async function renewUserPersonalFrame(frameId) {
    if (isUserFrameBusy || !frameId) return;
    const user = await resolveFrameUser();
    const client = getFrameClient();

    if (!user?.id || !client) {
        notifyFrame('⚠️ กรุณาล็อกอินก่อนต่ออายุกรอบครับ');
        return;
    }

    isUserFrameBusy = true;
    try {
        const { data, error } = await client.rpc('renew_personal_frame', {
            p_frame_id: frameId
        });

        if (error) throw error;
        if (data && data.ok === false) {
            throw new Error(data.error || 'ไม่สามารถต่ออายุกรอบได้');
        }

        if (typeof data?.remaining_points === 'number' && typeof profileCurrentPoints !== 'undefined') {
            profileCurrentPoints = Math.max(0, Math.floor(data.remaining_points));
            const ptsEl = document.getElementById('user-points-val');
            if (ptsEl) ptsEl.textContent = `${profileCurrentPoints.toLocaleString()} Points`;
        }

        notifyFrame(`✅ ต่ออายุกรอบเพิ่ม ${USER_FRAME_DURATION_DAYS} วันเรียบร้อยแล้ว`);
        await openUserFrameInventoryModal();
    } catch (err) {
        console.error('renewUserPersonalFrame error:', err);
        notifyFrame('❌ ต่ออายุกรอบไม่สำเร็จ: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isUserFrameBusy = false;
    }
}

async function redeemUserFrameFromShop(frameId) {
    if (isUserFrameBusy || !frameId) return;
    const user = await resolveFrameUser();
    const client = getFrameClient();

    if (!user?.id || !client) {
        notifyFrame('⚠️ กรุณาล็อกอินก่อนรับ/แลกกรอบครับ');
        return;
    }

    isUserFrameBusy = true;
    try {
        const { data, error } = await client.rpc('redeem_frame_from_shop', {
            p_frame_id: frameId
        });

        if (error) throw error;
        if (data && data.ok === false) {
            throw new Error(data.error || 'ไม่สามารถรับหรือแลกกรอบได้');
        }

        if (typeof data?.remaining_points === 'number' && typeof profileCurrentPoints !== 'undefined') {
            profileCurrentPoints = Math.max(0, Math.floor(data.remaining_points));
            const ptsEl = document.getElementById('user-points-val');
            if (ptsEl) ptsEl.textContent = `${profileCurrentPoints.toLocaleString()} Points`;
        }

        notifyFrame('🎉 รับกรอบเข้ากระเป๋าส่วนตัวเรียบร้อยแล้ว');
        await openUserFrameInventoryModal();
    } catch (err) {
        console.error('redeemUserFrameFromShop error:', err);
        notifyFrame('❌ รับ/แลกกรอบไม่สำเร็จ: ' + (err.message || 'เกิดข้อผิดพลาด'));
    } finally {
        isUserFrameBusy = false;
    }
}

function renderFrameCardHtml(frame) {
    const fId = String(frame.id);
    const ownedRow = userPersonalFramesMap.get(fId);
    const expiry = getFrameExpiryState(ownedRow);
    const isEquipped = String(equippedPersonalFrameId || '') === fId && !expiry.isExpired;
    const assetUrl = getFrameAssetUrl(frame);
    const title = frame.name || `กรอบขั้น ${frame.tier_level || ''}`;
    const minLv = Number(frame.required_level || 1);
    const curLv = Number(typeof profileCurrentLevel !== 'undefined' ? profileCurrentLevel : 1);
    const meetsLevel = curLv >= minLv;
    const renewCost = getFrameRenewalPointsCost(frame, expiry.isExpired);

    // ดึงรูปโปรไฟล์ปัจจุบันมาเป็นภาพจำลองตรงกลางกรอบ (ถ้ามี)
    const avatarUrl =
        (typeof currentProfileAvatarUrl !== 'undefined' && currentProfileAvatarUrl) ||
        (typeof profileAvatarUrl !== 'undefined' && profileAvatarUrl) ||
        '';

    const avatarLayerHtml = avatarUrl
        ? `<img src="${escapeFrameHtml(avatarUrl)}" alt="ตัวอย่างโปรไฟล์" style="width:68%;height:68%;border-radius:999px;object-fit:cover;position:relative;z-index:1;opacity:0.92;" />`
        : `<div style="width:68%;height:68%;border-radius:999px;background:rgba(148,163,184,0.22);border:1px dashed rgba(226,232,240,0.35);display:flex;align-items:center;justify-content:center;font-size:10px;color:#cbd5e1;position:relative;z-index:1;">AVATAR</div>`;

    const frameLayerHtml = assetUrl
        ? buildFrameMediaHtml(assetUrl, {
            alt: title,
            styleExtra: 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scale(1.15);transform-origin:center;z-index:2;pointer-events:none;'
        })
        : `<span style="position:relative;z-index:2;font-size:20px;">🖼️</span>`;

    const previewHtml = `
      <div style="position:relative;width:64px;height:64px;border-radius:14px;background:radial-gradient(circle at top, #1e293b, #090d16);border:1px solid #334155;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;">
        ${avatarLayerHtml}
        ${frameLayerHtml}
      </div>
    `;

    let buttonsHtml = '';
    if (expiry.owned) {
        const toggleBtn = isEquipped
            ? `<button type="button" onclick="equipUserPersonalFrame(null)"
                 style="padding:6px 10px;border-radius:9px;border:1px solid #fca5a5;background:#fef2f2;color:#b91c1c;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">ถอดกรอบ</button>`
            : (!expiry.isExpired
                ? `<button type="button" onclick="equipUserPersonalFrame('${escapeFrameHtml(fId)}')"
                     style="padding:6px 12px;border-radius:9px;border:none;background:#16a34a;color:#fff;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">สวมใส่</button>`
                : '');

        const renewBtn = `<button type="button" onclick="renewUserPersonalFrame('${escapeFrameHtml(fId)}')"
            style="padding:6px 10px;border-radius:9px;border:none;background:${expiry.isExpired ? '#d97706' : '#0f172a'};color:#fff;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">
            ต่ออายุ 30 วัน${renewCost > 0 ? ` (${renewCost.toLocaleString()} แต้ม)` : ''}
          </button>`;

        buttonsHtml = `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${toggleBtn}${renewBtn}</div>`;
    } else {
        const shopCost = Math.max(0, Number(frame.point_cost || 0) || 0);
        const modeLabel = meetsLevel
            ? (shopCost > 0 ? `รับสิทธิ์ (${shopCost.toLocaleString()} แต้ม)` : 'รับสิทธิ์ 30 วัน')
            : (shopCost > 0 ? `ทดลองใช้ (${shopCost.toLocaleString()} แต้ม)` : 'ทดลองใช้');

        buttonsHtml = `<button type="button" onclick="redeemUserFrameFromShop('${escapeFrameHtml(fId)}')"
            style="padding:7px 12px;border-radius:9px;border:none;background:#1d4ed8;color:#fff;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">
            ${modeLabel}
          </button>`;
    }

    const statusSubtext = expiry.owned
        ? `${escapeFrameHtml(expiry.label)} • ${expiry.isExpired ? 'ต่ออายุ +30% นับใหม่ 30 วัน' : 'ต่ออายุบวกเพิ่ม 30 วัน'}`
        : `แนะนำ Lv.${minLv} • อายุรอบละ ${USER_FRAME_DURATION_DAYS} วัน`;

    console.log({ id: frame.id, name: frame.name, assetUrl, frame })

    return `
      <div style="display:flex;flex-direction:column;gap:10px;padding:12px;border:1px solid ${isEquipped ? '#16a34a' : '#e2e8f0'};background:${isEquipped ? '#f0fdf4' : '#ffffff'};border-radius:14px;">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;">
          ${previewHtml}
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span style="font-size:13px;font-weight:800;color:#0f172a;line-height:1.3;">${escapeFrameHtml(title)}</span>
              ${isEquipped
            ? `<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:#16a34a;color:#fff;">กำลังใส่</span>`
            : ''}
            </div>
            <div style="font-size:11px;color:#64748b;margin-top:4px;line-height:1.45;">
              ${statusSubtext}
            </div>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;padding-top:8px;border-top:1px solid #f1f5f9;">
          ${buttonsHtml}
        </div>
      </div>
    `;
}

async function openUserFrameInventoryModal() {
    if (typeof loadProfileModuleData === 'function') {
        await loadProfileModuleData();
    }
    await syncUserFrameModuleState();

    const modal = typeof ensureProfileModalOverlay === 'function'
        ? ensureProfileModalOverlay()
        : document.getElementById('profile-dynamic-modal');
    if (!modal) return;

    const ownedFrames = userFramesCatalogCache.filter((f) => Boolean(userPersonalFramesMap.get(String(f.id))));
    const unownedFrames = userFramesCatalogCache.filter((f) => !userPersonalFramesMap.get(String(f.id)));

    const ownedHtml = ownedFrames.length > 0
        ? ownedFrames.map(renderFrameCardHtml).join('')
        : `<div style="padding:16px;text-align:center;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:14px;color:#64748b;font-size:12px;">
             ยังไม่มีกรอบโปรไฟล์ส่วนตัวในกระเป๋าครับ
           </div>`;

    const catalogHtml = unownedFrames.length > 0
        ? `<div style="margin-top:14px;">
             <div style="font-size:12px;font-weight:800;color:#334155;margin-bottom:8px;">✨ กรอบทั้งหมด / ร้านค้าสำรอง</div>
             <div style="display:flex;flex-direction:column;gap:8px;">${unownedFrames.map(renderFrameCardHtml).join('')}</div>
           </div>`
        : '';

    modal.innerHTML = `
      <div style="background:#fff;width:100%;max-width:440px;max-height:88vh;overflow-y:auto;border-radius:22px;padding:20px;box-shadow:0 14px 34px rgba(0,0,0,0.25);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div>
            <h3 style="margin:0;font-size:16px;font-weight:800;color:#0f172a;">🖼️ กระเป๋ากรอบโปรไฟล์ส่วนตัว</h3>
            <div style="font-size:11px;color:#64748b;margin-top:2px;">ลำดับแสดงผล: กรอบส่วนตัว → กรอบแคลน → ไม่มีกรอบ</div>
          </div>
          <button type="button" onclick="closeProfileModal()"
            style="background:#f3f4f6;border:none;width:30px;height:30px;border-radius:50%;font-size:15px;font-weight:700;color:#4b5563;cursor:pointer;">✕</button>
        </div>

        <div style="font-size:12px;font-weight:800;color:#334155;margin-bottom:8px;">🎒 กรอบในกระเป๋า (${ownedFrames.length})</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${ownedHtml}
        </div>

        ${catalogHtml}
      </div>
    `;
    modal.style.display = 'flex';
}

// ==========================================
// ตัวช่วยคำนวณกรอบโปรไฟล์ให้สมาชิก / ผู้ใช้อื่น (ไม่ทับสถานะผู้ใช้ปัจจุบัน)
// ==========================================
function resolveMemberActiveFrame({
    equippedPersonalFrameId: memberPersonalFrameId = null,
    ownedPersonalFrameRow = null,
    equippedClanFrameTier = null,
    clanLevel = 1,
    catalog = null
} = {}) {
    const frameList = Array.isArray(catalog) && catalog.length > 0
        ? catalog
        : userFramesCatalogCache;

    // 1. เช็กกรอบส่วนตัวของสมาชิกคนนั้น (ต้องมีในรายการ, มีแถวครอบครอง และยังไม่หมดอายุ)
    if (memberPersonalFrameId) {
        const matchedFrame = frameList.find((f) => String(f.id) === String(memberPersonalFrameId));
        const frameUrl = matchedFrame && matchedFrame.is_active !== false
            ? getFrameAssetUrl(matchedFrame)
            : '';

        if (frameUrl) {
            const expiry = getFrameExpiryState(ownedPersonalFrameRow);
            if (expiry.owned && !expiry.isExpired) {
                return {
                    src: frameUrl,
                    source: 'personal',
                    label: matchedFrame.name || 'กรอบส่วนตัว'
                };
            }
        }
    }

    // 2. ถัดมาเช็กกรอบประจำแคลนที่สมาชิกคนนั้นสวมใส่อยู่และเลเวลแคลนปลดล็อกแล้ว
    const tierNum = Number(equippedClanFrameTier) || 0;
    if (tierNum >= 1 && tierNum <= 4) {
        const lv = Math.max(1, Math.min(30, Number(clanLevel) || 1));
        const unlocked = typeof getUnlockedClanFramesForLevel === 'function'
            ? getUnlockedClanFramesForLevel(lv).some((item) => item.tier === tierNum && item.unlocked)
            : true;

        const clanFrameSrc = typeof getClanFramePathByTier === 'function'
            ? getClanFramePathByTier(tierNum)
            : `assets-frames-clan/clan-${tierNum}.png`;

        if (unlocked && clanFrameSrc) {
            return {
                src: clanFrameSrc,
                source: 'clan',
                label: `กรอบแคลนขั้น ${tierNum}`
            };
        }
    }

    // 3. ไม่มีกรอบ
    return {
        src: '',
        source: 'none',
        label: ''
    };
}

function renderMemberAvatarWithFrameHtml({
    profile = {},
    memberRow = {},
    ownedPersonalFrameRow = null,
    clanLevel = 1,
    catalog = null,
    size = 42,
    escapeHtml = escapeFrameHtml
} = {}) {
    const px = Math.max(28, Number(size) || 42);
    const fontSize = Math.round(px * 0.52);
    const avatarType = profile?.avatar_type === 'upload' && profile?.avatar_url ? 'upload' : 'preset';
    const preset = String(profile?.avatar_preset || '🏃').trim() || '🏃';
    const avatarUrl = String(profile?.avatar_url || '').trim();
    const altText = profile?.display_name || profile?.email || 'สมาชิกแคลน';

    const resolved = resolveMemberActiveFrame({
        equippedPersonalFrameId: profile?.equipped_personal_frame_id || null,
        ownedPersonalFrameRow,
        equippedClanFrameTier: memberRow?.equipped_clan_frame_tier ?? null,
        clanLevel,
        catalog
    });

    const avatarInnerHtml = avatarType === 'upload' && avatarUrl
        ? `
          <span style="width:${px}px;height:${px}px;border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;background:#f1f5f9;border:1.5px solid #cbd5e1;flex-shrink:0;z-index:1;">
            <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(altText)}"
              style="width:100%;height:100%;object-fit:cover;display:block;"
              onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline';" />
            <span style="display:none;font-size:${fontSize}px;line-height:1;">${escapeHtml(preset)}</span>
          </span>
        `
        : `
          <span style="width:${px}px;height:${px}px;border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;background:#dcfce7;color:#15803d;border:1.5px solid #86efac;font-size:${fontSize}px;line-height:1;flex-shrink:0;z-index:1;">
            ${escapeHtml(preset)}
          </span>
        `;

    if (!resolved.src) {
        return `
          <span class="cw-member-avatar-host" style="position:relative;width:${px}px;height:${px}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;overflow:visible;">
            ${avatarInnerHtml}
          </span>
        `;
    }

    const hostSize = Math.round(px * 1.34);
    const frameMedia = buildFrameMediaHtml(resolved.src, {
        alt: resolved.label,
        styleExtra: 'width:115%;height:115%;'
    });

    const badgeMini = resolved.source === 'personal'
        ? `<span class="cw-frame-mini-tag cw-tag-personal">ส่วนตัว</span>`
        : `<span class="cw-frame-mini-tag cw-tag-clan">แคลน</span>`;

    return `
      <span class="cw-member-avatar-host" style="position:relative;width:${hostSize}px;height:${hostSize}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;overflow:visible;">
        ${avatarInnerHtml}
        ${frameMedia}
        ${badgeMini}
      </span>
    `;
}

if (typeof window !== 'undefined') {
    window.resolveMemberActiveFrame = resolveMemberActiveFrame;
    window.renderMemberAvatarWithFrameHtml = renderMemberAvatarWithFrameHtml;
}

if (typeof window !== 'undefined') {
    window.USER_FRAME_OVERLAY_CONFIG = USER_FRAME_OVERLAY_CONFIG;
    window.isWebmFrameAsset = isWebmFrameAsset;
    window.buildFrameMediaHtml = buildFrameMediaHtml;
    window.applyFrameMediaToOverlayElement = applyFrameMediaToOverlayElement;
    window.resolveActiveClanFrameAsset = resolveActiveClanFrameAsset;
    window.resolveActivePersonalFrameAsset = resolveActivePersonalFrameAsset;
    window.resolveActiveProfileFrameAsset = resolveActiveProfileFrameAsset;
    window.renderUserProfileFrameOverlay = renderUserProfileFrameOverlay;
    window.userFrameRenderAvatarDisplayHtml = userFrameRenderAvatarDisplayHtml;
    window.syncUserFrameModuleState = syncUserFrameModuleState;
    window.equipUserPersonalFrame = equipUserPersonalFrame;
    window.renewUserPersonalFrame = renewUserPersonalFrame;
    window.redeemUserFrameFromShop = redeemUserFrameFromShop;
    window.openUserFrameInventoryModal = openUserFrameInventoryModal;
}