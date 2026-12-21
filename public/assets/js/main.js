/**
 * Site shell entrypoint: hash router, request cancellation, and page caching.
 */
import { initLightbox } from './lightbox.js';
import { initEasterEggs } from './easter-eggs.js';
import { loadTree, encodePath } from './tree.js';
import { renderMarkdownPage } from './markdown.js';
import { createSubsiteController, isSubsite } from './subsite.js';

const IS_LOCAL =
  location.hostname === 'localhost' || location.hostname === '127.0.0.1';

const switcherEl = document.querySelector('.page-switcher');
const treeEl = document.querySelector('.page-switcher .tree');
const titleEl = document.querySelector('.mainpage-title');
const headingEl = document.querySelector('.mainpage-heading');
const contentEl = document.querySelector('.mainpage-content');
const lightboxEl = document.getElementById('lightbox');

function getHashPage() {
  const raw = location.hash.slice(1);
  if (!raw) return 'Home';
  try {
    return decodeURIComponent(raw) || 'Home';
  } catch {
    return raw;
  }
}

function setDocumentTitle(pageTitle) {
  document.title =
    pageTitle && pageTitle !== 'Home'
      ? `${pageTitle} — nonobourdio`
      : 'nonobourdio';
}

function showNotFound() {
  titleEl.querySelectorAll('.title-button').forEach((el) => el.remove());
  headingEl.textContent = '';
  titleEl.hidden = true;
  contentEl.innerHTML = '<p>Erreur : Page introuvable</p>';
  setDocumentTitle('Page introuvable');
}

function pageUrls(name, pageMap) {
  const kind = pageMap[name];
  if (kind === 'folder') return [`${name}/currentfolder.md`];
  if (kind === 'leaf') return [`${name}.md`];
  return [`${name}.md`, `${name}/currentfolder.md`];
}

async function fetchMarkdown(urls, signal) {
  for (const path of urls) {
    const response = await fetch(encodePath(path), {
      signal,
      cache: IS_LOCAL ? 'no-store' : 'default',
    });
    if (response.ok) {
      return response.text();
    }
  }
  return null;
}

async function start() {
  if (location.protocol === 'file:') return;

  const lightbox = initLightbox(lightboxEl);
  initEasterEggs();

  let tree;
  try {
    tree = await loadTree(switcherEl, treeEl, { isLocal: IS_LOCAL });
  } catch {
    titleEl.hidden = true;
    contentEl.innerHTML =
      '<p class="error-message">Erreur : impossible de charger l\'arbre.</p>';
    return;
  }

  const subsite = createSubsiteController({
    titleEl,
    headingEl,
    contentEl,
    pageMap: tree.pageMap,
    lightbox,
    onTitleChange: setDocumentTitle,
  });

  const mdCache = new Map();
  let fetchController = null;
  let navToken = 0;
  let hasNavigated = false;

  async function loadPage(name) {
    if (fetchController) fetchController.abort();
    fetchController = new AbortController();
    const { signal } = fetchController;
    const token = ++navToken;

    tree.highlightCurrent(name);
    subsite.unwatch();

    if (hasNavigated) {
      window.scrollTo({ top: 0 });
    }
    hasNavigated = true;

    if (isSubsite(name)) {
      if (!subsite.load(name)) {
        showNotFound();
      }
      return;
    }

    if (tree.pageMap[name] === 'folder-html') {
      if (!subsite.load(name, `${name}/currentfolder.html`)) {
        showNotFound();
      }
      return;
    }

    const htmlAlias = `${name}.html`;
    if (!(name in tree.pageMap) && htmlAlias in tree.pageMap) {
      tree.highlightCurrent(htmlAlias);
      if (!subsite.load(htmlAlias)) {
        showNotFound();
      }
      return;
    }

    const fallbackTitle = tree.labelMap[name] || name.split('/').pop() || '';

    try {
      let md = !IS_LOCAL ? mdCache.get(name) : undefined;
      if (md === undefined) {
        md = await fetchMarkdown(pageUrls(name, tree.pageMap), signal);
        if (token !== navToken) return;
        if (md !== null && !IS_LOCAL) {
          mdCache.set(name, md);
        }
      }

      if (md === null) {
        showNotFound();
        return;
      }

      const renderedTitle = renderMarkdownPage(md, {
        fallbackTitle,
        titleEl,
        headingEl,
        contentEl,
        lightbox,
      });
      setDocumentTitle(renderedTitle);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (token !== navToken) return;
      showNotFound();
    }
  }

  window.addEventListener('hashchange', () => {
    loadPage(getHashPage());
  });

  loadPage(getHashPage());
}

start();
