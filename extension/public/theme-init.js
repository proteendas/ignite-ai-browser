// Applies the last-known theme and glass level synchronously, before React
// mounts, so a light-theme user never sees a dark flash. The value is written
// to localStorage by src/ui/theme.ts whenever settings change.
(function () {
  try {
    var t = localStorage.getItem('ignite-theme') || 'dark';
    var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.dataset.glass = localStorage.getItem('ignite-glass') || 'standard';
  } catch (e) {}
})();
