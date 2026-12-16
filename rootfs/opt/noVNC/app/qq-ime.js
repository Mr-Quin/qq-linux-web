// noVNC reads the keyboard from its canvas, and browsers never start an input
// method on a canvas, so text from the local IME (Pinyin, Japanese, emoji
// pickers) never reached the desktop. Move keyboard focus to a textarea
// instead. Ordinary keys still go through noVNC's own handler, which cancels
// them before they reach the textarea. Keys the IME claims (keyCode 229) are
// left to the browser, and the text the IME commits is sent as keysyms. Xvnc
// maps keysyms missing from its layout onto spare keycodes as they arrive.
//
// Touch devices keep noVNC's own on-screen keyboard field, which already
// takes text input.

import Keyboard from "../core/input/keyboard.js";
import RFB from "../core/rfb.js";
import keysyms from "../core/input/keysymdef.js";
import { isTouchDevice } from "../core/util/browser.js";

let input = null;
let keyboard = null;
let canvas = null;
let committed = null;

function sendText(text) {
    if (!keyboard || !text) {
        return;
    }
    for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp < 0x20 || cp === 0x7f) {
            continue;
        }
        const keysym = keysyms.lookup(cp);
        keyboard.onkeyevent(keysym, "Unidentified", true, null, null);
        keyboard.onkeyevent(keysym, "Unidentified", false, null, null);
    }
}

function reset() {
    input.value = "";
    input.classList.remove("qq-ime-composing");
}

function imeKey(e) {
    return e.isComposing || e.keyCode === 229;
}

function createInput() {
    const el = document.createElement("textarea");
    el.id = "qq-ime-input";
    el.setAttribute("aria-label", "Keyboard input");
    el.setAttribute("autocomplete", "off");
    el.setAttribute("autocorrect", "off");
    el.setAttribute("autocapitalize", "off");
    el.spellcheck = false;
    el.tabIndex = -1;

    // Registered before noVNC's listeners on the same element, so these run
    // first and can keep IME keys away from noVNC, which would cancel them.
    for (const type of ["keydown", "keyup"]) {
        el.addEventListener(type, (e) => {
            if (imeKey(e)) {
                e.stopImmediatePropagation();
            }
        });
    }

    el.addEventListener("compositionstart", () => {
        el.classList.add("qq-ime-composing");
    });
    el.addEventListener("compositionend", (e) => {
        sendText(e.data);
        // Safari follows compositionend with an input event carrying the
        // same text; Chrome does not.
        committed = e.data;
        setTimeout(() => { committed = null; }, 0);
        reset();
    });
    el.addEventListener("input", (e) => {
        if (e.isComposing) {
            return;
        }
        if (e.data && e.data !== committed &&
            (e.inputType === "insertText" || e.inputType === "insertReplacementText")) {
            sendText(e.data);
        }
        reset();
    });
    el.addEventListener("blur", reset);
    // ui.js closes the control bar when the canvas gains focus.
    el.addEventListener("focus", () => {
        canvas?.dispatchEvent(new FocusEvent("focus"));
    });

    const style = document.createElement("style");
    style.textContent = `
        #qq-ime-input {
            position: fixed;
            left: 0;
            top: 0;
            width: 1px;
            height: 1.5em;
            padding: 0 2px;
            margin: 0;
            border: 0;
            outline: 0;
            resize: none;
            overflow: hidden;
            white-space: pre;
            font: 14px sans-serif;
            opacity: 0;
            pointer-events: none;
            z-index: 1;
        }
        #qq-ime-input.qq-ime-composing {
            width: auto;
            min-width: 1em;
            field-sizing: content;
            opacity: 1;
            color: #000;
            background: #fff;
            box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
        }
    `;
    document.head.appendChild(style);
    document.body.appendChild(el);

    // The IME draws its candidate window at the caret, so keep the field
    // where the user last clicked, which is usually QQ's text box.
    document.addEventListener("mousedown", (e) => {
        if (e.target === canvas) {
            el.style.left = `${e.clientX}px`;
            el.style.top = `${e.clientY}px`;
        }
    }, true);

    return el;
}

if (!isTouchDevice) {
    const grab = Keyboard.prototype.grab;
    Keyboard.prototype.grab = function () {
        if (this._target instanceof HTMLCanvasElement) {
            input ??= createInput();
            canvas = this._target;
            keyboard = this;
            this._target = input;
        }
        grab.call(this);
    };

    const focus = RFB.prototype.focus;
    RFB.prototype.focus = function (options) {
        if (input && this._keyboard === keyboard) {
            input.focus(options);
        } else {
            focus.call(this, options);
        }
    };
}
