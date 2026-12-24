// ==========================================
// ⚡ Supabase Client & Global State (Contract)
// ==========================================
const SUPABASE_URL = 'https://gnkfvgikmbbudvkblcnx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_y7mJl9_LvLkKPOrInpoucg_BN7xR3UI';

function getSupabaseClient() {
  if (typeof window !== 'undefined' && window.supabaseClient) {
    return window.supabaseClient;
  }
  if (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function') {
    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    window.supabaseClient = client;
    return client;
  }
  return null;
}

let supabaseClient = getSupabaseClient();

let currentUser = null;
window.currentUser = null;
let currentClan = localStorage.getItem('strive_clan') || 'none';
let currentProfile = {
  clan: currentClan,
  points: 0,
  xp: 0,
  level: 1
};

function getCurrentUserId() {
  return currentUser?.id || window.currentUser?.id || null;
}

// ==========================================
// 📡 ระบบผูก SensorManager + UI Components
// ==========================================
let kaokhetStatusBarInstance = null;
let kaokhetSettingsPanelInstance = null;

function mapSensorNotifyKind(type) {
  if (type === 'error') return 'error';
  if (type === 'warning') return 'warn';
  if (type === 'success') return 'success';
  return 'notify';
}

function syncSensorUserContextFromApp() {
  if (typeof window === 'undefined') return Promise.resolve();
  supabaseClient = getSupabaseClient() || supabaseClient || null;
  window.currentUser = currentUser || null;

  if (window.kaokhetSensorManager && supabaseClient) {
    window.kaokhetSensorManager.supabase = supabaseClient;
  }

  const activePanel = window.kaokhetDeviceSettingsPanel || kaokhetSettingsPanelInstance;
  if (activePanel && typeof activePanel.setUserId === 'function') {
    const nextUserId = getCurrentUserId();
    if (activePanel.userId !== nextUserId) {
      return activePanel.setUserId(nextUserId);
    }
  }
  return Promise.resolve();
}

