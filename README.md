# Text Replace All

`Text Replace All` is a Chrome extension for bulk find-and-replace inside editable content on the current page.

It is built for cases where the browser page has multiple text inputs, textareas, or rich-text editable regions and you want to replace repeated text without manually editing each field.

## Features

- Replace text in the currently focused field only.
- Replace text only inside areas you explicitly pick on the page.
- Replace text across every editable field on the current page.
- Preview match counts before replacing.
- Support literal search and regex search.
- Support `textarea`, text-like `input`, and `contenteditable` fields.
- No build step required for installation.

## Scope modes

### Focused field

Targets only the last editable field you focused on the page.

### Picked areas

Lets you highlight specific editable areas directly on the page, then run replace only inside those selections.

### All editables

Runs replace across every supported editable field on the current page.

## Install in Chrome

### Option 1: Clone the repository

```bash
git clone https://github.com/reynirf/text-replace-all.git
cd text-replace-all
```

### Option 2: Download the repository as a ZIP

Download the project from GitHub and extract it locally.

### Load the extension

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select the project folder.
5. Pin `Text Replace All` if you want quick access from the Chrome toolbar.

If you want to use it on local `file://` pages, open the extension details page in Chrome and enable `Allow access to file URLs`.

## How to use it

1. Open a page that contains editable fields.
2. Open the extension popup.
3. Enter the text to find.
4. Enter the replacement text.
5. Choose a scope:
   - `Focused field`
   - `Picked areas`
   - `All editables`
6. Click `Preview matches` to inspect how many replacements would happen.
7. Click `Replace all` to apply the changes.

## How picked areas work

1. Open the popup.
2. Click `Pick areas on page`.
3. Click one or more editable fields on the page to mark them.
4. Press `Esc` or click the floating `Finish` button.
5. Reopen the popup.
6. Choose `Picked areas`.
7. Run `Preview matches` or `Replace all`.

Picked areas stay highlighted until you clear them or reload the page.

## Supported targets

- `textarea`
- text-like `input` fields
- `contenteditable` regions

The extension does not try to modify non-editable page text. It is intentionally scoped to editable content only.

## Limitations

- `contenteditable` replacement works text-node by text-node, so a match split across separate HTML nodes is not treated as one continuous match.
- Chrome extension APIs do not run on every browser-internal page such as `chrome://` URLs.

## Development

### Run tests

```bash
npm install
npx playwright install chromium
npm test
```

This runs the browser tests for:

- `Focused field`
- `Picked areas`

### Run the smoke test

```bash
npm install
npx playwright install chromium
npm run smoke:test
```

### Package the extension

```bash
./scripts/package-extension.sh
```

This creates `dist/text-replace-all-extension.zip`.

## Repository structure

```text
manifest.json          Chrome extension manifest
content.js             Page-side replace and picker logic
popup.html             Extension popup markup
popup.css              Extension popup styles
popup.js               Extension popup behavior
background.js          Background service worker
demo/                  Demo page for manual and automated testing
tests/                 Browser tests
scripts/               Packaging and smoke-test scripts
```
