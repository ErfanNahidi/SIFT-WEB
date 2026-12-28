(function () {
  var theme = 'dark';
  var color = 'royal';
  try {
    var stored = localStorage.getItem('sift-theme');
    var systemDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    theme = stored === 'light' || stored === 'dark' ? stored : systemDark ? 'dark' : 'light';
    var storedColor = localStorage.getItem('sift-color');
    if (['royal', 'oxford', 'indigo', 'emerald', 'teal', 'purple', 'cherry', 'rose', 'amber', 'slate'].indexOf(storedColor) !== -1) color = storedColor;
  } catch (e) { /* localStorage unavailable */ }
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.color = color;
  var style = document.createElement('style');
  style.textContent = 'html[data-theme="light"]{background:#f2f5fa;color:#17222e}html[data-theme="dark"]{background:#0d1420;color:#eef4fb}';
  document.head.appendChild(style);
})();
