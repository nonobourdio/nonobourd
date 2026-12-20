#!/usr/bin/env python3
"""Generate public/tree-content.json from Markdown and HTML pages,
and optionally validate local asset links (--check).
"""

import argparse
import json
import os
import re
import subprocess
import sys
from urllib.parse import unquote

# Markdown files that live on disk but must NOT appear in the tree.
# Currently empty: 'Home' is the landing page AND shows in the tree
# (highlighted as current when no hash is set). Keep the mechanism for
# future hidden pages.
EXCLUDE = set()

# HTML files that live on disk but must NOT appear in the tree.
# index.html is the frame itself (the page displaying everything else),
# not a subsite.
EXCLUDE_HTML = {'index.html'}

# Top-level non-content directories under public/ that should never be
# scanned for pages.
EXCLUDE_DIRS = {'assets', 'images', 'media', 'fonts'}

# Asset directories checked for unreferenced files during --check.
ASSET_DIRS = ('images', 'media', 'fonts')
ASSET_EXTENSIONS = (
    '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
    '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.webm', '.ogg', '.mp3',
)

# Tree behaviour markers, read from a folder's currentfolder.html or
# currentfolder.md. As HTML comments they are invisible in the rendered page
# and can sit anywhere in the file.
#
#   <!-- tree: open -->   expand the folder in the tree at launch
#                        (absent = collapsed by default)
#   <!-- tree: recent --> sort the folder's children by most recent
#                        modification first (inherited by subfolders),
#                        instead of the default alphabetical order
CURRENTFOLDER_FILES = ('currentfolder.html', 'currentfolder.md')
OPEN_RE = re.compile(r'<!--\s*tree:\s*open\s*-->', re.IGNORECASE)
RECENT_RE = re.compile(r'<!--\s*tree:\s*recent\s*-->', re.IGNORECASE)
MD_IMAGE_RE = re.compile(r'!\[[^\]]*\]\(([^)]+)\)')


def read_currentfolder(dirpath):
    for filename in CURRENTFOLDER_FILES:
        try:
            with open(os.path.join(dirpath, filename), encoding='utf-8') as fp:
                return filename, fp.read()
        except FileNotFoundError:
            continue
    return None, None


def load_git_mtimes(root):
    """Collect per-file git commit timestamps under `root` in a single pass.

    Returns (repo_root, mtimes, fallback_mtimes) where paths are repo-relative
    POSIX strings. Commits whose subject contains '[skip-mtime]' are ignored
    unless they are the only commits touching a file.
    """
    mtimes = {}
    fallback_mtimes = {}
    try:
        repo_root = subprocess.run(
            ['git', 'rev-parse', '--show-toplevel'],
            cwd=root, capture_output=True, text=True, check=True,
        ).stdout.strip()
        rel_root = os.path.relpath(os.path.abspath(root), repo_root).replace(os.sep, '/')
        out = subprocess.run(
            ['git', 'log', '--format=%x1e%ct%x1f%s', '--name-only', '-z', '--', rel_root],
            cwd=repo_root, capture_output=True, text=True, check=True,
        ).stdout
    except Exception:
        return None, mtimes, fallback_mtimes

    for chunk in out.split('\x1e'):
        if not chunk:
            continue
        parts = chunk.split('\x00')
        ts_str, _, subject = parts[0].partition('\x1f')
        if not ts_str:
            continue
        ts = int(ts_str)
        skip = '[skip-mtime]' in subject
        for raw_path in parts[1:]:
            rel = raw_path.lstrip('\n')
            if not rel:
                continue
            if rel not in fallback_mtimes:
                fallback_mtimes[rel] = ts
            if not skip and rel not in mtimes:
                mtimes[rel] = ts

    return repo_root, mtimes, fallback_mtimes


def make_mtime_resolver(root):
    repo_root, mtimes, fallback_mtimes = load_git_mtimes(root)

    def get_mtime(path):
        if repo_root is not None:
            rel = os.path.relpath(os.path.abspath(path), repo_root).replace(os.sep, '/')
            if rel in mtimes:
                return mtimes[rel]
            if rel in fallback_mtimes:
                return fallback_mtimes[rel]
        return int(os.path.getmtime(path))

    return get_mtime


def should_skip_dir(entry, depth):
    if entry.startswith('.'):
        return True
    if entry.endswith('_files'):
        return True
    if depth == 0 and entry in EXCLUDE_DIRS:
        return True
    return False