async function ensureSensorSystemBound() {
  if (typeof window === 'undefined') return null;
  supabaseClient = getSupabaseClient() || supabaseClient || null;

  if (!window.kaokhetSensorManager && typeof window.SensorManager === 'function') {
    window.kaokhetSensorManager = new window.SensorManager(supabaseClient, (type, msg) => {
      showToast(msg, { kind: mapSensorNotifyKind(type) });
      const activeBar = window.kaokhetDeviceStatusBar || kaokhetStatusBarInstance;
      if (activeBar && typeof activeBar.notify === 'function') {
        activeBar.notify(type, msg);
      }
    });
  }

  const mgr = window.kaokhetSensorManager;
  if (mgr && supabaseClient) {
    mgr.supabase = supabaseClient;
  }

  const statusContainer =
    document.getElementById('topDeviceStatusBar') ||
    document.getElementById('device-status-bar-container');
  if (mgr && statusContainer && !window.kaokhetDeviceStatusBar && !kaokhetStatusBarInstance && typeof window.DeviceStatusBar === 'function') {
    const instance = new window.DeviceStatusBar(statusContainer, mgr, {
      onOpenSettings: () => {
        const settingsModal = document.getElementById('device-settings-modal');
        const settingsEl =
          document.getElementById('profileDeviceSettings') ||
          document.getElementById('device-settings-panel-container');
        if (settingsModal && typeof openTopLayer === 'function') {
          openTopLayer('device-settings-modal', 'flex');
        } else if (typeof switchScreen === 'function') {
          switchScreen('screen-profile');
          settingsEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      },
    });
    kaokhetStatusBarInstance = instance;
    window.kaokhetDeviceStatusBar = instance;
  }

  const settingsContainer =
    document.getElementById('profileDeviceSettings') ||
    document.getElementById('device-settings-panel-container');
  if (mgr && settingsContainer && !window.kaokhetDeviceSettingsPanel && !kaokhetSettingsPanelInstance && typeof window.DeviceSettingsPanel === 'function') {
    const panelInstance = new window.DeviceSettingsPanel(settingsContainer, mgr, {
      userId: getCurrentUserId(),
    });
    kaokhetSettingsPanelInstance = panelInstance;
    window.kaokhetDeviceSettingsPanel = panelInstance;
  } else {
    await syncSensorUserContextFromApp();
  }

  return mgr || null;
}

// ==========================================
// 🛡️ ระบบจัดการเลเยอร์กลาง (Dynamic Layer Manager)
// ==========================================
let globalZIndexCounter = 3000;

function openTopLayer(modalId, displayStyle = 'flex') {
  const targetElement = document.getElementById(modalId);
  if (!targetElement) {
    console.warn(`ไม่พบ Element ID: ${modalId}`);
    return;
  }
  globalZIndexCounter += 10;
  targetElement.style.zIndex = String(globalZIndexCounter);
  targetElement.style.display = displayStyle;
}

function closeTopLayer(modalId) {
  const targetElement = document.getElementById(modalId);
  if (targetElement) {
    targetElement.style.display = 'none';
  }
}

// ==========================================
// 🔐 ระบบล็อกอิน & โปรไฟล์ผู้ใช้จริง (Supabase Auth)
// ==========================================

const KK_SWITCH_ACCOUNT_KEY = 'kaokhet_switching_account';
let kkSplashHidden = false;

function hideAppSplash(delayMs = 0) {
  if (kkSplashHidden) return;
  clearSplashSafetyTimeout();
  const run = () => {
    const splash = document.getElementById('kk-splash');
    if (!splash) return;
    splash.classList.add('is-hidden');
    kkSplashHidden = true;
  };
  if (delayMs > 0) {
    setTimeout(run, delayMs);
  } else {
    requestAnimationFrame(run);
  }
}

let kkSplashSafetyTimer = null;

function setSplashStatus(text) {
  const statusEl = document.getElementById('kk-splash-status');
  if (statusEl && text) {
    statusEl.textContent = String(text);
  }
}

function armSplashSafetyTimeout(timeoutMs = 7000) {
  if (kkSplashSafetyTimer) clearTimeout(kkSplashSafetyTimer);
  kkSplashSafetyTimer = setTimeout(() => {
    if (!kkSplashHidden) {
      setSplashStatus('กำลังเปิดหน้าแอป...');
      hideAppSplash(0);
    }
  }, timeoutMs);
}

function clearSplashSafetyTimeout() {
  if (kkSplashSafetyTimer) {
    clearTimeout(kkSplashSafetyTimer);
    kkSplashSafetyTimer = null;
  }
}

function markAccountSwitchBeforeSignOut() {
  try {
    sessionStorage.setItem(KK_SWITCH_ACCOUNT_KEY, '1');
  } catch (_) { }
}

function hasAccountSwitchFlag() {
  try {
    return sessionStorage.getItem(KK_SWITCH_ACCOUNT_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function clearAccountSwitchFlag() {
  try {
    sessionStorage.removeItem(KK_SWITCH_ACCOUNT_KEY);
  } catch (_) { }
}

function showPostLoginReloadOverlay(statusText = 'กำลังรีเฟรชข้อมูลบัญชีใหม่...') {
  let overlay = document.getElementById('post-login-refresh-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'post-login-refresh-overlay';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:100000',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:12px',
      'background:rgba(15,23,42,0.72)',
      'backdrop-filter:blur(4px)',
      'color:#ffffff',
      'padding:20px',
      'text-align:center'
    ].join(';');

    if (!document.getElementById('post-login-spin-style')) {
      const style = document.createElement('style');
      style.id = 'post-login-spin-style';
      style.textContent = `@keyframes kaokhetSpin { to { transform: rotate(360deg); } }`;
      document.head.appendChild(style);
    }

    overlay.innerHTML = `
      <div style="width:42px;height:42px;border-radius:50%;border:3.5px solid rgba(255,255,255,0.22);border-top-color:#22c55e;animation:kaokhetSpin 0.85s linear infinite;"></div>
      <div id="post-login-refresh-text" style="font-size:14px;font-weight:700;letter-spacing:0.2px;"></div>
      <div style="font-size:11.5px;color:rgba(255,255,255,0.75);">กรุณารอสักครู่ ระบบกำลังเตรียมข้อมูลล่าสุด</div>
    `;
    document.body.appendChild(overlay);
  }

  const textEl = document.getElementById('post-login-refresh-text');
  if (textEl) textEl.textContent = statusText;
  overlay.style.display = 'flex';
}

function showAuthScreen() {
  const authScreen = document.getElementById('screen-auth');
  const mapScreen = document.getElementById('screen-map');
  if (mapScreen) {
    mapScreen.classList.remove('active');
    mapScreen.style.display = 'none';
  }
  if (authScreen) {
    authScreen.style.display = 'flex';
    authScreen.classList.add('active');
  }
  hideAppSplash(150);
}

async function completePostAuthSession(user, rawDisplayName = '') {
  await initUserProfile(user, rawDisplayName);
  if (hasAccountSwitchFlag()) {
    clearAccountSwitchFlag();
    showPostLoginReloadOverlay('กำลังล้างแคชและเปิดบัญชีใหม่...');
    setTimeout(() => {
      window.location.reload();
    }, 140);
    return;
  }
  loginSuccess(user.email);
}

async function handleAuthLogin(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  const email = document.getElementById('auth-email')?.value.trim() || '';
  const password = document.getElementById('auth-password')?.value.trim() || '';
  const rawDisplayName = document.getElementById('auth-display-name')?.value.trim() || '';
  const submitBtn = document.getElementById('auth-submit-btn');
  const prevBtnText = submitBtn ? submitBtn.textContent : '';

  const client = getSupabaseClient();
  supabaseClient = client;
  if (!client) {
    showToast('❌ ไม่พบการเชื่อมต่อฐานข้อมูล Supabase');
    return;
  }
  if (!email || !password) {
    showToast('⚠️ กรุณากรอกอีเมลและรหัสผ่าน');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'กำลังตรวจสอบบัญชี...';
  }

  try {
    const { data: signInData, error: signInError } = await client.auth.signInWithPassword({
      email,
      password
    });

    if (signInError || !signInData?.user) {
      showToast('❌ เข้าสู่ระบบไม่สำเร็จ: ' + (signInError?.message || 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'));
      return;
    }

    await completePostAuthSession(signInData.user, rawDisplayName);
  } catch (err) {
    console.error('handleAuthLogin error:', err);
    showToast('❌ เกิดข้อผิดพลาดในการเชื่อมต่อระบบสมาชิก');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = prevBtnText || 'เข้าสู่ระบบ';
    }
  }
}

async function handleAuthSignUp(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  const email = document.getElementById('auth-email')?.value.trim() || '';
  const password = document.getElementById('auth-password')?.value.trim() || '';
  const rawDisplayName = document.getElementById('auth-display-name')?.value.trim() || '';
  const submitBtn = document.getElementById('auth-signup-btn') || document.getElementById('auth-submit-btn');
  const prevBtnText = submitBtn ? submitBtn.textContent : '';

  const client = getSupabaseClient();
  supabaseClient = client;
  if (!client) {
    showToast('❌ ไม่พบการเชื่อมต่อฐานข้อมูล Supabase');
    return;
  }
  if (!email || !password) {
    showToast('⚠️ กรุณากรอกอีเมลและรหัสผ่านเพื่อสมัครสมาชิก');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'กำลังสมัครสมาชิก...';
  }

  try {
    const signUpPayload = { email, password };
    if (rawDisplayName) {
      signUpPayload.options = { data: { display_name: rawDisplayName } };
    }

    const { data: signUpData, error: signUpError } = await client.auth.signUp(signUpPayload);
    if (signUpError) {
      showToast('❌ สมัครสมาชิกไม่สำเร็จ: ' + signUpError.message);
      return;
    }

    if (signUpData?.user && signUpData?.session) {
      await completePostAuthSession(signUpData.user, rawDisplayName);
    } else if (signUpData?.user) {
      showToast('📩 สมัครสมาชิกแล้ว กรุณายืนยันอีเมลก่อนเข้าสู่ระบบครับ');
    }
  } catch (err) {
    console.error('handleAuthSignUp error:', err);
    showToast('❌ เกิดข้อผิดพลาดในการสมัครสมาชิก');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = prevBtnText || 'สมัครสมาชิก';
    }
  }
}

async function initUserProfile(user, preferredDisplayName = '') {
  setSplashStatus('กำลังโหลดโปรไฟล์ผู้ใช้...');
  const client = getSupabaseClient();
  supabaseClient = client;
  currentUser = user;
  window.currentUser = user;

  if (!client || !user?.id) return;

  const { data, error: selectErr } = await client
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (selectErr) {
    console.warn('initUserProfile select error:', selectErr.message);
  }

  const resolvedName =
    (preferredDisplayName || '').trim() ||
    user.user_metadata?.display_name ||
    data?.display_name ||
    (user.email ? user.email.split('@')[0] : 'ผู้ใช้งาน');

  if (!data) {
    const newProfile = {
      id: user.id,
      email: user.email ?? null,
      display_name: resolvedName,
      clan: 'none',
      points: 0,
      xp: 0,
      level: 1
    };
    const { data: inserted, error: upsertErr } = await client
      .from('profiles')
      .upsert(newProfile, { onConflict: 'id' })
      .select()
      .maybeSingle();
    if (upsertErr) {
      console.warn('initUserProfile upsert error:', upsertErr.message);
    }
    currentProfile = inserted || newProfile;
  } else {
    currentProfile = data;
    if ((preferredDisplayName || '').trim() && !data.display_name) {
      const { error: updErr } = await client
        .from('profiles')
        .update({ display_name: preferredDisplayName.trim() })
        .eq('id', user.id);
      if (!updErr) {
        currentProfile.display_name = preferredDisplayName.trim();
      }
    }
  }

  await ensureSensorSystemBound();

  if (typeof initClanSystem === 'function') await initClanSystem();
  updateProfileUI();
  if (typeof loadMyCoupons === 'function') await loadMyCoupons(getCurrentUserId());
  if (typeof loadPrivacyZoneFromSupabase === 'function') await loadPrivacyZoneFromSupabase();
}

async function restoreSessionOnLoad() {
  setSplashStatus('กำลังตรวจสอบเซสชัน...');
  const client = getSupabaseClient();
  supabaseClient = client;
  if (!client || !client.auth) {
    clearAccountSwitchFlag();
    showAuthScreen();
    return;
  }

  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (error) throw error;

    if (session?.user) {
      if (hasAccountSwitchFlag()) {
        clearAccountSwitchFlag();
        showPostLoginReloadOverlay('กำลังล้างแคชและเปิดบัญชีใหม่...');
        setTimeout(() => {
          window.location.reload();
        }, 140);
        return;
      }

      const authScreen = document.getElementById('screen-auth');
      if (authScreen) {
        authScreen.style.display = 'none';
        authScreen.classList.remove('active');
      }

      await initUserProfile(session.user);
      loginSuccess(session.user.email);
    } else {
      clearAccountSwitchFlag();
      showAuthScreen();
    }
  } catch (err) {
    console.error('Error restoring session:', err);
    clearAccountSwitchFlag();
    showAuthScreen();
  }
}

function runProfileModuleDataSafe() {
  if (typeof loadProfileModuleData !== 'function') return;
  void Promise.resolve()
    .then(() => loadProfileModuleData())
    .catch((err) => console.warn('loadProfileModuleData failed:', err));
}

function updateProfileUI() {
  const safeXp = Math.max(0, Math.floor(Number(currentProfile?.xp) || 0));
  if (typeof calculateUserLevelState === 'function') {
    const lvState = calculateUserLevelState(safeXp);
    currentProfile.xp = lvState.totalXp;
    currentProfile.level = lvState.level;
  } else {
    currentProfile.level = Math.max(1, Math.floor(Number(currentProfile?.level) || 1));
  }

  const pointsText = `${(currentProfile.points || 0).toLocaleString()} Points`;
  const pointsEl = document.getElementById('user-points-val');
  const sponsorPointsEl = document.getElementById('sponsor-user-points');
  const detailPoints = document.getElementById('detail-points');

  if (pointsEl) pointsEl.textContent = pointsText;
  if (sponsorPointsEl) sponsorPointsEl.textContent = pointsText;
  if (detailPoints) detailPoints.textContent = `${(currentProfile.points || 0).toLocaleString()} คะแนน`;

  if (typeof renderUserLevelAndRankUi === 'function') {
    renderUserLevelAndRankUi(currentProfile.xp);
  } else {
    const lvlEl = document.getElementById('profile-level-display');
    const xpEl = document.getElementById('profile-xp-display');
    if (lvlEl) lvlEl.textContent = `🔰 เลเวล ${currentProfile.level}`;
    if (xpEl) xpEl.textContent = `⭐ สะสม ${currentProfile.xp.toLocaleString()} XP`;
  }

  runProfileModuleDataSafe();
  if (typeof syncUserClanSummaryBanner === 'function') syncUserClanSummaryBanner();
}

function loginSuccess(emailOrName) {
  const authScreen = document.getElementById('screen-auth');
  const mapScreen = document.getElementById('screen-map');
  if (authScreen) {
    authScreen.style.display = 'none';
    authScreen.classList.remove('active');
  }
  if (mapScreen) {
    mapScreen.style.display = '';
    mapScreen.classList.add('active');
  }

  setSplashStatus('กำลังเตรียมแผนที่และข้อมูล...');
  initMap();
  runProfileModuleDataSafe();

  const label = currentProfile?.display_name || emailOrName || 'ผู้ใช้งาน';
  showToast(`🎉 ยินดีต้อนรับคุณ ${label}`);
  setTimeout(() => {
    checkTerritoryDefenseAlert();
  }, 1200);

  hideAppSplash(250);
}

async function handleLogout() {
  markAccountSwitchBeforeSignOut();

  currentUser = null;
  window.currentUser = null;
  currentProfile = {
    clan: currentClan,
    points: 0,
    xp: 0,
    level: 1
  };

  await syncSensorUserContextFromApp();

  if (typeof sponsorRealtimeChannel !== 'undefined' && sponsorRealtimeChannel && supabaseClient && typeof supabaseClient.removeChannel === 'function') {
    try {
      await supabaseClient.removeChannel(sponsorRealtimeChannel);
    } catch (_) { }
    sponsorRealtimeChannel = null;
  }

  if (supabaseClient && supabaseClient.auth) {
    try {
      await supabaseClient.auth.signOut();
    } catch (_) { }
  }

  showAuthScreen();
}

let _lastToastText = '';
let _lastToastAt = 0;

function detectToastKind(msg, explicitKind = '') {
  if (explicitKind) return explicitKind;
  const text = String(msg || '');
  if (text.includes('เลเวลอัป') || text.includes('🏆') || text.includes('ยินดีด้วย')) return 'levelup';
  if (text.includes('❌') || text.includes('ไม่สำเร็จ') || text.includes('ข้อผิดพลาด')) return 'error';
  if (text.includes('⚠️') || text.includes('🚨')) return 'warn';
  if (text.includes('✅') || text.includes('🎉') || text.includes('✨')) return 'success';
  return 'notify';
}

function showToast(msg, options = {}) {
  if (!msg) return;

  const text = String(msg);
  const now = Date.now();
  const kind = detectToastKind(text, options?.kind || '');

  if (text === _lastToastText && now - _lastToastAt < 900) return;
  _lastToastText = text;
  _lastToastAt = now;

  let toast = document.getElementById('toast-notification');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    Object.assign(toast.style, {
      position: 'fixed',
      top: '64px',
      bottom: 'auto',
      left: '50%',
      transform: 'translateX(-50%)',
      display: 'none',
      alignItems: 'center',
      justifyContent: 'center',
      width: 'fit-content',
      maxWidth: 'calc(100vw - 32px)',
      padding: '5px 12px',
      borderRadius: '10px',
      background: 'rgba(15, 23, 42, 0.94)',
      color: '#ffffff',
      fontSize: '13px',
      fontWeight: '600',
      lineHeight: '1.3',
      textAlign: 'center',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      zIndex: '99999',
      pointerEvents: 'none'
    });
    document.body.appendChild(toast);
  }

  const borderByKind = {
    success: '1px solid rgba(74, 222, 128, 0.55)',
    levelup: '1px solid rgba(250, 204, 21, 0.7)',
    warn: '1px solid rgba(251, 191, 36, 0.65)',
    error: '1px solid rgba(248, 113, 113, 0.7)',
    notify: '1px solid rgba(255, 255, 255, 0.14)'
  };
  toast.style.border = borderByKind[kind] || borderByKind.notify;
  toast.textContent = text;
  toast.style.display = 'inline-flex';

  const soundPlayer =
    (typeof window !== 'undefined' && (window.playUiSound || window.playSound)) ||
    (typeof playUiSound === 'function' ? playUiSound : null);
  if (typeof soundPlayer === 'function') soundPlayer(kind);

  if (toast._hideTimer) clearTimeout(toast._hideTimer);
  const durationMs = Number(options?.duration) || (kind === 'levelup' ? 4000 : 3400);
  toast._hideTimer = setTimeout(() => {
    toast.style.display = 'none';
  }, durationMs);
}

async function checkTerritoryDefenseAlert() {
  const uid = getCurrentUserId();
  if (!supabaseClient || !uid) return;

  try {
    const { data: myCaptured, error: myErr } = await supabaseClient
      .from('journeys')
      .select('id, path_coordinates, ended_at, started_at')
      .eq('user_id', uid)
      .eq('is_captured', true)
      .order('ended_at', { ascending: false })
      .limit(5);

    if (myErr || !Array.isArray(myCaptured) || myCaptured.length === 0) return;

    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentCaptures, error: otherErr } = await supabaseClient
      .from('journeys')
      .select('id, user_id, path_coordinates, ended_at, started_at')
      .eq('is_captured', true)
      .neq('user_id', uid)
      .gte('ended_at', sinceIso)
      .order('ended_at', { ascending: false })
      .limit(20);

    if (otherErr || !Array.isArray(recentCaptures) || recentCaptures.length === 0) return;

    const myPoints = [];
    for (const row of myCaptured) {
      const coords = Array.isArray(row.path_coordinates) ? row.path_coordinates : [];
      for (const pt of coords) {
        if (Array.isArray(pt) && pt.length >= 2) {
          const lat = Number(pt[0]);
          const lng = Number(pt[1]);
          if (Number.isFinite(lat) && Number.isFinite(lng)) myPoints.push([lat, lng]);
        }
      }
    }

    if (myPoints.length === 0 || typeof map === 'undefined' || !map || typeof map.distance !== 'function') return;

    let closestDistanceMeters = Infinity;
    let alertCoords = null;

    for (const enemyRow of recentCaptures) {
      const coords = Array.isArray(enemyRow.path_coordinates) ? enemyRow.path_coordinates : [];
      for (const pt of coords) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const lat = Number(pt[0]);
        const lng = Number(pt[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        for (const mp of myPoints) {
          const dist = map.distance(mp, [lat, lng]);
          if (dist <= 1500 && dist < closestDistanceMeters) {
            closestDistanceMeters = dist;
            alertCoords = { lat, lng };
          }
        }
      }
    }

    if (!Number.isFinite(closestDistanceMeters) || closestDistanceMeters > 1500) return;

    if (typeof notifyTerritoryCaptureAlert === 'function') {
      await notifyTerritoryCaptureAlert({
        targetUserId: uid,
        attackerName: 'ผู้เล่นอื่น',
        distanceMeters: closestDistanceMeters,
        lat: alertCoords?.lat ?? null,
        lng: alertCoords?.lng ?? null
      });
    }

    setTimeout(() => {
      showToast(
        `⚠️ ตรวจพบการยึดพื้นที่ห่างจากโซนของคุณประมาณ ${Math.round(closestDistanceMeters)} เมตร ภายใน 24 ชม. ที่ผ่านมา!`
      );
    }, 3000);
  } catch (err) {
    console.warn('ตรวจสอบการแจ้งเตือนพื้นที่ไม่สำเร็จ:', err);
  }
}

// ==========================================
// 📱 แผงสไลด์ล่าง 2 ระดับ
// ==========================================
let isSheetExpanded = false;

function applyBottomSheetState(expanded) {
  isSheetExpanded = Boolean(expanded);
  const panel = document.getElementById('bottomPanel');
  const container = document.getElementById('stats-bottom-sheet');
  if (!panel) return;

  panel.classList.toggle('panel-collapsed', !isSheetExpanded);
  panel.classList.toggle('panel-expanded', isSheetExpanded);
  if (container) container.classList.toggle('is-expanded', isSheetExpanded);
}

function toggleBottomSheet() {
  applyBottomSheetState(!isSheetExpanded);
}

function expandBottomSheet() {
  if (!isSheetExpanded) applyBottomSheetState(true);
}

function initBottomSheetGestures() {
  const panel = document.getElementById('bottomPanel');
  const handle = document.getElementById('dragHandle');
  const detailsContainer = panel ? panel.querySelector('.expanded-details') : null;
  if (!panel) return;

  if (handle) handle.addEventListener('click', toggleBottomSheet);

  let touchStartY = 0;
  panel.addEventListener('touchstart', (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      touchStartY = e.changedTouches[0].screenY;
    }
  }, { passive: true });

  panel.addEventListener('touchend', (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      const touchEndY = e.changedTouches[0].screenY;
      const diff = touchStartY - touchEndY;
      if (Math.abs(diff) < 25) return;

      if (isSheetExpanded && diff < -30) {
        const isTouchingHandle = handle && handle.contains(e.target);
        const isAtTop = detailsContainer ? detailsContainer.scrollTop === 0 : true;
        if (isTouchingHandle || isAtTop) applyBottomSheetState(false);
      } else if (!isSheetExpanded && diff > 30) {
        applyBottomSheetState(true);
      }
    }
  }, { passive: true });
}

