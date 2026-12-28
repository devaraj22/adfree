import { browser } from 'wxt/browser';

const CLEANUP_KEY = Symbol.for('adfree_picker_cleanup');
const HOST_ID = 'adfree-element-picker-host';

function isValidGeneratedSelector(selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed || trimmed.length > 256) return false;
  if (/[{}\r\n]/.test(trimmed)) return false;
  if (/<\s*\/?\s*style/i.test(trimmed)) return false;
  return /^[:.#\[a-zA-Z0-9*_-]/.test(trimmed);
}

function escapeIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

function isUniqueSelector(selector: string): boolean {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

function buildElementSelector(el: Element): string {
  if (el.id && !/^\d/.test(el.id) && el.id.length <= 64) {
    const idSel = `#${escapeIdent(el.id)}`;
    if (isUniqueSelector(idSel) && isValidGeneratedSelector(idSel)) {
      return idSel;
    }
  }

  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && current !== document.body && current !== document.documentElement && depth < 4) {
    const tag = current.tagName.toLowerCase();
    let part = tag;

    if (current.id && !/^\d/.test(current.id) && current.id.length <= 64) {
      parts.unshift(`#${escapeIdent(current.id)}`);
      const candidate = parts.join(' > ');
      if (isUniqueSelector(candidate)) return candidate;
      break;
    }

    const classes = Array.from(current.classList)
      .filter((c) => c.length > 1 && c.length <= 48 && !/^\d/.test(c))
      .slice(0, 2);

    if (classes.length > 0) {
      part += classes.map((c) => `.${escapeIdent(c)}`).join('');
    } else if (current.parentElement) {
      const sameTagSiblings = Array.from(current.parentElement.children).filter(
        (child) => child.tagName === current!.tagName
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(current) + 1;
        part += `:nth-of-type(${idx})`;
      }
    }

    parts.unshift(part);
    const candidate = parts.join(' > ');
    if (isUniqueSelector(candidate)) return candidate;

    current = current.parentElement;
    depth++;
  }

  return parts.join(' > ');
}

function startPicker(): void {
  const win = window as unknown as Record<symbol, (() => void) | undefined>;
  if (typeof win[CLEANUP_KEY] === 'function') {
    win[CLEANUP_KEY]!();
    return;
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    .box {
      position: fixed;
      pointer-events: none;
      border: 2px solid #2563eb;
      background: rgba(37, 99, 235, 0.14);
      border-radius: 3px;
      display: none;
      box-sizing: border-box;
    }
    .bar {
      position: fixed;
      bottom: 16px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      border-radius: 8px;
      background: #141518;
      color: #f4f4f5;
      border: 1px solid #363942;
      font: 12px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      max-width: calc(100vw - 32px);
    }
    .sel {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: #93c5fd;
      max-width: 280px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    button {
      background: #27272a;
      color: #f4f4f5;
      border: 1px solid #3f3f46;
      border-radius: 5px;
      padding: 3px 8px;
      font: inherit;
      cursor: pointer;
    }
    button:hover {
      background: #3f3f46;
    }
  `;

  const box = document.createElement('div');
  box.className = 'box';

  const bar = document.createElement('div');
  bar.className = 'bar';

  const label = document.createElement('span');
  label.textContent = 'Click element to hide';

  const preview = document.createElement('span');
  preview.className = 'sel';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'Cancel (Esc)';

  bar.append(label, preview, cancelBtn);
  shadow.append(style, box, bar);
  (document.documentElement ?? document.body).appendChild(host);

  let hoveredEl: Element | null = null;

  const isBlockedTarget = (el: Element): boolean =>
    el === host ||
    el === document.documentElement ||
    el === document.body ||
    el.tagName === 'HTML' ||
    el.tagName === 'BODY';

  const onMove = (e: MouseEvent): void => {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || isBlockedTarget(target)) {
      hoveredEl = null;
      box.style.display = 'none';
      preview.textContent = '';
      return;
    }
    hoveredEl = target;
    const rect = target.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    preview.textContent = buildElementSelector(target);
  };

  const cleanup = (): void => {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    host.remove();
    delete win[CLEANUP_KEY];
  };

  const onClick = (e: MouseEvent): void => {
    if (e.composedPath().includes(cancelBtn)) {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      return;
    }
    if (!hoveredEl || isBlockedTarget(hoveredEl)) return;

    e.preventDefault();
    e.stopPropagation();

    const selector = buildElementSelector(hoveredEl);
    cleanup();

    if (!isValidGeneratedSelector(selector)) return;

    if (browser?.runtime?.sendMessage) {
      void browser.runtime
        .sendMessage({ type: 'ADFREE_ADD_CUSTOM_RULE', selector })
        .catch(() => {});
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };

  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    cleanup();
  });

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  win[CLEANUP_KEY] = cleanup;
}

export default defineUnlistedScript(() => {
  startPicker();
});
