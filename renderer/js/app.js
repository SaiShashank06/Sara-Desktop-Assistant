document.addEventListener('DOMContentLoaded', async () => {
  // Initialize UI managers
  SidebarManager.init();
  MonitorManager.init();
  FileAnalysisService.init();
  ChatManager.init();
  
  // Set initial status
  StatusManager.setStatus('idle');
  
  // Initialize settings (fetches models from Ollama)
  await SettingsManager.init(); 
});
