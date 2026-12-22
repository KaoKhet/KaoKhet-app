export const SENSOR_MODES = {
    BLE: 'ble',
    CLOUD: 'cloud',
};

export const GATT_UUIDS = {
    HEART_RATE_SERVICE: 'heart_rate', // 0x180D
    HEART_RATE_MEASUREMENT: 'heart_rate_measurement', // 0x2A37
    BATTERY_SERVICE: 'battery_service', // 0x180F
    BATTERY_LEVEL: 'battery_level', // 0x2A19
    HEALTH_THERMOMETER_SERVICE: 'health_thermometer', // 0x1809
    TEMPERATURE_MEASUREMENT: 'temperature_measurement', // 0x2A1C
    CYCLING_SPEED_CADENCE_SERVICE: 0x1816, // Cycling Speed and Cadence (0x1816)
    CSC_MEASUREMENT: 0x2a5b, // CSC Measurement (0x2A5B)
    PULSE_OXIMETER_SERVICE: 0x1822, // Pulse Oximeter (0x1822)
    PLX_CONTINUOUS_MEASUREMENT: 0x2a5f, // PLX Continuous Measurement (0x2A5F)
};

export class SensorManager {
    constructor(supabaseClient = null, onNotify = null) {
        this.supabase = supabaseClient;
        this.notify = typeof onNotify === 'function' ? onNotify : () => { };

        this.state = {
            connected: false,
            mode: SENSOR_MODES.BLE,
            deviceName: null,
            deviceType: null,
            batteryLevel: null,
            capabilities: [],
            latestMetrics: {
                heartRate: null,
                cadence: null,
                spo2: null,
                skinTemp: null,
                hrvMs: null,
                calories: null,
                steps: null,
            },
            samples: {
                heartRate: [],
                cadence: [],
                spo2: [],
                skinTemp: [],
                hrvMs: [],
            },
            sources: {},
        };

        this._bleDevice = null;
        this._onDisconnected = null;
        this._listeners = new Set();
        this._prevCrankRevs = null;
        this._prevCrankEventTime = null;
    }

    subscribe(listener) {
        this._listeners.add(listener);
        listener(this.getSnapshot());
        return () => this._listeners.delete(listener);
    }

    _emit() {
        const snap = this.getSnapshot();
        this._listeners.forEach((fn) => fn(snap));
    }

    _formatHex(dataView) {
        if (!dataView) return '';
        const bytes = [];
        for (let i = 0; i < dataView.byteLength; i++) {
            bytes.push(dataView.getUint8(i).toString(16).padStart(2, '0').toUpperCase());
        }
        return bytes.join(' ');
    }

    _getStorageKey(userId = null) {
        return userId ? `kaokhet_devices_${userId}` : 'kaokhet_devices_guest';
    }

    _normalizeDeviceRecord(raw = {}) {
        const deviceName = raw.device_name ?? raw.deviceName ?? raw.name ?? 'BLE Sensor';
        const deviceType = raw.device_type ?? raw.deviceType ?? 'ble_sensor';
        const connectionMode = raw.connection_mode ?? raw.connectionMode ?? raw.mode ?? SENSOR_MODES.BLE;
        const capabilities = Array.isArray(raw.capabilities) ? raw.capabilities : [];
        const batteryLevel = raw.battery_level ?? raw.batteryLevel ?? null;
        const isDefault = Boolean(raw.is_default ?? raw.isDefault ?? false);

        return {
            ...raw,
            id: raw.id ?? `${deviceName}_${connectionMode}`,
            device_name: deviceName,
            deviceName,
            device_type: deviceType,
            deviceType,
            connection_mode: connectionMode,
            connectionMode,
            mode: connectionMode,
            capabilities,
            battery_level: batteryLevel,
            batteryLevel,
            is_default: isDefault,
            isDefault,
        };
    }

    _resetLiveMetricsAndSamples() {
        this.state.latestMetrics = {
            heartRate: null,
            cadence: null,
            spo2: null,
            skinTemp: null,
            hrvMs: null,
            calories: null,
            steps: null,
        };
        this.state.samples = {
            heartRate: [],
            cadence: [],
            spo2: [],
            skinTemp: [],
            hrvMs: [],
        };
    }

