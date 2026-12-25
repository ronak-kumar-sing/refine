/**
 * AI Text Refiner - Popup Script
 * Handles settings management, UI interactions, quick refine, and import/export
 */

import {
  apiKeysByProvider,
  getSettings,
  saveSettings,
  DEFAULT_SETTINGS,
  exportSettings,
  importSettings,
} from '../utils/storage.js';
import { MODEL_OPTIONS, currentModel } from '../utils/models.js';

// Per-provider API keys, kept in memory while the popup is open
let localApiKeys = {};

// Where users can obtain an API key for each provider
const API_KEY_URLS = {
  openrouter: 'https://openrouter.ai/keys',
  experientiallabs: 'https://experientiallabs.ai',
  gemini: 'https://aistudio.google.com/app/apikey',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/',
};

// Provider display names
const PROVIDER_NAMES = {
  openrouter: 'OpenRouter',
  experientiallabs: 'ExperientialLabs',
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Claude',
  custom: 'Custom',
};

// Style display names
const STYLE_NAMES = {
  professional: 'Professional',
  casual: 'Casual',
  concise: 'Concise',
  creative: 'Creative',
  academic: 'Academic',
  persuasive: 'Persuasive',
  custom: 'Custom',
};

// DOM Elements
const elements = {
  // Main controls
  extensionEnabled: document.getElementById('extensionEnabled'),
  statusText: document.getElementById('statusText'),

  // Quick Refine
  quickRefineInput: document.getElementById('quickRefineInput'),
  quickRefineBtn: document.getElementById('quickRefineBtn'),
  quickCopyBtn: document.getElementById('quickCopyBtn'),

  // Stats
  totalRefinements: document.getElementById('totalRefinements'),
  currentProvider: document.getElementById('currentProvider'),
  currentStyle: document.getElementById('currentStyle'),

  // Provider settings
  provider: document.getElementById('provider'),
  customEndpointGroup: document.getElementById('customEndpointGroup'),
  customEndpoint: document.getElementById('customEndpoint'),

  // API settings
  apiKey: document.getElementById('apiKey'),
  toggleApiKey: document.getElementById('toggleApiKey'),
  testApiBtn: document.getElementById('testApiBtn'),
  getApiKeyLink: document.getElementById('getApiKeyLink'),
  modelGroup: document.getElementById('modelGroup'),
  model: document.getElementById('model'),
  customModelGroup: document.getElementById('customModelGroup'),
  customModel: document.getElementById('customModel'),
  temperature: document.getElementById('temperature'),
  temperatureValue: document.getElementById('temperatureValue'),
  maxTokens: document.getElementById('maxTokens'),

  // Refinement settings
  style: document.getElementById('style'),
  customInstructionsGroup: document.getElementById('customInstructionsGroup'),
  customInstructions: document.getElementById('customInstructions'),

  // UI settings
  showOnHoverOnly: document.getElementById('showOnHoverOnly'),
  enableKeyboardShortcut: document.getElementById('enableKeyboardShortcut'),
  enableUndo: document.getElementById('enableUndo'),
  darkMode: document.getElementById('darkMode'),

  // Action buttons
  saveBtn: document.getElementById('saveBtn'),
  resetBtn: document.getElementById('resetBtn'),

  // Import/Export
  exportBtn: document.getElementById('exportBtn'),
  importBtn: document.getElementById('importBtn'),
  importFile: document.getElementById('importFile'),

  // Toast
  toast: document.getElementById('toast'),

  // Footer
  version: document.getElementById('version'),
};

/**
 * Show toast notification
 */
function showToast(message, type = 'info') {
  const toast = elements.toast;
  const icon = toast.querySelector('.toast-icon');
  const msg = toast.querySelector('.toast-message');

  // Set content
  msg.textContent = message;
  toast.className = `toast toast-${type} show`;

  // Icon
  if (type === 'success') icon.textContent = '✅';
  else if (type === 'error') icon.textContent = '❌';
  else if (type === 'warning') icon.textContent = '⚠️';
  else icon.textContent = 'ℹ️';

  // Auto hide (restart the timer if another toast replaces this one)
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 4000);
}

/**
 * Update status text in header
 */
function updateStatus(text) {
  if (elements.statusText) {
    elements.statusText.textContent = text;
  }
}

/**
 * Update stats bar
 */
async function updateStats(settings) {
  if (elements.totalRefinements) {
    const count = settings.totalRefinements || 0;
    elements.totalRefinements.textContent = count.toLocaleString();
  }
  if (elements.currentProvider) {
    elements.currentProvider.textContent = PROVIDER_NAMES[settings.provider] || settings.provider;
  }
  if (elements.currentStyle) {
    elements.currentStyle.textContent = STYLE_NAMES[settings.style] || settings.style;
  }
}

