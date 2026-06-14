const SidebarManager = {
  navItems: document.querySelectorAll('.nav-item'),
  views: document.querySelectorAll('.view-section'),

  init() {
    this.navItems.forEach(item => {
      item.addEventListener('click', () => {
        this.selectView(item.dataset.view);
      });
    });
  },

  selectView(viewName) {
    this.navItems.forEach(item => {
      item.classList.toggle('active', item.dataset.view === viewName);
    });
    this.switchView(viewName);
  },
  
  switchView(viewName) {
    this.views.forEach(view => {
      if (view.id === `view-${viewName}`) {
        view.classList.add('active');
      } else {
        view.classList.remove('active');
      }
    });
  }
};
