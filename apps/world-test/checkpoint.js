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
  const avatar = Array.from(root.querySelectorAll('select')).find(s=>s.closest('label')?.textContent.startsWith('Practice avatar'));
  const fps = Array.from(root.querySelectorAll('select')).find(s=>s.closest('label')?.textContent.startsWith('FPS cap'));
  const position = () => root.querySelector('[aria-label="Campus position"]')?.textContent;
  const select = (control, value) => {control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));};
  if(!avatar || !fps) return 'waiting for controls';
  const steps = reopen ? ['Verify fresh session','Resume saved checkpoint'] : [
    'Select violet','Verify violet saved','Select 20 FPS','Verify 20 FPS',
    'right','right','right','Verify campus blocked','left','Verify campus recovery',
    'Practice obstacle course', ...Array(7).fill('right'), 'left', 'left',
    ...Array(6).fill('up'), 'Save checkpoint', 'Verify checkpoint saved', 'Back to collection quest', 'Resume saved checkpoint'
  ];
  const index = window.worldTestStep || 0;
  if (!index && !button('Practice obstacle course')) return 'waiting for menu';
  if (index === steps.length) {
    if (reopen ? root.textContent.includes('No saved checkpoint in this session.') : reached() && root.textContent.includes('Saved checkpoint resumed.')) return 'passed';
    return 'waiting for confirmation';
  }
  const name = steps[index];
  if (name === 'Save checkpoint' && !reached()) return 'waiting for checkpoint';
  const checks={
    'Verify fresh session':()=>avatar.value==='blue'&&!root.textContent.includes('Saved avatar restored.'),
    'Verify checkpoint saved':()=>root.textContent.includes('Checkpoint saved for this session.'),
    'Verify violet saved':()=>avatar.value==='violet'&&root.textContent.includes('Avatar saved for this session.'),
    'Verify 20 FPS':()=>fps.value==='20',
    'Verify campus blocked':()=>position()==='Campus position: -1, 0. Way blocked.',
    'Verify campus recovery':()=>position()==='Campus position: -1.5, 0.'
  };
  if (name==='Select violet'||name==='Select 20 FPS') {
    select(name==='Select violet'?avatar:fps,name==='Select violet'?'violet':'20');
    window.worldTestStep=index+1;return 'selected '+name;
  }
  if (checks[name]) {
    if(!checks[name]()) return 'waiting for '+name;
    window.worldTestStep=index+1;return 'verified '+name;
  }
  const next = button(name);
  if (!next) return 'waiting for ' + name;
  next.click();
  window.worldTestStep = index + 1;
  return 'clicked ' + name;
})
