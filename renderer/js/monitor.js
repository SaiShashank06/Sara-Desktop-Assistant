const MonitorManager = {
  updateIntervalMs: 2000,
  timer: null,
  elements: {},

  init() {
    this.elements = {
      updated: document.getElementById('monitor-updated'),
      health: document.getElementById('monitor-health'),
      cpuValue: document.getElementById('cpu-value'),
      cpuBar: document.getElementById('cpu-bar'),
      cpuDetail: document.getElementById('cpu-detail'),
      gpuValue: document.getElementById('gpu-value'),
      gpuBar: document.getElementById('gpu-bar'),
      gpuDetail: document.getElementById('gpu-detail'),
      gpuTempValue: document.getElementById('gpu-temp-value'),
      gpuTempBar: document.getElementById('gpu-temp-bar'),
      gpuTempDetail: document.getElementById('gpu-temp-detail'),
      ramValue: document.getElementById('ram-value'),
      ramBar: document.getElementById('ram-bar'),
      ramDetail: document.getElementById('ram-detail'),
      batteryValue: document.getElementById('battery-value'),
      batteryBar: document.getElementById('battery-bar'),
      batteryDetail: document.getElementById('battery-detail')
    };

    this.update();
    this.timer = setInterval(() => this.update(), this.updateIntervalMs);
  },

  async update() {
    if (!window.saraAPI || !window.saraAPI.getSystemMetrics) return;

    try {
      const metrics = await window.saraAPI.getSystemMetrics();
      this.render(metrics);
      this.elements.health.textContent = 'Live';
      this.elements.health.classList.remove('error');
    } catch (error) {
      this.elements.health.textContent = 'Offline';
      this.elements.health.classList.add('error');
      this.elements.updated.textContent = error.message || 'Unable to read metrics.';
    }
  },

  render(metrics) {
    this.renderPercentMetric(
      this.elements.cpuValue,
      this.elements.cpuBar,
      metrics.cpu && metrics.cpu.usage,
      '%'
    );
    this.elements.cpuDetail.textContent = metrics.cpu
      ? `${metrics.cpu.cores} cores - ${metrics.cpu.model}`
      : 'CPU metrics unavailable';

    this.renderPercentMetric(
      this.elements.gpuValue,
      this.elements.gpuBar,
      metrics.gpu && metrics.gpu.usage,
      '%'
    );
    this.elements.gpuDetail.textContent = metrics.gpu && metrics.gpu.name
      ? metrics.gpu.name
      : 'GPU usage unavailable';

    const temperature = metrics.gpu && metrics.gpu.temperature;
    this.renderTemperatureMetric(temperature);

    this.renderPercentMetric(
      this.elements.ramValue,
      this.elements.ramBar,
      metrics.ram && metrics.ram.usage,
      '%'
    );
    this.elements.ramDetail.textContent = metrics.ram
      ? `${this.formatBytes(metrics.ram.used)} used of ${this.formatBytes(metrics.ram.total)}`
      : 'RAM metrics unavailable';

    const battery = metrics.battery;
    this.renderPercentMetric(
      this.elements.batteryValue,
      this.elements.batteryBar,
      battery && battery.available ? battery.percent : null,
      '%'
    );
    this.elements.batteryDetail.textContent = battery && battery.available
      ? (battery.charging ? 'Charging' : 'On battery')
      : 'Battery not detected';

    this.elements.updated.textContent = `Updated ${new Date(metrics.timestamp).toLocaleTimeString()}`;
  },

  renderPercentMetric(valueEl, barEl, value, suffix) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      valueEl.textContent = 'N/A';
      barEl.style.width = '0%';
      barEl.dataset.level = 'none';
      return;
    }

    valueEl.textContent = `${Math.round(number)}${suffix}`;
    barEl.style.width = `${Math.max(0, Math.min(100, number))}%`;
    barEl.dataset.level = number >= 85 ? 'high' : number >= 65 ? 'medium' : 'normal';
  },

  renderTemperatureMetric(value) {
    const temperature = Number(value);
    if (!Number.isFinite(temperature)) {
      this.elements.gpuTempValue.textContent = 'N/A';
      this.elements.gpuTempBar.style.width = '0%';
      this.elements.gpuTempBar.dataset.level = 'none';
      this.elements.gpuTempDetail.textContent = 'GPU temperature unavailable from current driver.';
      return;
    }

    this.elements.gpuTempValue.textContent = `${Math.round(temperature)}C`;
    this.elements.gpuTempBar.style.width = `${Math.max(0, Math.min(100, temperature))}%`;
    this.elements.gpuTempBar.dataset.level = temperature >= 85 ? 'high' : temperature >= 70 ? 'medium' : 'normal';
    this.elements.gpuTempDetail.textContent = 'Reported by local hardware sensors.';
  },

  formatBytes(bytes) {
    const gb = bytes / 1024 / 1024 / 1024;
    return `${gb.toFixed(1)} GB`;
  }
};
