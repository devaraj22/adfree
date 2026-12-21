import { browser } from 'wxt/browser';
import type { ProceduralCosmeticRule } from '../core/types';
import {
  STORAGE_KEYS,
  subscribeStorageChanges,
} from '../services/storage.service';

const STYLE_ELEMENT_ID = 'adfree-cosmetic-rules';
const HIDDEN_ATTR = 'data-adfree-hidden';
const PROTECTED_TAGS = new Set(['HTML', 'BODY', 'MAIN', 'HEADER', 'NAV', 'FOOTER']);
const GENERIC_SELECTOR_RE = /^(?:\*|div|section|article|span)$/i;
const MAX_GENERIC_TEXT_LENGTH = 2000;
const MAX_PROCEDURAL_SCAN_MATCHES = 300;

interface CosmeticPayload {
  cssText: string;
  proceduralRules: ProceduralCosmeticRule[];
}

let activeProceduralRules: ProceduralCosmeticRule[] = [];
let observer: MutationObserver | null = null;
let scanScheduled = false;
let latestCssText = '';
let pendingRootCallbacks: ((root: HTMLElement) => void)[] = [];
let rootObserver: MutationObserver | null = null;

function withDocumentRoot(callback: (root: HTMLElement) => void): void {
  if (document.documentElement) {
    callback(document.documentElement);
    return;
  }
  pendingRootCallbacks.push(callback);
  if (rootObserver) return;

  rootObserver = new MutationObserver(() => {
    const root = document.documentElement;
    if (!root) return;
    rootObserver?.disconnect();
    rootObserver = null;
    const callbacks = pendingRootCallbacks;
    pendingRootCallbacks = [];
    for (const cb of callbacks) {
      cb(root);
    }
  });
  rootObserver.observe(document, { childList: true });
}

function applyCosmeticStyle(cssText: string): void {
  latestCssText = cssText;
  withDocumentRoot((root) => {
    const existing = document.getElementById(STYLE_ELEMENT_ID);

    if (!latestCssText) {
      if (existing) existing.remove();
      return;
    }

    const styleEl = existing ?? document.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = latestCssText;

    if (!existing) {
      const parent = document.head ?? root;
      parent.appendChild(styleEl);
    }
  });
}

function restoreProceduralElements(): void {
  const hidden = document.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}="1"]`);
  hidden.forEach((el) => {
    el.style.removeProperty('display');
    el.removeAttribute(HIDDEN_ATTR);
  });
}

function isProtectedContainer(el: HTMLElement): boolean {
  if (PROTECTED_TAGS.has(el.tagName)) return true;
  if (el.getAttribute('role') === 'main') return true;
  return false;
}

function runProceduralScan(): void {
  scanScheduled = false;
  if (activeProceduralRules.length === 0) return;

  for (const rule of activeProceduralRules) {
    let matches: NodeListOf<Element>;
    try {
      matches = document.querySelectorAll(rule.baseSelector);
    } catch {
      continue;
    }

    const needle = rule.containsText.toLowerCase();
    const isGeneric = GENERIC_SELECTOR_RE.test(rule.baseSelector.trim());
    const scanLimit = Math.min(matches.length, MAX_PROCEDURAL_SCAN_MATCHES);

    for (let i = 0; i < scanLimit; i++) {
      const el = matches[i];
      if (!(el instanceof HTMLElement)) continue;
      if (el.getAttribute(HIDDEN_ATTR) === '1') continue;
      if (isProtectedContainer(el)) continue;

      const rawText = el.textContent ?? '';
      if (isGeneric && rawText.length > MAX_GENERIC_TEXT_LENGTH) continue;
      if (!rawText.toLowerCase().includes(needle)) continue;

      // Only hide the innermost matching element so outer page/feed wrappers stay visible
      let hasMatchingDescendant = false;
      let descendants: NodeListOf<Element>;
      try {
        descendants = el.querySelectorAll(rule.baseSelector);
      } catch {
        continue;
      }
      for (let j = 0; j < descendants.length; j++) {
        const desc = descendants[j];
        if (desc instanceof HTMLElement && (desc.textContent ?? '').toLowerCase().includes(needle)) {
          hasMatchingDescendant = true;
          break;
        }
      }
      if (hasMatchingDescendant) continue;

      el.style.setProperty('display', 'none', 'important');
      el.setAttribute(HIDDEN_ATTR, '1');
    }
  }
}

function scheduleProceduralScan(): void {
  if (scanScheduled || activeProceduralRules.length === 0) return;
  scanScheduled = true;
  requestAnimationFrame(runProceduralScan);
}

function syncObserver(): void {
  if (activeProceduralRules.length === 0) {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    restoreProceduralElements();
    return;
  }

  withDocumentRoot((root) => {
    if (!observer) {
      observer = new MutationObserver(() => {
        scheduleProceduralScan();
      });
      observer.observe(root, {
        childList: true,
        subtree: true,
      });
    }
    scheduleProceduralScan();
  });
}

async function refreshCosmeticRules(): Promise<void> {
  const hostname = window.location.hostname;
  if (!hostname || !browser?.runtime?.sendMessage) return;

  try {
    const response = (await browser.runtime.sendMessage({
      type: 'ADFREE_GET_COSMETIC',
      hostname,
    })) as CosmeticPayload | undefined;

    if (!response) return;
    applyCosmeticStyle(response.cssText ?? '');
    activeProceduralRules = Array.isArray(response.proceduralRules)
      ? response.proceduralRules
      : [];
    syncObserver();
  } catch {
    // Ignore when extension context is invalidated or restarting
  }
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  runAt: 'document_start',
  main() {
    void refreshCosmeticRules();
    subscribeStorageChanges([STORAGE_KEYS.COSMETIC_UPDATED_AT], () => {
      void refreshCosmeticRules();
    });
  },
});
