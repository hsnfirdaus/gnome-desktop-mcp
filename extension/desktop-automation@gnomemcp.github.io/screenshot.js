import Shell from 'gi://Shell';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const SCREENSHOT_DIR = '/tmp/gnome-mcp';
let _counter = 0;

function _ensureDir() {
    GLib.mkdir_with_parents(SCREENSHOT_DIR, 0o700);
}

function _nextFilename() {
    _counter++;
    return GLib.build_filenamev([
        SCREENSHOT_DIR,
        `screenshot-${Date.now()}-${_counter}.png`,
    ]);
}

function _createStream(filepath) {
    const file = Gio.File.new_for_path(filepath);
    return file.replace(null, false, Gio.FileCreateFlags.PRIVATE, null);
}

export function screenshotFull(includeCursor, invocation) {
    _ensureDir();
    const filepath = _nextFilename();
    const stream = _createStream(filepath);
    const screenshot = new Shell.Screenshot();

    screenshot.screenshot(includeCursor, stream, (source, result) => {
        try {
            screenshot.screenshot_finish(result);
            stream.close(null);
            invocation.return_value(GLib.Variant.new('(s)', [filepath]));
        } catch (e) {
            stream.close(null);
            invocation.return_error_literal(
                Gio.DBusError, Gio.DBusError.FAILED,
                `ScreenshotFailed: ${e.message}`);
        }
    });
}

export function screenshotWindow(includeCursor, includeFrame, invocation, onComplete = null) {
    _ensureDir();
    const filepath = _nextFilename();
    const stream = _createStream(filepath);
    const screenshot = new Shell.Screenshot();

    screenshot.screenshot_window(includeFrame, includeCursor, stream, (source, result) => {
        try {
            screenshot.screenshot_window_finish(result);
            stream.close(null);
            if (onComplete) onComplete();
            invocation.return_value(GLib.Variant.new('(s)', [filepath]));
        } catch (e) {
            stream.close(null);
            if (onComplete) onComplete();
            invocation.return_error_literal(
                Gio.DBusError, Gio.DBusError.FAILED,
                `ScreenshotFailed: ${e.message}`);
        }
    });
}

export function screenshotArea(x, y, width, height, includeCursor, invocation) {
    _ensureDir();
    const filepath = _nextFilename();
    const stream = _createStream(filepath);
    const screenshot = new Shell.Screenshot();

    screenshot.screenshot_area(x, y, width, height, stream, (source, result) => {
        try {
            screenshot.screenshot_area_finish(result);
            stream.close(null);
            invocation.return_value(GLib.Variant.new('(s)', [filepath]));
        } catch (e) {
            stream.close(null);
            invocation.return_error_literal(
                Gio.DBusError, Gio.DBusError.FAILED,
                `ScreenshotFailed: ${e.message}`);
        }
    });
}

export function pickColor(x, y, invocation) {
    const screenshot = new Shell.Screenshot();

    screenshot.pick_color(x, y, (source, result) => {
        try {
            // GJS returns [success, color]; older Shell versions return a
            // ClutterColor (channels 0-255), newer ones a Cogl.Color
            // (channels 0-1). Normalise both to 0-1.
            const result_value = screenshot.pick_color_finish(result);
            const values = Array.isArray(result_value) ? result_value : [result_value];
            const picked = values.find(v => v && typeof v.red === 'number') ??
                values[values.length - 1];
            if (!picked)
                throw new Error('pick_color_finish returned no color');
            const channels = [picked.red, picked.green, picked.blue];
            const color = channels[0] > 1.0
                ? channels.map(c => c / 255.0)
                : channels;
            invocation.return_value(GLib.Variant.new('(ddd)', color));
        } catch (e) {
            invocation.return_error_literal(
                Gio.DBusError, Gio.DBusError.FAILED,
                `ScreenshotFailed: ${e.message}`);
        }
    });
}

export function cleanupScreenshots() {
    let count = 0;
    const dir = Gio.File.new_for_path(SCREENSHOT_DIR);
    if (!dir.query_exists(null))
        return count;

    const enumerator = dir.enumerate_children(
        'standard::name', Gio.FileQueryInfoFlags.NONE, null);
    let info;
    while ((info = enumerator.next_file(null)) !== null) {
        const child = dir.get_child(info.get_name());
        if (child.delete(null))
            count++;
    }
    return count;
}
