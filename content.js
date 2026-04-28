(() => {
  const ROOT_FLAG = "__textReplaceAllLoaded";
  if (window[ROOT_FLAG]) {
    return;
  }
  window[ROOT_FLAG] = true;

  const ATTR_ID = "data-tra-id";
  const ATTR_OVERLAY = "data-tra-overlay";
  const STYLE_ID = "tra-style";
  const ALLOWED_INPUT_TYPES = new Set(["", "text", "search", "url", "tel", "email", "password"]);

  const state = {
    counter: 0,
    pickerActive: false,
    focusedId: null,
    hoveredId: null,
    selectedIds: new Set(),
    overlayRoot: null,
    bannerText: null,
    finishButton: null,
    clearButton: null
  };

  function isOverlayNode(node) {
    return node instanceof Element && Boolean(node.closest(`[${ATTR_OVERLAY}]`));
  }

  function isVisible(element) {
    return element.getClientRects().length > 0;
  }

  function getEditableRoot(target) {
    if (!(target instanceof Element) || isOverlayNode(target)) {
      return null;
    }

    if (target instanceof HTMLTextAreaElement && !target.disabled && !target.readOnly && isVisible(target)) {
      return target;
    }

    if (target instanceof HTMLInputElement) {
      const inputType = (target.type || "").toLowerCase();
      if (!target.disabled && !target.readOnly && ALLOWED_INPUT_TYPES.has(inputType) && isVisible(target)) {
        return target;
      }
    }

    const contentEditableHost = target.closest("[contenteditable]");
    if (
      contentEditableHost instanceof HTMLElement &&
      contentEditableHost.isContentEditable &&
      isVisible(contentEditableHost)
    ) {
      return contentEditableHost;
    }

    return null;
  }

  function ensureId(element) {
    if (!element.hasAttribute(ATTR_ID)) {
      state.counter += 1;
      element.setAttribute(ATTR_ID, `tra-${Date.now().toString(36)}-${state.counter.toString(36)}`);
    }
    return element.getAttribute(ATTR_ID);
  }

  function getElementById(id) {
    if (!id) {
      return null;
    }

    const safeId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
    const element = document.querySelector(`[${ATTR_ID}="${safeId}"]`);
    return getEditableRoot(element);
  }

  function getEditableElements() {
    const selectors = ["textarea", "input", "[contenteditable]"];
    const elements = [];

    for (const candidate of document.querySelectorAll(selectors.join(","))) {
      const editable = getEditableRoot(candidate);
      if (!editable) {
        continue;
      }

      const alreadyTracked = editable.hasAttribute(ATTR_ID);
      const id = ensureId(editable);
      if (!alreadyTracked || !elements.some((element) => element.getAttribute(ATTR_ID) === id)) {
        elements.push(editable);
      }
    }

    return elements;
  }

  function describeElement(element) {
    const tag = element.tagName.toLowerCase();
    const labelParts = [];

    if (element.id) {
      labelParts.push(`#${element.id}`);
    }
    if ("name" in element && element.name) {
      labelParts.push(`name="${element.name}"`);
    }
    if ("placeholder" in element && element.placeholder) {
      labelParts.push(`placeholder="${element.placeholder}"`);
    }
    if (element.getAttribute("aria-label")) {
      labelParts.push(`aria-label="${element.getAttribute("aria-label")}"`);
    }
    if (element.dataset.traLabel) {
      labelParts.push(element.dataset.traLabel);
    }

    const valuePreview = getElementText(element).trim().slice(0, 42).replace(/\s+/g, " ");
    const suffix = valuePreview ? ` · ${valuePreview}` : "";

    return {
      id: ensureId(element),
      tag,
      label: labelParts.length > 0 ? `${tag} ${labelParts.join(" ")}` : tag,
      preview: suffix
    };
  }

  function getElementText(element) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return element.value;
    }
    return element.innerText || element.textContent || "";
  }

  function setFormControlValue(element, nextValue) {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(element, nextValue);
    } else {
      element.value = nextValue;
    }
  }

  function dispatchEditableEvents(element) {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildRegex(findText, { matchCase, useRegex }) {
    if (!findText) {
      throw new Error("Find text is required.");
    }

    const source = useRegex ? findText : escapeRegExp(findText);
    const flags = matchCase ? "g" : "gi";

    try {
      return new RegExp(source, flags);
    } catch (error) {
      throw new Error(`Invalid regular expression: ${error.message}`);
    }
  }

  function cloneRegex(regex) {
    return new RegExp(regex.source, regex.flags);
  }

  function countMatches(text, regex) {
    const matches = text.match(cloneRegex(regex));
    return matches ? matches.length : 0;
  }

  function replaceInElement(element, regex, replaceText) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const currentValue = element.value;
      const matchCount = countMatches(currentValue, regex);
      if (matchCount === 0) {
        return { matchCount: 0, changed: false };
      }

      const nextValue = currentValue.replace(cloneRegex(regex), replaceText);
      setFormControlValue(element, nextValue);
      dispatchEditableEvents(element);
      return { matchCount, changed: true };
    }

    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || isOverlayNode(node.parentElement)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const textNodes = [];
    let textNode = walker.nextNode();
    while (textNode) {
      textNodes.push(textNode);
      textNode = walker.nextNode();
    }

    let matchCount = 0;
    let changed = false;

    for (const node of textNodes) {
      const nodeValue = node.nodeValue || "";
      const nodeMatchCount = countMatches(nodeValue, regex);
      if (nodeMatchCount === 0) {
        continue;
      }

      matchCount += nodeMatchCount;
      node.nodeValue = nodeValue.replace(cloneRegex(regex), replaceText);
      changed = true;
    }

    if (changed) {
      dispatchEditableEvents(element);
    }

    return { matchCount, changed };
  }

  function removeHoverHighlight() {
    if (!state.hoveredId) {
      return;
    }

    const element = getElementById(state.hoveredId);
    if (element) {
      element.classList.remove("tra-hovered");
    }
    state.hoveredId = null;
  }

  function applySelectionState(element, selected) {
    element.classList.toggle("tra-selected", selected);
  }

  function setHoveredElement(element) {
    const nextId = element ? ensureId(element) : null;
    if (state.hoveredId === nextId) {
      return;
    }

    removeHoverHighlight();

    if (element) {
      state.hoveredId = nextId;
      element.classList.add("tra-hovered");
    }
  }

  function pruneSelection() {
    let changed = false;
    for (const id of Array.from(state.selectedIds)) {
      const element = getElementById(id);
      if (!element) {
        state.selectedIds.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  function toggleSelection(element) {
    const id = ensureId(element);
    if (state.selectedIds.has(id)) {
      state.selectedIds.delete(id);
      applySelectionState(element, false);
    } else {
      state.selectedIds.add(id);
      applySelectionState(element, true);
    }
    state.focusedId = id;
    updateOverlay();
  }

  function clearSelection() {
    for (const id of state.selectedIds) {
      const element = getElementById(id);
      if (element) {
        applySelectionState(element, false);
      }
    }
    state.selectedIds.clear();
    updateOverlay();
  }

  function ensureOverlay() {
    if (state.overlayRoot) {
      return;
    }

    if (!document.documentElement.querySelector(`#${STYLE_ID}`)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = `
        .tra-selected {
          outline: 3px solid rgba(208, 101, 38, 0.92) !important;
          outline-offset: 2px !important;
          box-shadow: 0 0 0 6px rgba(241, 192, 124, 0.24) !important;
          transition: outline-color 140ms ease, box-shadow 140ms ease !important;
        }

        .tra-hovered {
          outline: 3px dashed rgba(0, 132, 156, 0.95) !important;
          outline-offset: 2px !important;
          box-shadow: 0 0 0 7px rgba(128, 224, 217, 0.24) !important;
          transition: outline-color 140ms ease, box-shadow 140ms ease !important;
        }

        [${ATTR_OVERLAY}="root"] {
          position: fixed;
          top: 18px;
          right: 18px;
          z-index: 2147483647;
          pointer-events: auto;
          font-family: "Avenir Next", "Trebuchet MS", sans-serif;
        }

        [${ATTR_OVERLAY}="panel"] {
          min-width: 260px;
          max-width: 320px;
          color: #10291d;
          background:
            radial-gradient(circle at top left, rgba(255, 240, 214, 0.88), rgba(255, 255, 255, 0.96)),
            linear-gradient(135deg, rgba(255, 255, 255, 0.98), rgba(242, 248, 244, 0.98));
          border: 1px solid rgba(16, 41, 29, 0.12);
          border-radius: 18px;
          box-shadow: 0 18px 46px rgba(16, 41, 29, 0.18);
          padding: 14px 16px 14px;
          backdrop-filter: blur(8px);
        }

        [${ATTR_OVERLAY}="panel"] strong {
          display: block;
          font-size: 13px;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          margin-bottom: 6px;
          color: #7b3f18;
        }

        [${ATTR_OVERLAY}="panel"] p {
          margin: 0;
          font-size: 13px;
          line-height: 1.4;
        }

        [${ATTR_OVERLAY}="actions"] {
          display: flex;
          gap: 8px;
          margin-top: 12px;
        }

        [${ATTR_OVERLAY}="actions"] button {
          appearance: none;
          border: 0;
          border-radius: 999px;
          padding: 8px 12px;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        [${ATTR_OVERLAY}="finish"] {
          background: #0f766e;
          color: #f5fffd;
        }

        [${ATTR_OVERLAY}="clear"] {
          background: rgba(16, 41, 29, 0.08);
          color: #10291d;
        }
      `;
      document.documentElement.append(style);
    }

    const root = document.createElement("div");
    root.setAttribute(ATTR_OVERLAY, "root");
    root.innerHTML = `
      <section ${ATTR_OVERLAY}="panel">
        <strong>Text Replace All</strong>
        <p ${ATTR_OVERLAY}="text"></p>
        <div ${ATTR_OVERLAY}="actions">
          <button type="button" ${ATTR_OVERLAY}="finish">Finish</button>
          <button type="button" ${ATTR_OVERLAY}="clear">Clear picked</button>
        </div>
      </section>
    `;

    state.overlayRoot = root;
    state.bannerText = root.querySelector(`[${ATTR_OVERLAY}="text"]`);
    state.finishButton = root.querySelector(`[${ATTR_OVERLAY}="finish"]`);
    state.clearButton = root.querySelector(`[${ATTR_OVERLAY}="clear"]`);

    state.finishButton.addEventListener("click", () => {
      setPickerActive(false);
    });

    state.clearButton.addEventListener("click", () => {
      clearSelection();
    });

    document.documentElement.append(root);
  }

  function updateOverlay() {
    if (!state.overlayRoot) {
      ensureOverlay();
    }

    pruneSelection();

    const selectedCount = state.selectedIds.size;
    const visible = state.pickerActive || selectedCount > 0;

    state.overlayRoot.style.display = visible ? "block" : "none";
    state.finishButton.style.display = state.pickerActive ? "inline-flex" : "none";

    if (selectedCount === 0 && !state.pickerActive) {
      state.bannerText.textContent = "";
      return;
    }

    if (state.pickerActive) {
      state.bannerText.textContent = selectedCount > 0
        ? `Click editable fields to toggle them. Esc finishes picking. ${selectedCount} area${selectedCount === 1 ? "" : "s"} marked.`
        : "Click editable fields to mark them. Esc finishes picking.";
      return;
    }

    state.bannerText.textContent = `${selectedCount} picked area${selectedCount === 1 ? "" : "s"} ready for replace.`;
  }

  function setPickerActive(active) {
    state.pickerActive = active;
    if (!active) {
      removeHoverHighlight();
    }
    updateOverlay();
  }

  function getTargets(scope) {
    if (pruneSelection()) {
      updateOverlay();
    }

    if (scope === "focused") {
      const element = getElementById(state.focusedId);
      return element ? [element] : [];
    }

    if (scope === "selected") {
      return Array.from(state.selectedIds)
        .map((id) => getElementById(id))
        .filter(Boolean);
    }

    return getEditableElements();
  }

  function summarizeTargets(targets) {
    return targets.map((element) => describeElement(element));
  }

  function buildPageState() {
    if (pruneSelection()) {
      updateOverlay();
    }

    const allTargets = getEditableElements();
    const selectedTargets = Array.from(state.selectedIds)
      .map((id) => getElementById(id))
      .filter(Boolean);
    const focusedTarget = getElementById(state.focusedId);

    return {
      ok: true,
      supported: true,
      pickerActive: state.pickerActive,
      editableCount: allTargets.length,
      selectedCount: selectedTargets.length,
      focusedTarget: focusedTarget ? describeElement(focusedTarget) : null,
      selectedTargets: summarizeTargets(selectedTargets)
    };
  }

  function countMatchesInElement(element, regex) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return countMatches(element.value, regex);
    }

    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || isOverlayNode(node.parentElement)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let total = 0;
    let textNode = walker.nextNode();
    while (textNode) {
      total += countMatches(textNode.nodeValue || "", regex);
      textNode = walker.nextNode();
    }
    return total;
  }

  function analyzeReplace({ findText, replaceText, scope, matchCase, useRegex, execute }) {
    const regex = buildRegex(findText, { matchCase, useRegex });
    const targets = getTargets(scope);

    if (targets.length === 0) {
      throw new Error("No editable targets found for the selected scope.");
    }

    let totalMatches = 0;
    let affectedTargets = 0;
    const details = [];

    for (const element of targets) {
      const matchCount = countMatchesInElement(element, regex);
      if (matchCount === 0) {
        details.push({ ...describeElement(element), matches: 0 });
        continue;
      }

      totalMatches += matchCount;
      affectedTargets += 1;

      if (execute) {
        replaceInElement(element, regex, replaceText);
      }

      details.push({ ...describeElement(element), matches: matchCount });
    }

    return {
      ok: true,
      scope,
      executed: execute,
      totalMatches,
      affectedTargets,
      targetCount: targets.length,
      details
    };
  }

  document.addEventListener(
    "focusin",
    (event) => {
      const editable = getEditableRoot(event.target);
      if (!editable) {
        return;
      }

      state.focusedId = ensureId(editable);
    },
    true
  );

  document.addEventListener(
    "mousemove",
    (event) => {
      if (!state.pickerActive) {
        return;
      }
      const editable = getEditableRoot(event.target);
      setHoveredElement(editable);
    },
    true
  );

  document.addEventListener(
    "click",
    (event) => {
      if (!state.pickerActive) {
        return;
      }

      const editable = getEditableRoot(event.target);
      if (!editable) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      toggleSelection(editable);
    },
    true
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (!state.pickerActive) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPickerActive(false);
      }
    },
    true
  );

  const observer = new MutationObserver(() => {
    pruneSelection();
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    Promise.resolve()
      .then(() => {
        switch (message?.type) {
          case "get-page-state":
            return buildPageState();
          case "set-picker-active":
            setPickerActive(Boolean(message.active));
            return buildPageState();
          case "clear-selected":
            clearSelection();
            return buildPageState();
          case "preview-replace":
            return analyzeReplace({ ...message.payload, execute: false });
          case "replace-all":
            return analyzeReplace({ ...message.payload, execute: true });
          default:
            throw new Error("Unsupported action.");
        }
      })
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message }));

    return true;
  });
})();
