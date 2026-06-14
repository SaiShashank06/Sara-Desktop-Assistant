const StatusManager = {
  indicator: document.getElementById('status-indicator'),
  dot: document.querySelector('.status-dot'),
  text: document.querySelector('.status-text'),

  statusTexts: {
    idle: 'Ready',
    sleeping: 'Waiting for "Sara"',
    listening: 'Command mode',
    thinking: 'Thinking...',
    speaking: 'Speaking...'
  },

  setStatus(state) {
    // Valid states: 'idle', 'listening', 'thinking', 'speaking', 'sleeping'
    this.dot.className = `status-dot ${state}`;
    this.text.textContent = this.statusTexts[state] || state.charAt(0).toUpperCase() + state.slice(1);
  }
};
