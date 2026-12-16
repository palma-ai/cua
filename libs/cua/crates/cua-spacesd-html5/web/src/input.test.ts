// SPDX-License-Identifier: FSL-1.1-MIT
// Copyright (c) 2026 Cua AI, Inc.

import { describe, expect, it } from "vitest";

import type { InteractiveInputEvent } from "./core/mediaWire";
import { chord, InputController, mapBeforeInput, mapKey, shortcutKey, type KeyLike, type KeyMapOptions } from "./input";

const key = (over: Partial<KeyLike>): KeyLike => ({
  key: "a",
  code: "KeyA",
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  repeat: false,
  ...over,
});
const opts = { metaAsControl: false };
const mac = { metaAsControl: true, mac: true };

/** A controller on a detached surface, and what it sent, as `shift+a:down` or `text é`. */
function controller(keyOptions: KeyMapOptions) {
  const surface = document.createElement("div");
  const sent: InteractiveInputEvent[] = [];
  const input = new InputController({ surface, screen: () => surface, emit: (e) => sent.push(e), keyOptions: () => keyOptions });
  const press = (type: string, init: KeyboardEventInit) => input.textarea.dispatchEvent(new KeyboardEvent(type, { cancelable: true, ...init }));
  const wire = () => sent.map((e) => (e.kind === "key" ? `${[...e.modifiers, e.key].join("+")}:${e.state}` : e.kind === "text_commit" ? `text ${e.text}` : e.kind));
  return { input, sent, press, wire };
}

