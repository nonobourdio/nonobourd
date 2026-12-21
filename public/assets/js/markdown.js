/**
 * Markdown renderer, shortcode preprocessor, and DOM post-processor.
 */
import { Marked } from '../vendor/marked.esm.js';

const mdParser = new Marked({ breaks: true, gfm: true });

const DOWNLOAD_ICON_SVG =
  '<svg class="title-button-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<svg x="0" y="0" width="16" height="11.8" viewBox="0 0 16 11.8" overflow="hidden">' +
  '<g class="title-button-icon-arrow">' +
  '<path d="M8 2.25v7.5"/>' +
  '<path d="M4.75 6.75L8 10L11.25 6.75"/>' +
  '</g>' +
  '</svg>' +
  '<path class="title-button-icon-tray" d="M2.5 10.75v1.5A1.25 1.25 0 0 0 3.75 13.5h8.5a1.25 1.25 0 0 0 1.25-1.25v-1.5"/>' +
  '</svg>';

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHref(url) {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return !/^(javascript|vbscript|data):/i.test(trimmed);
}

function sanitizeColor(value) {
  const trimmed = (value || '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed) || /^[a-z]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '#000002';
}

function preprocessShortcodes(md) {
  // [vimeo:ID]
  md = md.replace(/\[vimeo:([^\]]+)\]/gi, (_, rawId) => {
    const id = rawId.trim().replace(/[^a-zA-Z0-9/?=&_-]/g, '');
    if (!id) return '';
    return `<div class="site-video"><iframe src="https://player.vimeo.com/video/${escapeHtml(id)}" allow="autoplay; fullscreen" allowfullscreen></iframe></div>`;
  });

  // [gallery] ... [/gallery]
  md = md.replace(/\[gallery\]([\s\S]*?)\[\/gallery\]/gi, (match, content) => {
    const imgs = content.match(/!\[([^\]]*)\]\(([^)]+)\)/g);
    if (!imgs) return match;
    const tags = imgs
      .map((token) => {
        const parts = token.match(/!\[([^\]]*)\]\(([^)]+)\)/);
        if (!parts || !isSafeHref(parts[2])) return '';
        return `<img src="${escapeHtml(parts[2].trim())}" alt="${escapeHtml(parts[1])}">`;
      })
      .filter(Boolean);
    return tags.length ? `<div class="image-row">${tags.join('')}</div>` : match;
  });

  // [split] left --- right [/split]
  md = md.replace(/\[split\]([\s\S]*?)\[\/split\]/gi, (match, content) => {
    const parts = content
      .split(/\n\s*---\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 2) return match;
    return `<div class="split-row"><div class="split-cell">${mdParser.parse(parts[0])}</div><div class="split-cell">${mdParser.parse(parts[1])}</div></div>`;
  });

  // [button] link=... content="..." color=... [/button]
  md = md.replace(/\[button\]([\s\S]*?)\[\/button\]/gi, (_, content) => {
    const linkMatch = content.match(/link\s*=\s*(.+)/i);
    const link = linkMatch ? linkMatch[1].trim() : '';
    if (!isSafeHref(link)) return '';

    const contentMatch =
      content.match(/content\s*=\s*"([^"]*)"/i) ||
      content.match(/content\s*=\s*'([^']*)'/i) ||
      content.match(/content\s*=\s*([^\n]+)/i);
    const label = contentMatch ? contentMatch[1].trim() : '';

    const colorMatch = content.match(/color\s*=\s*(.+)$/im);
    const colorAttr = colorMatch ? ` style="color:${sanitizeColor(colorMatch[1])}"` : '';

    return `<a class="title-button" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"${colorAttr}><span>${escapeHtml(label)}</span>${DOWNLOAD_ICON_SVG}</a>`;
  });

  // [table] header=... colwidth=... rows... [/table]
  md = md.replace(/\[table\]([\s\S]*?)\[\/table\]/gi, (_, content) => {
    let lines = content
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return '';

    let header = null;
    let colwidths = null;
    lines = lines.filter((line) => {
      const hm = line.match(/^header\s*=\s*(.+)$/i);
      if (hm) {
        header = hm[1];
        return false;
      }
      const cm = line.match(/^colwidth\s*=\s*(.+)$/i);
      if (cm) {
        colwidths = cm[1];
        return false;
      }
      return true;
    });

    const splitRow = (line) => line.split('|').map((s) => s.trim());
    const headers = header ? splitRow(header) : null;
    const widths = colwidths ? splitRow(colwidths).map(Number) : null;
    const rows = lines.map(splitRow);
    const cols = Math.max(
      headers ? headers.length : 0,
      widths ? widths.length : 0,
      rows.length ? Math.max(...rows.map((r) => r.length)) : 0
    );

    let widthPct = null;
    if (widths && widths.length) {
      const total = widths.reduce((sum, w) => (w > 0 ? sum + w : sum), 0);
      if (total > 0) {
        widthPct = widths.map((w) => (w > 0 ? (w / total) * 100 : null));
      }
    }

    const norm = (row) => {
      const copy = row.slice(0, cols);
      while (copy.length < cols) copy.push('');
      return copy;
    };

    let html = `<div class="md-table"><table${widthPct ? ' class="md-table-fixed"' : ''}>`;
    if (widthPct) {
      html += '<colgroup>';
      for (let i = 0; i < cols; i++) {
        const pct = widthPct[i];
        html += pct != null ? `<col style="width:${pct.toFixed(4)}%">` : '<col>';
      }
      html += '</colgroup>';
    }
    if (headers) {
      html +=
        '<thead><tr>' +
        norm(headers)
          .map((h) => `<th>${mdParser.parse(h)}</th>`)
          .join('') +
        '</tr></thead>';
    }
    html +=
      '<tbody>' +
      rows
        .map(
          (r) =>
            '<tr>' +
            norm(r)
              .map((c) => `<td>${mdParser.parse(c)}</td>`)
              .join('') +
            '</tr>'
        )
        .join('') +
      '</tbody></table></div>';
    return html;
  });

  return md;
}

