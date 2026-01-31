// Tab component helpers (content script)

const Tabs = (() => {
  const TAB_KEYS = ['overview', 'news', 'analytics', 'social', 'settings'];

  function init(root, onChange) {
    const tabButtons = root.querySelectorAll('[data-cp-tab]');
    const panels = root.querySelectorAll('[data-cp-panel]');

    function setActive(key, persist = true) {
      TAB_KEYS.forEach(k => {
        const btn = root.querySelector(`[data-cp-tab="${k}"]`);
        const panel = root.querySelector(`[data-cp-panel="${k}"]`);
        if (btn) btn.classList.toggle('active', k === key);
        if (panel) panel.classList.toggle('active', k === key);
      });
      if (persist) {
        try { localStorage.setItem('contextPop.activeTab', key); } catch (e) {}
      }
      if (onChange) onChange(key);
    }

    tabButtons.forEach(btn => {
      btn.addEventListener('click', () => setActive(btn.dataset.cpTab));
      btn.setAttribute('role', 'tab');
    });

    panels.forEach(p => p.setAttribute('role', 'tabpanel'));

    let saved = 'overview';
    try {
      saved = localStorage.getItem('contextPop.activeTab') || 'overview';
    } catch (e) {}

    if (!TAB_KEYS.includes(saved)) saved = 'overview';
    setActive(saved, false);

    return { setActive };
  }

  return { init };
})();