// ==========================================
// ☰ เมนูโหมดบนแผนที่แบบปุ่มเดียวขยายออก
// ==========================================
let activeSideMode = 'map';

function syncSideModeMenuState(mode) {
  document.querySelectorAll('.menu-item').forEach((item) => {
    item.classList.toggle('active', item.getAttribute('data-mode') === mode);
  });
}

function executeSideMode(mode) {
  activeSideMode = mode || 'map';
  syncSideModeMenuState(activeSideMode);

  if (activeSideMode === 'my-area') filterMapTerritories('mine');
  else if (activeSideMode === 'sponsors') filterMapTerritories('sponsors');
  else if (activeSideMode === 'boss') filterMapTerritories('boss');
  else filterMapTerritories('all');
}

function initSideModeMenu() {
  const menuToggle = document.getElementById('menuToggle');
  const menuOverlay = document.getElementById('menuOverlay');
  const menuContainer = document.getElementById('menuContainer');
  const menuItems = document.querySelectorAll('.menu-item');

  if (!menuToggle || !menuContainer) return;
  let menuOpen = false;

  function toggleMenu() {
    menuOpen = !menuOpen;
    menuToggle.classList.toggle('open', menuOpen);
    if (menuOverlay) menuOverlay.classList.toggle('open', menuOpen);
    menuContainer.classList.toggle('open', menuOpen);
  }

  menuToggle.addEventListener('click', toggleMenu);
  if (menuOverlay) menuOverlay.addEventListener('click', toggleMenu);

  menuItems.forEach((item) => {
    const label = item.querySelector('.menu-item-label');
    const icon = item.querySelector('.menu-item-icon');
    const mode = item.getAttribute('data-mode');

    const selectThisMode = (e) => {
      e.stopPropagation();
      executeSideMode(mode);
      if (menuOpen) toggleMenu();
    };

    if (label) label.addEventListener('click', selectThisMode);
    if (icon) icon.addEventListener('click', selectThisMode);
  });
}