function alignImageRow(row) {
  const imgs = Array.from(row.querySelectorAll('img'));
  if (!imgs.length) return;

  const apply = () => {
    const loaded = imgs.filter((img) => img.complete && img.naturalWidth > 0 && img.naturalHeight > 0);
    if (!loaded.length) return;

    let sumRatios = 0;
    let minHeight = Infinity;
    for (const img of loaded) {
      const ratio = img.naturalWidth / img.naturalHeight;
      img.style.flex = `${ratio} ${ratio} 0%`;
      sumRatios += ratio;
      if (img.naturalHeight < minHeight) minHeight = img.naturalHeight;
    }

    // Cap row width so small images never upscale past their native height
    // while keeping every image in the row at the exact same rendered height.
    if (Number.isFinite(minHeight) && sumRatios > 0) {
      const gap = 10;
      const naturalRowWidth = Math.round(minHeight * sumRatios + (loaded.length - 1) * gap);
      row.style.maxWidth = `${naturalRowWidth}px`;
    }
  };

  for (const img of imgs) {
    if (img.complete) {
      apply();
    } else {
      img.addEventListener('load', apply, { once: true });
      img.addEventListener('error', apply, { once: true });
    }
  }
}

export function bindTitleButton(btn, { signal } = {}) {
  if (!btn || btn.dataset.radialBound) return;
  btn.dataset.radialBound = 'true';

  const updateOrigin = (e) => {
    const rect = btn.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - rect.left, 0), rect.width);
    const y = Math.min(Math.max(e.clientY - rect.top, 0), rect.height);
    const radius =
      Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) + 4;

    btn.style.setProperty('--btn-x', `${x}px`);
    btn.style.setProperty('--btn-y', `${y}px`);
    btn.style.setProperty('--btn-size', `${radius * 2}px`);
  };

  const listenerOptions = signal ? { signal } : undefined;

  btn.addEventListener(
    'pointerenter',
    (e) => {
      if (e.pointerType === 'touch') return;
      updateOrigin(e);
      btn.classList.add('is-hovered');
    },
    listenerOptions
  );

  btn.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType === 'touch') return;
      updateOrigin(e);
      btn.classList.remove('is-hovered');
    },
    listenerOptions
  );

  btn.addEventListener(
    'pointercancel',
    () => {
      btn.classList.remove('is-hovered');
    },
    listenerOptions
  );
}

export function renderMarkdownPage(
  md,
  { fallbackTitle = '', titleEl, headingEl, contentEl, lightbox }
) {
  const temp = document.createElement('div');
  temp.innerHTML = mdParser.parse(preprocessShortcodes(md));

  // Extract the first H1 into the panel title bar (or fall back to the tree label).
  const h1 = temp.querySelector('h1');
  const pageTitle = (h1 ? h1.textContent.trim() : '') || fallbackTitle || '';
  if (h1) h1.remove();

  // Clear any title button carried over from the previous page.
  titleEl.querySelectorAll('.title-button').forEach((el) => el.remove());

  // Extract optional [button] into the header bar without leaving an empty <p>.
  const btn = temp.querySelector('.title-button');
  if (btn) {
    const parent = btn.parentElement;
    btn.remove();
    if (parent && parent.tagName === 'P' && !parent.textContent.trim() && !parent.children.length) {
      parent.remove();
    }
  }

  headingEl.textContent = pageTitle;
  if (btn) {
    titleEl.appendChild(btn);
    bindTitleButton(btn);
  }
  titleEl.hidden = !pageTitle && !btn;

  contentEl.innerHTML = temp.innerHTML;
  contentEl.querySelectorAll('.title-button').forEach((el) => bindTitleButton(el));

  // Convert direct video URLs into inline <video> players and mark external links.
  contentEl.querySelectorAll('a[href]').forEach((a) => {
    if (/\.(mp4|webm|ogg)(\?|#|$)/i.test(a.href)) {
      const video = document.createElement('video');
      video.src = a.href;
      video.controls = true;
      video.className = 'site-player';
      const next = a.nextSibling;
      a.replaceWith(video);
      if (next && next.nodeName === 'BR') {
        next.remove();
      }
      return;
    }

    let url;
    try {
      url = new URL(a.href, location.href);
    } catch {
      return;
    }
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== location.origin) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  });

  // Optimize images and wire accessible lightbox preview.
  contentEl.querySelectorAll('img').forEach((img) => {
    img.loading = 'lazy';
    img.decoding = 'async';

    if (img.src.toLowerCase().endsWith('.svg') || img.closest('a')) return;

    img.classList.add('zoomable');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', img.alt ? `Agrandir l'image : ${img.alt}` : "Agrandir l'image");

    const open = () => lightbox.open(img.src, img.alt, img);
    img.addEventListener('click', open);
    img.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });

  contentEl.querySelectorAll('.image-row').forEach(alignImageRow);

  return pageTitle;
}