describe("keyboard mapping", () => {
  it("leaves printable text to the input event", () => {
    expect(mapKey(key({}), "down", opts)).toBeNull();
    expect(mapKey(key({ key: "é", code: "Digit2" }), "down", opts)).toBeNull();
  });

  it("sends named keys and modifiers", () => {
    expect(mapKey(key({ key: "Enter", code: "Enter" }), "down", opts)).toEqual({ kind: "key", key: "enter", state: "down", modifiers: [], repeat: false });
    expect(mapKey(key({ key: "ArrowLeft", code: "ArrowLeft", shiftKey: true }), "down", opts)).toMatchObject({ key: "arrowleft", modifiers: ["shift"] });
    expect(mapKey(key({ key: "F5", code: "F5" }), "up", opts)).toMatchObject({ key: "f5", state: "up" });
    expect(mapKey(key({ key: "Control", code: "ControlLeft", ctrlKey: true }), "down", opts)).toMatchObject({ key: "control", modifiers: [] });
  });

  it("takes shortcut letters from the physical key (any layout)", () => {
    // Ctrl+C on a Russian layout produces "с" (Cyrillic).
    expect(mapKey(key({ key: "с", code: "KeyC", ctrlKey: true }), "down", opts)).toMatchObject({ key: "c", modifiers: ["control"] });
    // AZERTY: the key labelled A is at code KeyQ; the shortcut follows the letter produced? No: physical.
    expect(shortcutKey(key({ key: "a", code: "KeyQ" }))).toBe("q");
    expect(shortcutKey(key({ key: "&", code: "Digit1" }))).toBe("1");
  });

  it("maps Cmd to Ctrl for non-Mac guests when asked", () => {
    const mac = { metaAsControl: true };
    expect(mapKey(key({ key: "v", code: "KeyV", metaKey: true }), "down", mac)).toMatchObject({ key: "v", modifiers: ["control"] });
    expect(mapKey(key({ key: "Meta", code: "MetaLeft", metaKey: true }), "down", mac)).toMatchObject({ key: "control" });
  });

  it("sends the right Cmd held alone as Super, the left as Ctrl", () => {
    const surface = document.createElement("div");
    const sent: InteractiveInputEvent[] = [];
    const input = new InputController({ surface, screen: () => surface, emit: (e) => sent.push(e), keyOptions: () => ({ metaAsControl: true }) });
    const press = (type: string, init: KeyboardEventInit) => input.textarea.dispatchEvent(new KeyboardEvent(type, { cancelable: true, ...init }));
    press("keydown", { key: "Meta", code: "MetaRight", metaKey: true });
    press("keydown", { key: "q", code: "KeyQ", metaKey: true });
    press("keyup", { key: "q", code: "KeyQ", metaKey: true });
    press("keyup", { key: "Meta", code: "MetaRight" });
    press("keydown", { key: "Meta", code: "MetaLeft", metaKey: true });
    press("keydown", { key: "w", code: "KeyW", metaKey: true });
    press("keyup", { key: "w", code: "KeyW", metaKey: true });
    press("keyup", { key: "Meta", code: "MetaLeft" });
    input.dispose();
    expect(sent.map((e) => (e.kind === "key" ? `${[...e.modifiers, e.key].join("+")}:${e.state}` : e.kind))).toEqual([
      "meta:down",
      "command+q:down",
      "command+q:up",
      "meta:up",
      "control:down",
      "control+w:down",
      "control+w:up",
      "control:up",
    ]);
  });

  it("forgets the held Cmd keys when the viewer loses focus", () => {
    const surface = document.createElement("div");
    const sent: InteractiveInputEvent[] = [];
    const input = new InputController({ surface, screen: () => surface, emit: (e) => sent.push(e), keyOptions: () => ({ metaAsControl: true }) });
    const press = (type: string, init: KeyboardEventInit) => input.textarea.dispatchEvent(new KeyboardEvent(type, { cancelable: true, ...init }));
    press("keydown", { key: "Meta", code: "MetaLeft", metaKey: true });
    input.textarea.dispatchEvent(new FocusEvent("blur"));
    sent.length = 0;
    press("keydown", { key: "Meta", code: "MetaRight", metaKey: true });
    press("keydown", { key: "Enter", code: "Enter", metaKey: true });
    expect(sent.map((e) => (e.kind === "key" ? `${[...e.modifiers, e.key].join("+")}:${e.state}` : e.kind))).toEqual([
      "meta:down",
      "command+enter:down",
    ]);
    input.dispose();
  });

  it("sends the right Cmd+V to the guest as Super+V, not as a paste", () => {
    const surface = document.createElement("div");
    const sent: InteractiveInputEvent[] = [];
    const pasted: ClipboardEvent[] = [];
    const input = new InputController({
      surface,
      screen: () => surface,
      emit: (e) => sent.push(e),
      keyOptions: () => ({ metaAsControl: true }),
      onPaste: (e) => void pasted.push(e),
    });
    const press = (type: string, init: KeyboardEventInit) => input.textarea.dispatchEvent(new KeyboardEvent(type, { cancelable: true, ...init }));
    press("keydown", { key: "Meta", code: "MetaRight", metaKey: true });
    expect(press("keydown", { key: "v", code: "KeyV", metaKey: true })).toBe(false);
    expect(sent.at(-1)).toMatchObject({ key: "v", state: "down", modifiers: ["command"] });
    input.dispose();
    expect(pasted).toEqual([]);
  });

  it("pastes with the right Cmd+V on a guest that keeps Cmd", () => {
    const surface = document.createElement("div");
    const sent: InteractiveInputEvent[] = [];
    const input = new InputController({
      surface,
      screen: () => surface,
      emit: (e) => sent.push(e),
      keyOptions: () => ({ metaAsControl: false }),
      onPaste: () => {},
    });
    const press = (type: string, init: KeyboardEventInit) => input.textarea.dispatchEvent(new KeyboardEvent(type, { cancelable: true, ...init }));
    press("keydown", { key: "Meta", code: "MetaRight", metaKey: true });
    expect(press("keydown", { key: "v", code: "KeyV", metaKey: true })).toBe(true);
    expect(sent.map((e) => (e.kind === "key" ? e.key : e.kind))).toEqual(["meta"]);
    input.dispose();
  });

  it("treats AltGr and IME composition as text", () => {
    const altGr = key({ key: "@", code: "KeyQ", ctrlKey: true, altKey: true, getModifierState: (m) => m === "AltGraph" });
    expect(mapKey(altGr, "down", opts)).toBeNull();
    expect(mapKey(key({ key: "Process", keyCode: 229 }), "down", opts)).toBeNull();
    expect(mapKey(key({ key: "Dead", code: "Quote" }), "down", opts)).toBeNull();
  });

  it("types what a Mac's Option types, and keeps Option as Alt where it is not text", () => {
    // Option+L is "@" on a German Mac keyboard; Option alone is no key in the guest.
    expect(mapKey(key({ key: "@", code: "KeyL", altKey: true }), "down", mac)).toBeNull();
    expect(mapKey(key({ key: "\\", code: "Digit7", altKey: true, shiftKey: true }), "down", mac)).toBeNull();
    expect(mapKey(key({ key: "Alt", code: "AltLeft", altKey: true }), "down", mac)).toBeNull();
    expect(mapKey(key({ key: "ˆ", code: "KeyI", altKey: true, metaKey: true }), "down", mac)).toMatchObject({ key: "i", modifiers: ["option", "control"] });
    expect(mapKey(key({ key: "F4", code: "F4", altKey: true }), "down", mac)).toMatchObject({ key: "f4", modifiers: ["option"] });
    // Elsewhere Alt+F is a shortcut.
    expect(mapKey(key({ key: "f", code: "KeyF", altKey: true }), "down", opts)).toMatchObject({ key: "f", modifiers: ["option"] });
  });

  it("keeps Caps Lock on the host: text carries its case", () => {
    expect(mapKey(key({ key: "CapsLock", code: "CapsLock" }), "down", opts)).toBeNull();
    expect(mapKey(key({ key: "CapsLock", code: "CapsLock" }), "up", mac)).toBeNull();
  });

  it("sends a composition once, when it ends, and leaves its text to the IME until then", () => {
    const { input, press, wire } = controller(mac);
    const box = input.textarea;
    const inputEvent = (type: string, inputType: string, data: string, isComposing: boolean) =>
      box.dispatchEvent(new InputEvent(type, { cancelable: true, inputType, data, isComposing }));
    press("keydown", { key: "Dead", code: "Equal" });
    inputEvent("beforeinput", "insertCompositionText", "´", true);
    box.value = "´";
    inputEvent("input", "insertCompositionText", "´", true);
    expect(box.value).toBe("´");
    press("keydown", { key: "e", code: "KeyE", isComposing: true });
    box.dispatchEvent(new CompositionEvent("compositionend", { data: "é" }));
    // An engine that also commits it through `insertFromComposition`.
    inputEvent("beforeinput", "insertFromComposition", "é", false);
    box.value = "é";
    inputEvent("input", "insertFromComposition", "é", false);
    expect(wire()).toEqual(["text é"]);
    expect(box.value).toBe("");
    input.dispose();
  });

  it("moves and deletes as a Mac does while Cmd goes as Ctrl, and leaves other keys alone", () => {
    const { input, press, wire } = controller(mac);
    const tap = (init: KeyboardEventInit) => {
      press("keydown", init);
      press("keyup", init);
    };
    tap({ key: "ArrowLeft", code: "ArrowLeft", altKey: true });
    tap({ key: "ArrowRight", code: "ArrowRight", altKey: true, shiftKey: true });
    tap({ key: "Backspace", code: "Backspace", altKey: true });
    tap({ key: "Backspace", code: "Backspace", altKey: true, shiftKey: true });
    press("keydown", { key: "Meta", code: "MetaLeft", metaKey: true });
    // A Mac fires no key-up for a key let go while Cmd is down.
    press("keydown", { key: "ArrowLeft", code: "ArrowLeft", metaKey: true });
    press("keydown", { key: "ArrowDown", code: "ArrowDown", metaKey: true, shiftKey: true });
    press("keydown", { key: "Backspace", code: "Backspace", metaKey: true });
    press("keydown", { key: "Delete", code: "Delete", metaKey: true, shiftKey: true });
    press("keyup", { key: "Meta", code: "MetaLeft" });
    expect(wire()).toEqual([
      "control+arrowleft:down",
      "control+arrowleft:up",
      "shift+control+arrowright:down",
      "shift+control+arrowright:up",
      "control+backspace:down",
      "control+backspace:up",
      "shift+option+backspace:down",
      "shift+option+backspace:up",
      "control:down",
      "home:down",
      "home:up",
      "shift+control+end:down",
      "shift+control+backspace:down",
      "shift+control+delete:down",
      "control:up",
    ]);
    input.dispose();
    // The right Cmd alone is Super, and so it stays with the left Cmd added: Cmd keys go as they are.
    const right = controller(mac);
    right.press("keydown", { key: "Meta", code: "MetaRight", metaKey: true });
    right.press("keydown", { key: "ArrowLeft", code: "ArrowLeft", metaKey: true });
    right.press("keydown", { key: "Meta", code: "MetaLeft", metaKey: true });
    right.press("keydown", { key: "ArrowLeft", code: "ArrowLeft", metaKey: true, repeat: true });
    expect(right.wire()).toEqual(["meta:down", "command+arrowleft:down", "control:down", "command+arrowleft:up", "control+arrowleft:down"]);
    right.input.dispose();
    // A Mac viewing a Mac keeps Option and Cmd.
    expect(mapKey(key({ key: "ArrowLeft", code: "ArrowLeft", altKey: true }), "down", { metaAsControl: false, mac: true })).toMatchObject({ key: "arrowleft", modifiers: ["option"] });
  });

  it("lets go of a held key that a modifier turned into another", () => {
    // Left held, Cmd added while it repeats, Left let go under Cmd (no key-up comes).
    const { input, press, wire } = controller(mac);
    press("keydown", { key: "ArrowLeft", code: "ArrowLeft" });
    press("keydown", { key: "Meta", code: "MetaLeft", metaKey: true });
    press("keydown", { key: "ArrowLeft", code: "ArrowLeft", metaKey: true, repeat: true });
    press("keyup", { key: "Meta", code: "MetaLeft" });
    expect(wire()).toEqual(["arrowleft:down", "control:down", "arrowleft:up", "home:down", "home:up", "control:up"]);
    input.dispose();
  });

  it("maps soft keyboard input", () => {
    expect(mapBeforeInput("insertText", "hé")).toEqual([{ kind: "text_commit", text: "hé" }]);
    expect(mapBeforeInput("insertLineBreak", null).map((e) => (e.kind === "key" ? `${e.key}:${e.state}` : ""))).toEqual(["enter:down", "enter:up"]);
    expect(mapBeforeInput("deleteContentBackward", null)[0]).toMatchObject({ key: "backspace" });
    expect(mapBeforeInput("formatBold", null)).toEqual([]);
    expect(mapBeforeInput("insertFromComposition", "é")).toEqual([]);
  });

  it("builds chords that release in reverse", () => {
    const events = chord(["control", "alt", "delete"]).map((e) => (e.kind === "key" ? `${e.key}:${e.state}` : ""));
    expect(events).toEqual(["control:down", "alt:down", "delete:down", "delete:up", "alt:up", "control:up"]);
  });
});
