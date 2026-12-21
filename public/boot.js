(function () {
  var finished = false;
  var lastFailure = '';
  var sent = {};

  function text(value, limit) {
    return String(value == null ? '' : value).slice(0, limit || 1000);
  }

  function reportPath(value) {
    if (!value || /^(github|jsdelivr|origin|none)$/.test(value)) return value || '';
    try {
      var url = new URL(value, location.href);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        return text(url.origin + url.pathname, 500);
      }
    } catch (_) {}
    return '';
  }

  // Error messages and stack traces can contain a pasted value or a complete URL.
  function failureCode(detail) {
    var reason = text(detail, 500);
    if (/stylesheet/i.test(reason)) return 'stylesheet';
    if (/timeout|deadline|not_started/i.test(reason)) return 'timeout';
    if (/module|chunk|import/i.test(reason)) return 'module';
    if (/network|fetch|offline/i.test(reason)) return 'network';
    if (/resource_load_failed|sources exhausted|недоступны/i.test(reason)) return 'resource';
    if (/syntaxerror/i.test(reason)) return 'syntax';
    if (/typeerror/i.test(reason)) return 'type';
    return 'unknown';
  }

  function report(type, detail, source) {
    var path = reportPath(source);
    var code = failureCode(detail);
    var key = text(type, 40) + ':' + code + ':' + path;
    if (sent[key]) return;
    sent[key] = true;
    lastFailure = text(detail, 1000) || lastFailure;

    try {
      fetch('/api/client-boot', {
        method: 'POST',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: text(type, 40),
          detail: code,
          source: path,
          href: reportPath(location.href),
          online: navigator.onLine
        }),
        keepalive: true
      }).catch(function () {});
    } catch (_) {}
  }

  window.__memoraReportBoot = report;

  window.addEventListener('error', function (event) {
    var target = event.target;
    var source = event.filename || (target && (target.src || target.href)) || '';
    var detail = event.message || (source ? 'resource_load_failed' : 'unknown_error');
    report('error', detail, source);
  }, true);

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    report('unhandledrejection', reason && (reason.message || reason.name) || reason || 'unknown_rejection', '');
  });

  window.__memoraBootDone = function () {
    finished = true;
    clearTimeout(window.__memoraBootTimer);
  };

  function showFailure(detail) {
    if (finished) return;
    clearTimeout(window.__memoraBootTimer);
    report('timeout', detail || lastFailure || 'application_module_not_started', '');

    var loader = document.getElementById('global-loader');
    if (!loader) return;
    loader.innerHTML = '';

    var panel = document.createElement('div');
    panel.className = 'global-loader__failure';
    var title = document.createElement('strong');
    title.textContent = 'Загрузка приложения остановилась';
    var message = document.createElement('div');
    message.textContent = 'Повторите загрузку страницы, чтобы проверить соединение заново.';
    var button = document.createElement('button');
    button.className = 'global-loader__retry';
    button.type = 'button';
    button.textContent = 'Повторить загрузку';
    button.onclick = function () {
      var next = new URL(location.href);
      next.searchParams.delete('__memora_boot');
      next.searchParams.set('recovery', Date.now());
      location.replace(next.href);
    };
    panel.appendChild(title);
    panel.appendChild(message);
    panel.appendChild(button);
    loader.appendChild(panel);
  }
  window.__memoraBootFailed = showFailure;
  window.__memoraBootTimer = setTimeout(showFailure, 12000);
})();
