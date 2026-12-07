/**
 * Local offline Lucide icon helper.
 * Renders <i data-lucide="..."> placeholders and upgrades them via window.lucide.createIcons().
 */

export function icon(name, cls = 'ic') {
  return `<i data-lucide="${name}" class="${cls}" aria-hidden="true"></i>`;
}

export function refreshIcons(root = null) {
  if (typeof window === 'undefined' || !window.lucide?.createIcons) return;
  const opts = {
    icons: window.lucide.icons,
    attrs: { 'stroke-width': 1.75 },
  };
  if (root && root !== document) opts.root = root;
  window.lucide.createIcons(opts);
}
