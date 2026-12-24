// Test-only. Poll once per native JS evaluation so React commits between clicks.
// No access to storage or game internals. A new WebView must start at the menu.
(reopen => {
  const root = document.querySelector('#root');
  if (!root) return 'waiting for document';
  const renderer = root.querySelector('.world-metrics strong')?.textContent;
  if (!/^WebGL [12]$/.test(renderer)) {
    return 'loading: ' + (renderer || 'no renderer') + ' ' + (root.querySelector('[role=alert]')?.textContent || '');
  }
  const button = name => Array.from(root.querySelectorAll('button'))
    .find(b => !b.disabled && b.textContent.trim() === name);
  const reached = () => Array.from(root.querySelectorAll('[role=status]'))
    .some(p => p.textContent === 'Checkpoints: 1 / 3.');
  const steps = reopen ? ['Resume saved checkpoint'] : [
    'Practice obstacle course', ...Array(7).fill('right'), 'left', 'left',
    ...Array(6).fill('up'), 'Save checkpoint'
  ];
  const index = window.worldTestStep || 0;
  if (!index && !button('Practice obstacle course')) return 'waiting for menu';
  if (index === steps.length) {
    if (reopen ? reached() : root.textContent.includes('Checkpoint saved on this browser.')) return 'passed';
    return 'waiting for confirmation';
  }
  const name = steps[index];
  if (name === 'Save checkpoint' && !reached()) return 'waiting for checkpoint';
  const next = button(name);
  if (!next) return 'waiting for ' + name;
  next.click();
  window.worldTestStep = index + 1;
  return 'clicked ' + name;
})
