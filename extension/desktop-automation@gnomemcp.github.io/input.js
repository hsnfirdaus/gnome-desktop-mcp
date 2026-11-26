import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

function _getBackend() {
    // Clutter.get_default_backend() was removed in GNOME 50; the backend is
    // now reachable through the stage's ClutterContext.
    if (typeof Clutter.get_default_backend === 'function')
        return Clutter.get_default_backend();
    return global.stage.context.get_backend();
}

function _getSeat() {
    return _getBackend().get_default_seat();
}

// Keysyms for the names the MCP server produces. Clutter.keyval_from_name()
// was removed in GNOME 50, so keep a fallback table.
const KEYVAL_BY_NAME = {
    Control_L: 0xffe3, Control_R: 0xffe4,
    Shift_L: 0xffe1, Shift_R: 0xffe2,
    Alt_L: 0xffe9, Alt_R: 0xffea,
    Super_L: 0xffeb, Super_R: 0xffec,
    Meta_L: 0xffe7, Meta_R: 0xffe8,
    Hyper_L: 0xffed, Hyper_R: 0xffee,
    Caps_Lock: 0xffe5, Shift_Lock: 0xffe6,
    Num_Lock: 0xff7f, Scroll_Lock: 0xff14,
    Tab: 0xff09, ISO_Left_Tab: 0xfe20,
    Return: 0xff0d, Escape: 0xff1b, BackSpace: 0xff08,
    Delete: 0xffff, Insert: 0xff63, Menu: 0xff67,
    Home: 0xff50, End: 0xff57,
    Page_Up: 0xff55, Page_Down: 0xff56,
    Up: 0xff52, Down: 0xff54, Left: 0xff51, Right: 0xff53,
    space: 0x20, Print: 0xff61, Pause: 0xff13,
};
for (let i = 1; i <= 12; i++)
    KEYVAL_BY_NAME[`F${i}`] = 0xffbe + (i - 1);

function _keyvalFromName(name) {
    if (typeof Clutter.keyval_from_name === 'function') {
        const keyval = Clutter.keyval_from_name(name);
        if (keyval !== 0)
            return keyval;
    }
    if (name.length === 1)
        return name.codePointAt(0);
    return KEYVAL_BY_NAME[name] ?? 0;
}

// Virtual devices must stay referenced: if they are garbage collected before
// the queued events are dispatched, the events are dropped.
let _keyboard = null;
let _pointer = null;

// Events are queued with timestamps slightly in the future. Keep a module-wide
// cursor so back-to-back calls never schedule events out of order.
let _eventTime = 0;

function _startTime() {
    const now = GLib.get_monotonic_time();
    _eventTime = Math.max(now, _eventTime + 1000);
    return _eventTime;
}

function _endTime(time) {
    _eventTime = time;
}

function _getKeyboard() {
    if (!_keyboard) {
        _keyboard = _getSeat().create_virtual_device(
            Clutter.InputDeviceType.KEYBOARD_DEVICE);
    }
    return _keyboard;
}

function _getPointer() {
    if (!_pointer) {
        _pointer = _getSeat().create_virtual_device(
            Clutter.InputDeviceType.POINTER_DEVICE);
    }
    return _pointer;
}

export function destroyVirtualDevices() {
    _keyboard = null;
    _pointer = null;
    _eventTime = 0;
}

export function keyPress(keyval) {
    const vkbd = _getKeyboard();
    const now = _startTime();
    vkbd.notify_keyval(now, keyval, Clutter.KeyState.PRESSED);
    vkbd.notify_keyval(now + 50000, keyval, Clutter.KeyState.RELEASED);
    _endTime(now + 50000);
    return true;
}

export function keyCombo(combo) {
    const keys = combo.split('+').map(k => {
        k = k.trim();
        // A single uppercase letter would be an implicit Shift+letter keysym,
        // so "Ctrl+A" would turn into Ctrl+Shift+A. Treat combos
        // case-insensitively; use an explicit Shift for uppercase.
        if (k.length === 1 && k >= 'A' && k <= 'Z')
            k = k.toLowerCase();
        return k;
    });
    const keyvals = keys.map(k => {
        const kv = _keyvalFromName(k);
        if (kv === 0)
            throw new Error(`Unknown key name: ${k}`);
        return kv;
    });

    const vkbd = _getKeyboard();
    let time = _startTime();

    for (const kv of keyvals) {
        vkbd.notify_keyval(time, kv, Clutter.KeyState.PRESSED);
        time += 10000;
    }

    for (let i = keyvals.length - 1; i >= 0; i--) {
        vkbd.notify_keyval(time, keyvals[i], Clutter.KeyState.RELEASED);
        time += 10000;
    }

    _endTime(time);
    return true;
}