// ==========================================
// 🗺️ ระบบแผนที่และการติดตาม (KaoKhet Tracking)
// ==========================================
let map;
let isTracking = false;
let startTime = null;
let startTimeISO = null;
let timerInterval = null;
let totalDistance = 0;
let lastPosition = null;
let steps = 0;
let watchId = null;

let pathCoordinates = [];
let routePolyline = null;
let startingPoint = null;
let isCapturedSuccess = false;
let userMarker = null;

let territoryLayerGroup = null;
let landmarkLayerGroup = null;
let sponsorNodesLayerGroup = null;
let ghostPolyline = null;
let isGhostModeActive = false;

window.getTotalStats = () => ({ distance: totalDistance, steps: steps });

function initMap() {
  if (map) {
    setTimeout(() => map.invalidateSize(), 150);
    return;
  }
  map = L.map('map').setView([13.736717, 100.523186], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);
  loadCapturedTerritories('all');
  if (typeof loadSponsorNodesOnMap === 'function') {
    void Promise.resolve().then(() => loadSponsorNodesOnMap('all')).catch(() => { });
  }
  if (typeof subscribeSponsorNodesRealtime === 'function') {
    void Promise.resolve().then(() => subscribeSponsorNodesRealtime('all')).catch(() => { });
  }
  if (typeof initDefaultFogOfWar === 'function') {
    void Promise.resolve().then(() => initDefaultFogOfWar()).catch(() => { });
  }
  if (typeof refreshSocialAvatarsOnMap === 'function') {
    void Promise.resolve().then(() => refreshSocialAvatarsOnMap()).catch(() => { });
  }
  setTimeout(() => map.invalidateSize(), 150);
}

function locateUser() {
  if (!navigator.geolocation) {
    showToast('⚠️ อุปกรณ์ไม่รองรับตำแหน่ง GPS', { kind: 'warn' });
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      if (map) map.setView([lat, lng], 16);
      updateUserMarker(lat, lng);
    },
    (err) => showToast('❌ หาตำแหน่งไม่สำเร็จ: ' + err.message, { kind: 'error' })
  );
}

function updateUserMarker(lat, lng) {
  if (!map) return;
  if (!userMarker) {
    userMarker = L.marker([lat, lng], {
      icon: L.divIcon({ className: 'user-pin', html: '📍', iconSize: [30, 30] })
    }).addTo(map);
  } else {
    userMarker.setLatLng([lat, lng]);
  }
  if (typeof scheduleFogRefresh === 'function') scheduleFogRefresh(600);
}

let isPaused = false;
let pauseStartedAt = null;
let pausedDurationMs = 0;