/**
 * Initialize the popup
 */
async function init() {
  elements.version.textContent = `v${chrome.runtime.getManifest().version}`;

  // Load saved settings
  const settings = await getSettings();
  populateForm(settings);
  updateStats(settings);

  // Set up event listeners
  setupEventListeners();

  // Apply dark mode if enabled
  if (settings.darkMode) {
    document.body.classList.add('dark-mode');
  }

  // Update status
  updateStatus(settings.enabled ? 'Active — Ready to refine' : 'Disabled');
}

/**
 * Populate form with saved settings
 */
function populateForm(settings) {
  // Main toggle
  elements.extensionEnabled.checked = settings.enabled;

  // Provider
  elements.provider.value = settings.provider;
  updateProviderUI(settings.provider);
  updateApiKeyLink(settings.provider);

  // Custom endpoint
  elements.customEndpoint.value = settings.customEndpoint || '';

  // API settings
  localApiKeys = apiKeysByProvider(settings);
  elements.apiKey.value = localApiKeys[settings.provider] || '';
  updateModelOptions(settings.provider, settings.model);
  elements.customModel.value = settings.customModel || '';
  elements.temperature.value = settings.temperature;
  elements.temperatureValue.textContent = settings.temperature;
  elements.maxTokens.value = settings.maxTokens;

  // Refinement style
  elements.style.value = settings.style;
  updateStyleUI(settings.style);
  elements.customInstructions.value = settings.customInstructions || '';

  // UI settings
  elements.showOnHoverOnly.checked = settings.showOnHoverOnly;
  elements.enableKeyboardShortcut.checked = settings.enableKeyboardShortcut;
  elements.enableUndo.checked = settings.enableUndo;
  elements.darkMode.checked = settings.darkMode;
}

/**
 * Debounce helper
 */
function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

/**
 * Auto-save all current settings to Chrome storage.
 * Resolves to false, after telling the user, if they could not be saved.
 */
async function autoSave() {
  // Read the form before the first await, so a quick provider switch can't mix up keys
  const provider = elements.provider.value;
  const apiKey = elements.apiKey.value.trim();
  if (apiKey) {
    localApiKeys[provider] = apiKey;
  } else {
    delete localApiKeys[provider];
  }

  const form = {
    enabled: elements.extensionEnabled.checked,
    provider,
    customEndpoint: elements.customEndpoint.value.trim(),
    apiKey,
    apiKeys: { ...localApiKeys },
    model: elements.model.value,
    customModel: elements.customModel.value.trim(),
    temperature: parseFloat(elements.temperature.value),
    maxTokens: parseInt(elements.maxTokens.value, 10) || DEFAULT_SETTINGS.maxTokens,
    style: elements.style.value,
    customInstructions: elements.customInstructions.value.trim(),
    showOnHoverOnly: elements.showOnHoverOnly.checked,
    enableKeyboardShortcut: elements.enableKeyboardShortcut.checked,
    enableUndo: elements.enableUndo.checked,
    darkMode: elements.darkMode.checked,
  };

  try {
    // Open tabs pick the change up from chrome.storage.onChanged
    await saveSettings({ ...(await getSettings()), ...form });
    return true;
  } catch (error) {
    console.error('Error saving settings:', error);
    showToast(`Could not save settings: ${error.message}`, 'error');
    return false;
  }
}

const debouncedAutoSave = debounce(autoSave, 300);

/**
 * Set up all event listeners
 */
