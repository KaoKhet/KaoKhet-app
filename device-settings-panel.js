import { SENSOR_MODES } from './sensor-manager.js';

export class DeviceSettingsPanel {
  constructor(containerEl, sensorManager, { userId = null } = {}) {
    this.container = containerEl;
    this.sensorManager = sensorManager;
    this.userId = userId;
    this._savedDevices = [];

    this._unsubscribe = this.sensorManager.subscribe(() => this.render());
    this.render();
  }

  async init() {
    if (this.userId) {
      await this.loadDevicesList();
    } else {
      this.render();
    }
  }

  async setUserId(userId) {
    this.userId = userId;
    await this.loadDevicesList();
  }

  async loadDevicesList() {
    if (!this.userId) {
      this._savedDevices = [];
      this.render();
      return;
    }
    this._savedDevices = await this.sensorManager.loadSavedDevices(this.userId);
    this.render();
  }

  _renderSavedDevicesSection() {
    if (!this.userId) {
      return `<div style="margin-top:12px;font-size:11px;color:#6b7280;">เข้าสู่ระบบเพื่อบันทึกรายการอุปกรณ์และเชื่อมต่อด่วนในครั้งถัดไป</div>`;
    }

    const list = Array.isArray(this._savedDevices) ? this._savedDevices : [];
    if (!list.length) {
      return `<div style="margin-top:12px;font-size:11px;color:#6b7280;">ยังไม่มีอุปกรณ์ที่บันทึกไว้ในระบบ</div>`;
    }

    return `
          <div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;">
            <div style="font-weight:600;margin-bottom:6px;font-size:12px;">อุปกรณ์ที่เคยผูกไว้</div>
            <div style="display:grid;gap:6px;">
              ${list
        .map(
          (dev) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid #e5e7eb;border-radius:8px;background:#fafafa;font-size:12px;">
                  <div>
                    <b>${dev.device_name}</b>
                    <span style="font-size:11px;color:#6b7280;"> (${dev.connection_mode || 'ble'})</span>
                    ${dev.is_default ? '<span style="font-size:10px;color:#059669;font-weight:600;"> • หลัก</span>' : ''}
                  </div>
                  <div style="display:flex;gap:6px;">
                    <button type="button" data-quick-connect="${dev.id}" style="padding:4px 8px;border-radius:6px;border:1px solid #d1d5db;background:#fff;cursor:pointer;font-size:11px;">
                      เชื่อมต่อ
                    </button>
                    <button type="button" data-delete-device="${dev.id}" style="padding:4px 8px;border-radius:6px;border:1px solid #fecaca;background:#fff;color:#dc2626;cursor:pointer;font-size:11px;">
                      ลบ
                    </button>
                  </div>
                </div>
              `
        )
        .join('')}
            </div>
          </div>
        `;
  }

  render() {
    if (!this.container) return;
    const snap = this.sensorManager.getSnapshot();
    const avail = this.sensorManager.getAvailability();

    this.container.innerHTML = `
          <div class="kk-device-panel" style="border:1px solid #e5e7eb;border-radius:12px;padding:14px;background:#fff;font-size:13px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <strong>การจัดการอุปกรณ์เสริม</strong>
              <span style="font-size:12px;color:${snap.connected ? '#16a34a' : '#6b7280'};">
                ${snap.connected ? `เชื่อมต่ออยู่: ${snap.deviceName}` : 'ยังไม่เชื่อมต่อ'}
              </span>
            </div>

            <div style="display:grid;gap:8px;margin-bottom:12px;">
              ${Object.entries(avail)
        .map(([mode, info]) => {
          const badgeColor = info.available ? '#16a34a' : '#9ca3af';
          const badgeText = info.available ? 'พร้อมใช้งาน' : 'ยังไม่พร้อม';
          return `
                  <div style="padding:8px 10px;border:1px solid #f3f4f6;border-radius:8px;background:#f9fafb;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <b>${info.label}</b>
                      <span style="font-size:11px;color:${badgeColor};font-weight:600;">${badgeText}</span>
                    </div>
                    <div style="font-size:11px;color:#4b5563;margin-top:2px;">${info.hint}</div>
                  </div>
                `;
        })
        .join('')}
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button type="button" data-action="connect-ble" ${!avail[SENSOR_MODES.BLE].available ? 'disabled' : ''} style="padding:7px 14px;border-radius:8px;border:none;background:#111827;color:#fff;cursor:pointer;font-size:12px;font-weight:600;opacity:${avail[SENSOR_MODES.BLE].available ? '1' : '0.5'};">
                สแกน BLE
              </button>
              ${snap.connected
        ? `<button type="button" data-action="disconnect" style="padding:7px 12px;border-radius:8px;border:1px solid #fecaca;background:#fef2f2;color:#dc2626;cursor:pointer;font-size:12px;">
                     ตัดการเชื่อมต่อ
                   </button>`
        : ''
      }
            </div>

            ${snap.connected
        ? `
              <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #e5e7eb;display:grid;grid-template-columns:repeat(2,1fr);gap:6px;font-size:12px;">
                <div>ชีพจรสด: <b>${snap.latestMetrics.heartRate ?? '—'} bpm</b></div>
                <div>รอบขาสด: <b>${snap.latestMetrics.cadence ?? '—'} spm</b></div>
                <div>ออกซิเจน: <b>${snap.latestMetrics.spo2 ?? '—'} %</b></div>
                <div>อุณหภูมิผิว: <b>${snap.latestMetrics.skinTemp ?? '—'} °C</b></div>
              </div>
            `
        : ''
      }

            ${this._renderSavedDevicesSection()}
          </div>
        `;

    this.container.querySelector('[data-action="connect-ble"]')?.addEventListener('click', async () => {
      const ok = await this.sensorManager.connect({
        mode: SENSOR_MODES.BLE,
        userId: this.userId,
        persist: Boolean(this.userId),
      });
      if (ok && this.userId) await this.loadDevicesList();
    });

    this.container.querySelector('[data-action="disconnect"]')?.addEventListener('click', () => {
      this.sensorManager.disconnect();
    });

    this.container.querySelectorAll('[data-quick-connect]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const devId = btn.getAttribute('data-quick-connect');
        const target = (this._savedDevices || []).find((d) => String(d.id) === String(devId));
        if (!target) return;
        await this.sensorManager.connect({
          mode: SENSOR_MODES.BLE,
          deviceName: target.device_name,
          capabilities: Array.isArray(target.capabilities) ? target.capabilities : ['heart_rate', 'cadence'],
          userId: this.userId,
          persist: false,
        });
      });
    });

    this.container.querySelectorAll('[data-delete-device]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const devId = btn.getAttribute('data-delete-device');
        if (!devId) return;
        const deleted = await this.sensorManager.deleteDevice(devId);
        if (deleted) await this.loadDevicesList();
      });
    });
  }

  destroy() {
    if (this._unsubscribe) this._unsubscribe();
  }
}