function getElapsedSeconds(nowMs = Date.now()) {
  if (!startTime) return 0;
  const activePauseMs = isPaused && pauseStartedAt ? Math.max(0, nowMs - pauseStartedAt) : 0;
  return Math.max(0, Math.floor((nowMs - startTime - pausedDurationMs - activePauseMs) / 1000));
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function computePaceText(distKm, elapsedSec) {
  if (distKm > 0.01 && elapsedSec > 0) {
    const paceTotalSec = elapsedSec / distKm;
    const paceMin = Math.floor(paceTotalSec / 60);
    const paceSec = Math.floor(paceTotalSec % 60).toString().padStart(2, '0');
    return `${paceMin}:${paceSec} min/km`;
  }
  return '— min/km';
}

function resolveSensorMetric(sensorSnap, capabilityKey, metricKey, fallbackValue) {
  const isConnected = Boolean(sensorSnap?.connected);
  const caps = Array.isArray(sensorSnap?.capabilities) ? sensorSnap.capabilities : [];
  const hasCapability = !capabilityKey || caps.includes(capabilityKey);
  const metricVal = sensorSnap?.latestMetrics?.[metricKey];

  if (isConnected && hasCapability && typeof metricVal === 'number' && Number.isFinite(metricVal)) {
    return metricVal;
  }
  return fallbackValue;
}

let elevationGain = 0;
let lastAltitude = null;

function clearLiveSensorSamplesIfConnected() {
  const mgr = window.kaokhetSensorManager;
  if (mgr?.state) {
    mgr.state.samples = { heartRate: [], cadence: [], spo2: [], skinTemp: [], hrvMs: [] };
    mgr.state.latestMetrics = {
      ...mgr.state.latestMetrics,
      heartRate: null,
      cadence: null,
      spo2: null,
      skinTemp: null,
      hrvMs: null,
      calories: null,
      steps: null,
    };
    if (typeof mgr._emit === 'function') mgr._emit();
  }
}

function getCurrentSessionMetrics() {
  const elapsed = getElapsedSeconds(Date.now());
  const distNum = Number(totalDistance) || 0;
  const distNumberText = distNum.toFixed(2);
  const timeText = formatTime(elapsed);
  const paceText = computePaceText(distNum, elapsed);
  const avgSpeedText = elapsed > 0 && distNum > 0
    ? `${(distNum / (elapsed / 3600)).toFixed(1)} กม./ชม.`
    : '— กม./ชม.';

  const sensorSnap = window.kaokhetSensorManager?.getSnapshot?.();
  const effectiveSteps = resolveSensorMetric(sensorSnap, 'steps', 'steps', Number(steps) || 0);
  const fallbackCadence = elapsed > 0 ? Math.round((effectiveSteps / elapsed) * 60) : 0;
  const cadenceVal = resolveSensorMetric(sensorSnap, 'cadence', 'cadence', fallbackCadence);
  const calories = Math.round(effectiveSteps * 0.04);
  const elevVal = Math.max(0, Math.round(Number(elevationGain) || 0));

  const hasHeartRateCapability = Boolean(
    sensorSnap?.connected &&
    Array.isArray(sensorSnap.capabilities) &&
    sensorSnap.capabilities.includes('heart_rate')
  );
  const liveHeartRate = hasHeartRateCapability &&
    typeof sensorSnap.latestMetrics?.heartRate === 'number' &&
    Number.isFinite(sensorSnap.latestMetrics.heartRate)
    ? Math.round(sensorSnap.latestMetrics.heartRate)
    : null;

  return {
    elapsed,
    distNum,
    distNumberText,
    timeText,
    paceText,
    avgSpeedText,
    effectiveSteps,
    cadenceVal,
    calories,
    elevVal,
    liveHeartRate,
    pointsVal: Number(currentProfile?.points) || 0,
  };
}

function populateSummaryModalFromMetrics(m) {
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('summary-distance', `${m.distNumberText} กม.`);
  setText('summary-time', m.timeText);
  setText('summary-pace', m.paceText);
  setText('summary-steps', m.effectiveSteps.toLocaleString());
  setText('summary-calories', `${m.calories} kcal`);
  setText('summary-cadence', `${m.cadenceVal} spm`);
  setText('summary-speed', m.avgSpeedText);
  setText('summary-elevation', `${m.elevVal} ม.`);
  setText('summary-heart', m.liveHeartRate !== null ? `${m.liveHeartRate} bpm` : '— bpm');
}

function updateStats() {
  const m = getCurrentSessionMetrics();
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('stat-distance', m.distNumberText);
  setText('stat-time', m.timeText);
  setText('stat-pace', m.paceText);
  setText('stat-heart', m.liveHeartRate !== null ? `${m.liveHeartRate}` : '—');

  setText('detail-cadence', `${m.cadenceVal} spm`);
  setText('detail-steps', `${m.effectiveSteps.toLocaleString()} ก้าว`);
  setText('detail-cal', `${m.calories} kcal`);
  setText('detail-speed', m.avgSpeedText);
  setText('detail-elevation', `${m.elevVal} ม.`);
  setText('detail-points', `${m.pointsVal.toLocaleString()} คะแนน`);

  if (typeof updatePocketLockMetrics === 'function') {
    updatePocketLockMetrics(`${m.distNumberText} กม.`, m.timeText);
  }
}

function processNewCoordinate(lat, lng, accuracy = null) {
  updateUserMarker(lat, lng);
  const currentLatLng = [lat, lng];

  if (!startingPoint) {
    startingPoint = { lat, lng };
    L.circleMarker(currentLatLng, { color: '#3b82f6', radius: 6, fillOpacity: 0.8 })
      .addTo(map).bindPopup('จุดเริ่มต้นออกตัว 🚀');
  }

  const segmentCheck = typeof inspectGpsSegmentAntiCheat === 'function'
    ? inspectGpsSegmentAntiCheat(lat, lng, accuracy, Date.now())
    : { allowDistance: true, segmentKm: null };

  if (segmentCheck.allowDistance === false) return;

  if (lastPosition) {
    const dist = typeof segmentCheck.segmentKm === 'number' && segmentCheck.segmentKm > 0
      ? segmentCheck.segmentKm
      : map.distance([lastPosition.lat, lastPosition.lng], currentLatLng) / 1000;

    totalDistance += dist;
    if (dist > 0.0005) steps += Math.floor(dist * 1300);

    if (totalDistance > 0.1 && startingPoint) {
      const distanceToStart = map.distance(currentLatLng, [startingPoint.lat, startingPoint.lng]);
      if (distanceToStart < 15 && !isCapturedSuccess) {
        isCapturedSuccess = true;
        showToast('🎉 ยินดีด้วย! คุณเดินวนครบรอบและเข้าข่ายยึดครองพื้นที่ (รอตรวจสอบเมื่อจบทริป)');
      }
    }
  }

  lastPosition = { lat, lng };
  pathCoordinates.push(currentLatLng);

  const clanColors = { green: '#22c55e', blue: '#3b82f6', red: '#ef4444' };
  if (!routePolyline) {
    routePolyline = L.polyline(pathCoordinates, {
      color: clanColors[currentClan] || '#22c55e',
      weight: 5,
      opacity: 0.8
    }).addTo(map);
  } else {
    routePolyline.setLatLngs(pathCoordinates);
  }

  map.setView(currentLatLng, map.getZoom());
}

async function executeDatabaseInsert() {
  const client = getSupabaseClient();
  supabaseClient = client;
  if (!client || !getCurrentUserId()) {
    showToast('⚠️ กรุณาล็อกอินก่อนบันทึกข้อมูล');
    return false;
  }

  const currentDistKm = Number(totalDistance) || 0;
  const distanceInMeters = Math.round(currentDistKm * 1000);
  const stepsVal = Number(steps) || 0;
  const elapsed = getElapsedSeconds(Date.now());
  const endedAtISO = new Date().toISOString();

  const sensorSummary =
    typeof window.kaokhetSensorManager?.buildJourneySummary === 'function'
      ? window.kaokhetSensorManager.buildJourneySummary({
        distance_meters: distanceInMeters,
        steps: stepsVal,
        duration_seconds: elapsed,
      })
      : null;

  if (typeof evaluateJourneyFairPlay === 'function') {
    evaluateJourneyFairPlay({ distanceKm: currentDistKm, elapsedSec: elapsed, stepsCount: stepsVal });
  }

  try {
    if (typeof submitJourneyToBackendAndSync !== 'function') {
      showToast('❌ ไม่พบฟังก์ชัน submitJourneyToBackendAndSync');
      return false;
    }

    const result = await submitJourneyToBackendAndSync({
      stepsCount: stepsVal,
      startedAtISO: startTimeISO || endedAtISO,
      endedAtISO,
      claimedCaptured: Boolean(isCapturedSuccess),
      fallbackPoints: pathCoordinates,
      sensorSummary
    });

    if (!result) return false;

    const serverFairPlay = Boolean(result.passed);
    const serverCaptured = Boolean(result.is_captured);
    const serverDistKm = Number(result.computed_distance_km) || 0;
    const serverDistMeters = Math.round(serverDistKm * 1000);

    if (serverFairPlay) {
      if (typeof recordClanWarContribution === 'function') {
        await recordClanWarContribution({
          distanceMeters: serverDistMeters,
          steps: stepsVal,
          isCaptured: serverCaptured,
          isFairPlay: true
        });
      }
      if (typeof contributeDistanceToRaidBoss === 'function' && serverDistKm > 0) {
        await contributeDistanceToRaidBoss(serverDistKm);
      }
      if (typeof loadAndSyncWeeklyCaptureQuest === 'function') {
        await loadAndSyncWeeklyCaptureQuest();
      }
      showToast('✅ บันทึกข้อมูลเรียบร้อย! กำลังเปิดหน้าแต่งรูป...');
    }

    if (typeof loadCapturedTerritories === 'function') {
      await loadCapturedTerritories(activeSideMode === 'my-area' ? 'mine' : 'all');
    }
    if (typeof loadSponsorNodesOnMap === 'function') {
      await loadSponsorNodesOnMap(
        activeSideMode === 'sponsors' || activeSideMode === 'boss' ? activeSideMode : 'all',
        { preserveOpenPopup: true }
      );
    }
    if (typeof scheduleFogRefresh === 'function') scheduleFogRefresh();

    return true;
  } catch (err) {
    console.error('❌ [DEBUG] submit_validated_journey error:', err);
    showToast('❌ บันทึกไม่สำเร็จ: ' + (err?.message || 'เกิดข้อผิดพลาด'));
    return false;
  }
}

// หมายเหตุความปลอดภัย: ควรย้ายการอัปเดต HP บอสไปเป็น RPC/RLS ฝั่ง Supabase เพื่อกัน client แก้ค่าเอง
async function contributeDistanceToRaidBoss(distKm) {
  const uid = getCurrentUserId();
  const client = getSupabaseClient() || supabaseClient;
  if (!client || !uid || !(distKm > 0)) return;
  supabaseClient = client;

  try {
    const todayKey = new Date().toISOString().slice(0, 10);
    const { data: raidBosses, error } = await client
      .from('campaigns')
      .select('id, title, boss_name, current_distance_km, target_distance_km, min_distance_km, checked_in_at, defeated_at, is_raid_boss, campaign_type, is_active')
      .eq('is_active', true)
      .or('is_raid_boss.eq.true,campaign_type.eq.raid_boss');

    if (error || !raidBosses || raidBosses.length === 0) return;

    const contribKm = Number(Number(distKm).toFixed(3));
    if (!(contribKm > 0)) return;

    for (const boss of raidBosses) {
      const checkedKey = `checked_node_${uid}_${boss.id}_${todayKey}`;
      const hasCheckedIn = Boolean(localStorage.getItem(checkedKey)) || Boolean(boss.checked_in_at);
      if (!hasCheckedIn) continue;

      const fallbackTargetKm = Number(boss.target_distance_km) > 0 ? Number(boss.target_distance_km) : 10;
      const currentKm = Number(boss.current_distance_km) || 0;
      if (currentKm >= fallbackTargetKm) continue;

      const runRef = startTimeISO || `${todayKey}_${Math.floor((startTime || Date.now()) / 1000)}`;
      const idempotencyKey = `raid_${uid}_${boss.id}_${runRef}`;

      const { data: rpcRes, error: rpcErr } = await client.rpc('contribute_raid_boss_distance', {
        p_campaign_id: boss.id,
        p_distance_km: contribKm,
        p_idempotency_key: idempotencyKey
      });

      if (rpcErr || !rpcRes) {
        console.warn('contribute_raid_boss_distance rpc error:', rpcErr?.message || rpcErr);
        continue;
      }

      if (!rpcRes.applied) continue;

      const nextKm = Number(rpcRes.current_distance_km) || currentKm;
      const targetKm = Number(rpcRes.target_distance_km) || fallbackTargetKm;
      const isNowDefeated = Boolean(rpcRes.defeated) || nextKm >= targetKm;

      const playerContribKey = `raid_contrib_${uid}_${boss.id}_${todayKey}`;
      const prevPlayerKm = Number(localStorage.getItem(playerContribKey) || 0);
      localStorage.setItem(playerContribKey, (prevPlayerKm + contribKm).toFixed(3));

      const bossLabel = boss.boss_name || boss.title || 'บอสประจำแมพ';
      if (isNowDefeated) {
        if (!boss.defeated_at && typeof recordCampaignDefeatedTimestamp === 'function') {
          await recordCampaignDefeatedTimestamp(boss.id);
        }
        showToast(`🏆 ร่วมพิชิต "${bossLabel}" สำเร็จครบ ${targetKm} กม. แล้ว!`);
      } else {
        showToast(`⚔️ โจมตี "${bossLabel}" +${contribKm.toFixed(2)} กม. (${nextKm.toFixed(1)}/${targetKm} กม.)`);
      }
    }
  } catch (err) {
    console.error('Error updating raid boss distance:', err);
  }
}

async function addPlayerXP(amount) {
  const addVal = Math.max(0, Math.floor(Number(amount) || 0));
  if (addVal <= 0) return;

  if (typeof grantUserXpAndSync === 'function') {
    const nextState = await grantUserXpAndSync({ bonusXp: addVal, isFairPlay: true });
    if (nextState) {
      currentProfile.xp = nextState.totalXp;
      currentProfile.level = nextState.level;
    }
    if (typeof syncLevelFrameNotifications === 'function') {
      await syncLevelFrameNotifications({ currentLevel: currentProfile.level });
    }
    return;
  }

  currentProfile.xp = Math.max(0, Math.floor(Number(currentProfile.xp) || 0)) + addVal;
  currentProfile.level = typeof calculateUserLevelState === 'function'
    ? calculateUserLevelState(currentProfile.xp).level
    : Math.max(1, Number(currentProfile.level) || 1);
  updateProfileUI();

  const uid = getCurrentUserId();
  if (uid && supabaseClient) {
    await supabaseClient.from('profiles').update({
      xp: currentProfile.xp,
      level: currentProfile.level
    }).eq('id', uid);
  }
}

function renderStrategicLandmarks() {
  if (!map || typeof mockLandmarks === 'undefined' || !Array.isArray(mockLandmarks)) return;
  if (landmarkLayerGroup) map.removeLayer(landmarkLayerGroup);
  landmarkLayerGroup = L.layerGroup();

  mockLandmarks.forEach((lm) => {
    const marker = L.marker([lm.lat, lm.lng], {
      icon: L.divIcon({ className: 'landmark-pin', html: '⭐', iconSize: [28, 28] })
    }).bindPopup(`<b>${lm.name}</b><br>ยึดพื้นที่ทับจุดนี้รับโบนัสพิเศษ!`);
    landmarkLayerGroup.addLayer(marker);
  });
  landmarkLayerGroup.addTo(map);
}

function toggleGhostMode() {
  isGhostModeActive = !isGhostModeActive;
  if (isGhostModeActive) {
    showToast('👻 เปิดโหมด Ghost (แสดงเส้นทางอ้างอิง)');
    const ghostCoords = [[13.7367, 100.5231], [13.7380, 100.5231], [13.7380, 100.5250], [13.7367, 100.5250]];
    ghostPolyline = L.polyline(ghostCoords, { color: '#9ca3af', weight: 4, dashArray: '5, 5', opacity: 0.8 }).addTo(map);
  } else {
    showToast('ปิดโหมด Ghost แล้ว');
    if (ghostPolyline && map) {
      map.removeLayer(ghostPolyline);
      ghostPolyline = null;
    }
  }
}

function filterMapTerritories(type) {
  const filterType = type || 'all';
  if (filterType === 'mine') {
    loadCapturedTerritories('mine');
    if (sponsorNodesLayerGroup && map && map.hasLayer(sponsorNodesLayerGroup)) {
      map.removeLayer(sponsorNodesLayerGroup);
    }
    showToast('👤 กำลังแสดงพื้นที่ยึดครองของคุณ');
  } else if (filterType === 'sponsors') {
    if (territoryLayerGroup && map && map.hasLayer(territoryLayerGroup)) {
      map.removeLayer(territoryLayerGroup);
    }
    if (typeof loadSponsorNodesOnMap === 'function') loadSponsorNodesOnMap('sponsors');
    if (typeof subscribeSponsorNodesRealtime === 'function') subscribeSponsorNodesRealtime('sponsors');
    showToast('🏪 กำลังแสดงป้อมปราการร้านค้าและสปอนเซอร์');
  } else if (filterType === 'boss') {
    if (territoryLayerGroup && map && map.hasLayer(territoryLayerGroup)) {
      map.removeLayer(territoryLayerGroup);
    }
    if (typeof loadSponsorNodesOnMap === 'function') loadSponsorNodesOnMap('boss');
    if (typeof subscribeSponsorNodesRealtime === 'function') subscribeSponsorNodesRealtime('boss');
    showToast('👑 กำลังแสดงจุด Raid Boss บนแผนที่');
  } else {
    loadCapturedTerritories('all');
    if (typeof loadSponsorNodesOnMap === 'function') loadSponsorNodesOnMap('all');
    if (typeof subscribeSponsorNodesRealtime === 'function') subscribeSponsorNodesRealtime('all');
    showToast('🗺️ กำลังแสดงแผนที่ทั้งหมด');
  }
}

async function loadCapturedTerritories(filterMode = 'all') {
  if (!map || !supabaseClient) return;

  if (!territoryLayerGroup) territoryLayerGroup = L.layerGroup();
  else territoryLayerGroup.clearLayers();
  if (!map.hasLayer(territoryLayerGroup)) territoryLayerGroup.addTo(map);

  try {
    let query = supabaseClient.from('journeys').select('*').eq('is_captured', true);
    const uid = getCurrentUserId();
    if (filterMode === 'mine' && uid) query = query.eq('user_id', uid);

    const { data: territories, error } = await query;
    if (error || !territories) return;

    territories.forEach((item) => {
      if (item.path_coordinates && item.path_coordinates.length > 2) {
        L.polygon(item.path_coordinates, {
          color: '#16a34a', fillColor: '#22c55e', fillOpacity: 0.35, weight: 2
        }).addTo(territoryLayerGroup);
      }
    });
  } catch (err) {
    console.error(err);
  }
}

function startTracking() {
  isTracking = true;
  isPaused = false;
  pauseStartedAt = null;
  pausedDurationMs = 0;
  startTime = Date.now();
  startTimeISO = new Date().toISOString();
  totalDistance = 0;
  lastPosition = null;
  steps = 0;
  pathCoordinates = [];
  startingPoint = null;
  isCapturedSuccess = false;

  if (typeof resetAntiCheatState === 'function') resetAntiCheatState();
  if (routePolyline && map) {
    map.removeLayer(routePolyline);
    routePolyline = null;
  }

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'STOP';
    startBtn.classList.add('tracking');
  }

  timerInterval = setInterval(updateStats, 1000);

  if (navigator.geolocation) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => processNewCoordinate(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
      (err) => console.log('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 1000, distanceFilter: 1 }
    );
  }
}

