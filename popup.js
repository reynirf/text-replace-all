const DEFAULT_OPTIONS = {
  scope: "all",
  matchCase: false,
  useRegex: false,
  findText: "",
  replaceText: ""
};

const pageStateText = document.getElementById("page-state-text");
const resultText = document.getElementById("result-text");
const editableCount = document.getElementById("editable-count");
const pickedCount = document.getElementById("picked-count");
const focusedCount = document.getElementById("focused-count");
const findTextInput = document.getElementById("find-text");
const replaceTextInput = document.getElementById("replace-text");
const matchCaseInput = document.getElementById("match-case");
const useRegexInput = document.getElementById("use-regex");
const scopeInputs = Array.from(document.querySelectorAll('input[name="scope"]'));
const scopeFocusedCopy = document.getElementById("scope-focused-copy");
const scopeSelectedCopy = document.getElementById("scope-selected-copy");
const previewButton = document.getElementById("preview");
const replaceButton = document.getElementById("replace-all");
const pickAreasButton = document.getElementById("pick-areas");
const clearPickedButton = document.getElementById("clear-picked");

let currentPageState = null;
let targetTabId = null;

function storageGet(defaults) {
  return new Promise((resolve) => chrome.storage.local.get(defaults, resolve));
}

function storageSet(values) {
  return new Promise((resolve) => chrome.storage.local.set(values, resolve));
}

function queryTabs(queryInfo) {
  return new Promise((resolve) => chrome.tabs.query(queryInfo, resolve));
}

function sendMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function getSelectedScope() {
  return scopeInputs.find((input) => input.checked)?.value || DEFAULT_OPTIONS.scope;
}

function setSelectedScope(scope) {
  for (const input of scopeInputs) {
    input.checked = input.value === scope;
  }
  updateScopeCardStates();
}

function updateScopeCardStates() {
  for (const input of scopeInputs) {
    const card = input.closest(".scope-option");
    card.classList.toggle("is-active", input.checked);
    card.classList.toggle("is-disabled", input.disabled);
  }
}

function setBusy(busy) {
  const hasWorkingTab = Boolean(targetTabId && currentPageState && currentPageState.editableCount > 0);
  previewButton.disabled = busy || !findTextInput.value.trim() || !hasWorkingTab;
  replaceButton.disabled = busy || !findTextInput.value.trim() || !hasWorkingTab;
  pickAreasButton.disabled = busy || !targetTabId;
  clearPickedButton.disabled = busy || !targetTabId || !currentPageState || currentPageState.selectedCount === 0;
}

async function persistFormState() {
  await storageSet({
    findText: findTextInput.value,
    replaceText: replaceTextInput.value,
    matchCase: matchCaseInput.checked,
    useRegex: useRegexInput.checked,
    scope: getSelectedScope()
  });
}

function buildPayload() {
  return {
    findText: findTextInput.value,
    replaceText: replaceTextInput.value,
    matchCase: matchCaseInput.checked,
    useRegex: useRegexInput.checked,
    scope: getSelectedScope()
  };
}

async function resolveTargetTabId() {
  const params = new URLSearchParams(window.location.search);
  const explicitTabId = Number.parseInt(params.get("tabId") || "", 10);
  if (Number.isInteger(explicitTabId) && explicitTabId > 0) {
    return explicitTabId;
  }

  const tabs = await queryTabs({ currentWindow: true });
  const extensionPrefix = `chrome-extension://${chrome.runtime.id}/`;
  const activeTab = tabs.find((tab) => tab.active);

  if (activeTab?.id && !activeTab.url?.startsWith(extensionPrefix)) {
    return activeTab.id;
  }

  const fallback = tabs
    .filter((tab) => tab.id && !tab.url?.startsWith(extensionPrefix) && !tab.url?.startsWith("chrome://") && !tab.url?.startsWith("devtools://"))
    .sort((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0))[0];

  if (fallback?.id) {
    return fallback.id;
  }

  throw new Error("Open a regular browser tab before using Text Replace All.");
}

function renderUnsupported(message) {
  pageStateText.textContent = message;
  resultText.textContent = "This tab does not allow extension injection. Try a normal website tab.";
  currentPageState = null;
  targetTabId = null;
  editableCount.textContent = "0";
  pickedCount.textContent = "0";
  focusedCount.textContent = "0";

  document.getElementById("scope-focused").disabled = true;
  document.getElementById("scope-selected").disabled = true;
  document.getElementById("scope-all").disabled = true;
  updateScopeCardStates();
  setBusy(false);
}

function chooseBestScope(pageState) {
  const currentScope = getSelectedScope();
  const scopeAvailable = {
    focused: Boolean(pageState.focusedTarget),
    selected: pageState.selectedCount > 0,
    all: pageState.editableCount > 0
  };

  if (scopeAvailable[currentScope]) {
    return currentScope;
  }

  if (scopeAvailable.selected) {
    return "selected";
  }

  if (scopeAvailable.focused) {
    return "focused";
  }

  return "all";
}