    getSnapshot() {
        return {
            connected: this.state.connected,
            mode: this.state.mode,
            deviceName: this.state.deviceName,
            deviceType: this.state.deviceType,
            batteryLevel: this.state.batteryLevel,
            capabilities: [...this.state.capabilities],
            latestMetrics: { ...this.state.latestMetrics },
            sources: { ...this.state.sources },
        };
    }

    getAvailability() {
        const hasBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
        return {
            [SENSOR_MODES.BLE]: {
                available: hasBluetooth,
                label: 'Web Bluetooth (BLE)',
                hint: hasBluetooth
                    ? 'เบราว์เซอร์รองรับ BLE พร้อมสแกนหาอุปกรณ์ที่เปิดอยู่'
                    : 'เบราว์เซอร์หรืออุปกรณ์นี้ไม่รองรับ Web Bluetooth API',
            },
            [SENSOR_MODES.CLOUD]: {
                available: false,
                label: 'แพลตฟอร์มสุขภาพ / คลาวด์',
                hint: 'อยู่ระหว่างรอสิทธิ์/บัญชีผู้ประกอบการ (ยังไม่เปิดใช้งาน)',
            },
        };
    }

    parseBatteryLevelDataView(dataView) {
        if (!dataView || dataView.byteLength < 1) return null;
        const level = dataView.getUint8(0);
        if (level < 0 || level > 100) return null;
        return level;
    }

    parseHeartRateDataView(dataView) {
        if (!dataView || dataView.byteLength < 2) return null;
        const flags = dataView.getUint8(0);
        const isUint16 = (flags & 0x01) !== 0;
        if (isUint16) {
            if (dataView.byteLength < 3) return null;
            return dataView.getUint16(1, true);
        }
        return dataView.getUint8(1);
    }

    parseIeeeFloat32(dataView, byteOffset) {
        if (!dataView || dataView.byteLength < byteOffset + 4) return null;
        const raw = dataView.getInt32(byteOffset, true);
        let exponent = raw >> 24;
        if (exponent >= 0x80) exponent -= 0x100;
        let mantissa = raw & 0x00ffffff;
        if (mantissa >= 0x800000) mantissa -= 0x1000000;
        if (
            mantissa === 0x007fffff ||
            mantissa === 0x00800000 ||
            mantissa === 0x007ffffe ||
            mantissa === 0x00800002
        ) {
            return null;
        }
        const value = mantissa * Math.pow(10, exponent);
        return Number.isFinite(value) ? value : null;
    }

    parseTemperatureDataView(dataView) {
        if (!dataView || dataView.byteLength < 5) return null;
        const flags = dataView.getUint8(0);
        const isFahrenheit = (flags & 0x01) !== 0;
        let tempC = this.parseIeeeFloat32(dataView, 1);
        if (tempC === null) return null;
        if (isFahrenheit) {
            tempC = ((tempC - 32) * 5) / 9;
        }
        if (tempC < 15 || tempC > 45) return null;
        return Number(tempC.toFixed(1));
    }

    parseSfloat16(dataView, byteOffset) {
        if (!dataView || dataView.byteLength < byteOffset + 2) return null;
        const raw = dataView.getUint16(byteOffset, true);
        let mantissa = raw & 0x0fff;
        if (mantissa >= 0x0800) mantissa -= 0x1000;
        let exponent = (raw >> 12) & 0x0f;
        if (exponent >= 0x08) exponent -= 0x10;
        if (
            mantissa === 0x07ff ||
            mantissa === 0x0800 ||
            mantissa === 0x07fe ||
            mantissa === 0x0802
        ) {
            return null;
        }
        const value = mantissa * Math.pow(10, exponent);
        return Number.isFinite(value) ? Number(value.toFixed(1)) : null;
    }

    parsePlxContinuousDataView(dataView) {
        if (!dataView || dataView.byteLength < 3) return null;
        const _flags = dataView.getUint8(0);
        const spo2 = this.parseSfloat16(dataView, 1);
        if (typeof spo2 === 'number' && spo2 > 0 && spo2 <= 100) {
            return spo2;
        }
        if (dataView.byteLength >= 2) {
            const fallbackByte = dataView.getUint8(1);
            if (fallbackByte > 0 && fallbackByte <= 100) {
                return fallbackByte;
            }
        }
        return null;
    }