function stopTracking() {
  if (isTracking && !isPaused) {
    isPaused = true;
    pauseStartedAt = Date.now();
  }
  isTracking = false;
  clearInterval(timerInterval);
  timerInterval = null;
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'KAOKHET';
    startBtn.classList.remove('tracking');
  }

  populateSummaryModalFromMetrics(getCurrentSessionMetrics());
  openTopLayer('summary-modal', 'flex');
}

function resetModal() {
  closeTopLayer('summary-modal');
  closeTopLayer('share-modal');

  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  isTracking = false;
  isPaused = false;
  pauseStartedAt = null;
  pausedDurationMs = 0;

  totalDistance = 0;
  steps = 0;
  elevationGain = 0;
  lastAltitude = null;
  startTime = null;
  startTimeISO = null;
  lastPosition = null;
  startingPoint = null;
  pathCoordinates = [];
  isCapturedSuccess = false;

  clearLiveSensorSamplesIfConnected();

  if (routePolyline && map) {
    map.removeLayer(routePolyline);
    routePolyline = null;
  }

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'KAOKHET';
    startBtn.classList.remove('tracking');
  }

  updateStats();
  showToast('🗑️ รีเซ็ตข้อมูลเรียบร้อย');
}

function resumeTracking() {
  closeTopLayer('summary-modal');
  const now = Date.now();
  if (isPaused && pauseStartedAt) {
    pausedDurationMs += Math.max(0, now - pauseStartedAt);
  }
  if (typeof resetAntiCheatSegmentAnchorForResume === 'function') {
    resetAntiCheatSegmentAnchorForResume();
  }
  isPaused = false;
  pauseStartedAt = null;
  lastPosition = null; // รอพิกัดใหม่หลังพัก เพื่อกันเส้นกระโดด

  isTracking = true;
  startTime = startTime || now;
  timerInterval = setInterval(updateStats, 1000);

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'STOP';
    startBtn.classList.add('tracking');
  }

  if (navigator.geolocation && watchId === null) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => processNewCoordinate(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
      (err) => console.log('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 1000, distanceFilter: 1 }
    );
  }
  showToast('▶️ ดำเนินกิจกรรมต่อ...');
}

