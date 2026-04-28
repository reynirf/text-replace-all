const DEFAULT_OPTIONS = {
  scope: "all",
  matchCase: false,
  useRegex: false,
  findText: "",
  replaceText: ""
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(DEFAULT_OPTIONS, (items) => {
    chrome.storage.local.set(items);
  });
});
