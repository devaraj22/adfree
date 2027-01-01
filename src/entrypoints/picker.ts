import { browser } from 'wxt/browser';

const CLEANUP_KEY = Symbol.for('adfree_picker_cleanup');
const HOST_ID = 'adfree-element-picker-host';
const TOAST_ID = 'adfree-element-picker-toast';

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

function countSelectorMatches(selector: string): number {
  try {
    return document.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

function isUniqueSelector(selector: string): boolean {
  return countSelectorMatches(selector) === 1;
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

function showPickerToast(
  message: string,
  options?: { isError?: boolean; onUndo?: () => void }
): void {
  const existing = document.getElementById(TOAST_ID);
  if (existing) existing.remove();

  const toastHost = document.createElement('div');
  toastHost.id = TOAST_ID;
  toastHost.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;';
  const shadow = toastHost.attachShadow({ mode: 'closed' });

  const wrap = document.createElement('div');
  wrap.style.cssText = [
    'pointer-events:auto',
    'display:flex',
    'align-items:center',
    'gap:10px',
    'padding:9px 14px',
    'border-radius:999px',
    'font:500 12.5px/1.3 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    options?.isError
      ? 'background:#fef2f2;color:#b91c1c;border:1px solid #fecaca'
      : 'background:#11100f;color:#ffffff;border:1px solid #ff6b00',
    'box-shadow:0 8px 24px rgba(17,16,15,0.24)',
  ].join(';');

  const text = document.createElement('span');
  text.textContent = message;
  wrap.appendChild(text);

  let timer = 0;
  const dismiss = (): void => {
    window.clearTimeout(timer);
    toastHost.remove();
  };

  if (options?.onUndo) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.textContent = 'Undo';
    undoBtn.style.cssText = [
      'background:#ff6b00',
      'color:#ffffff',
      'border:none',
      'border-radius:999px',
      'padding:3px 10px',
      'font:600 11.5px/1.2 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'cursor:pointer',
    ].join(';');
    undoBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
      options.onUndo?.();
    });
    wrap.appendChild(undoBtn);
  }

  shadow.appendChild(wrap);
  (document.body ?? document.documentElement).appendChild(toastHost);
  timer = window.setTimeout(dismiss, options?.onUndo ? 5000 : 3000);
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
      border: 2px solid #ff6b00;
      background: rgba(255, 107, 0, 0.14);
      border-radius: 4px;
      display: none;
      box-sizing: border-box;
    }
    .bar {
      position: fixed;
      bottom: 18px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 999px;
      background: #11100f;
      color: #ffffff;
      border: 1px solid #ff6b00;
      font: 500 12px/1.3 "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 10px 28px rgba(17, 16, 15, 0.32);
      max-width: calc(100vw - 24px);
    }
    .sel {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: #ffb380;
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .count {
      background: rgba(255, 107, 0, 0.22);
      color: #ffd0b0;
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 11px;
      white-space: nowrap;
    }
    button {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-radius: 999px;
      padding: 3px 9px;
      font: inherit;
      font-size: 11px;
      cursor: pointer;
      white-space: nowrap;
    }
    button:hover:not(:disabled) {
      background: #ff6b00;
      border-color: #ff6b00;
    }
    button:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
  `;

  const box = document.createElement('div');
  box.className = 'box';

  const bar = document.createElement('div');
  bar.className = 'bar';

  const label = document.createElement('span');
  label.textContent = 'Click to hide';

  const preview = document.createElement('span');
  preview.className = 'sel';

  const countBadge = document.createElement('span');
  countBadge.className = 'count';
  countBadge.style.display = 'none';

  const parentBtn = document.createElement('button');
  parentBtn.type = 'button';
  parentBtn.title = 'Select parent element (Arrow Up)';
  parentBtn.textContent = '↑ Parent';
  parentBtn.disabled = true;

  const childBtn = document.createElement('button');
  childBtn.type = 'button';
  childBtn.title = 'Return to child element (Arrow Down)';
  childBtn.textContent = '↓ Child';
  childBtn.disabled = true;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'Cancel (Esc)';

  bar.append(label, preview, countBadge, parentBtn, childBtn, cancelBtn);
  shadow.append(style, box, bar);
  (document.documentElement ?? document.body).appendChild(host);

  let selectedEl: Element | null = null;
  let elementStack: Element[] = [];
  let lockedByKeyboard = false;

  const isBlockedTarget = (el: Element): boolean =>
    el === host ||
    el === document.documentElement ||
    el === document.body ||
    el.tagName === 'HTML' ||
    el.tagName === 'BODY';

  const isToolbarTarget = (e: Event): boolean => {
    const path = e.composedPath();
    return path.includes(cancelBtn) || path.includes(parentBtn) || path.includes(childBtn) || path.includes(bar);
  };

  const renderHighlight = (el: Element | null): void => {
    if (!el || isBlockedTarget(el)) {
      selectedEl = null;
      box.style.display = 'none';
      preview.textContent = '';
      countBadge.style.display = 'none';
      parentBtn.disabled = true;
      childBtn.disabled = true;
      return;
    }

    selectedEl = el;
    const rect = el.getBoundingClientRect();
    const selector = buildElementSelector(el);
    const matches = countSelectorMatches(selector);

    box.style.display = 'block';
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    preview.textContent = selector;
    countBadge.style.display = 'inline-block';
    countBadge.textContent = `${matches} match${matches === 1 ? '' : 'es'}`;

    const parent = el.parentElement;
    parentBtn.disabled = !parent || isBlockedTarget(parent);
    childBtn.disabled = elementStack.length === 0;
  };

  const selectParent = (): void => {
    if (!selectedEl?.parentElement || isBlockedTarget(selectedEl.parentElement)) return;
    elementStack.push(selectedEl);
    lockedByKeyboard = true;
    renderHighlight(selectedEl.parentElement);
  };

  const selectChild = (): void => {
    const prev = elementStack.pop();
    if (!prev) return;
    renderHighlight(prev);
  };

  const onMove = (e: MouseEvent): void => {
    if (isToolbarTarget(e)) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || isBlockedTarget(target)) {
      if (!lockedByKeyboard) renderHighlight(null);
      return;
    }
    if (lockedByKeyboard && target !== selectedEl) {
      // Moving off the locked element resets stack only when user hovers a new distinct node
      elementStack = [];
      lockedByKeyboard = false;
    }
    renderHighlight(target);
  };

  // Suppress pointerdown/mousedown/mouseup so clicking links or buttons selects them instead of navigating
  const suppressEvent = (e: Event): void => {
    if (isToolbarTarget(e)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const cleanup = (): void => {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('pointerdown', suppressEvent, true);
    document.removeEventListener('mousedown', suppressEvent, true);
    document.removeEventListener('mouseup', suppressEvent, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    host.remove();
    delete win[CLEANUP_KEY];
  };

  const onClick = (e: MouseEvent): void => {
    if (isToolbarTarget(e)) return;
    if (!selectedEl || isBlockedTarget(selectedEl)) return;

    e.preventDefault();
    e.stopPropagation();

    const targetEl = selectedEl;
    const selector = buildElementSelector(targetEl);
    cleanup();

    if (!isValidGeneratedSelector(selector)) {
      showPickerToast('Could not generate a safe CSS selector for this element.', { isError: true });
      return;
    }

    const prevDisplay = targetEl instanceof HTMLElement ? targetEl.style.getPropertyValue('display') : '';
    const prevPriority = targetEl instanceof HTMLElement ? targetEl.style.getPropertyPriority('display') : '';
    const restoreEl = (): void => {
      if (!(targetEl instanceof HTMLElement)) return;
      if (prevDisplay) targetEl.style.setProperty('display', prevDisplay, prevPriority);
      else targetEl.style.removeProperty('display');
    };

    if (targetEl instanceof HTMLElement) {
      targetEl.style.setProperty('display', 'none', 'important');
    }

    if (!browser?.runtime?.sendMessage) {
      showPickerToast(`Hidden temporarily: ${selector}`, { onUndo: restoreEl });
      return;
    }

    void browser.runtime
      .sendMessage({ type: 'ADFREE_ADD_CUSTOM_RULE', selector })
      .then((res: unknown) => {
        const result = res as { ok?: boolean; error?: string } | undefined;
        if (!result?.ok) {
          restoreEl();
          showPickerToast(result?.error ?? 'Failed to save hidden element.', { isError: true });
          return;
        }
        if (result.error) {
          showPickerToast(`Already hidden (${selector})`);
          return;
        }
        showPickerToast('Element hidden — manage in Blocked Elements.', {
          onUndo: () => {
            restoreEl();
            void browser.runtime
              .sendMessage({ type: 'ADFREE_REMOVE_CUSTOM_RULE', selector })
              .catch(() => {});
          },
        });
      })
      .catch(() => {
        restoreEl();
        showPickerToast('Failed to communicate with AdFree background worker.', { isError: true });
      });
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      selectParent();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      selectChild();
    }
  };

  parentBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    selectParent();
  });
  childBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    selectChild();
  });
  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    cleanup();
  });

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('pointerdown', suppressEvent, true);
  document.addEventListener('mousedown', suppressEvent, true);
  document.addEventListener('mouseup', suppressEvent, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  win[CLEANUP_KEY] = cleanup;
}

export default defineUnlistedScript(() => {
  startPicker();
});
