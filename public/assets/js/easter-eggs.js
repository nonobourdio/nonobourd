/**
 * Keyboard secret sequence easter eggs.
 */
const SECRETS = [
  {
    code: 'harris',
    src: 'https://www.image2url.com/r2/default/audio/1781009311475-c5128284-7ede-45f2-b3da-2bdf6874b4fa.mp3',
  },
  {
    code: 'sahdow',
    src: 'https://www.image2url.com/r2/default/files/1781909302015-e2090007-3ba2-4525-9627-b8608b7da54b.mp3',
  },
];

export function initEasterEggs() {
  const maxLen = Math.max(...SECRETS.map((s) => s.code.length));
  let buffer = '';

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const target = e.target;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    buffer = (buffer + e.key.toLowerCase()).slice(-maxLen);
    for (const secret of SECRETS) {
      if (buffer.endsWith(secret.code)) {
        buffer = '';
        new Audio(secret.src).play().catch(() => {});
        break;
      }
    }
  });
}