function renderPageState(pageState) {
  currentPageState = pageState;
  editableCount.textContent = String(pageState.editableCount);
  pickedCount.textContent = String(pageState.selectedCount);
  focusedCount.textContent = pageState.focusedTarget ? "1" : "0";

  pageStateText.textContent = pageState.focusedTarget
    ? `Focused target: ${pageState.focusedTarget.label}${pageState.focusedTarget.preview || ""}`
    : "Focus an editable field or pick specific areas from the page.";

  scopeFocusedCopy.textContent = pageState.focusedTarget
    ? `Use ${pageState.focusedTarget.label}${pageState.focusedTarget.preview || ""}.`
    : "Focus a field on the page first.";

  scopeSelectedCopy.textContent = pageState.selectedCount > 0
    ? `${pageState.selectedCount} picked area${pageState.selectedCount === 1 ? "" : "s"} will be targeted.`
    : "Pick one or more editable areas on the page first.";

  document.getElementById("scope-focused").disabled = !pageState.focusedTarget;
  document.getElementById("scope-selected").disabled = pageState.selectedCount === 0;
  document.getElementById("scope-all").disabled = pageState.editableCount === 0;

  setSelectedScope(chooseBestScope(pageState));
  updateScopeCardStates();
  setBusy(false);
}

function renderResult(message) {
  resultText.textContent = message;
}

async function refreshPageState() {
  try {
    targetTabId = await resolveTargetTabId();
    const pageState = await sendMessage(targetTabId, { type: "get-page-state" });
    if (!pageState?.ok) {
      throw new Error(pageState?.error || "Unable to inspect the page.");
    }
    renderPageState(pageState);
  } catch (error) {
    renderUnsupported(error.message);
  }
}

async function runAction(type) {
  if (!targetTabId) {
    renderUnsupported("No supported browser tab is available.");
    return;
  }

  setBusy(true);
  renderResult(type === "replace-all" ? "Running replace-all…" : "Inspecting matches…");
  await persistFormState();

  try {
    const response = await sendMessage(targetTabId, {
      type,
      payload: buildPayload()
    });

    if (!response?.ok) {
      throw new Error(response?.error || "The page did not return a valid response.");
    }

    const verb = type === "replace-all" ? "Replaced" : "Found";
    renderResult(`${verb} ${response.totalMatches} match${response.totalMatches === 1 ? "" : "es"} across ${response.affectedTargets} of ${response.targetCount} target${response.targetCount === 1 ? "" : "s"}.`);
    await refreshPageState();
  } catch (error) {
    renderResult(error.message);
    setBusy(false);
  }
}

async function startPicker() {
  if (!targetTabId) {
    return;
  }

  setBusy(true);
  renderResult("Pick editable areas on the page. A floating toolbar will stay there while the popup closes.");
  await persistFormState();

  try {
    const response = await sendMessage(targetTabId, {
      type: "set-picker-active",
      active: true
    });
    if (!response?.ok) {
      throw new Error(response?.error || "Unable to enable page picking.");
    }
    window.close();
  } catch (error) {
    renderResult(error.message);
    setBusy(false);
  }
}

async function clearPicked() {
  if (!targetTabId) {
    return;
  }

  setBusy(true);
  try {
    const response = await sendMessage(targetTabId, { type: "clear-selected" });
    if (!response?.ok) {
      throw new Error(response?.error || "Unable to clear picked areas.");
    }
    renderResult("Picked areas cleared.");
    renderPageState(response);
  } catch (error) {
    renderResult(error.message);
    setBusy(false);
  }
}

function attachFormListeners() {
  findTextInput.addEventListener("input", async () => {
    await persistFormState();
    setBusy(false);
  });

  replaceTextInput.addEventListener("input", persistFormState);
  matchCaseInput.addEventListener("change", persistFormState);
  useRegexInput.addEventListener("change", persistFormState);

  for (const input of scopeInputs) {
    input.addEventListener("change", async () => {
      updateScopeCardStates();
      await persistFormState();
    });
  }

  previewButton.addEventListener("click", () => runAction("preview-replace"));
  replaceButton.addEventListener("click", () => runAction("replace-all"));
  pickAreasButton.addEventListener("click", startPicker);
  clearPickedButton.addEventListener("click", clearPicked);
}

async function init() {
  const savedOptions = await storageGet(DEFAULT_OPTIONS);
  findTextInput.value = savedOptions.findText;
  replaceTextInput.value = savedOptions.replaceText;
  matchCaseInput.checked = savedOptions.matchCase;
  useRegexInput.checked = savedOptions.useRegex;
  setSelectedScope(savedOptions.scope);
  attachFormListeners();
  updateScopeCardStates();
  setBusy(false);
  await refreshPageState();
}

init().catch((error) => {
  renderUnsupported(error.message);
});
