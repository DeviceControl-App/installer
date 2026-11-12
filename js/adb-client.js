import { appState } from './state.js';
import { log, showToast, updateStatusBadge } from './ui.js';
import { ADB_ERRORS } from './config.js';

// Helper to wait
export const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Guidance for "Unable to claim interface": the ADB interface is already held by
// another process. WebUSB cannot take it over — it must be freed on the user's side.
const CLAIM_HELP = "לא ניתן להשתלט על חיבור ה-USB למכשיר. תוכנה אחרת כבר מחוברת אליו.\n\n" +
    "פתרון:\n" +
    "• סגרו תוכנות שמשתמשות ב-ADB: Android Studio, scrcpy, Samsung Smart Switch, וכו'.\n" +
    "• סגרו לשוניות/חלונות דפדפן אחרים שפתוחים במתקין זה.\n" +
    "• אם מותקן ADB במחשב, הריצו בטרמינל: adb kill-server\n" +
    "• נתקו את הכבל, חברו מחדש, ונסו שוב.";

// Classify a connection-time failure into a user-facing message. Returns null for
// the benign "user cancelled the device picker" case so we stay quiet.
function describeConnectError(e) {
    const name = e && e.name;
    const msg = ((e && e.message) || String(e));

    // User dismissed the WebUSB device chooser — not an error worth alarming over.
    if (name === 'NotFoundError' || /No device selected|no device chosen/i.test(msg)) {
        return null;
    }
    if (/claim(ing)?\s+interface|unable to claim/i.test(msg)) {
        return { toast: "המכשיר תפוס ע\"י תוכנה אחרת", help: CLAIM_HELP };
    }
    if (name === 'SecurityError' || /access denied|protected class/i.test(msg)) {
        return { toast: "הגישה למכשיר נדחתה. נסו לנתק ולחבר מחדש.", help: null };
    }
    if (name === 'NetworkError' || /disconnected|device unavailable/i.test(msg)) {
        return { toast: "המכשיר התנתק. בדקו את הכבל ונסו שוב.", help: null };
    }
    return { toast: "שגיאה בחיבור: " + msg, help: null };
}

// Best-effort release of any handle this tab is holding, so a retry after a failed
// attempt (or a stale handle) starts clean.
async function releaseUsbDevice() {
    try {
        if (appState.webUsbInstance && typeof appState.webUsbInstance.close === 'function') {
            await appState.webUsbInstance.close();
        }
    } catch (e) {
        console.warn("USB release failed (ignored):", e);
    }
    appState.webUsbInstance = null;
    appState.adbInstance = null;
}

