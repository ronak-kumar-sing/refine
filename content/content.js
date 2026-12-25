/**
 * AI Text Refiner - Content Script
 * Injects sparkle icons into text input fields and handles text refinement
 */

// Configuration
const ICON_SIZE = 24;
const ICON_PADDING = 5;
const TALL_FIELD = ICON_SIZE * 2; // above this height the button moves to the bottom corner
const RESCAN_DELAY = 100;
const FIELD_SELECTOR = [
  'textarea',
  'input:not([type])',
  'input[type="text"]',
  'input[type="email"]',
  'input[type="search"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[contenteditable="plaintext-only"]',
].join(', ');

// The only settings this script needs. API keys are deliberately never read into web pages.
const SETTING_DEFAULTS = {
  enabled: true,
  showOnHoverOnly: false,
  enableKeyboardShortcut: true,
  enableUndo: true,
  style: 'professional',
  customInstructions: '',
};

// State management
let settings = null;
let activeField = null;
let hoveredField = null;
let rescanTimer = null;
let positionFrame = null;
const buttons = new Map(); // field -> { wrapper, icon }; entries are dropped when the field goes away
const buttonFields = new WeakMap(); // wrapper -> field
const busyFields = new WeakSet();
const mutationObserver = new MutationObserver(handleMutations);
const resizeObserver = new ResizeObserver(schedulePositions);

/**
 * Initialize the content script
 */
async function init() {
  if (!document.body) return; // e.g. a raw XML or SVG document

  settings = await loadSettings();

  // Always listen, so enabling the extension from the popup takes effect without a reload.
  // The handlers themselves check the current settings.
  chrome.runtime.onMessage.addListener(handleMessage);
  chrome.storage.onChanged.addListener(handleStorageChange);
  document.addEventListener('keydown', handleKeyboardShortcut);
  document.addEventListener('focusin', handleFocusIn, true);
  document.addEventListener('focusout', handleFocusOut, true);
  document.addEventListener('input', (event) => updateIcon(event.target), true);
  document.addEventListener('mouseover', (event) => setHoveredField(fieldOf(event.target)), true);
  document.addEventListener('mouseout', (event) => event.relatedTarget || setHoveredField(null), true);
  // Capture phase, so scrolling any container moves the buttons, not just scrolling the page
  window.addEventListener('scroll', schedulePositions, { capture: true, passive: true });
  window.addEventListener('resize', schedulePositions, { passive: true });
  document.addEventListener('transitionend', schedulePositions, true);
  document.addEventListener('animationend', schedulePositions, true);

  if (settings.enabled) {
    activate();
  }
}

/**
 * Attach icons to existing fields and start watching for changes
 */
function activate() {
  scanFields();
  resizeObserver.observe(document.body);
  mutationObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'readonly', 'disabled', 'contenteditable'],
  });
}

/**
 * Remove icons and stop watching the DOM
 */
function deactivate() {
  mutationObserver.disconnect();
  resizeObserver.disconnect();
  for (const field of [...buttons.keys()]) detach(field);
  document.querySelectorAll('.ai-refiner-notification, .ai-refiner-undo').forEach((el) => el.remove());
}

/**
 * Load settings from storage
 */
function loadSettings() {
  return new Promise((resolve) => chrome.storage.sync.get(SETTING_DEFAULTS, resolve));
}

/**
 * Apply settings changed in the popup, by an import, or synced from another device
 */
async function handleStorageChange(changes, areaName) {
  if (areaName !== 'sync' || !Object.keys(changes).some((key) => key in SETTING_DEFAULTS)) return;

  settings = await loadSettings();
  if (!settings.enabled) {
    deactivate();
    return;
  }
  activate();
  for (const field of buttons.keys()) updateIcon(field);
}

/**
 * Handle messages from the background script
 */
function handleMessage(message) {
  if (!settings?.enabled) return false;

  const field = currentField();
  if (message.type === 'REFINE_ACTIVE_FIELD') {
    // Sent for the browser-level command, which the shortcut setting covers too
    if (settings.enableKeyboardShortcut && field) refineText(field);
  } else if (message.type === 'CONTEXT_MENU_REFINE') {
    if (field) {
      refineText(field, message.styleOverride);
    } else {
      showNotification('Click inside a text field first, then choose Refine.', 'warning');
    }
  }

  // No asynchronous response is sent
  return false;
}

/**
 * Handle keyboard shortcut: Ctrl/Cmd+K or Ctrl/Cmd+Shift+R
 */
function handleKeyboardShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const isShortcut = event.key.toLowerCase() === (event.shiftKey ? 'r' : 'k');
  if (!isShortcut || !settings.enabled || !settings.enableKeyboardShortcut) return;

  const field = currentField();
  if (!field || !isEditable(field)) return; // leave the key to the page

  event.preventDefault();
  event.stopPropagation();
  refineText(field);
}

function handleFocusIn(event) {
  const field = event.target;
  if (!isTextField(field)) return;

  activeField = field;
  if (settings.enabled) {
    attach(field); // covers fields that were hidden when the page was scanned
    updateIcon(field);
  }
}

function handleFocusOut(event) {
  const field = event.target;
  setTimeout(() => {
    if (activeField === field && document.activeElement !== field) activeField = null;
    updateIcon(field);
  }, 200);
}

/** The field the user is in right now, if any. */
function currentField() {
  return isTextField(document.activeElement) ? document.activeElement : activeField;
}

/** The field a node belongs to: the field, something inside an editor, or the field's button. */
function fieldOf(node) {
  if (!(node instanceof Element)) return null;
  const wrapper = node.closest('.ai-refiner-wrapper');
  if (wrapper) return buttonFields.get(wrapper) ?? null;
  const field = node.closest(FIELD_SELECTOR);
  return field && buttons.has(field) ? field : null;
}

function setHoveredField(field) {
  if (field === hoveredField) return;
  const previous = hoveredField;
  hoveredField = field;
  updateIcon(previous);
  updateIcon(field);
}

/**
 * Check if an element is a text input field
 */
function isTextField(element) {
  if (!(element instanceof HTMLElement)) return false;
  // For rich editors, only the outermost editable element counts
  return element.matches(FIELD_SELECTOR) || (element.isContentEditable && !element.parentElement?.isContentEditable);
}

function isEditable(field) {
  return (
    isTextField(field) &&
    !field.readOnly &&
    !field.matches(':disabled') &&
    field.getAttribute('aria-readonly') !== 'true'
  );
}

/**
 * Process all text input fields on the page
 */
function scanFields() {
  document.querySelectorAll(FIELD_SELECTOR).forEach(attach);
  positionButtons();
}

/**
 * Debounced rescan for fields that were added, revealed, moved or removed
 */
function handleMutations(records) {
  if (rescanTimer || records.every((record) => isOwnElement(record.target))) return;
  rescanTimer = setTimeout(() => {
    rescanTimer = null;
    if (settings.enabled) scanFields();
  }, RESCAN_DELAY);
}

function isOwnElement(node) {
  return Boolean(node.closest?.('.ai-refiner-wrapper, .ai-refiner-notification, .ai-refiner-undo'));
}

/**
 * Attach sparkle icon to a text field
 */
function attach(field) {
  if (buttons.has(field) || !isVisible(field) || !isEditable(field)) return;

  // The button lives in <body>, in a wrapper laid over the field, so the page's markup is untouched
  const wrapper = document.createElement('div');
  wrapper.className = 'ai-refiner-wrapper';
  wrapper.style.cssText = 'position: absolute; top: 0; left: 0; pointer-events: none; z-index: 2147483647;';

  const icon = createSparkleIcon();
  icon.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    refineText(field);
  });

  wrapper.appendChild(icon);
  document.body.appendChild(wrapper);
  buttons.set(field, { wrapper, icon });
  buttonFields.set(wrapper, field);
  resizeObserver.observe(field);

  position(field);
  updateIcon(field);
}

function detach(field) {
  buttons.get(field)?.wrapper.remove();
  buttons.delete(field);
  resizeObserver.unobserve(field);
}

function schedulePositions() {
  if (positionFrame) return;
  positionFrame = requestAnimationFrame(() => {
    positionFrame = null;
    positionButtons();
  });
}

function positionButtons() {
  for (const [field, { wrapper }] of buttons) {
    if (!field.isConnected || !isEditable(field)) {
      detach(field);
      continue;
    }
    if (!wrapper.isConnected) document.body.appendChild(wrapper);
    position(field);
  }
}

/** Lay the wrapper exactly over its field, or hide it while the field can't be seen. */
function position(field) {
  const { wrapper } = buttons.get(field);
  if (!isVisible(field) || isScrolledOutOfView(field)) {
    wrapper.style.display = 'none';
    return;
  }
  wrapper.style.display = 'block';

  const target = field.getBoundingClientRect();
  buttons.get(field).icon.classList.toggle('ai-refiner-icon-tall', target.height > TALL_FIELD);
  const current = wrapper.getBoundingClientRect();
  // Correcting by the measured difference also works when <body> is offset or positioned
  wrapper.style.top = `${parseFloat(wrapper.style.top) + target.top - current.top}px`;
  wrapper.style.left = `${parseFloat(wrapper.style.left) + target.left - current.left}px`;
  wrapper.style.width = `${target.width}px`;
  wrapper.style.height = `${target.height}px`;
}

