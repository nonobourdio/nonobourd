/**
 * Accessible image lightbox dialog controller.
 */
export function initLightbox(dialogEl) {
  const imgEl = dialogEl.querySelector('img');
  let lastTrigger = null;

  function open(src, alt = '', triggerEl = null) {
    lastTrigger = triggerEl;
    imgEl.src = src;
    imgEl.alt = alt;
    dialogEl.hidden = false;
    dialogEl.classList.add('open');
    dialogEl.focus();
  }

  function close() {
    if (!dialogEl.classList.contains('open')) return;
    dialogEl.classList.remove('open');
    dialogEl.hidden = true;
    imgEl.removeAttribute('src');
    imgEl.alt = '';
    if (lastTrigger && lastTrigger.isConnected) {
      lastTrigger.focus();
    }
    lastTrigger = null;
  }

  dialogEl.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  return { open, close };
}
