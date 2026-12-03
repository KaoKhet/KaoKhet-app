// ==========================================
// ⚡ Supabase Client & Global State
// ==========================================
const SUPABASE_URL = 'https://gnkfvgikmbbudvkblcnx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_y7mJl9_LvLkKPOrInpoucg_BN7xR3UI';

let supabaseClient = null;
if (window.supabase) {
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

let currentUser = null;
let currentClan = localStorage.getItem('strive_clan') || 'none';
let currentProfile = {
  clan: currentClan,
  points: 0,
  xp: 0,
  level: 1
};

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
  targetElement.style.zIndex = globalZIndexCounter;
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

async function handleAuthLogin(e) {
  e.preventDefault();
  const email = document.getElementById('auth-email')?.value.trim() || '';
  const password = document.getElementById('auth-password')?.value.trim() || '';
  const rawDisplayName = document.getElementById('auth-display-name')?.value.trim() || '';

  if (!supabaseClient) {
    showToast('❌ ไม่พบการเชื่อมต่อฐานข้อมูล Supabase');
    return;
  }

  try {
    let { data: signInData, error: signInError } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (!signInError && signInData?.user) {
      await initUserProfile(signInData.user, rawDisplayName);
      loginSuccess(signInData.user.email);
      return;
    }

    const signUpPayload = { email, password };
    if (rawDisplayName) {
      signUpPayload.options = {
        data: { display_name: rawDisplayName }
      };
    }

    const { data: signUpData, error: signUpError } = await supabaseClient.auth.signUp(signUpPayload);
    if (signUpError) {
      showToast('❌ ล็อกอินหรือสมัครสมาชิกไม่สำเร็จ: ' + signUpError.message);
      return;
    }

    if (signUpData?.user && signUpData?.session) {
      await initUserProfile(signUpData.user, rawDisplayName);
      loginSuccess(signUpData.user.email);
    } else if (signUpData?.user) {
      showToast('📩 สมัครสมาชิกแล้ว กรุณายืนยันอีเมลก่อนเข้าสู่ระบบครับ');
    }
  } catch (err) {
    showToast('❌ เกิดข้อผิดพลาดในการเชื่อมต่อระบบสมาชิก');
  }
}

async function initUserProfile(user, preferredDisplayName = '') {
  currentUser = user;

  const { data } = await supabaseClient
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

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
    const { data: inserted } = await supabaseClient
      .from('profiles')
      .upsert(newProfile, { onConflict: 'id' })
      .select()
      .maybeSingle();
    currentProfile = inserted || newProfile;
  } else {
    currentProfile = data;
    if ((preferredDisplayName || '').trim() && !data.display_name) {
      await supabaseClient
        .from('profiles')
        .update({ display_name: preferredDisplayName.trim() })
        .eq('id', user.id);
      currentProfile.display_name = preferredDisplayName.trim();
    }
  }

  if (typeof initClanSystem === 'function') {
    await initClanSystem();
  }
  updateProfileUI();
  if (typeof loadMyCoupons === 'function') {
    await loadMyCoupons(currentUser?.id);
  }
  if (typeof loadPrivacyZoneFromSupabase === 'function') {
    await loadPrivacyZoneFromSupabase();
  }
}

async function restoreSessionOnLoad() {
  if (!supabaseClient || !supabaseClient.auth) return;

  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session?.user) {
      const authScreen = document.getElementById('screen-auth');
      if (authScreen) authScreen.style.display = 'none';

      await initUserProfile(session.user);
      loginSuccess(session.user.email);
    }
  } catch (err) {
    console.error('Error restoring session:', err);
  }
}

function updateProfileUI() {
  const lvlEl = document.getElementById('profile-level-display');
  const xpEl = document.getElementById('profile-xp-display');
  const pointsEl = document.getElementById('user-points-val');
  const sponsorPointsEl = document.getElementById('sponsor-user-points');
  const detailPoints = document.getElementById('detail-points');

  if (lvlEl) lvlEl.textContent = `🔰 เลเวล ${currentProfile.level}: เจ้าเมืองผู้ชำนาญการ`;
  if (xpEl) xpEl.textContent = `⭐ สะสม ${currentProfile.xp} / ${currentProfile.level * 200} XP`;
  if (pointsEl) pointsEl.textContent = `${(currentProfile.points || 0).toLocaleString()} Points`;
  if (sponsorPointsEl) sponsorPointsEl.textContent = `${(currentProfile.points || 0).toLocaleString()} Points`;
  if (detailPoints) detailPoints.textContent = `${(currentProfile.points || 0).toLocaleString()} คะแนน`;

  if (typeof loadProfileModuleData === 'function') {
    loadProfileModuleData();
  }

  if (typeof syncUserClanSummaryBanner === 'function') {
    syncUserClanSummaryBanner();
  }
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

  initMap();
  if (typeof loadProfileModuleData === 'function') {
    loadProfileModuleData();
  }

  const label = currentProfile?.display_name || emailOrName || 'ผู้ใช้งาน';
  showToast(`🎉 ยินดีต้อนรับคุณ ${label}`);
  checkTerritoryDefenseAlert();
}

async function handleLogout() {
  currentUser = null;
  currentProfile = {
    clan: currentClan,
    points: 0,
    xp: 0,
    level: 1
  };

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

  const authScreen = document.getElementById('screen-auth');
  const mapScreen = document.getElementById('screen-map');
  if (mapScreen) {
    mapScreen.classList.remove('active');
  }
  if (authScreen) {
    authScreen.style.display = 'flex';
    authScreen.classList.add('active');
  }
}