function setupEventListeners() {
  // Provider change
  elements.provider.addEventListener('change', (e) => {
    const provider = e.target.value;
    updateProviderUI(provider);
    updateModelOptions(provider);
    updateApiKeyLink(provider);

    // Update API Key field for the new provider
    elements.apiKey.value = localApiKeys[provider] || '';

    // Update stats
    if (elements.currentProvider) {
      elements.currentProvider.textContent = PROVIDER_NAMES[provider] || provider;
    }

    autoSave();
  });

  // Model change - save immediately
  elements.model.addEventListener('change', () => autoSave());

  // Style change - save immediately
  elements.style.addEventListener('change', (e) => {
    updateStyleUI(e.target.value);
    if (elements.currentStyle) {
      elements.currentStyle.textContent = STYLE_NAMES[e.target.value] || e.target.value;
    }
    autoSave();
  });

  // Custom instructions - auto-save as user types
  elements.customInstructions.addEventListener('input', debouncedAutoSave);
  elements.customInstructions.addEventListener('change', () => autoSave());

  // Temperature slider - update label immediately, auto-save smoothly
  elements.temperature.addEventListener('input', (e) => {
    elements.temperatureValue.textContent = e.target.value;
    debouncedAutoSave();
  });
  elements.temperature.addEventListener('change', () => autoSave());

  // Max tokens - auto-save
  elements.maxTokens.addEventListener('change', () => autoSave());
  elements.maxTokens.addEventListener('input', debouncedAutoSave);

  // API Key - auto-save on blur/change
  elements.apiKey.addEventListener('change', () => autoSave());
  elements.apiKey.addEventListener('blur', () => autoSave());

  // Custom endpoint and model - auto-save
  elements.customEndpoint.addEventListener('change', () => autoSave());
  elements.customModel.addEventListener('change', () => autoSave());

  // UI Toggles - auto-save immediately
  elements.showOnHoverOnly.addEventListener('change', () => autoSave());
  elements.enableKeyboardShortcut.addEventListener('change', () => autoSave());
  elements.enableUndo.addEventListener('change', () => autoSave());

  // Toggle API key visibility
  elements.toggleApiKey.addEventListener('click', () => {
    const type = elements.apiKey.type === 'password' ? 'text' : 'password';
    elements.apiKey.type = type;
    elements.toggleApiKey.querySelector('.eye-icon').textContent = type === 'password' ? '👁️' : '🙈';
  });

  // Dark mode toggle
  elements.darkMode.addEventListener('change', (e) => {
    document.body.classList.toggle('dark-mode', e.target.checked);
    autoSave();
  });

  // Save button
  elements.saveBtn.addEventListener('click', handleSave);

  // Reset button
  elements.resetBtn.addEventListener('click', handleReset);

  // Test API button
  elements.testApiBtn.addEventListener('click', handleTestApi);

  // Get API Key link
  elements.getApiKeyLink.addEventListener('click', (e) => {
    e.preventDefault();
    const url = API_KEY_URLS[elements.provider.value];
    if (url) {
      chrome.tabs.create({ url });
    }
  });

  // Extension enabled toggle - save immediately
  elements.extensionEnabled.addEventListener('change', async (e) => {
    const settings = await getSettings();
    settings.enabled = e.target.checked;
    await saveSettings(settings);
    showToast(e.target.checked ? 'Extension enabled' : 'Extension disabled', 'success');
    updateStatus(e.target.checked ? 'Active — Ready to refine' : 'Disabled');
  });

  // Quick Refine button
  elements.quickRefineBtn.addEventListener('click', handleQuickRefine);

  // Quick Copy button
  elements.quickCopyBtn.addEventListener('click', () => {
    const text = elements.quickRefineInput.value.trim();
    if (text) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          showToast('Copied to clipboard!', 'success');
        })
        .catch(() => {
          showToast('Failed to copy', 'error');
        });
    }
  });

  // Enable copy button when there's text
  elements.quickRefineInput.addEventListener('input', () => {
    elements.quickCopyBtn.disabled = !elements.quickRefineInput.value.trim();
  });

  // Import/Export
  if (elements.exportBtn) {
    elements.exportBtn.addEventListener('click', handleExport);
  }
  if (elements.importBtn) {
    elements.importBtn.addEventListener('click', () => {
      elements.importFile.click();
    });
  }
  if (elements.importFile) {
    elements.importFile.addEventListener('change', handleImport);
  }
}

/**
 * Handle Quick Refine
 */
async function handleQuickRefine() {
  const text = elements.quickRefineInput.value.trim();

  if (!text) {
    showToast('Please enter text to refine', 'warning');
    return;
  }

  elements.quickRefineBtn.disabled = true;
  elements.quickRefineBtn.classList.add('loading');
  updateStatus('Refining...');

  try {
    const settings = await getSettings();

    const response = await chrome.runtime.sendMessage({
      type: 'REFINE_TEXT',
      text: text,
      style: settings.style,
      customInstructions: settings.customInstructions,
    });

    if (response.error) {
      throw new Error(response.error);
    }

    elements.quickRefineInput.value = response.refinedText;
    elements.quickCopyBtn.disabled = false;
    showToast('Text refined! Click Copy to use it.', 'success');
    updateStatus('Active — Ready to refine');

    // The background worker increments the counter; just refresh the display
    updateStats(await getSettings());
  } catch (error) {
    console.error('Quick refine error:', error);
    showToast(error.message || 'Failed to refine text', 'error');
    updateStatus('Error — check settings');
  } finally {
    elements.quickRefineBtn.disabled = false;
    elements.quickRefineBtn.classList.remove('loading');
  }
}

/**
 * Handle export settings
 */
