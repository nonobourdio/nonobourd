/**
 * Navigation tree loader, accessible DOM builder, and active-page tracker.
 */

export function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

const CHEVRON_SVG =
  '<svg class="toggle-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">' +
  '<path d="M4.25 2.5L7.75 6L4.25 9.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';

function setFolderExpanded(li, expanded) {
  li.classList.toggle('collapsed', !expanded);
  const toggle = li.querySelector(':scope > .tree-row > .toggle');
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(expanded));
  }
  const children = li.querySelector(':scope > .tree-children');
  if (children) {
    children.inert = !expanded;
  }
}

function createItem(item) {
  const li = document.createElement('li');
  li.className = 'tree-item';

  const row = document.createElement('div');
  row.className = 'tree-row';

  if (item.children) {
    const expanded = Boolean(item.open);
    li.classList.add('is-folder');
    if (!expanded) li.classList.add('collapsed');

    const goo = document.createElement('div');
    goo.className = 'tree-goo';
    goo.setAttribute('aria-hidden', 'true');

    const gooPill = document.createElement('span');
    gooPill.className = 'tree-goo-pill';
    const gooDot = document.createElement('span');
    gooDot.className = 'tree-goo-dot';
    goo.append(gooDot, gooPill);
    row.appendChild(goo);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'toggle';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', `Déplier ou replier ${item.name}`);
    toggle.innerHTML = CHEVRON_SVG;
    row.appendChild(toggle);

    if (item.path) {
      const a = document.createElement('a');
      a.className = 'tree-label';
      a.href = '#' + encodePath(item.path);
      a.dataset.page = item.path;
      a.textContent = item.name;
      row.appendChild(a);
    } else {
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'tree-label folder-label';
      label.textContent = item.name;
      row.appendChild(label);
    }

    li.appendChild(row);

    const childrenWrap = document.createElement('div');
    childrenWrap.className = 'tree-children';
    childrenWrap.inert = !expanded;

    const ul = document.createElement('ul');
    for (const child of item.children) {
      ul.appendChild(createItem(child));
    }
    childrenWrap.appendChild(ul);
    li.appendChild(childrenWrap);
  } else {
    li.classList.add('is-leaf');

    const a = document.createElement('a');
    a.className = 'tree-label';
    a.href = '#' + encodePath(item.path);
    a.dataset.page = item.path;
    a.textContent = item.name;
    row.appendChild(a);

    li.appendChild(row);
  }

  return li;
}

function registerPages(items, pageMap, labelMap) {
  for (const item of items) {
    if (item.path) {
      pageMap[item.path] = item.children
        ? item.html
          ? 'folder-html'
          : 'folder'
        : 'leaf';
      labelMap[item.path] = item.name;
    }
    if (item.children) {
      registerPages(item.children, pageMap, labelMap);
    }
  }
}

export async function loadTree(switcherEl, treeEl, { isLocal }) {
  const response = await fetch('tree-content.json', {
    cache: isLocal ? 'no-store' : 'default',
  });
  if (!response.ok) {
    throw new Error(`Failed to load tree-content.json (${response.status})`);
  }

  const pages = await response.json();
  const pageMap = Object.create(null);
  const labelMap = Object.create(null);
  registerPages(pages, pageMap, labelMap);

  treeEl.innerHTML = '';
  for (const item of pages) {
    treeEl.appendChild(createItem(item));
  }

  switcherEl.addEventListener('click', (e) => {
    const toggleTrigger = e.target.closest('.toggle, .folder-label');
    if (toggleTrigger) {
      const li = toggleTrigger.closest('li');
      if (li) {
        setFolderExpanded(li, li.classList.contains('collapsed'));
      }
      return;
    }

    const link = e.target.closest('[data-page]');
    if (link) {
      e.preventDefault();
      location.hash = encodePath(link.dataset.page);
    }
  });

  function highlightCurrent(name) {
    treeEl.querySelectorAll('[data-page]').forEach((el) => {
      const current = el.dataset.page === name;
      el.classList.toggle('current', current);
      const row = el.closest('.tree-row');
      if (row) {
        row.classList.toggle('is-current', current);
      }
      if (current) {
        el.setAttribute('aria-current', 'page');
        // Expand ancestor folders so the active page stays visible in the tree.
        let li = el.closest('li');
        while (li) {
          if (li.classList.contains('is-folder')) {
            setFolderExpanded(li, true);
          }
          li = li.parentElement ? li.parentElement.closest('li') : null;
        }
      } else {
        el.removeAttribute('aria-current');
      }
    });
  }

  return { pageMap, labelMap, highlightCurrent };
}
