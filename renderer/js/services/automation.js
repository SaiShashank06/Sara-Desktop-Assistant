const AutomationService = {
  customAppsKey: 'sara_custom_apps',
  commonWebsites: {
    youtube: 'https://www.youtube.com',
    google: 'https://www.google.com',
    gmail: 'https://mail.google.com',
    github: 'https://github.com',
    chatgpt: 'https://chatgpt.com',
    facebook: 'https://www.facebook.com',
    instagram: 'https://www.instagram.com',
    twitter: 'https://x.com',
    x: 'https://x.com',
    reddit: 'https://www.reddit.com',
    wikipedia: 'https://www.wikipedia.org',
    linkedin: 'https://www.linkedin.com',
    amazon: 'https://www.amazon.com',
    netflix: 'https://www.netflix.com'
  },

  builtIns: [
    {
      type: 'brave',
      label: 'Brave',
      aliases: ['brave', 'brave browser', 'browser']
    },
    {
      type: 'vscode',
      label: 'VS Code',
      aliases: ['vs code', 'vscode', 'visual studio code', 'code']
    },
    {
      type: 'explorer',
      label: 'File Explorer',
      aliases: ['file explorer', 'explorer', 'files']
    },
    {
      type: 'thispc',
      label: 'This PC',
      aliases: ['this pc', 'thispc', 'my computer', 'computer', 'pc', 'this pc folder']
    },
    {
      type: 'downloads',
      label: 'Downloads',
      aliases: ['downloads', 'download', 'download folder', 'downloads folder']
    }
  ],

  async tryHandle(text) {
    const targetName = this.extractOpenTarget(text);
    if (!targetName) {
      return { handled: false };
    }

    const target = this.resolveTarget(targetName);
    if (!target) {
      return {
        handled: true,
        ok: false,
        message: `I do not know how to open "${targetName}" yet. Add it under Settings > Desktop Automation.`
      };
    }

    try {
      const result = await window.saraAPI.openDesktopTarget(target);
      return {
        handled: true,
        ok: true,
        message: `Opening ${result.label || target.label}.`
      };
    } catch (error) {
      return {
        handled: true,
        ok: false,
        message: `Could not open ${target.label}: ${error.message || error}`
      };
    }
  },

  extractOpenTarget(text) {
    const cleaned = (text || '')
      .trim()
      .replace(/^(sara|sarah|sera)\b[\s,;:.-]*/i, '')
      .replace(/^(please|hey|okay|ok)\b[\s,;:.-]*/i, '');

    const match = cleaned.match(/^(open|launch|start|run)\s+(.+)$/i);
    if (!match) return '';

    return match[2]
      .replace(/^(the|my)\s+/i, '')
      .replace(/[.!?]+$/g, '')
      .trim();
  },

  resolveTarget(targetName) {
    const normalized = this.normalize(targetName);
    const builtIn = this.builtIns.find((item) => item.aliases.some((alias) => this.normalize(alias) === normalized));

    if (builtIn) {
      return {
        type: builtIn.type,
        label: builtIn.label
      };
    }

    const customApp = this.getCustomApps().find((app) => this.normalize(app.name) === normalized);
    if (!customApp) {
      return this.resolveWebsiteTarget(targetName);
    }

    return {
      type: 'custom',
      label: customApp.name,
      name: customApp.name,
      path: customApp.path
    };
  },

  resolveWebsiteTarget(targetName) {
    const value = (targetName || '').trim().toLowerCase();
    const compact = value.replace(/\s+/g, '');

    if (this.commonWebsites[compact]) {
      return {
        type: 'website',
        label: this.titleCase(compact),
        url: this.commonWebsites[compact]
      };
    }

    if (/^https?:\/\/[^\s]+$/i.test(value)) {
      return {
        type: 'website',
        label: value,
        url: value
      };
    }

    if (/^www\.[^\s]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(value)) {
      return {
        type: 'website',
        label: value,
        url: `https://${value}`
      };
    }

    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^\s]*)?$/i.test(value)) {
      return {
        type: 'website',
        label: value,
        url: `https://${value}`
      };
    }

    return null;
  },

  getCustomApps() {
    try {
      const apps = JSON.parse(localStorage.getItem(this.customAppsKey) || '[]');
      return Array.isArray(apps) ? apps.filter((app) => app && app.name && app.path) : [];
    } catch (_) {
      return [];
    }
  },

  saveCustomApps(apps) {
    localStorage.setItem(this.customAppsKey, JSON.stringify(apps));
  },

  addCustomApp(name, appPath) {
    const cleanName = (name || '').trim();
    const cleanPath = (appPath || '').trim();

    if (!cleanName || !cleanPath) {
      throw new Error('Custom apps need both a name and a path.');
    }

    const apps = this.getCustomApps();
    const existingIndex = apps.findIndex((app) => this.normalize(app.name) === this.normalize(cleanName));
    const app = { name: cleanName, path: cleanPath };

    if (existingIndex >= 0) {
      apps[existingIndex] = app;
    } else {
      apps.push(app);
    }

    this.saveCustomApps(apps);
    return app;
  },

  removeCustomApp(name) {
    const apps = this.getCustomApps().filter((app) => this.normalize(app.name) !== this.normalize(name));
    this.saveCustomApps(apps);
    return apps;
  },

  normalize(value) {
    return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  },

  titleCase(value) {
    return (value || '').replace(/\b\w/g, (char) => char.toUpperCase());
  }
};