def scan_dir(dirpath, prefix, get_mtime, recent=False, depth=0):
    """Scan a directory and return its clickable children.

    A folder becomes a clickable tree node only if it contains a
    'currentfolder.html' or 'currentfolder.md' inside it. Otherwise it is a
    plain grouping folder: still shown (so its children are reachable), but
    without a 'path' and therefore not clickable.

    With recent=True (or the folder's own <!-- tree: recent --> marker),
    children are sorted most-recently-modified first instead of
    alphabetically; ties keep the alphabetical order. A folder's date is
    the newest date among its own contents. '_key' is the internal sort
    key, stripped from the final JSON.
    """
    entries = []
    for entry in sorted(os.listdir(dirpath)):
        fullpath = os.path.join(dirpath, entry)

        if os.path.isdir(fullpath):
            if should_skip_dir(entry, depth):
                continue
            folder_file, content = read_currentfolder(fullpath)
            folder_recent = recent or (content is not None and bool(RECENT_RE.search(content)))
            children = scan_dir(fullpath, f'{prefix}{entry}/', get_mtime, folder_recent, depth + 1)
            if not children:
                continue
            item = {'name': entry, 'children': children, '_key': max(c['_key'] for c in children)}
            if folder_file is not None:
                item['_key'] = max(item['_key'], get_mtime(os.path.join(fullpath, folder_file)))
                item['path'] = f'{prefix}{entry}'
                if folder_file.endswith('.html'):
                    item['html'] = True
                if OPEN_RE.search(content):
                    item['open'] = True
            entries.append(item)

        elif entry.endswith('.html'):
            # An .html file is a "subsite": a standalone page that the
            # frame displays inside the main panel. Unlike a markdown
            # leaf its path keeps the extension, which is how the frame
            # tells a subsite from a markdown page. currentfolder.html is
            # the folder's own landing page and is exposed via the parent.
            if entry == 'currentfolder.html' or entry in EXCLUDE_HTML:
                continue
            entries.append({'name': entry[:-5], 'path': f'{prefix}{entry}', '_key': get_mtime(fullpath)})

        elif entry.endswith('.md'):
            # currentfolder.md is the folder's own landing page, not a
            # standalone leaf: it is exposed via the parent folder's
            # 'path', so skip it here.
            if entry == 'currentfolder.md' or entry in EXCLUDE:
                continue
            name = entry[:-3]
            entries.append({'name': name, 'path': f'{prefix}{name}', '_key': get_mtime(fullpath)})

    if recent:
        entries.sort(key=lambda it: it['_key'], reverse=True)
    return entries


def strip_keys(items):
    for item in items:
        item.pop('_key', None)
        if 'children' in item:
            strip_keys(item['children'])


def build_tree(root='public'):
    """Scan `root` and write `<root>/tree-content.json`. Returns the tree list."""
    get_mtime = make_mtime_resolver(root)
    pages = scan_dir(root, '', get_mtime)
    strip_keys(pages)
    output_path = os.path.join(root, 'tree-content.json')
    with open(output_path, 'w', encoding='utf-8') as fp:
        json.dump(pages, fp, indent=2, ensure_ascii=False)
        fp.write('\n')
    return pages


def check_site(root='public'):
    """Validate local image links in Markdown and warn about unreferenced assets.

    Returns (errors, warnings).
    """
    errors = []
    warnings = []
    source_blobs = []

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.startswith('.')]
        for filename in sorted(filenames):
            fullpath = os.path.join(dirpath, filename)
            relpath = os.path.relpath(fullpath, root).replace(os.sep, '/')

            if filename.endswith(('.md', '.html', '.css')):
                try:
                    with open(fullpath, encoding='utf-8') as fp:
                        text = fp.read()
                except OSError:
                    continue
                source_blobs.append(text)

                if filename.endswith('.md'):
                    for match in MD_IMAGE_RE.finditer(text):
                        target = match.group(1).strip()
                        # Strip optional Markdown image title: path "title"
                        if ' "' in target:
                            target = target.split(' "', 1)[0].strip()
                        if target.lower().startswith(('http://', 'https://', 'data:')):
                            continue
                        clean_target = unquote(target.split('#', 1)[0].split('?', 1)[0]).lstrip('/')
                        asset_path = os.path.join(root, clean_target)
                        if not os.path.exists(asset_path):
                            errors.append(f'{relpath}: missing local image "{target}"')

    combined_sources = '\n'.join(source_blobs)
    for asset_dir in ASSET_DIRS:
        base = os.path.join(root, asset_dir)
        if not os.path.isdir(base):
            continue
        for dirpath, _, filenames in os.walk(base):
            for filename in sorted(filenames):
                if not filename.lower().endswith(ASSET_EXTENSIONS):
                    continue
                fullpath = os.path.join(dirpath, filename)
                rel = os.path.relpath(fullpath, root).replace(os.sep, '/')
                if rel not in combined_sources and filename not in combined_sources:
                    warnings.append(f'unused asset: {rel}')

    return errors, warnings


def main(argv=None):
    parser = argparse.ArgumentParser(description='Generate tree-content.json for the site.')
    parser.add_argument('root', nargs='?', default='public', help='Site root directory (default: public)')
    parser.add_argument(
        '--check',
        action='store_true',
        help='Validate local image references and warn about unused assets',
    )
    args = parser.parse_args(argv)

    build_tree(args.root)

    if args.check:
        errors, warnings = check_site(args.root)
        for warning in warnings:
            print(f'warning: {warning}', file=sys.stderr)
        for error in errors:
            print(f'error: {error}', file=sys.stderr)
        if errors:
            return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