async function openShareModal() {
  closeTopLayer('summary-modal');
  const success = await executeDatabaseInsert();
  if (!success) return;
  if (typeof openStudioModal === 'function') openStudioModal();
}

function finishActivity() {
  closeTopLayer('share-modal');
  resetModal();
}

function openSummaryModal() {
  populateSummaryModalFromMetrics(getCurrentSessionMetrics());
  openTopLayer('summary-modal', 'flex');
}

// ==========================================
// 📱 Navigation & Screen Loaders
// ==========================================
function switchScreen(screenId) {
  if (screenId !== 'screen-map' && typeof hideAvatarInfoCard === 'function') hideAvatarInfoCard();
  const targetScreen = document.getElementById(screenId);
  if (!targetScreen) return;

  document.querySelectorAll('.page').forEach((p) => {
    p.classList.remove('active');
    if (p.id === 'screen-map' || p.id === 'screen-auth') p.style.display = 'none';
  });
  targetScreen.classList.add('active');
  if (targetScreen.id === 'screen-map') targetScreen.style.display = '';
  else if (targetScreen.id === 'screen-auth') targetScreen.style.display = 'flex';

  document.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
  const navBtn = document.querySelector(`[data-screen="${screenId}"]`);
  if (navBtn) navBtn.classList.add('active');

  if (screenId === 'screen-map' && map) setTimeout(() => map.invalidateSize(), 200);
  if (screenId === 'screen-history') loadHistoryData();
  if (screenId === 'screen-leaderboard' && typeof switchClanSectionTab === 'function') {
    switchClanSectionTab('leaderboard');
  }
  if (screenId === 'screen-profile') {
    updateProfileUI();
    runProfileModuleDataSafe();
    const activePanel = window.kaokhetDeviceSettingsPanel || kaokhetSettingsPanelInstance;
    if (activePanel && typeof activePanel.loadDevicesList === 'function') activePanel.loadDevicesList();
  }
}

const _historyItemsCache = [];

async function loadHistoryData() {
  const container = document.getElementById('history-list-container');
  const uid = getCurrentUserId();
  if (!container || !supabaseClient || !uid) return;

  container.innerHTML = '<div style="text-align:center; color:#9ca3af; padding:30px 0;">⏳ กำลังโหลดประวัติจากคลาวด์...</div>';

  try {
    const { data: journeys, error } = await supabaseClient
      .from('journeys')
      .select('*')
      .eq('user_id', uid)
      .order('started_at', { ascending: false });

    if (error || !journeys || journeys.length === 0) {
      container.innerHTML = '<div style="text-align:center; color:#9ca3af; padding:40px 0;">ยังไม่มีประวัติการเดินทาง</div>';
      return;
    }

    _historyItemsCache.length = 0;
    let totalDistMeters = 0;
    let totalStepsCount = 0;
    let totalCapturedCount = 0;
    let html = '';

    journeys.forEach((item, idx) => {
      _historyItemsCache.push(item);
      const distKm = (item.distance_meters / 1000) || 0;
      const stepVal = item.steps || 0;
      totalDistMeters += item.distance_meters || 0;
      totalStepsCount += stepVal;
      if (item.is_captured) totalCapturedCount++;

      const dateObj = new Date(item.started_at);
      const dateStr = dateObj.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
      const timeStr = dateObj.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

      const badge = item.is_captured
        ? `<span style="background:#dcfce7; color:#15803d; font-size:11px; padding:3px 8px; border-radius:12px; font-weight:600;">👑 ยึดพื้นที่สำเร็จ</span>`
        : `<span style="background:#f3f4f6; color:#6b7280; font-size:11px; padding:3px 8px; border-radius:12px;">🚶 บันทึกการเดิน</span>`;

      html += `
        <div style="background:#fff; border-radius:16px; padding:16px; margin-bottom:12px; box-shadow:0 2px 10px rgba(0,0,0,0.03); border:1px solid #f3f4f6;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <div><span style="font-size:14px; font-weight:700; color:#1f2937;">📅 ${dateStr}</span><span style="font-size:12px; color:#9ca3af; margin-left:6px;">${timeStr} น.</span></div>
            ${badge}
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; background:#f9fafb; padding:10px; border-radius:12px; text-align:center; margin-bottom:10px;">
            <div><div style="font-size:10px; color:#6b7280;">ระยะทาง</div><div style="font-size:14px; font-weight:700; color:#1f2937;">${distKm.toFixed(2)} กม.</div></div>
            <div><div style="font-size:10px; color:#6b7280;">ก้าวเดิน</div><div style="font-size:14px; font-weight:700; color:#1f2937;">${stepVal.toLocaleString()}</div></div>
            <div><div style="font-size:10px; color:#6b7280;">เพซเฉลี่ย</div><div style="font-size:14px; font-weight:700; color:#16a34a;">${item.pace || '—'}</div></div>
          </div>
          <button type="button" data-history-idx="${idx}" class="kk-history-share-btn"
            style="width:100%; padding:8px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:10px; font-size:12px; font-weight:700; cursor:pointer;">
            📸 สร้างการ์ดภาพแชร์สถิติรอบนี้
          </button>
        </div>
      `;
    });

    const elDist = document.getElementById('total-stat-distance');
    const elSteps = document.getElementById('total-stat-steps');
    const elCap = document.getElementById('total-stat-captured');
    if (elDist) elDist.textContent = (totalDistMeters / 1000).toFixed(2) + ' กม.';
    if (elSteps) elSteps.textContent = totalStepsCount.toLocaleString();
    if (elCap) elCap.textContent = totalCapturedCount + ' โซน';

    container.innerHTML = html;
    container.querySelectorAll('.kk-history-share-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-history-idx'));
        const item = _historyItemsCache[idx];
        if (item && typeof openHistoryShareModal === 'function') openHistoryShareModal(item);
      });
    });

    if (typeof loadAndSyncWeeklyCaptureQuest === 'function') {
      await loadAndSyncWeeklyCaptureQuest(journeys);
    }
  } catch (err) {
    console.error('loadHistoryData error:', err);
    container.innerHTML = '<div style="text-align:center; color:#ef4444; padding:20px;">❌ โหลดข้อมูลประวัติไม่สำเร็จ</div>';
  }
}

// ==========================================
// 📱 Safe Initialization & Event Binding
// ==========================================
let _KaoKhetAppInitialized = false;