    parseCscCadenceDataView(dataView) {
        if (!dataView || dataView.byteLength < 1) return null;
        const flags = dataView.getUint8(0);
        const hasWheelRev = (flags & 0x01) !== 0;
        const hasCrankRev = (flags & 0x02) !== 0;
        if (!hasCrankRev) return null;
        let offset = 1 + (hasWheelRev ? 6 : 0);
        if (dataView.byteLength < offset + 4) return null;
        const crankRevs = dataView.getUint16(offset, true);
        const crankEventTime = dataView.getUint16(offset + 2, true);
        let cadence = null;
        if (this._prevCrankRevs !== null && this._prevCrankEventTime !== null) {
            const deltaRevs = (crankRevs - this._prevCrankRevs + 0x10000) & 0xffff;
            const deltaTimeTicks = (crankEventTime - this._prevCrankEventTime + 0x10000) & 0xffff;
            if (deltaRevs > 0 && deltaTimeTicks > 0) {
                const minutes = deltaTimeTicks / 1024 / 60;
                const rpm = deltaRevs / minutes;
                if (Number.isFinite(rpm) && rpm > 0 && rpm <= 250) {
                    cadence = Math.round(rpm);
                }
            } else if (deltaRevs === 0 && deltaTimeTicks > 3072) {
                cadence = 0;
            }
        }
        this._prevCrankRevs = crankRevs;
        this._prevCrankEventTime = crankEventTime;
        return cadence;
    }

    _applyBatteryDataView(dataView) {
        const level = this.parseBatteryLevelDataView(dataView);
        if (typeof level === 'number') {
            this.state.batteryLevel = level;
            this.state.sources.battery_level = 'ble_sensor';
            this._emit();
        }
    }

    async _attachStandardGattReaders(device, preferredCapabilities = []) {
        if (!device?.gatt) return;
        try {
            const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
            const detectedCaps = new Set(Array.isArray(preferredCapabilities) ? preferredCapabilities : []);
            console.log('[BLE] Connected to GATT server:', device.name || device.id);

            try {
                const battService = await server.getPrimaryService(GATT_UUIDS.BATTERY_SERVICE);
                const battChar = await battService.getCharacteristic(GATT_UUIDS.BATTERY_LEVEL);
                detectedCaps.add('battery');
                if (battChar.properties?.read) {
                    const battVal = await battChar.readValue();
                    this._applyBatteryDataView(battVal);
                }
                if (battChar.properties?.notify) {
                    await battChar.startNotifications();
                    battChar.addEventListener('characteristicvaluechanged', (ev) => {
                        this._applyBatteryDataView(ev.target?.value);
                    });
                }
            } catch (err) {
                console.warn('[BLE] Battery service skipped:', err.message || err);
            }

            try {
                const hrService = await server.getPrimaryService(GATT_UUIDS.HEART_RATE_SERVICE);
                const hrChar = await hrService.getCharacteristic(GATT_UUIDS.HEART_RATE_MEASUREMENT);
                detectedCaps.add('heart_rate');
                if (hrChar.properties?.notify) {
                    await hrChar.startNotifications();
                    hrChar.addEventListener('characteristicvaluechanged', (ev) => {
                        const dv = ev.target?.value;
                        const hr = this.parseHeartRateDataView(dv);
                        if (typeof hr === 'number' && hr > 0) {
                            this.state.latestMetrics.heartRate = hr;
                            this.state.samples.heartRate.push(hr);
                            this.state.sources.heart_rate = 'ble_sensor';
                            this._emit();
                        }
                    });
                }
            } catch (err) {
                console.warn('[BLE] Heart Rate service skipped:', err.message || err);
            }

            try {
                const tempService = await server.getPrimaryService(GATT_UUIDS.HEALTH_THERMOMETER_SERVICE);
                const tempChar = await tempService.getCharacteristic(GATT_UUIDS.TEMPERATURE_MEASUREMENT);
                detectedCaps.add('skin_temp');
                const applyTemp = (dv) => {
                    const tempC = this.parseTemperatureDataView(dv);
                    if (typeof tempC === 'number') {
                        this.state.latestMetrics.skinTemp = tempC;
                        this.state.samples.skinTemp.push(tempC);
                        this.state.sources.skin_temp = 'ble_sensor';
                        this._emit();
                    }
                };
                if (tempChar.properties?.indicate || tempChar.properties?.notify) {
                    await tempChar.startNotifications();
                    tempChar.addEventListener('characteristicvaluechanged', (ev) => applyTemp(ev.target?.value));
                } else if (tempChar.properties?.read) {
                    const initialTemp = await tempChar.readValue();
                    applyTemp(initialTemp);
                }
            } catch (err) {
                console.warn('[BLE] Health Thermometer service skipped:', err.message || err);
            }

            try {
                const cscService = await server.getPrimaryService(GATT_UUIDS.CYCLING_SPEED_CADENCE_SERVICE);
                const cscChar = await cscService.getCharacteristic(GATT_UUIDS.CSC_MEASUREMENT);
                detectedCaps.add('cadence');
                if (cscChar.properties?.notify) {
                    await cscChar.startNotifications();
                    cscChar.addEventListener('characteristicvaluechanged', (ev) => {
                        const dv = ev.target?.value;
                        const cadence = this.parseCscCadenceDataView(dv);
                        if (typeof cadence === 'number') {
                            this.state.latestMetrics.cadence = cadence;
                            this.state.samples.cadence.push(cadence);
                            this.state.sources.cadence = 'ble_sensor';
                            this._emit();
                        }
                    });
                }
            } catch (err) {
                console.warn('[BLE] CSC service skipped:', err.message || err);
            }

            try {
                const plxService = await server.getPrimaryService(GATT_UUIDS.PULSE_OXIMETER_SERVICE);
                const plxChar = await plxService.getCharacteristic(GATT_UUIDS.PLX_CONTINUOUS_MEASUREMENT);
                detectedCaps.add('spo2');
                if (plxChar.properties?.notify) {
                    await plxChar.startNotifications();
                    plxChar.addEventListener('characteristicvaluechanged', (ev) => {
                        const dv = ev.target?.value;
                        const spo2 = this.parsePlxContinuousDataView(dv);
                        if (typeof spo2 === 'number') {
                            this.state.latestMetrics.spo2 = spo2;
                            this.state.samples.spo2.push(spo2);
                            this.state.sources.spo2 = 'ble_sensor';
                            this._emit();
                        }
                    });
                }
            } catch (err) {
                console.warn('[BLE] Pulse Oximeter service skipped:', err.message || err);
            }

            this.state.capabilities = Array.from(detectedCaps);
            this._emit();
        } catch (err) {
            console.error('[BLE] GATT attachment error:', err);
            this.notify('warning', `เชื่อมต่อ GATT ไม่สมบูรณ์: ${err.message || err}`);
        }
    }

