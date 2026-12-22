export class DeviceStatusBar {
    constructor(containerEl, sensorManager, { onOpenSettings = null } = {}) {
        this.container = containerEl;
        this.sensorManager = sensorManager;
        this.onOpenSettings = typeof onOpenSettings === 'function' ? onOpenSettings : () => { };
        this._toastTimer = null;
        this._resizeObserver = null;
        this._currentFullText = '';

        this._renderSkeleton();
        this._bindResizeCheck();
        this._unsubscribe = this.sensorManager.subscribe((snap) => this._updateStatus(snap));
    }

    _renderSkeleton() {
        if (!this.container) return;
        this.container.innerHTML = `
      <div class="kk-status-bar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,0.05);font-size:12px;min-width:0;">
        <button type="button" class="kk-status-pill" style="display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(15,23,42,0.12);background:#fff;border-radius:999px;padding:5px 11px;cursor:pointer;font-size:12px;min-width:0;max-width:100%;">
          <span class="kk-status-dot" style="width:13px;height:13px;border-radius:50%;background:#9ca3af;display:inline-block;flex-shrink:0;transition:background-color 0.2s ease,transform 0.2s ease;"></span>
          <span class="kk-marquee-viewport" style="display:none;position:relative;overflow:hidden;white-space:nowrap;min-width:0;max-width:190px;flex:1;">
            <span class="kk-marquee-track" style="display:inline-flex;align-items:center;white-space:nowrap;will-change:transform;">
              <span class="kk-status-text" style="font-weight:600;color:#111827;white-space:nowrap;"></span>
              <span class="kk-marquee-dup" aria-hidden="true" style="display:none;font-weight:600;color:#111827;padding-left:28px;white-space:nowrap;"></span>
            </span>
          </span>
        </button>
        <div class="kk-toast-slot" aria-live="polite" style="font-size:11px;color:#065f46;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
      </div>
    `;

        this.pillBtn = this.container.querySelector('.kk-status-pill');
        this.dotEl = this.container.querySelector('.kk-status-dot');
        this.viewportEl = this.container.querySelector('.kk-marquee-viewport');
        this.trackEl = this.container.querySelector('.kk-marquee-track');
        this.textEl = this.container.querySelector('.kk-status-text');
        this.dupEl = this.container.querySelector('.kk-marquee-dup');
        this.toastEl = this.container.querySelector('.kk-toast-slot');

        this.pillBtn?.addEventListener('click', () => this.onOpenSettings());
    }

    _buildConnectedLabel(snap) {
        const parts = [];
        if (snap.deviceName) parts.push(snap.deviceName);
        if (snap.batteryLevel != null) parts.push(`แบต ${snap.batteryLevel}%`);
        if (!parts.length) parts.push('เชื่อมต่อแล้ว');
        return parts.join(' • ');
    }

    _syncMarqueeOverflow() {
        if (!this.viewportEl || !this.trackEl || !this.textEl || !this.dupEl) return;
        if (this.viewportEl.style.display === 'none') return;

        // รีเซ็ตสถานะก่อนวัดความกว้างจริง
        this.trackEl.classList.remove('is-overflowing');
        this.trackEl.style.removeProperty('--kk-scroll-dist');
        this.trackEl.style.removeProperty('--kk-scroll-duration');
        this.dupEl.style.display = 'none';
        this.dupEl.textContent = '';

        const viewportWidth = this.viewportEl.clientWidth;
        const textWidth = this.textEl.scrollWidth;

        if (viewportWidth > 0 && textWidth > viewportWidth + 2) {
            const gapPx = 28;
            const scrollDistance = textWidth + gapPx;
            const durationSec = Math.max(4.5, Number((scrollDistance / 38).toFixed(2)));

            this.dupEl.textContent = this._currentFullText;
            this.dupEl.style.display = 'inline-block';
            this.trackEl.style.setProperty('--kk-scroll-dist', `${scrollDistance}px`);
            this.trackEl.style.setProperty('--kk-scroll-duration', `${durationSec}s`);
            this.trackEl.classList.add('is-overflowing');
        }
    }

    _bindResizeCheck() {
        const runCheck = () => requestAnimationFrame(() => this._syncMarqueeOverflow());
        window.addEventListener('resize', runCheck);
        this._onWindowResize = runCheck;

        if (typeof ResizeObserver !== 'undefined' && this.viewportEl) {
            this._resizeObserver = new ResizeObserver(runCheck);
            this._resizeObserver.observe(this.viewportEl);
        }
    }

    _updateStatus(snap) {
        if (!this.dotEl || !this.viewportEl || !this.textEl) return;

        if (snap?.connected) {
            this.dotEl.classList.add('is-connected');
            this.dotEl.style.background = '#16a34a';
            this.pillBtn.setAttribute('aria-label', 'สถานะอุปกรณ์: เชื่อมต่อแล้ว กดเพื่อตั้งค่า');

            this._currentFullText = this._buildConnectedLabel(snap);
            this.textEl.textContent = this._currentFullText;
            this.viewportEl.style.display = 'inline-flex';

            requestAnimationFrame(() => this._syncMarqueeOverflow());
        } else {
            // ยังไม่เชื่อมต่อ: แสดงเฉพาะจุดสีเทาโล่งๆ ไม่มีข้อความ แต่กดไปหน้าตั้งค่าได้เหมือนเดิม
            this.dotEl.classList.remove('is-connected');
            this.dotEl.style.background = '#9ca3af';
            this.dotEl.style.transform = 'scale(1)';
            this.pillBtn.setAttribute('aria-label', 'สถานะอุปกรณ์: ยังไม่เชื่อมต่อ กดเพื่อตั้งค่า');

            this._currentFullText = '';
            this.textEl.textContent = '';
            if (this.dupEl) {
                this.dupEl.textContent = '';
                this.dupEl.style.display = 'none';
            }
            this.trackEl?.classList.remove('is-overflowing');
            this.viewportEl.style.display = 'none';
        }
    }

    notify(type = 'info', message = '') {
        if (!this.toastEl) return;
        const colorMap = {
            success: '#065f46',
            warning: '#92400e',
            error: '#991b1b',
            info: '#1e40af',
        };
        this.toastEl.style.color = colorMap[type] || '#111827';
        this.toastEl.textContent = message;

        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            if (this.toastEl) this.toastEl.textContent = '';
        }, 3500);
    }

    destroy() {
        clearTimeout(this._toastTimer);
        if (this._onWindowResize) {
            window.removeEventListener('resize', this._onWindowResize);
        }
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
        }
        if (this._unsubscribe) this._unsubscribe();
    }
}