function initKaoKhetApp() {
  if (_KaoKhetAppInitialized) return;
  _KaoKhetAppInitialized = true;

  armSplashSafetyTimeout(7000);
  setSplashStatus('กำลังเริ่มต้นระบบ...');
  ensureSensorSystemBound();

  if (typeof initMusicSystem === 'function') initMusicSystem();
  initBottomSheetGestures();
  initSideModeMenu();
  restoreSessionOnLoad();

  const authSignUpBtn = document.getElementById('auth-signup-btn');
  if (authSignUpBtn) authSignUpBtn.addEventListener('click', handleAuthSignUp);

  const btnLoc = document.getElementById('btn-location');
  if (btnLoc) btnLoc.addEventListener('click', locateUser);

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (isTracking) stopTracking();
      else startTracking();
    });
  }

  const modalReset = document.getElementById('modal-reset');
  if (modalReset) modalReset.addEventListener('click', (e) => { e.preventDefault(); resetModal(); });

  const modalResume = document.getElementById('modal-resume');
  if (modalResume) modalResume.addEventListener('click', (e) => { e.preventDefault(); resumeTracking(); });

  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      e.currentTarget.blur();
      const screenId = item.getAttribute('data-screen');
      if (screenId) switchScreen(screenId);

      document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
      item.classList.add('active');

      const icon = item.querySelector('.nav-icon');
      if (icon) {
        icon.style.transform = 'scale(1.25)';
        setTimeout(() => {
          icon.style.transform = item.classList.contains('active') ? 'scale(1.12)' : '';
        }, 150);
      }
    });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initKaoKhetApp);
} else {
  initKaoKhetApp();
}

// ============================================================================
// 🎯 ระบบภารกิจรายสัปดาห์: ยึดพื้นที่สะสม 5,000 ตร.ม.
// ============================================================================
const WEEKLY_CAPTURE_QUEST_CONFIG = {
  targetSqm: 5000,
  rewardPoints: 50,
  rewardXp: 100
};

function getWeeklyQuestPeriodInfo() {
  const now = new Date();
  const thaiNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const dayOfWeek = thaiNow.getDay();
  const diffToMonday = (dayOfWeek + 6) % 7;

  const monday = new Date(thaiNow);
  monday.setDate(thaiNow.getDate() - diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const pad = (n) => String(n).padStart(2, '0');
  const weekKey = `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
  const startUtcIso = `${weekKey}T00:00:00+07:00`;
  const endUtcIso = `${sunday.getFullYear()}-${pad(sunday.getMonth() + 1)}-${pad(sunday.getDate())}T23:59:59+07:00`;

  return { weekKey, startUtcIso, endUtcIso };
}

function calculatePolygonAreaSqm(coords) {
  if (!Array.isArray(coords) || coords.length < 3) return 0;

  const validPts = coords
    .filter((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
    .map((pt) => [Number(pt[0]), Number(pt[1])]);

  if (validPts.length < 3) return 0;

  const earthRadius = 6378137;
  const rad = Math.PI / 180;
  const refLat = validPts.reduce((sum, p) => sum + p[0], 0) / validPts.length;
  const cosLat = Math.cos(refLat * rad);

  let area2 = 0;
  for (let i = 0; i < validPts.length; i++) {
    const [lat1, lng1] = validPts[i];
    const [lat2, lng2] = validPts[(i + 1) % validPts.length];

    const x1 = lng1 * rad * earthRadius * cosLat;
    const y1 = lat1 * rad * earthRadius;
    const x2 = lng2 * rad * earthRadius * cosLat;
    const y2 = lat2 * rad * earthRadius;

    area2 += (x1 * y2 - x2 * y1);
  }

  return Math.max(0, Math.round(Math.abs(area2) / 2));
}

async function loadAndSyncWeeklyCaptureQuest(prefetchedJourneys = null) {
  const container = document.getElementById('quest-list-container');
  const uid = getCurrentUserId();
  if (!supabaseClient || !uid) return;

  const { weekKey, startUtcIso, endUtcIso } = getWeeklyQuestPeriodInfo();

  try {
    let weeklyCapturedJourneys = [];

    if (Array.isArray(prefetchedJourneys)) {
      const startMs = Date.parse(startUtcIso);
      const endMs = Date.parse(endUtcIso);
      weeklyCapturedJourneys = prefetchedJourneys.filter((j) => {
        if (!j || !j.is_captured) return false;
        const tsMs = Date.parse(j.ended_at || j.started_at || '');
        return Number.isFinite(tsMs) && tsMs >= startMs && tsMs <= endMs;
      });
    } else {
      const { data, error } = await supabaseClient
        .from('journeys')
        .select('id, path_coordinates, is_captured, started_at, ended_at')
        .eq('user_id', uid)
        .eq('is_captured', true)
        .gte('started_at', startUtcIso)
        .lte('started_at', endUtcIso);

      if (!error && Array.isArray(data)) weeklyCapturedJourneys = data;
    }

    let totalCapturedSqm = 0;
    weeklyCapturedJourneys.forEach((trip) => {
      totalCapturedSqm += calculatePolygonAreaSqm(trip.path_coordinates);
    });

    const targetSqm = WEEKLY_CAPTURE_QUEST_CONFIG.targetSqm;
    let isCompleted = totalCapturedSqm >= targetSqm;
    let isRewardClaimed = false;

    if (isCompleted) {
      const { data: claimRes, error: claimErr } = await supabaseClient
        .rpc('claim_weekly_capture_quest', { p_week_key: weekKey });

      if (!claimErr && claimRes) {
        totalCapturedSqm = Number(claimRes.total_captured_sqm) || totalCapturedSqm;
        isCompleted = Boolean(claimRes.is_completed);
        isRewardClaimed = Boolean(claimRes.is_claimed);

        if (claimRes.awarded_now) {
          const { data: freshProfile } = await supabaseClient
            .from('profiles')
            .select('points, xp, level')
            .eq('id', uid)
            .maybeSingle();

          if (freshProfile && typeof currentProfile === 'object' && currentProfile) {
            currentProfile.points = Number(freshProfile.points) || 0;
            currentProfile.xp = Number(freshProfile.xp) || 0;
            currentProfile.level = Number(freshProfile.level) || 1;
          }

          updateProfileUI();
          if (typeof syncLevelFrameNotifications === 'function') {
            await syncLevelFrameNotifications({ currentLevel: currentProfile.level });
          }
          showToast(
            `🎉 สำเร็จภารกิจสัปดาห์! ยึดพื้นที่ครบ ${targetSqm.toLocaleString()} ตร.ม. รับ +${claimRes.reward_points} Points และ +${claimRes.reward_xp} XP!`
          );
        }
      } else if (claimErr) {
        console.error('claim_weekly_capture_quest error:', claimErr);
      }
    }

    const progressPct = Math.min(100, Math.round((totalCapturedSqm / targetSqm) * 100));

    if (container) {
      const badgeHtml = isCompleted
        ? `<span style="background:#dcfce7; color:#15803d; font-size:11px; padding:4px 10px; border-radius:12px; font-weight:700; white-space:nowrap;">${isRewardClaimed ? '✅ สำเร็จแล้ว' : '✅ ครบเป้า'}</span>`
        : `<span style="background:#fef3c7; color:#b45309; font-size:11px; padding:4px 10px; border-radius:12px; font-weight:600; white-space:nowrap;">กำลังทำ (${progressPct}%)</span>`;

      container.innerHTML = `
        <div style="background:#fff; padding:14px 16px; border-radius:14px; margin-bottom:10px; box-shadow:0 2px 8px rgba(0,0,0,0.04); border:1px solid ${isCompleted ? '#86efac' : '#f3f4f6'};">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
            <div>
              <div style="font-size:14px; font-weight:700; color:#1f2937;">
                วิ่งยึดพื้นที่สะสม ${targetSqm.toLocaleString()} ตร.ม. <span style="font-size:11px; font-weight:600; color:#6b7280;">(รายสัปดาห์)</span>
              </div>
              <div style="font-size:12px; color:#16a34a; font-weight:600; margin-top:2px;">
                รางวัล: +${WEEKLY_CAPTURE_QUEST_CONFIG.rewardPoints} Points / +${WEEKLY_CAPTURE_QUEST_CONFIG.rewardXp} XP
              </div>
            </div>
            ${badgeHtml}
          </div>

          <div style="margin-top:10px;">
            <div style="display:flex; justify-content:space-between; font-size:11px; color:#4b5563; margin-bottom:4px;">
              <span>พื้นที่สะสมสัปดาห์นี้ (${weeklyCapturedJourneys.length} รอบ)</span>
              <span style="font-weight:700; color:${isCompleted ? '#16a34a' : '#1f2937'};">
                ${totalCapturedSqm.toLocaleString()} / ${targetSqm.toLocaleString()} ตร.ม.
              </span>
            </div>
            <div style="width:100%; height:7px; background:#f3f4f6; border-radius:999px; overflow:hidden;">
              <div style="width:${progressPct}%; height:100%; background:${isCompleted ? '#22c55e' : 'linear-gradient(90deg, #f59e0b, #22c55e)'}; border-radius:999px; transition:width 0.3s ease;"></div>
            </div>
          </div>
        </div>
      `;
    }
  } catch (err) {
    console.error('loadAndSyncWeeklyCaptureQuest error:', err);
  }
}