/**
 * Navigation tree loader, accessible DOM builder, and active-page tracker.
 */

export function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function setFolderExpanded(li, expanded) {
  li.classList.toggle('collapsed', !expanded);
  const toggle = li.querySelector(':scope > .toggle');
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(expanded));
  }
}

function createItem(item) {
  const li = document.createElement('li');

  if (item.children) {
    const expanded = Boolean(item.open);
    if (!expanded) li.classList.add('collapsed');

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'toggle';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', `Déplier ou replier ${item.name}`);
    li.appendChild(toggle);

    if (item.path) {
      const a = document.createElement('a');
      a.href = '#' + encodePath(item.path);
      a.dataset.page = item.path;
      a.textContent = item.name;
      li.appendChild(a);
    } else {
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'folder-label';
      label.textContent = item.name;
      li.appendChild(label);
    }

    const ul = document.createElement('ul');
    for (const child of item.children) {
      ul.appendChild(createItem(child));
    }
    li.appendChild(ul);
  } else {
    const spacer = document.createElement('span');
    spacer.className = 'toggle-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    li.appendChild(spacer);

    const a = document.createElement('a');
    a.href = '#' + encodePath(item.path);
    a.dataset.page = item.path;
    a.textContent = item.name;
    li.appendChild(a);
  }

  return li;
}

function registerPages(items, pageMap, labelMap) {
  for (const item of items) {
    if (item.path) {
      pageMap[item.path] = item.children ? 'folder' : 'leaf';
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
      if (current) {
        el.setAttribute('aria-current', 'page');
        // Expand ancestor folders so the active page stays visible in the tree.
        let li = el.closest('li');
        while (li) {
          if (li.querySelector(':scope > ul')) {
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