    async loadSavedDevices(userId = null) {
        if (this.supabase && userId) {
            try {
                const { data, error } = await this.supabase
                    .from('user_devices')
                    .select('*')
                    .eq('user_id', userId)
                    .order('is_default', { ascending: false });

                if (!error && Array.isArray(data)) {
                    return data.map((item) => this._normalizeDeviceRecord(item));
                }
            } catch (err) {
                console.warn('[SensorManager] loadSavedDevices Supabase error:', err);
            }
        }
        try {
            if (typeof localStorage === 'undefined') return [];
            const raw = localStorage.getItem(this._getStorageKey(userId));
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.map((item) => this._normalizeDeviceRecord(item)) : [];
        } catch (err) {
            console.warn('[SensorManager] loadSavedDevices localStorage error:', err);
            return [];
        }
    }

    async saveDeviceToDb(userId = null, deviceInfo = {}) {
        const normalized = this._normalizeDeviceRecord(deviceInfo);
        if (this.supabase && userId) {
            try {
                const payload = {
                    user_id: userId,
                    device_name: normalized.device_name,
                    device_type: normalized.device_type,
                    connection_mode: normalized.connection_mode,
                    capabilities: normalized.capabilities,
                    battery_level: normalized.battery_level,
                    is_default: normalized.is_default,
                };
                const { data, error } = await this.supabase
                    .from('user_devices')
                    .upsert(payload, { onConflict: 'user_id,device_name' })
                    .select()
                    .maybeSingle();

                if (!error && data) {
                    return this._normalizeDeviceRecord(data);
                } else if (error) {
                    console.error('[SensorManager] Supabase upsert error:', error.message);
                }
            } catch (err) {
                console.warn('[SensorManager] saveDeviceToDb Supabase exception:', err);
            }
        }
        try {
            if (typeof localStorage !== 'undefined') {
                const key = this._getStorageKey(userId);
                const existing = await this.loadSavedDevices(userId);
                const filtered = existing.filter(
                    (d) => !(d.device_name === normalized.device_name && d.connection_mode === normalized.connection_mode)
                );
                const updated = [normalized, ...filtered];
                localStorage.setItem(key, JSON.stringify(updated));
            }
        } catch (err) {
            console.warn('[SensorManager] saveDeviceToDb localStorage error:', err);
        }
        return normalized;
    }

