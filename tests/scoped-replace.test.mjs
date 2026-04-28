import assert from "node:assert/strict";
import test from "node:test";
import { createExtensionSession } from "./helpers/extension-fixture.mjs";

test("focused field replaces only the last focused editable target", async () => {
  const session = await createExtensionSession();

  try {
    await session.demoPage.locator("#support-area").click();

    const popupPage = await session.openPopup();
    await popupPage.getByLabel("Find").fill("alpha");
    await popupPage.getByLabel("Replace with").fill("sigma");
    await popupPage.getByLabel("Focused field").check();
    await popupPage.getByRole("button", { name: "Replace all" }).click();
    await popupPage.waitForFunction(() => {
      return document.getElementById("result-text")?.textContent?.includes("Replaced 2 matches across 1 of 1 target");
    });

    const values = await session.readDemoValues();

    assert.equal(values.support.includes("alpha"), false, "focused field should no longer contain the original text");
    assert.match(values.support, /sigma/g, "focused field should contain the replacement");
    assert.equal(values.notes.includes("alpha"), true, "non-focused textarea should remain unchanged");
    assert.equal(values.subject.includes("alpha"), true, "non-focused input should remain unchanged");
    assert.equal(values.rich.includes("alpha"), true, "non-focused contenteditable should remain unchanged");
  } finally {
    await session.close();
  }
});

test("picked areas replaces only the explicitly selected fields", async () => {
  const session = await createExtensionSession();

  try {
    let popupPage = await session.openPopup();
    await popupPage.getByRole("button", { name: "Pick areas on page" }).click();

    await session.demoPage.locator("#notes-area").click();
    await session.demoPage.locator("#subject-line").click();
    await session.demoPage.keyboard.press("Escape");

    popupPage = await session.openPopup();
    await popupPage.getByLabel("Find").fill("alpha");
    await popupPage.getByLabel("Replace with").fill("delta");
    await popupPage.getByLabel("Picked areas").check();
    await popupPage.getByRole("button", { name: "Replace all" }).click();
    await popupPage.waitForFunction(() => {
      return document.getElementById("result-text")?.textContent?.includes("Replaced 4 matches across 2 of 2 targets");
    });

    const values = await session.readDemoValues();

    assert.equal(values.notes.includes("alpha"), false, "selected textarea should be updated");
    assert.equal(values.subject.includes("alpha"), false, "selected input should be updated");
    assert.match(values.notes, /delta/g, "selected textarea should contain replacement text");
    assert.match(values.subject, /delta/g, "selected input should contain replacement text");
    assert.equal(values.support.includes("alpha"), true, "unselected textarea should remain unchanged");
    assert.equal(values.rich.includes("alpha"), true, "unselected contenteditable should remain unchanged");
  } finally {
    await session.close();
  }
});
