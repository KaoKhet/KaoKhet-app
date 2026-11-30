// ============================================================================
// 🗺️ storeMinimapModule.js — มินิแมพเลือกพิกัดร้านค้า/เรดบอส และนำทางโปรไฟล์ร้านค้า
// ============================================================================

let merchantMiniMap = null;
let merchantMarker = null;

function toggleRaidBossFields() {
    const raidCb = document.getElementById('sponsor-is-raid');
    const fields = document.getElementById('raid-boss-fields');

    if (raidCb && fields) {
        fields.style.display = raidCb.checked ? 'flex' : 'none';
    }
}

function initMerchantMiniMap(lat = 13.7367, lng = 100.5231) {
    const mapContainer = document.getElementById('merchant-mini-map');
    if (!mapContainer || typeof L === 'undefined') return;

    if (!merchantMiniMap) {
        merchantMiniMap = L.map('merchant-mini-map', {
            zoomControl: false,
            attributionControl: false
        }).setView([lat, lng], 15);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(merchantMiniMap);

        merchantMiniMap.on('click', (e) => {
            updateMerchantMarkerPosition(e.latlng.lat, e.latlng.lng);
        });
    } else {
        merchantMiniMap.setView([lat, lng], 15);
    }

    updateMerchantMarkerPosition(lat, lng);

    setTimeout(() => {
        if (merchantMiniMap && typeof merchantMiniMap.invalidateSize === 'function') {
            merchantMiniMap.invalidateSize();
        }
    }, 200);
}

function updateMerchantMarkerPosition(lat, lng) {
    const latInput = document.getElementById('sponsor-lat');
    const lngInput = document.getElementById('sponsor-lng');

    if (latInput) latInput.value = Number(lat).toFixed(6);
    if (lngInput) lngInput.value = Number(lng).toFixed(6);

    if (!merchantMiniMap || typeof L === 'undefined') return;

    if (!merchantMarker) {
        merchantMarker = L.marker([lat, lng], { draggable: true }).addTo(merchantMiniMap);

        merchantMarker.on('dragend', (event) => {
            const position = event.target.getLatLng();
            if (latInput) latInput.value = Number(position.lat).toFixed(6);
            if (lngInput) lngInput.value = Number(position.lng).toFixed(6);
        });
    } else {
        merchantMarker.setLatLng([lat, lng]);
    }
    merchantMiniMap.panTo([lat, lng]);
}

function getCurrentLocationForSponsor() {
    if (!navigator.geolocation) {
        if (typeof showToast === 'function') showToast('⚠️ เบราว์เซอร์ไม่รองรับการระบุตำแหน่ง');
        return;
    }
    if (typeof showToast === 'function') showToast('⏳ กำลังค้นหาตำแหน่งปัจจุบัน...');
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            updateMerchantMarkerPosition(lat, lng);
            if (typeof showToast === 'function') showToast('📍 ดึงพิกัดปัจจุบันสำเร็จ!');
        },
        (err) => {
            if (typeof showToast === 'function') showToast('❌ ไม่สามารถดึงพิกัดได้: ' + err.message);
        }
    );
}

function resetMerchantMiniMap() {
    getCurrentLocationForSponsor();
}

function goToStoreProfile(storeId) {
    if (!storeId) return;
    window.location.href = `store-profile.html?id=${encodeURIComponent(storeId)}`;
}