    async deleteDevice(deviceId) {
        if (!this.supabase || !deviceId) {
            if (typeof localStorage !== 'undefined') {
                try {
                    const allKeys = Object.keys(localStorage).filter((k) => k.startsWith('kaokhet_devices_'));
                    let found = false;
                    for (const key of allKeys) {
                        const raw = localStorage.getItem(key);
                        if (raw) {
                            const parsed = JSON.parse(raw);
                            const filtered = parsed.filter((d) => d.id !== deviceId && d.device_name !== deviceId);
                            if (filtered.length !== parsed.length) {
                                localStorage.setItem(key, JSON.stringify(filtered));
                                found = true;
                            }
                        }
                    }
                    if (found) {
                        this.notify('info', 'ลบอุปกรณ์ออกจากหน่วยความจำเครื่องแล้ว');
                        return true;
                    }
                } catch (err) {
                    console.warn('[SensorManager] deleteDevice local fallback error:', err);
                }
            }
            this.notify('error', 'ไม่สามารถลบอุปกรณ์ได้: ข้อมูลไม่ถูกต้อง');
            return false;
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(deviceId));
        const query = this.supabase.from('user_devices').delete();
        const { error } = isUuid
            ? await query.eq('id', deviceId)
            : await query.eq('device_name', String(deviceId));

        if (error) {
            this.notify('error', `ลบอุปกรณ์ไม่สำเร็จ: ${error.message}`);
            return false;
        }

        this.notify('info', 'ลบอุปกรณ์ออกจากฐานข้อมูลแล้ว');
        return true;
    }

    async connect({
        mode = SENSOR_MODES.BLE,
        deviceName = null,
        capabilities = [],
        userId = null,
        persist = false,
    } = {}) {
        const targetMode = mode === SENSOR_MODES.CLOUD ? SENSOR_MODES.CLOUD : SENSOR_MODES.BLE;
        const availability = this.getAvailability();

        if (!availability[targetMode]?.available) {
            this.notify('warning', `${availability[targetMode]?.label || targetMode} ยังไม่พร้อมใช้งาน`);
            return false;
        }

        this.disconnect(true);

        if (targetMode === SENSOR_MODES.BLE) {
            try {
                const device = await navigator.bluetooth.requestDevice({
                    acceptAllDevices: true,
                    optionalServices: [
                        GATT_UUIDS.HEART_RATE_SERVICE,
                        GATT_UUIDS.BATTERY_SERVICE,
                        GATT_UUIDS.HEALTH_THERMOMETER_SERVICE,
                        GATT_UUIDS.CYCLING_SPEED_CADENCE_SERVICE,
                        GATT_UUIDS.PULSE_OXIMETER_SERVICE,
                    ],
                });

                this._bleDevice = device;
                this._prevCrankRevs = null;
                this._prevCrankEventTime = null;
                this._resetLiveMetricsAndSamples();

                this._onDisconnected = () => {
                    this.state.connected = false;
                    this.state.batteryLevel = null;
                    this.state.capabilities = [];
                    this.state.sources = {};
                    this._prevCrankRevs = null;
                    this._prevCrankEventTime = null;
                    this._resetLiveMetricsAndSamples();
                    this.notify('info', `อุปกรณ์ "${device.name || 'BLE Sensor'}" ตัดการเชื่อมต่อแล้ว`);
                    this._emit();
                };
                device.addEventListener('gattserverdisconnected', this._onDisconnected);

                this.state.mode = SENSOR_MODES.BLE;
                this.state.deviceName = device.name || deviceName || 'BLE Sensor';
                this.state.deviceType = 'ble_sensor';
                this.state.batteryLevel = null;
                this.state.connected = true;
                this.notify('success', `เชื่อมต่อ ${this.state.deviceName} ผ่าน BLE แล้ว`);

                await this._attachStandardGattReaders(device, capabilities);

                if (persist && typeof this.saveDeviceToDb === 'function') {
                    await this.saveDeviceToDb(userId, {
                        device_name: this.state.deviceName,
                        device_type: this.state.deviceType,
                        connection_mode: this.state.mode,
                        capabilities: this.state.capabilities,
                        battery_level: this.state.batteryLevel,
                        is_default: true,
                    });
                }

                this._emit();
                return true;
            } catch (err) {
                this.notify('warning', `ยกเลิกหรือเชื่อมต่อ BLE ไม่สำเร็จ: ${err.message || err}`);
                return false;
            }
        }
        return false;
    }

