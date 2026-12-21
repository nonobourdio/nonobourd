/**
 * Standalone HTML subsite loader, ResizeObserver auto-sizing, and link bridge.
 */
import { encodePath } from './tree.js';
import { bindTitleButton } from './markdown.js';

export function isSubsite(name) {
  return name.toLowerCase().endsWith('.html');
}

// Width of a scrollbar in a document: 0 where scrollbars overlay content.
function scrollbarWidth(doc) {
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll';
  (doc.body || doc.documentElement).appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
}

function fitSubsite(frame) {
  const doc = frame.contentDocument;
  if (!doc || !frame.isConnected) return;
  const html = doc.documentElement;
  const body = doc.body;

  // Measured with the scrollbar off so an intermediate vertical scrollbar
  // does not narrow the layout and inflate height permanently.
  frame.setAttribute('scrolling', 'no');

  let height = Math.max(
    Math.ceil(html.getBoundingClientRect().height),
    body ? body.scrollHeight : 0
  );
  if (html.scrollHeight > frame.clientHeight) {
    height = Math.max(height, html.scrollHeight);
  }

  // Pages significantly wider than the panel keep horizontal scrolling.
  const wide = html.scrollWidth > html.clientWidth + 20;
  if (wide) height += scrollbarWidth(doc);

  // Add 1px headroom to prevent sub-pixel scrollbar flicker.
  if (height !== frame.clientHeight) {
    frame.style.height = `${height + 1}px`;
  }
  frame.setAttribute('scrolling', wide ? 'auto' : 'no');
}

export function createSubsiteController({
  titleEl,
  headingEl,
  contentEl,
  pageMap,
  lightbox = null,
  onTitleChange,
}) {
  const siteRoot = new URL('./', document.baseURI).pathname;
  let cleanup = () => {};
  let watchedDoc = null;
  let startTimer = null;

  function unwatch() {
    if (startTimer !== null) {
      clearTimeout(startTimer);
      startTimer = null;
    }
    cleanup();
    cleanup = () => {};
    watchedDoc = null;
  }

  function onSubsiteClick(e, frame) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) {
      if (lightbox) {
        const img = e.target.closest && e.target.closest('img.zoomable');
        if (img) {
          lightbox.open(img.currentSrc || img.src, img.alt || '', img);
        }
      }
      return;
    }

    let url;
    try {
      url = new URL(a.href);
    } catch {
      return;
    }

    // Leave non-HTTP schemes (mailto:, tel:, etc.) to the browser.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    if (url.origin !== location.origin) {
      if (!a.target || a.target === '_self') {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      return;
    }

    if (a.target && a.target !== '_self') return;

    if (['', 'index', 'index.html'].some((part) => url.pathname === siteRoot + part)) {
      e.preventDefault();
      let targetHash = '';
      if (url.hash) {
        try {
          targetHash = encodePath(decodeURIComponent(url.hash.slice(1)));
        } catch {
          targetHash = url.hash.slice(1);
        }
      }
      location.hash = targetHash;
    } else if (url.pathname === frame.contentWindow.location.pathname) {
      e.preventDefault();
      let id = '';
      try {
        id = decodeURIComponent(url.hash.slice(1));
      } catch {
        id = url.hash.slice(1);
      }
      const target = id ? frame.contentDocument.getElementById(id) : null;
      const top = target ? target.getBoundingClientRect().top : 0;
      window.scrollTo({
        top: frame.getBoundingClientRect().top + top + window.scrollY,
        behavior: 'smooth',
      });
    } else {
      let page = '';
      try {
        page = decodeURIComponent(url.pathname.slice(siteRoot.length));
      } catch {
        page = url.pathname.slice(siteRoot.length);
      }
      if (!url.hash && page in pageMap) {
        e.preventDefault();
        location.hash = encodePath(page);
      }
    }
  }

  function watch(frame) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc || doc === watchedDoc) return;

    cleanup();
    watchedDoc = doc;

    const ac = new AbortController();
    const { signal } = ac;
    const refit = () => fitSubsite(frame);
    refit();

    const observer = new win.ResizeObserver(refit);
    const observe = () => {
      if (doc.documentElement) observer.observe(doc.documentElement);
      if (doc.body) observer.observe(doc.body);
    };
    observe();

    const bindButtons = () => {
      doc.querySelectorAll('.title-button').forEach((btn) => bindTitleButton(btn, { signal }));
    };
    bindButtons();

    doc.addEventListener(
      'DOMContentLoaded',
      () => {
        observe();
        bindButtons();
      },
      { signal }
    );
    win.addEventListener('load', refit, { capture: true, signal });
    doc.addEventListener('click', (e) => onSubsiteClick(e, frame), { signal });
    if (lightbox) {
      doc.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          const img = e.target.closest && e.target.closest('img.zoomable');
          if (!img || img.closest('a[href]')) return;
          e.preventDefault();
          lightbox.open(img.currentSrc || img.src, img.alt || '', img);
        },
        { signal }
      );
    }
    if (doc.fonts) {
      doc.fonts.ready.then(() => {
        if (!signal.aborted) refit();
      });
    }

    cleanup = () => {
      ac.abort();
      observer.disconnect();
      watchedDoc = null;
    };
  }

  function whenSubsiteStarts(frame, then) {
    const wait = (tries) => {
      if (!frame.isConnected || tries > 750) {
        startTimer = null;
        return;
      }
      const doc = frame.contentDocument;
      if (doc && doc.URL !== 'about:blank') {
        startTimer = null;
        then(doc);
      } else {
        startTimer = setTimeout(() => wait(tries + 1), 40);
      }
    };
    wait(0);
  }

  function load(name, src = name) {
    if (!(name in pageMap)) return false;

    titleEl.querySelectorAll('.title-button').forEach((el) => el.remove());

    const fallbackTitle = name.split('/').pop().replace(/\.html$/i, '');
    headingEl.textContent = fallbackTitle;
    titleEl.hidden = false;
    onTitleChange(fallbackTitle);

    contentEl.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.className = 'subsite';
    frame.title = fallbackTitle;
    frame.setAttribute('scrolling', 'no');
    contentEl.appendChild(frame);

    const updateTitle = () => {
      const doc = frame.contentDocument;
      if (!doc || !frame.isConnected) return;
      const title = doc.title.trim();
      if (title && !/^untitled( page)?$/i.test(title)) {
        headingEl.textContent = title;
        frame.title = title;
        onTitleChange(title);
      }
    };

    const attach = () => {
      if (!frame.isConnected) return;
      watch(frame);
      updateTitle();
    };

    frame.addEventListener('load', attach);
    frame.src = encodePath(src);

    whenSubsiteStarts(frame, (doc) => {
      attach();
      doc.addEventListener('DOMContentLoaded', updateTitle, { once: true });
    });

    return true;
  }

  return { load, unwatch };
}
