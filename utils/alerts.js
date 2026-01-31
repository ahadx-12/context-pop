// alerts.js - local notifications only

const Alerts = (() => {
  function notify(title, message) {
    try {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title,
        message
      });
    } catch (e) {
      // ignore
    }
  }

  return { notify };
})();