    disconnect(silent = false) {
        if (this._bleDevice) {
            if (this._onDisconnected) {
                try {
                    this._bleDevice.removeEventListener('gattserverdisconnected', this._onDisconnected);
                } catch (_) { }
                this._onDisconnected = null;
            }
            if (this._bleDevice.gatt?.connected) {
                try {
                    this._bleDevice.gatt.disconnect();
                } catch (_) { }
            }
            this._bleDevice = null;
        }

        this._prevCrankRevs = null;
        this._prevCrankEventTime = null;
        this._resetLiveMetricsAndSamples();

        const wasConnected = this.state.connected;
        this.state.connected = false;
        this.state.mode = SENSOR_MODES.BLE;
        this.state.deviceName = null;
        this.state.deviceType = null;
        this.state.batteryLevel = null;
        this.state.capabilities = [];
        this.state.sources = {};

        if (wasConnected && !silent) {
            this.notify('info', 'ตัดการเชื่อมต่ออุปกรณ์เสริมแล้ว');
        }
        this._emit();
    }

    _syncDerivedMotionMetrics(distanceMeters = 0, elapsedSeconds = 0) {
        const cadence = this.state.latestMetrics.cadence;
        if (typeof cadence === 'number' && cadence > 0 && typeof this.state.latestMetrics.steps === 'number') {
            this.state.sources.cadence = this.state.sources.cadence || 'ble_sensor';
        }
        if (typeof this.state.latestMetrics.steps === 'number' && this.state.latestMetrics.calories == null) {
            this.state.latestMetrics.calories = Math.round(this.state.latestMetrics.steps * 0.04);
            this.state.sources.calories = 'derived_from_steps';
        }
        if (distanceMeters > 0 && elapsedSeconds > 0 && this.state.latestMetrics.calories == null) {
            const distKm = distanceMeters / 1000;
            this.state.latestMetrics.calories = Math.round(distKm * 60);
            this.state.sources.calories = 'derived_from_distance';
        }
    }

    buildJourneySummary(journeyMeta = {}) {
        const distanceMeters = Number(journeyMeta.distance_meters) || 0;
        const durationSeconds = Number(journeyMeta.duration_seconds) || 0;
        const fallbackSteps = Number(journeyMeta.steps) || 0;
        this._syncDerivedMotionMetrics(distanceMeters, durationSeconds);

        const snap = this.getSnapshot();
        const hrSamples = Array.isArray(this.state.samples?.heartRate) ? this.state.samples.heartRate : [];
        const avgHeartRate = hrSamples.length > 0
            ? Math.round(hrSamples.reduce((sum, v) => sum + v, 0) / hrSamples.length)
            : snap.latestMetrics.heartRate;

        return {
            connected: snap.connected,
            mode: snap.mode,
            device_name: snap.deviceName,
            device_type: snap.deviceType,
            battery_level: snap.batteryLevel,
            capabilities: snap.capabilities,
            distance_meters: distanceMeters,
            duration_seconds: durationSeconds,
            steps: typeof snap.latestMetrics.steps === 'number' ? snap.latestMetrics.steps : fallbackSteps,
            cadence: snap.latestMetrics.cadence,
            heart_rate: snap.latestMetrics.heartRate,
            avg_heart_rate: avgHeartRate,
            spo2: snap.latestMetrics.spo2,
            skin_temp: snap.latestMetrics.skinTemp,
            calories: snap.latestMetrics.calories,
            sources: snap.sources,
        };
    }
}