async function handleExport() {
  try {
    const json = await exportSettings();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-text-refiner-settings.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Settings exported!', 'success');
  } catch (error) {
    showToast('Failed to export settings', 'error');
  }
}

/**
 * Handle import settings
 */
async function handleImport(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    await importSettings(text);
    const settings = await getSettings();
    populateForm(settings);
    updateStats(settings);
    showToast('Settings imported successfully!', 'success');
  } catch (error) {
    showToast('Failed to import settings: invalid file', 'error');
  }

  // Reset file input
  e.target.value = '';
}

/**
 * Update UI based on selected provider
 */
function updateProviderUI(provider) {
  const isCustom = provider === 'custom';
  elements.customEndpointGroup.style.display = isCustom ? 'block' : 'none';
  elements.customModelGroup.style.display = isCustom ? 'block' : 'none';
  elements.modelGroup.style.display = isCustom ? 'none' : 'block';
}

/**
 * Update model dropdown based on provider
 */
function updateModelOptions(provider, selectedModel = null) {
  const options = MODEL_OPTIONS[provider] || [];
  elements.model.innerHTML = '';

  options.forEach((opt) => {
    const option = document.createElement('option');
    option.value = opt.value;
    option.textContent = opt.label;
    elements.model.appendChild(option);
  });

  if (selectedModel) {
    elements.model.value = currentModel(provider, selectedModel);
  }
}

/**
 * Update UI based on selected style
 */
function updateStyleUI(style) {
  const isCustom = style === 'custom';
  elements.customInstructionsGroup.style.display = isCustom ? 'block' : 'none';
}

/**
 * Handle save button click
 */
async function handleSave() {
  elements.saveBtn.disabled = true;
  elements.saveBtn.classList.add('loading');

  try {
    const provider = elements.provider.value;
    if (provider === 'custom' && !elements.customEndpoint.value.trim()) {
      showToast('Please enter a custom endpoint URL', 'error');
      return;
    }

    if (await autoSave()) {
      showToast('Settings saved successfully!', 'success');
    }
  } catch (error) {
    console.error('Error saving settings:', error);
    showToast('Failed to save settings', 'error');
  } finally {
    elements.saveBtn.disabled = false;
    elements.saveBtn.classList.remove('loading');
  }
}

/**
 * Handle reset button click
 */
async function handleReset() {
  if (!confirm('Are you sure you want to reset all settings to defaults?')) {
    return;
  }

  try {
    // Keep the API keys when resetting
    const currentSettings = await getSettings();
    const resetSettings = {
      ...DEFAULT_SETTINGS,
      apiKey: apiKeysByProvider(currentSettings)[DEFAULT_SETTINGS.provider] || '',
      apiKeys: apiKeysByProvider(currentSettings),
      totalRefinements: currentSettings.totalRefinements || 0,
    };

    await saveSettings(resetSettings);
    populateForm(resetSettings);
    updateStats(resetSettings);

    // Apply/remove dark mode
    document.body.classList.toggle('dark-mode', resetSettings.darkMode);

    showToast('Settings reset to defaults', 'success');
  } catch (error) {
    console.error('Error resetting settings:', error);
    showToast('Failed to reset settings', 'error');
  }
}

/**
 * Update API key link based on provider
 */
function updateApiKeyLink(provider) {
  elements.getApiKeyLink.href = API_KEY_URLS[provider] || '#';
}

/**
 * Handle Test API button click
 */
async function handleTestApi() {
  const apiKey = elements.apiKey.value.trim();
  const provider = elements.provider.value;
  const customEndpoint = elements.customEndpoint.value.trim();

  if (provider === 'custom' && !customEndpoint) {
    showToast('Please enter a custom endpoint URL first', 'warning');
    return;
  }
  if (!apiKey && provider !== 'custom') {
    showToast('Please enter an API key first', 'warning');
    return;
  }

  elements.testApiBtn.disabled = true;
  elements.testApiBtn.classList.add('loading');
  updateStatus('Testing API key...');

  try {
    // Send test request to background
    const response = await chrome.runtime.sendMessage({
      type: 'TEST_API_KEY',
      provider,
      apiKey,
      model: provider === 'custom' ? elements.customModel.value.trim() : elements.model.value,
      customEndpoint,
    });

    if (response.error) {
      showToast(`API Error: ${response.error}`, 'error');
      updateStatus('API key invalid');
    } else {
      showToast(response.message || 'API key is working!', 'success');
      updateStatus('Active — API verified');
    }
  } catch (error) {
    console.error('Test error:', error);
    showToast('Failed to test API key', 'error');
    updateStatus('API test failed');
  } finally {
    elements.testApiBtn.disabled = false;
    elements.testApiBtn.classList.remove('loading');
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