export async function connectAdb() {
    const btn = document.getElementById('btn-connect');
    if (btn) btn.disabled = true;

    try {
        // Assumes Adb is loaded globally via script tag (or you can import if using bundler)
        appState.webUsbInstance = await Adb.open("WebUSB");
        appState.adbInstance = await appState.webUsbInstance.connectAdb("host::");

        if (appState.adbInstance) {
            await checkDeviceIntegrity();

            let shell = await appState.adbInstance.shell("getprop ro.product.model");
            let model = await readAll(shell);
            model = model.replace('ro.product.model:', '').trim() || "Generic Android";

            updateStatusBadge('adb-status', `<span class="material-symbols-rounded">link</span> מחובר: ${model}`, 'success');
            log(`המכשיר חובר: ${model} (Android SDK ${appState.sdkVersion || 'לא ידוע'})`, 'success');

            document.getElementById('btn-connect').style.display = 'none';
            const nextBtn = document.getElementById('btn-next-adb');
            nextBtn.style.display = 'inline-flex';
            nextBtn.disabled = false;
            appState.adbConnected = true;

            showToast("המכשיר חובר בהצלחה");
        }
    } catch (e) {
        console.error("ADB connect failed:", e);
        await releaseUsbDevice();

        const info = describeConnectError(e);
        if (info) {
            showToast(info.toast);
            updateStatusBadge('adb-status', `<span class="material-symbols-rounded">link_off</span> ${info.toast}`, 'error');
            log(`חיבור נכשל: ${info.toast} (${e && e.name ? e.name + ': ' : ''}${(e && e.message) || e})`, 'error');
            if (info.help) alert(info.help);
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function checkDeviceIntegrity() {
    log("מבצע בדיקות מקדימות...", 'info');
    try {
        const sdkOut = await executeAdbCommand("getprop ro.build.version.sdk", "בדיקת גרסת אנדרואיד", true);
        appState.sdkVersion = parseInt(sdkOut); // Store version in state

        if (appState.sdkVersion >= 34) { 
            log("אזהרה: Android 14+ זוהה. השבתת חשבונות אוטומטית חסומה.", 'warn');
        }
        
        // Root check
        const cmd = "test -e /system/bin/su && echo ROOT_FOUND || test -e /system/xbin/su && echo ROOT_FOUND || test -e /sbin/su && echo ROOT_FOUND";
        const rootOut = await executeAdbCommand(cmd, "Root Check", true);
        if (rootOut.includes("ROOT_FOUND")) {
            log("אזהרה קריטית: זוהה מכשיר עם ROOT.", 'error');
            alert("אזהרה: המכשיר מזוהה כ-בעל Root.");
        }
    } catch (e) {
        log(`בדיקות מקדימות לא הושלמו: ${e.message}`, 'warn');
    }
}

export async function executeAdbCommand(command, description, silent = false, opts = {}) {
    if (!appState.adbInstance) throw new Error("ADB Not Connected");
    if (!silent) log(`> ${description}...`, 'info');

    // ignoreErrors: for read-only scans (e.g. account/package listing) where the
    // raw output is what we want. Avoids the failure heuristic below falsely
    // throwing on output that merely contains the words "error"/"failure".
    const { ignoreErrors = false } = opts;

    try {
        const shell = await appState.adbInstance.shell(command);
        const response = await readAll(shell);

        if (!ignoreErrors) {
            let message = null;

            // Known, mapped errors -> friendly message (first match wins; map is ordered).
            for (const [key, hebrewMsg] of Object.entries(ADB_ERRORS)) {
                if (response.includes(key)) { message = hebrewMsg; break; }
            }
            if (!message && /\b(failure|failed|error|exception)\b|INSTALL_FAILED/i.test(response)) {
                message = "הפעולה נכשלה במכשיר.";
            }
            if (message) {
                const err = new Error(message);
                err.adbOutput = response;
                throw err;
            }
        }

        if (!silent) log(`✓ ${description}`, 'success');
        return response;
    } catch (e) {
        if (!silent) {
            log(`✗ ${description}: ${e.message}`, 'error');
            if (e.adbOutput) log(`פלט המכשיר: ${summarizeOutput(e.adbOutput)}`, 'warn');
            e.logged = true;
        }
        throw e;
    }
}

// Condense raw device output for the log: drop Java stack-frame lines ("at ...")
// and cap the length, so the real error line stays readable in reports.
export function summarizeOutput(output) {
    const lines = String(output).split('\n')
        .map(l => l.trim())
        .filter(l => l && !l.startsWith('at '));
    const text = lines.slice(0, 4).join('\n');
    return text.length > 400 ? text.slice(0, 400) + '…' : (text || '(ריק)');
}

// Stream Reader
export async function readAll(stream) {
    const decoder = new TextDecoder();
    let res = "";
    try {
        while (true) {
            let msg = await stream.receive();
            if (msg.cmd === "WRTE") {
                res += decoder.decode(msg.data);
                await stream.send("OKAY");
            } else if (msg.cmd === "CLSE") {
                break;
            }
        }
    } catch (e) {
        console.warn("Stream reading interrupted", e);
    }
    return res.trim();
}