export function typeText(text) {
    const vkbd = _getKeyboard();
    let time = _startTime();

    for (const char of text) {
        const cp = char.codePointAt(0);
        let keyval;
        // Virtual keyboards can only produce keyvals that exist in the current
        // keymap, so non-ASCII characters may be dropped by the compositor.
        if (cp === 0x0a)
            keyval = 0xff0d; // Return
        else if (cp === 0x09)
            keyval = 0xff09; // Tab
        else if (cp >= 0x20 && cp <= 0x7e)
            keyval = cp;
        else
            keyval = cp | 0x01000000;
        vkbd.notify_keyval(time, keyval, Clutter.KeyState.PRESSED);
        time += 10000;
        vkbd.notify_keyval(time, keyval, Clutter.KeyState.RELEASED);
        time += 10000;
    }

    _endTime(time);
    return true;
}

export function mouseMove(x, y) {
    const vmouse = _getPointer();
    const now = _startTime();
    vmouse.notify_absolute_motion(now, x, y);
    _endTime(now);
    return true;
}

export function mouseClick(x, y, button) {
    const vmouse = _getPointer();
    const now = _startTime();
    vmouse.notify_absolute_motion(now, x, y);
    vmouse.notify_button(now + 10000, button, Clutter.ButtonState.PRESSED);
    vmouse.notify_button(now + 50000, button, Clutter.ButtonState.RELEASED);
    _endTime(now + 50000);
    return true;
}

export function mouseDoubleClick(x, y, button) {
    const vmouse = _getPointer();
    const time = _startTime();
    vmouse.notify_absolute_motion(time, x, y);
    vmouse.notify_button(time + 10000, button, Clutter.ButtonState.PRESSED);
    vmouse.notify_button(time + 50000, button, Clutter.ButtonState.RELEASED);
    vmouse.notify_button(time + 100000, button, Clutter.ButtonState.PRESSED);
    vmouse.notify_button(time + 150000, button, Clutter.ButtonState.RELEASED);
    _endTime(time + 150000);
    return true;
}

export function mouseDown(x, y, button) {
    const vmouse = _getPointer();
    const now = _startTime();
    vmouse.notify_absolute_motion(now, x, y);
    vmouse.notify_button(now + 10000, button, Clutter.ButtonState.PRESSED);
    _endTime(now + 10000);
    return true;
}

export function mouseUp(x, y, button) {
    const vmouse = _getPointer();
    const now = _startTime();
    vmouse.notify_absolute_motion(now, x, y);
    vmouse.notify_button(now + 10000, button, Clutter.ButtonState.RELEASED);
    _endTime(now + 10000);
    return true;
}

export function mouseDrag(x1, y1, x2, y2, button) {
    const vmouse = _getPointer();
    let time = _startTime();
    vmouse.notify_absolute_motion(time, x1, y1);
    vmouse.notify_button(time + 10000, button, Clutter.ButtonState.PRESSED);
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
        const p = i / steps;
        const cx = Math.round(x1 + (x2 - x1) * p);
        const cy = Math.round(y1 + (y2 - y1) * p);
        time += 20000;
        vmouse.notify_absolute_motion(time, cx, cy);
    }
    time += 10000;
    vmouse.notify_button(time, button, Clutter.ButtonState.RELEASED);
    _endTime(time);
    return true;
}

export function mouseScroll(x, y, dx, dy) {
    const vmouse = _getPointer();
    const now = _startTime();
    vmouse.notify_absolute_motion(now, x, y);
    if (Clutter.ScrollSource !== undefined) {
        // GNOME 50+ added the scroll_source argument.
        vmouse.notify_scroll_continuous(now + 10000, dx, dy,
            Clutter.ScrollSource.WHEEL, Clutter.ScrollFinishFlags.NONE);
    } else {
        vmouse.notify_scroll_continuous(now + 10000, dx, dy,
            Clutter.ScrollFinishFlags.NONE);
    }
    _endTime(now + 10000);
    return true;
}