/** True when a scrolling container has clipped away the spot where the button would sit. */
function isScrolledOutOfView(field) {
  const rect = field.getBoundingClientRect();
  const x = rect.right - ICON_PADDING - ICON_SIZE / 2;
  const y = rect.height > TALL_FIELD ? rect.bottom - ICON_SIZE / 2 : rect.top + rect.height / 2;

  for (let el = field.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el === document.documentElement || window.getComputedStyle(el).overflow === 'visible') continue;
    const box = el.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return true;
  }
  return false;
}

/**
 * Create the sparkle icon element
 */
function createSparkleIcon() {
  const icon = document.createElement('button');
  icon.className = 'ai-refiner-icon';
  icon.type = 'button';
  icon.title = 'Refine text with AI (⌘K / Ctrl+K)';
  icon.setAttribute('aria-label', 'Refine text with AI');

  icon.style.cssText = `
    position: absolute;
    right: ${ICON_PADDING}px;
    top: 50%;
    transform: translateY(-50%);
    width: ${ICON_SIZE}px;
    height: ${ICON_SIZE}px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.9);
    backdrop-filter: blur(10px);
    border: 1px solid rgba(99, 102, 241, 0.3);
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
    opacity: 0;
    visibility: hidden;
    transition: all 0.2s ease;
    pointer-events: auto;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    z-index: 2147483647;
  `;

  // The glyph is separate from the tooltip so the loading spinner can replace it alone
  const glyph = document.createElement('span');
  glyph.textContent = '✨';

  const tooltip = document.createElement('div');
  tooltip.className = 'ai-refiner-tooltip';
  tooltip.textContent = 'Refine with AI';
  tooltip.style.cssText = `
    position: absolute;
    bottom: calc(100% + 6px);
    right: 0;
    padding: 4px 8px;
    background: #1e293b;
    color: white;
    font-size: 11px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    border-radius: 4px;
    white-space: nowrap;
    opacity: 0;
    visibility: hidden;
    transition: all 0.15s ease;
    pointer-events: none;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    z-index: 2147483647;
  `;
  icon.append(glyph, tooltip);

  const setTooltip = (visible) => {
    tooltip.style.opacity = visible ? '1' : '0';
    tooltip.style.visibility = visible ? 'visible' : 'hidden';
  };
  icon.addEventListener('mouseenter', () => setTooltip(true));
  icon.addEventListener('mouseleave', () => setTooltip(false));
  // Keep the caret in the field while clicking the button
  icon.addEventListener('mousedown', (event) => event.preventDefault());

  return icon;
}

function setBusy(icon, busy) {
  if (!icon) return;
  const glyph = icon.firstElementChild;
  glyph.className = busy ? 'ai-refiner-spinner' : '';
  glyph.textContent = busy ? '' : '✨';
  icon.disabled = busy;
}

/**
 * Show or hide a field's icon based on focus, hover and content
 */
function updateIcon(field) {
  const entry = buttons.get(field);
  if (!entry) return;

  const hasText = getFieldText(field).trim().length > 0;
  const visible = settings.showOnHoverOnly
    ? hoveredField === field && hasText
    : document.activeElement === field || hasText;

  entry.icon.style.opacity = visible ? '1' : '0';
  entry.icon.style.visibility = visible ? 'visible' : 'hidden';
}

/** Inputs and textareas hold plain text in `value`; rich editors hold markup. */
function isValueField(field) {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
}

/**
 * Get text from a field (works for input, textarea, and contenteditable)
 */
function getFieldText(field) {
  if (isValueField(field)) {
    return field.value;
  }
  return field.innerText || field.textContent || '';
}

/**
 * Set text in a field
 */