function showToast(msg) {
  const toast = document.getElementById('toast-notification');
  if (toast) {
    toast.innerText = msg;
    toast.style.display = 'block';

    if (typeof window.playUiSound === 'function') window.playUiSound('notify');

    setTimeout(() => { toast.style.display = 'none'; }, 3400);
  }
}

async function checkTerritoryDefenseAlert() {
  if (!supabaseClient || !currentUser?.id) return;

  try {
    // 1. ตรวจว่าผู้ใช้มีพื้นที่ที่ยึดครองไว้จริงหรือไม่
    const { data: myCaptured, error: myErr } = await supabaseClient
      .from('journeys')
      .select('id, path_coordinates, ended_at, started_at')
      .eq('user_id', currentUser.id)
      .eq('is_captured', true)
      .order('ended_at', { ascending: false })
      .limit(5);

    if (myErr || !Array.isArray(myCaptured) || myCaptured.length === 0) {
      return;
    }

    // 2. ตรวจการยึดพื้นที่ล่าสุดของผู้เล่นอื่นในระบบ (ช่วง 24 ชั่วโมงล่าสุด)
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentCaptures, error: otherErr } = await supabaseClient
      .from('journeys')
      .select('id, user_id, path_coordinates, ended_at, started_at')
      .eq('is_captured', true)
      .neq('user_id', currentUser.id)
      .gte('ended_at', sinceIso)
      .order('ended_at', { ascending: false })
      .limit(20);

    if (otherErr || !Array.isArray(recentCaptures) || recentCaptures.length === 0) {
      return;
    }
    // 3. ตรวจหาจุดพิกัดการยึดพื้นที่ของผู้เล่นอื่นที่อยู่ใกล้พื้นที่ที่เรายึดไว้จริง (ในระยะ 1.5 กม.)
    const myPoints = [];
    for (const row of myCaptured) {
      const coords = Array.isArray(row.path_coordinates) ? row.path_coordinates : [];
      for (const pt of coords) {
        if (Array.isArray(pt) && pt.length >= 2) {
          const lat = Number(pt[0]);
          const lng = Number(pt[1]);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            myPoints.push([lat, lng]);
          }
        }
      }
    }

    if (myPoints.length === 0 || typeof map === 'undefined' || !map || typeof map.distance !== 'function') {
      return;
    }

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

    if (!Number.isFinite(closestDistanceMeters) || closestDistanceMeters > 1500) {
      return;
    }

    if (typeof notifyTerritoryCaptureAlert === 'function') {
      await notifyTerritoryCaptureAlert({
        targetUserId: currentUser.id,
        attackerName: 'ผู้เล่นอื่น',
        distanceMeters: closestDistanceMeters,
        lat: alertCoords?.lat ?? null,
        lng: alertCoords?.lng ?? null
      });
    }

    setTimeout(() => {
      if (typeof showToast === 'function') {
        showToast(
          `⚠️ ตรวจพบการยึดพื้นที่ห่างจากโซนของคุณประมาณ ${Math.round(closestDistanceMeters)} เมตร ภายใน 24 ชม. ที่ผ่านมา!`
        );
      }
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
  if (container) {
    container.classList.toggle('is-expanded', isSheetExpanded);
  }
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

  if (handle) {
    handle.addEventListener('click', toggleBottomSheet);
  }

  let touchStartY = 0;
  let touchEndY = 0;

  panel.addEventListener('touchstart', (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      touchStartY = e.changedTouches[0].screenY;
    }
  }, { passive: true });

  panel.addEventListener('touchend', (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      touchEndY = e.changedTouches[0].screenY;
      const diff = touchStartY - touchEndY;
      if (Math.abs(diff) < 25) return;

      if (isSheetExpanded && diff < -30) {
        const isTouchingHandle = handle && handle.contains(e.target);
        const isAtTop = detailsContainer ? detailsContainer.scrollTop === 0 : true;

        if (isTouchingHandle || isAtTop) {
          applyBottomSheetState(false);
        }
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

function executeSideMode(mode) {
  activeSideMode = mode;

  if (mode === 'my-area') {
    filterMapTerritories('mine');
  } else if (mode === 'sponsors') {
    filterMapTerritories('sponsors');
  } else if (mode === 'map') {
    filterMapTerritories('all');
  } else if (mode === 'boss') {
    filterMapTerritories('boss');
  }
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

  menuItems.forEach(item => {
    const label = item.querySelector('.menu-item-label');
    const icon = item.querySelector('.menu-item-icon');
    const mode = item.getAttribute('data-mode');

    const selectThisMode = (e) => {
      e.stopPropagation();
      menuItems.forEach(i => i.classList.remove('active'));
      item.classList.add('active');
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
    loadSponsorNodesOnMap('all');
  }
  if (typeof subscribeSponsorNodesRealtime === 'function') {
    subscribeSponsorNodesRealtime('all');
  }
  if (typeof initDefaultFogOfWar === 'function') {
    initDefaultFogOfWar();
  }
  if (typeof refreshSocialAvatarsOnMap === 'function') {
    refreshSocialAvatarsOnMap();
  }
  setTimeout(() => map.invalidateSize(), 150);
}

function locateUser() {
  if (!navigator.geolocation) { alert('ไม่รองรับตำแหน่ง'); return; }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude, lng = pos.coords.longitude;
      if (map) map.setView([lat, lng], 16);
      updateUserMarker(lat, lng);
      const locText = document.getElementById('top-location-text');
      if (locText) locText.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    },
    (err) => alert('หาตำแหน่งไม่สำเร็จ: ' + err.message)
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
  if (typeof scheduleFogRefresh === 'function') {
    scheduleFogRefresh(600);
  }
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

function updateStats() {
  const distNumberText = totalDistance.toFixed(2);
  const elapsed = startTime ? Math.floor((Date.now() - startTime) / 1000) : 0;
  const timeText = formatTime(elapsed);
  const calories = Math.round(steps * 0.04);
  const avgSpeed = elapsed > 0 && totalDistance > 0
    ? `${(totalDistance / (elapsed / 3600)).toFixed(1)} กม./ชม.`
    : '— กม./ชม.';
  const paceText = computePaceText(totalDistance, elapsed);
  const cadenceVal = elapsed > 0 ? Math.round((steps / elapsed) * 60) : 0;

  const statDistEl = document.getElementById('stat-distance');
  const statTimeEl = document.getElementById('stat-time');
  const statStepsEl = document.getElementById('stat-steps');
  const statCalEl = document.getElementById('stat-cal');
  if (statDistEl) statDistEl.textContent = distNumberText;
  if (statTimeEl) statTimeEl.textContent = timeText;
  if (statStepsEl) statStepsEl.textContent = steps.toLocaleString();
  if (statCalEl) statCalEl.textContent = calories;

  const detailDistEl = document.getElementById('detail-distance');
  const detailTimeEl = document.getElementById('detail-time');
  const detailPaceEl = document.getElementById('detail-pace');
  const detailSpeedEl = document.getElementById('detail-speed');
  const detailCadenceEl = document.getElementById('detail-cadence');
  const detailStepsEl = document.getElementById('detail-steps');
  const detailCalEl = document.getElementById('detail-cal');
  const detailPointsEl = document.getElementById('detail-points');

  if (detailDistEl) detailDistEl.textContent = `${distNumberText} กม.`;
  if (detailTimeEl) detailTimeEl.textContent = timeText;
  if (detailPaceEl) detailPaceEl.textContent = paceText;
  if (detailSpeedEl) detailSpeedEl.textContent = avgSpeed;
  if (detailCadenceEl) detailCadenceEl.textContent = `${cadenceVal} spm`;
  if (detailStepsEl) detailStepsEl.textContent = `${steps.toLocaleString()} ก้าว`;
  if (detailCalEl) detailCalEl.textContent = `${calories} kcal`;
  if (detailPointsEl) detailPointsEl.textContent = `${(currentProfile.points || 0).toLocaleString()} คะแนน`;
  if (typeof updatePocketLockMetrics === 'function') {
    updatePocketLockMetrics(`${distNumberText} กม.`, timeText);
  }
}

function startTracking() {
  isTracking = true;
  startTime = Date.now();

  isTracking = true;
  startTime = Date.now();
  startTimeISO = new Date().toISOString();
  totalDistance = 0;
  lastPosition = null;
  steps = 0;
  pathCoordinates = [];
  startingPoint = null;
  isCapturedSuccess = false;

  if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }

  const startBtn = document.getElementById('start-btn');
  startBtn.textContent = 'STOP';
  startBtn.classList.add('tracking');

  timerInterval = setInterval(updateStats, 1000);

  if (navigator.geolocation) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => { processNewCoordinate(pos.coords.latitude, pos.coords.longitude); },
      (err) => console.log('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 1000, distanceFilter: 1 }
    );
  }
}

function processNewCoordinate(lat, lng) {
  updateUserMarker(lat, lng);
  const currentLatLng = [lat, lng];

  if (!startingPoint) {
    startingPoint = { lat, lng };
    L.circleMarker(currentLatLng, { color: '#3b82f6', radius: 6, fillOpacity: 0.8 })
      .addTo(map).bindPopup('จุดเริ่มต้นออกตัว 🚀');
  }

  if (lastPosition) {
    const dist = map.distance([lastPosition.lat, lastPosition.lng], currentLatLng) / 1000;
    totalDistance += dist;
    if (dist > 0.0005) {
      steps += Math.floor(dist * 1300);
    }

    if (totalDistance > 0.1 && startingPoint) {
      const distanceToStart = map.distance(currentLatLng, [startingPoint.lat, startingPoint.lng]);
      if (distanceToStart < 15 && !isCapturedSuccess) {
        isCapturedSuccess = true;
        addPlayerXP(100);
        showToast('🎉 ยินดีด้วย! คุณเดินวนครบรอบและยึดครองพื้นที่สำเร็จ! (+100 XP)');
      }
    }
  }

  lastPosition = { lat, lng };
  pathCoordinates.push(currentLatLng);

  const clanColors = { green: '#22c55e', blue: '#3b82f6', red: '#ef4444' };
  if (!routePolyline) {
    routePolyline = L.polyline(pathCoordinates, { color: clanColors[currentClan] || '#22c55e', weight: 5, opacity: 0.8 }).addTo(map);
  } else {
    routePolyline.setLatLngs(pathCoordinates);
  }

  map.setView(currentLatLng, map.getZoom());
}

async function contributeDistanceToRaidBoss(distKm) {
  if (!supabaseClient || !currentUser || !(distKm > 0)) return;

  try {
    const todayKey = new Date().toISOString().slice(0, 10);
    const { data: raidBosses, error } = await supabaseClient
      .from('campaigns')
      .select('id, title, boss_name, current_distance_km, target_distance_km, min_distance_km, checked_in_at, defeated_at, is_raid_boss, campaign_type, is_active')
      .eq('is_active', true)
      .or('is_raid_boss.eq.true,campaign_type.eq.raid_boss');

    if (error || !raidBosses || raidBosses.length === 0) return;

    for (const boss of raidBosses) {
      const checkedKey = `checked_node_${currentUser.id}_${boss.id}_${todayKey}`;
      const hasCheckedIn = Boolean(localStorage.getItem(checkedKey)) || Boolean(boss.checked_in_at);
      if (!hasCheckedIn) continue;

      const targetKm = Number(boss.target_distance_km) > 0 ? Number(boss.target_distance_km) : 10;
      const currentKm = Number(boss.current_distance_km) || 0;
      if (currentKm >= targetKm) continue;

      const nextKm = Number(Math.min(targetKm, currentKm + distKm).toFixed(3));
      const isNowDefeated = nextKm >= targetKm;
      const updatePayload = { current_distance_km: nextKm };
      if (isNowDefeated && !boss.defeated_at) {
        updatePayload.defeated_at = new Date().toISOString();
      }

      const { error: updateErr } = await supabaseClient
        .from('campaigns')
        .update(updatePayload)
        .eq('id', boss.id);

      if (!updateErr) {
        const playerContribKey = `raid_contrib_${currentUser.id}_${boss.id}_${todayKey}`;
        const prevPlayerKm = Number(localStorage.getItem(playerContribKey) || 0);
        localStorage.setItem(playerContribKey, (prevPlayerKm + distKm).toFixed(3));

        const bossLabel = boss.boss_name || boss.title || 'บอสประจำแมพ';
        if (isNowDefeated) {
          if (!boss.defeated_at && typeof recordCampaignDefeatedTimestamp === 'function') {
            await recordCampaignDefeatedTimestamp(boss.id);
          }
          showToast(`🏆 ร่วมพิชิต "${bossLabel}" สำเร็จครบ ${targetKm} กม. แล้ว!`);
        } else {
          showToast(`⚔️ โจมตี "${bossLabel}" +${distKm.toFixed(2)} กม. (${nextKm.toFixed(1)}/${targetKm} กม.)`);
        }
      }
    }
  } catch (err) {
    console.error('Error updating raid boss distance:', err);
  }
}

async function addPlayerXP(amount) {
  currentProfile.xp += amount;
  currentProfile.level = Math.floor(currentProfile.xp / 200) + 1;
  updateProfileUI();

  if (currentUser && supabaseClient) {
    await supabaseClient.from('profiles').update({
      xp: currentProfile.xp,
      level: currentProfile.level
    }).eq('id', currentUser.id);
  }
}

function renderStrategicLandmarks() {
  if (!map) return;
  if (landmarkLayerGroup) map.removeLayer(landmarkLayerGroup);
  landmarkLayerGroup = L.layerGroup();

  mockLandmarks.forEach(lm => {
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
    if (ghostPolyline) { map.removeLayer(ghostPolyline); ghostPolyline = null; }
  }
}

function filterMapTerritories(type) {
  const filterType = type || 'all';
  if (filterType === 'mine') {
    loadCapturedTerritories('mine');
    if (sponsorNodesLayerGroup && map) map.removeLayer(sponsorNodesLayerGroup);
    showToast('👤 กำลังแสดงพื้นที่ยึดครองของคุณ');
  } else if (filterType === 'sponsors') {
    if (territoryLayerGroup && map) map.removeLayer(territoryLayerGroup);
    if (typeof loadSponsorNodesOnMap === 'function') loadSponsorNodesOnMap('sponsors');
    if (typeof subscribeSponsorNodesRealtime === 'function') subscribeSponsorNodesRealtime('sponsors');
    showToast('🏪 กำลังแสดงป้อมปราการร้านค้าและสปอนเซอร์');
  } else if (filterType === 'boss') {
    if (territoryLayerGroup && map) map.removeLayer(territoryLayerGroup);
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

  if (!territoryLayerGroup) {
    territoryLayerGroup = L.layerGroup();
  } else {
    territoryLayerGroup.clearLayers();
  }
  if (!map.hasLayer(territoryLayerGroup)) {
    territoryLayerGroup.addTo(map);
  }

  try {
    let query = supabaseClient
      .from('journeys')
      .select('*')
      .eq('is_captured', true);

    if (filterMode === 'mine' && currentUser?.id) {
      query = query.eq('user_id', currentUser.id);
    }

    const { data: territories, error } = await query;
    if (error || !territories) return;

    territories.forEach((item) => {
      if (item.path_coordinates && item.path_coordinates.length > 2) {
        L.polygon(item.path_coordinates, {
          color: '#16a34a', fillColor: '#22c55e', fillOpacity: 0.35, weight: 2
        }).addTo(territoryLayerGroup);
      }
    });
  } catch (err) { console.error(err); }
}

// 📋 1. กด Stop: แค่หยุดเวลาและเปิด Summary Modal (ยังไม่ INSERT ลง DB)
function stopTracking() {
  isTracking = false;
  clearInterval(timerInterval);
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'KAOKHET';
    startBtn.classList.remove('tracking');
  }

  const elapsed = startTime ? Math.floor((Date.now() - startTime) / 1000) : 0;
  const distNum = typeof totalDistance !== 'undefined' ? Number(totalDistance) || 0 : 0;
  const distKm = distNum.toFixed(2);
  const paceStr = computePaceText(distNum, elapsed);
  const stepsVal = typeof steps !== 'undefined' ? Number(steps) || 0 : 0;
  const calVal = Math.round(stepsVal * 0.04);
  const cadenceVal = elapsed > 0 ? Math.round((stepsVal / elapsed) * 60) : 0;
  const heartVal = typeof avgHeartRate !== 'undefined' ? avgHeartRate : 0;

  const elDist = document.getElementById('summary-distance');
  if (elDist) elDist.textContent = `${distKm} กม.`;

  const elTime = document.getElementById('summary-time');
  if (elTime) elTime.textContent = formatTime(elapsed);

  const elPace = document.getElementById('summary-pace');
  if (elPace) elPace.textContent = paceStr;

  const elSteps = document.getElementById('summary-steps');
  if (elSteps) elSteps.textContent = stepsVal.toLocaleString();

  const elCal = document.getElementById('summary-calories');
  if (elCal) elCal.textContent = `${calVal} kcal`;

  const elCadence = document.getElementById('summary-cadence');
  if (elCadence) elCadence.textContent = `${cadenceVal} spm`;

  const elHeart = document.getElementById('summary-heart');
  if (elHeart) elHeart.textContent = `${heartVal} bpm`;

  if (typeof openTopLayer === 'function') {
    openTopLayer('summary-modal', 'flex');
  }
}

// 🗑️ ปุ่มรีเซ็ตทิ้งเริ่มต้นใหม่ (ล้างข้อมูลทั้งหมด ไม่บันทึก)
function resetModal() {
  closeTopLayer('summary-modal');
  closeTopLayer('share-modal');
  totalDistance = 0;
  steps = 0;
  startTime = null;
  startTimeISO = null;
  lastPosition = null;
  startingPoint = null;
  pathCoordinates = [];
  isCapturedSuccess = false;

  if (routePolyline) {
    map.removeLayer(routePolyline);
    routePolyline = null;
  }
  updateStats();
  showToast('🗑️ รีเซ็ตข้อมูลเรียบร้อย');
}

// ▶️ ปุ่มไปต่อ (Resume): วิ่งต่อจากเดิม ไม่บันทึกและไม่ลบข้อมูล
function resumeTracking() {
  closeTopLayer('summary-modal');
  isTracking = true;
  startTime = startTime || Date.now();
  timerInterval = setInterval(updateStats, 1000);

  const startBtn = document.getElementById('start-btn');
  if (startBtn) {
    startBtn.textContent = 'STOP';
    startBtn.classList.add('tracking');
  }

  if (navigator.geolocation && watchId === null) {
    watchId = navigator.geolocation.watchPosition(
      (pos) => { processNewCoordinate(pos.coords.latitude, pos.coords.longitude); },
      (err) => console.log('GPS error:', err.message),
      { enableHighAccuracy: true, maximumAge: 1000, distanceFilter: 1 }
    );
  }
  showToast('▶️ ดำเนินกิจกรรมต่อ...');
}

// 💾 บันทึกข้อมูลลง Supabase เมื่อกดปุ่มจาก Summary Modal (พร้อม Debug Log + กันโกง + พอยต์/XP/แคลน)
async function executeDatabaseInsert() {
  console.log("🚀 [DEBUG] เริ่มต้นกระบวนการบันทึกข้อมูลลง Supabase...");

  if (!supabaseClient || !currentUser) {
    console.warn("⚠️ [DEBUG] ไม่พบ Supabase Client หรือ User ที่ล็อกอิน");
    showToast('⚠️ กรุณาล็อกอินก่อนบันทึกข้อมูล');
    return false;
  }

  const currentDistKm = typeof totalDistance !== 'undefined' ? Number(totalDistance) || 0 : 0;
  const distanceInMeters = Math.round(currentDistKm * 1000);
  const stepsVal = typeof steps !== 'undefined' ? Number(steps) || 0 : 0;
  const calories = Math.round(stepsVal * 0.04);
  const elapsed = startTime ? Math.floor((Date.now() - startTime) / 1000) : 0;

  console.log("📊 [DEBUG] สถิติที่จะบันทึก:", { currentDistKm, distanceInMeters, stepsVal, calories, elapsed });

  // 1. ประเมินกันโกงก่อนบันทึกข้อมูลและจ่ายรางวัลทุกประเภท
  const fairPlay = typeof evaluateJourneyFairPlay === 'function'
    ? evaluateJourneyFairPlay({
      distanceKm: currentDistKm,
      elapsedSec: elapsed,
      stepsCount: stepsVal
    })
    : { passed: true, flags: [], reasons: [], logSummary: null };

  const rawCaptured = typeof isCapturedSuccess !== 'undefined' ? Boolean(isCapturedSuccess) : false;
  const effectiveCaptured = fairPlay.passed ? rawCaptured : false;

  let paceDbStr = '0:00';
  if (currentDistKm > 0.01 && elapsed > 0) {
    const paceTotalSec = elapsed / currentDistKm;
    const paceMin = Math.floor(paceTotalSec / 60);
    const paceSec = Math.floor(paceTotalSec % 60).toString().padStart(2, '0');
    paceDbStr = `${paceMin}:${paceSec}`;
  }
  const cadenceVal = elapsed > 0 ? Math.round((stepsVal / elapsed) * 60) : 0;

  const endedAtISO = new Date().toISOString();
  const tripData = {
    user_id: currentUser.id,
    started_at: startTimeISO || endedAtISO,
    ended_at: endedAtISO,
    distance_meters: distanceInMeters,
    steps: stepsVal,
    calories: calories,
    pace: paceDbStr,
    cadence: cadenceVal,
    elevation_gain: 0,
    avg_heart_rate: 125,
    path_coordinates: typeof pathCoordinates !== 'undefined' ? [...pathCoordinates] : [],
    is_captured: effectiveCaptured,
    activity_title: effectiveCaptured
      ? 'วิ่งยึดพื้นที่สำเร็จ 👑'
      : 'วิ่งออกกำลังกายทั่วไป 🏃'
  };

  console.log("📦 [DEBUG] Payload ที่ส่งเข้าตาราง journeys:", tripData);

  try {
    const { data, error } = await supabaseClient
      .from('journeys')
      .insert([tripData])
      .select();

    if (error) {
      console.error('❌ [DEBUG] Supabase insert error:', error);
      showToast('❌ บันทึกไม่สำเร็จ: ' + error.message);
      return false;
    }

    console.log('✅ [DEBUG] บันทึกสำเร็จ ได้รับข้อมูลตอบกลับ:', data);

    // 2. จ่ายพอยต์แลกรางวัล (คุมเพดานรายวัน)
    if (typeof grantRewardPointsAndSync === 'function') {
      await grantRewardPointsAndSync({
        distanceKm: currentDistKm,
        isCaptured: effectiveCaptured,
        isFairPlay: fairPlay.passed
      });
    }

    // 3. จ่าย XP ผู้เล่นผ่าน profileModule.js (ยึดระบบ Lv.1-50 เป็นหลัก ไม่ตีกับสูตรเดิม)
    if (typeof grantUserXpAndSync === 'function') {
      await grantUserXpAndSync({
        distanceMeters: distanceInMeters,
        steps: stepsVal,
        isCaptured: effectiveCaptured,
        isFairPlay: fairPlay.passed
      });
    } else if (typeof addPlayerXP === 'function' && fairPlay.passed) {
      await addPlayerXP(Math.floor(currentDistKm * 50));
    }

    // 4. จ่ายแต้มสงครามแคลนและ XP แคลน
    if (typeof recordClanWarContribution === 'function') {
      await recordClanWarContribution({
        distanceMeters: distanceInMeters,
        steps: stepsVal,
        isCaptured: effectiveCaptured,
        isFairPlay: fairPlay.passed
      });
    }

    if (typeof contributeDistanceToRaidBoss === 'function' && currentDistKm > 0 && fairPlay.passed) {
      await contributeDistanceToRaidBoss(currentDistKm);
    }

    if (typeof loadAndSyncWeeklyCaptureQuest === 'function' && fairPlay.passed) {
      await loadAndSyncWeeklyCaptureQuest();
    }

    if (!fairPlay.passed) {
      console.warn('🚨 [ANTI-CHEAT LOG]:', fairPlay.logSummary);
      showToast('⚠️ รอบนี้เข้าข่ายความเร็ว/พิกัดผิดปกติ ระบบจึงงดนับพอยต์ XP และการยึดพื้นที่ชั่วคราว');
    } else {
      showToast('✅ บันทึกข้อมูลเรียบร้อย! กำลังเปิดหน้าแต่งรูป...');
    }

    if (typeof loadCapturedTerritories === 'function') {
      loadCapturedTerritories(activeSideMode === 'mine' ? 'mine' : 'all');
    }
    if (typeof loadSponsorNodesOnMap === 'function') {
      await loadSponsorNodesOnMap(
        activeSideMode === 'sponsors' || activeSideMode === 'boss' ? activeSideMode : 'all',
        { preserveOpenPopup: true }
      );
    }
    if (typeof scheduleFogRefresh === 'function') {
      scheduleFogRefresh();
    }
    return true;
  } catch (err) {
    console.error('❌ [DEBUG] Unexpected insert error:', err);
    showToast('❌ เกิดข้อผิดพลาดในการบันทึกข้อมูล');
    return false;
  }
}

// 📸 กดปุ่มบันทึกจาก Summary Modal: บันทึกลง DB สำเร็จ -> เปิด Studio -> รีเซ็ตหน้าจอหลักเบื้องหลัง
async function openShareModal() {
  console.log("📸 [DEBUG] ผู้ใช้กดบันทึกจาก Summary Modal");

  if (typeof closeTopLayer === 'function') {
    closeTopLayer('summary-modal');
  }

  const success = await executeDatabaseInsert();
  if (!success) {
    console.warn("⚠️ [DEBUG] การบันทึกไม่สำเร็จ ยกเลิกการเปิด Studio");
    return;
  }

  if (typeof openStudioModal === 'function') {
    openStudioModal();
  }
}

// ✖️ ปิดหน้าต่าง Studio และเคลียร์ค่าพร้อมวิ่งรอบใหม่
function finishActivity() {
  console.log("✨ [DEBUG] ปิดหน้า Studio และรีเซ็ตค่าสถานะระบบ");

  if (typeof closeTopLayer === 'function') {
    closeTopLayer('share-modal');
  }

  if (typeof resetModal === 'function') {
    resetModal();
  }

  showToast('✨ เสร็จสิ้นกระบวนการ พร้อมลุยรอบใหม่!');
}

function openSummaryModal() {
  const distText = document.getElementById('detail-distance')?.textContent || '0.00 กม.';
  const timeText = document.getElementById('detail-time')?.textContent || '00:00';
  const paceText = document.getElementById('detail-pace')?.textContent || '— min/km';
  const stepsText = document.getElementById('detail-steps')?.textContent || '0 ก้าว';
  const calText = document.getElementById('detail-cal')?.textContent || '0 kcal';
  const cadenceText = document.getElementById('detail-cadence')?.textContent || '0 spm';
  const heartText = document.getElementById('detail-heart')?.textContent || '125 bpm';

  document.getElementById('summary-distance').textContent = distText;
  document.getElementById('summary-time').textContent = timeText;
  document.getElementById('summary-pace').textContent = paceText;
  document.getElementById('summary-steps').textContent = stepsText;
  document.getElementById('summary-calories').textContent = calText;
  document.getElementById('summary-cadence').textContent = cadenceText;
  document.getElementById('summary-heart').textContent = heartText;

  if (typeof openTopLayer === 'function') {
    openTopLayer('summary-modal', 'flex');
  }
}

// ==========================================
// 📱 Navigation & Screen Loaders
// ==========================================
function switchScreen(screenId) {
  if (screenId !== 'screen-map' && typeof hideAvatarInfoCard === 'function') {
    hideAvatarInfoCard();
  }
  const targetScreen = document.getElementById(screenId);
  if (!targetScreen) return;

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  targetScreen.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const navBtn = document.querySelector(`[data-screen="${screenId}"]`);
  if (navBtn) navBtn.classList.add('active');

  if (screenId === 'screen-map' && map) setTimeout(() => map.invalidateSize(), 200);
  if (screenId === 'screen-history') loadHistoryData();
  if (screenId === 'screen-leaderboard' && typeof switchClanSectionTab === 'function') {
    switchClanSectionTab('leaderboard');
  }
  if (screenId === 'screen-profile') {
    updateProfileUI();
    if (typeof loadProfileModuleData === 'function') {
      loadProfileModuleData();
    }
  }
}

async function loadHistoryData() {
  const container = document.getElementById('history-list-container');
  if (!container || !supabaseClient || !currentUser) return;

  container.innerHTML = '<div style="text-align:center; color:#9ca3af; padding:30px 0;">⏳ กำลังโหลดประวัติจากคลาวด์...</div>';

  try {
    const { data: journeys, error } = await supabaseClient
      .from('journeys')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('started_at', { ascending: false });

    if (error || !journeys || journeys.length === 0) {
      container.innerHTML = '<div style="text-align:center; color:#9ca3af; padding:40px 0;">ยังไม่มีประวัติการเดินทาง</div>';
      return;
    }

    let totalDistMeters = 0, totalStepsCount = 0, totalCapturedCount = 0, html = '';

    journeys.forEach(item => {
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

      const encodedItem = encodeURIComponent(JSON.stringify(item));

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
          <button type="button" onclick="openHistoryShareModal(JSON.parse(decodeURIComponent('${encodedItem}')))"
            style="width:100%; padding:8px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; border-radius:10px; font-size:12px; font-weight:700; cursor:pointer;">
            📸 สร้างการ์ดภาพแชร์สถิติรอบนี้
          </button>
        </div>
      `;
    });

    document.getElementById('total-stat-distance').textContent = (totalDistMeters / 1000).toFixed(2) + ' กม.';
    document.getElementById('total-stat-steps').textContent = totalStepsCount.toLocaleString();
    document.getElementById('total-stat-captured').textContent = totalCapturedCount + ' โซน';
    container.innerHTML = html;

    if (typeof loadAndSyncWeeklyCaptureQuest === 'function') {
      await loadAndSyncWeeklyCaptureQuest(journeys);
    }
  } catch (err) {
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

  initMusicSystem();
  initBottomSheetGestures();
  initSideModeMenu();
  restoreSessionOnLoad();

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
  if (modalReset) {
    modalReset.addEventListener('click', (e) => {
      e.preventDefault();
      resetModal();
    });
  }

  const modalResume = document.getElementById('modal-resume');
  if (modalResume) {
    modalResume.addEventListener('click', (e) => {
      e.preventDefault();
      resumeTracking();
    });
  }

  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.currentTarget.blur();
      const screenId = item.getAttribute('data-screen');
      if (screenId) {
        switchScreen(screenId);
      }

      document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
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
// 🎯 ระบบภารกิจรายสัปดาห์: ยึดพื้นที่สะสม 5,000 ตร.ม. (รางวัล +50 Points / +100 XP)
// ============================================================================
const WEEKLY_CAPTURE_QUEST_CONFIG = {
  targetSqm: 5000,      // เป้าหมายพื้นที่สะสมรายสัปดาห์ (ตารางเมตร)
  rewardPoints: 50,     // รางวัลพอยต์เมื่อทำสำเร็จ
  rewardXp: 100         // รางวัล XP เมื่อทำสำเร็จ
};

// 1. คำนวณรหัสสัปดาห์ปัจจุบัน (จันทร์ 00:00 น. - อาทิตย์ 23:59 น. ตามเวลาไทย)
function getWeeklyQuestPeriodInfo() {
  const now = new Date();
  const thaiNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const dayOfWeek = thaiNow.getDay(); // 0=อาทิตย์, 1=จันทร์, ..., 6=เสาร์
  const diffToMonday = (dayOfWeek + 6) % 7;

  const monday = new Date(thaiNow);
  monday.setDate(thaiNow.getDate() - diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  // แปลงกลับเป็น UTC ISO string โดยชดเชย +07:00
  const startUtcIso = new Date(monday.getTime() - 7 * 60 * 60 * 1000).toISOString();
  const endUtcIso = new Date(sunday.getTime() - 7 * 60 * 60 * 1000).toISOString();

  const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  return { weekKey, startUtcIso, endUtcIso };
}

// 2. คำนวณพื้นที่รูปหลายเหลี่ยมจากพิกัด GPS [lat, lng] เป็น ตารางเมตร (ตร.ม.)
function calculatePolygonAreaSqm(coords) {
  if (!Array.isArray(coords) || coords.length < 3) return 0;

  const validPts = coords
    .filter(pt => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
    .map(pt => [Number(pt[0]), Number(pt[1])]);

  if (validPts.length < 3) return 0;

  const earthRadius = 6378137; // รัศมีโลก (เมตร)
  const rad = Math.PI / 180;
  const refLat = validPts.reduce((sum, p) => sum + p[0], 0) / validPts.length;
  const cosLat = Math.cos(refLat * rad);

  // แปลงเป็นพิกัดระนาบเมตร (x, y) รอบจุดศูนย์กลางแล้วคำนวณ Shoelace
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

// 3. โหลดข้อมูลคำนวณภารกิจรายสัปดาห์ + จ่ายรางวัลอัตโนมัติ + อัปเดต UI
async function loadAndSyncWeeklyCaptureQuest(prefetchedJourneys = null) {
  const container = document.getElementById('quest-list-container');
  if (!supabaseClient || !currentUser?.id) return;

  const { weekKey, startUtcIso, endUtcIso } = getWeeklyQuestPeriodInfo();
  const claimStorageKey = `kaokhet_weekly_capture_quest_${currentUser.id}_${weekKey}`;

  try {
    let weeklyCapturedJourneys = [];

    if (Array.isArray(prefetchedJourneys)) {
      weeklyCapturedJourneys = prefetchedJourneys.filter(j => {
        if (!j || !j.is_captured) return false;
        const ts = j.ended_at || j.started_at;
        return ts && ts >= startUtcIso && ts <= endUtcIso;
      });
    } else {
      const { data, error } = await supabaseClient
        .from('journeys')
        .select('id, path_coordinates, is_captured, started_at, ended_at')
        .eq('user_id', currentUser.id)
        .eq('is_captured', true)
        .gte('started_at', startUtcIso)
        .lte('started_at', endUtcIso);

      if (!error && Array.isArray(data)) {
        weeklyCapturedJourneys = data;
      }
    }

    // รวมพื้นที่ยึดครองสะสมในสัปดาห์นี้ (นับทุกครั้งที่เข้าเกณฑ์ยึดพื้นที่ แม้จุดเดิม)
    let totalCapturedSqm = 0;
    weeklyCapturedJourneys.forEach(trip => {
      totalCapturedSqm += calculatePolygonAreaSqm(trip.path_coordinates);
    });

    const targetSqm = WEEKLY_CAPTURE_QUEST_CONFIG.targetSqm;
    const isCompleted = totalCapturedSqm >= targetSqm;
    const progressPct = Math.min(100, Math.round((totalCapturedSqm / targetSqm) * 100));
    let isRewardClaimed = localStorage.getItem(claimStorageKey) === 'true';

    // 4. หากทำครบ 5,000 ตร.ม. และยังไม่เคยรับรางวัลของสัปดาห์นี้ -> จ่ายรางวัลทันที
    if (isCompleted && !isRewardClaimed) {
      localStorage.setItem(claimStorageKey, 'true'); // ล็อกกันจ่ายซ้ำระหว่างอัปเดต DB
      isRewardClaimed = true;

      const { data: profileRow, error: fetchErr } = await supabaseClient
        .from('profiles')
        .select('points, xp, level')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (!fetchErr && profileRow) {
        const nextPoints = (Number(profileRow.points) || 0) + WEEKLY_CAPTURE_QUEST_CONFIG.rewardPoints;
        const nextXp = (Number(profileRow.xp) || 0) + WEEKLY_CAPTURE_QUEST_CONFIG.rewardXp;
        const nextLevel = Math.floor(nextXp / 200) + 1;

        const { error: updateErr } = await supabaseClient
          .from('profiles')
          .update({
            points: nextPoints,
            xp: nextXp,
            level: Math.max(Number(profileRow.level) || 1, nextLevel)
          })
          .eq('id', currentUser.id);

        if (!updateErr) {
          currentProfile.points = nextPoints;
          currentProfile.xp = nextXp;
          currentProfile.level = Math.max(Number(profileRow.level) || 1, nextLevel);

          if (typeof updateProfileUI === 'function') {
            updateProfileUI();
          }
          if (typeof showToast === 'function') {
            showToast(
              `🎉 สำเร็จภารกิจสัปดาห์! ยึดพื้นที่ครบ ${targetSqm.toLocaleString()} ตร.ม. รับ +${WEEKLY_CAPTURE_QUEST_CONFIG.rewardPoints} Points และ +${WEEKLY_CAPTURE_QUEST_CONFIG.rewardXp} XP!`
            );
          }
        } else {
          // ปลดล็อกหากอัปเดต DB ไม่สำเร็จเพื่อให้ลองใหม่ได้
          localStorage.removeItem(claimStorageKey);
          isRewardClaimed = false;
        }
      }
    }

    // 5. อัปเดตการแสดงผลใน #quest-list-container (หน้าประวัติ)
    if (container) {
      const badgeHtml = isCompleted
        ? `<span style="background:#dcfce7; color:#15803d; font-size:11px; padding:4px 10px; border-radius:12px; font-weight:700; white-space:nowrap;">✅ สำเร็จแล้ว</span>`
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