function setFieldText(field, text) {
  if (!isValueField(field)) {
    replaceContent(field, 'insertText', text);
    return;
  }

  // Use the native setter so frameworks such as React notice the change
  const proto = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Replace everything in a rich editor, going through editing commands so the editor notices. */
function replaceContent(field, command, content) {
  field.focus();
  document.execCommand('selectAll', false, null);
  if (!document.execCommand(command, false, content)) {
    field[command === 'insertHTML' ? 'innerHTML' : 'innerText'] = content;
  }
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Refine text using AI - Inline with Animation
 */
async function refineText(field, styleOverride = null) {
  if (busyFields.has(field)) return; // a second click or key press while waiting

  if (!isEditable(field)) {
    showNotification('This field is read-only', 'warning');
    return;
  }

  const textAtRequest = getFieldText(field);
  const text = textAtRequest.trim();
  if (!text) {
    showNotification('No text to refine', 'warning');
    return;
  }

  // Kept exactly as it was, formatting and whitespace included, for Undo
  const original = isValueField(field) ? field.value : field.innerHTML;
  const icon = buttons.get(field)?.icon;

  busyFields.add(field);
  setBusy(icon, true);

  try {
    // Send message to background script for API call
    const response = await chrome.runtime.sendMessage({
      type: 'REFINE_TEXT',
      text,
      style: styleOverride || settings.style,
      customInstructions: settings.customInstructions,
    });

    if (!response?.refinedText) {
      throw new Error(response?.error || 'No response from the extension. Reload the page and try again.');
    }

    const replaced = await animateTextReplacement(field, response.refinedText, textAtRequest);
    if (!replaced) {
      showNotification('Your text changed while it was being refined, so it was left as it is.', 'warning');
      return;
    }

    showNotification('Text refined successfully!', 'success');
    if (settings.enableUndo) {
      showUndoNotification(field, original);
    }
  } catch (error) {
    console.error('Refinement error:', error);
    showNotification(error.message || 'Failed to refine text', 'error');
  } finally {
    busyFields.delete(field);
    setBusy(icon, false);
  }
}

/**
 * Swap in the new text with a short blur.
 * Resolves false, leaving the field alone, if its text is no longer `expectedText`.
 */
function animateTextReplacement(field, newText, expectedText) {
  const canReplace = () => field.isConnected && isEditable(field) && getFieldText(field) === expectedText;

  return new Promise((resolve) => {
    if (!canReplace()) {
      resolve(false);
      return;
    }

    // 1. Lock height to prevent layout shift
    const originalHeight = field.style.height;
    field.style.height = window.getComputedStyle(field).height;

    // 2. Blur out
    field.classList.add('ai-refiner-blur-out');

    setTimeout(() => {
      field.classList.remove('ai-refiner-blur-out');
      if (!canReplace()) {
        field.style.height = originalHeight;
        resolve(false);
        return;
      }

      // 3. Swap text, then blur back in with a success pulse
      setFieldText(field, newText);
      field.classList.add('ai-refiner-blur-in', 'ai-refiner-pulse-animation');

      // 4. Cleanup
      setTimeout(() => {
        field.style.height = originalHeight;
        field.classList.remove('ai-refiner-blur-in', 'ai-refiner-pulse-animation');
        resolve(true);
      }, 800);
    }, 300);
  });
}

/**
 * Show notification toast. The message can come from a provider, so it is only ever set as text.
 */
function showNotification(message, type = 'info') {
  // Remove existing notification
  document.querySelector('.ai-refiner-notification')?.remove();

  const icons = {
    success: '✅',
    error: '❌',
    warning: '⚠️',
    info: '✨',
  };

  const notification = document.createElement('div');
  notification.className = `ai-refiner-notification ai-refiner-notification-${type}`;
  notification.setAttribute('role', 'status');

  const glyph = document.createElement('span');
  glyph.style.marginRight = '6px';
  glyph.textContent = icons[type] || icons.info;
  notification.append(glyph, message);

  document.body.appendChild(notification);

  // Trigger animation
  requestAnimationFrame(() => {
    notification.classList.add('ai-refiner-notification-show');
  });

  // Remove after delay
  setTimeout(() => {
    notification.classList.remove('ai-refiner-notification-show');
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

/**
 * Show undo notification
 */
function showUndoNotification(field, original) {
  document.querySelector('.ai-refiner-undo')?.remove();

  const undo = document.createElement('div');
  undo.className = 'ai-refiner-undo';

  const label = document.createElement('span');
  label.textContent = 'Text refined';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ai-refiner-undo-btn';
  button.textContent = 'Undo';
  button.addEventListener('click', () => {
    if (field.isConnected && isEditable(field)) {
      if (isValueField(field)) {
        setFieldText(field, original);
      } else {
        replaceContent(field, 'insertHTML', original);
      }
      showNotification('Reverted to original text', 'info');
    }
    undo.remove();
  });

  undo.append(label, button);
  document.body.appendChild(undo);

  // Show notification
  requestAnimationFrame(() => {
    undo.classList.add('ai-refiner-undo-show');
  });

  // Auto-hide after delay
  setTimeout(() => {
    undo.classList.remove('ai-refiner-undo-show');
    setTimeout(() => undo.remove(), 300);
  }, 5000);
}

/**
 * Check if an element is visible
 */
function isVisible(element) {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();

  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    rect.width > 0 &&
    rect.height > 0
  );
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
