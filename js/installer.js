import { appState } from './state.js';
import { CONFIG, ADB_ERRORS } from './config.js';
import { executeAdbCommand, wait, readAll, summarizeOutput } from './adb-client.js';
import { log, showToast, updateProgress, navigateTo } from './ui.js';
import { restoreAccounts } from './accounts.js';

let apkBlob = null;

// Apply the platform-supported exemptions that keep the app running reliably under
// Doze, Adaptive Battery, Battery Saver and background-activity restrictions. These
// mirror the system "Ignore battery optimizations" toggle. The app is already a
// Device Owner (which exempts it from most limits); this makes the exemption explicit.
// Each command is best-effort — availability varies by OEM/Android version — so a
// failure here is logged but never aborts the installation.
async function applyBatteryExemptions() {
    const pkg = CONFIG.TARGET_PACKAGE;
    const commands = [
        [`dumpsys deviceidle whitelist +${pkg}`, "Doze battery-optimization allowlist"],
        [`cmd appops set ${pkg} RUN_IN_BACKGROUND allow`, "Allow background run"],
        [`cmd appops set ${pkg} RUN_ANY_IN_BACKGROUND allow`, "Allow any background run"]
    ];

    for (const [command, description] of commands) {
        try {
            const out = await executeAdbCommand(command, description, true, { ignoreErrors: true });
            if (/error|exception|unknown|fail|not found|denied|invalid/i.test(out)) {
                log(`⚠ ${description}: לא נתמך במכשיר זה (${summarizeOutput(out)})`, 'warn');
            } else {
                log(`✓ ${description}`, 'success');
            }
        } catch (e) {
            log(`⚠ דילוג על ${description}: ${e.message}`, 'warn');
        }
    }
}

export async function startDownload() {
    const btn = document.getElementById('btn-download');
    const bar = document.getElementById('dl-progress-bar');
    const infoText = document.getElementById('update-info-text');
    const statusText = document.getElementById('dl-status-text');

    if (btn) btn.style.display = 'none';
    if (bar) bar.style.width = '0%';
    if (statusText) statusText.innerText = 'מתחבר לשרת...';
    if (infoText) infoText.innerText = 'מוריד את קובץ ה-APK העדכני...';

    document.getElementById('dl-progress-wrapper').style.display = 'block';

    try {
        const resp = await fetch(CONFIG.REMOTE_APK_URL);
        if (!resp.ok) throw new Error(`קוד שגיאה: ${resp.status} (${resp.statusText})`);

        const reader = resp.body.getReader();
        const len = +resp.headers.get('Content-Length');
        let received = 0;
        let chunks = [];

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            chunks.push(value);
            received += value.length;

            if (len && bar) {
                const pct = Math.round((received / len) * 100);
                bar.style.width = pct + "%";
                if (statusText) statusText.innerText = `${pct}% (${(received / (1024 * 1024)).toFixed(1)}MB / ${(len / (1024 * 1024)).toFixed(1)}MB)`;
            } else if (statusText) {
                statusText.innerText = `${(received / (1024 * 1024)).toFixed(1)}MB`;
            }
        }

        apkBlob = new Blob(chunks, { type: "application/vnd.android.package-archive" });
        appState.apkDownloaded = true;
        log(`APK הורד בהצלחה (${(apkBlob.size / (1024 * 1024)).toFixed(1)}MB)`, 'success');

        if (statusText) statusText.innerText = 'ההורדה הושלמה בהצלחה!';
        if (infoText) infoText.innerText = 'קובץ ה-APK הורד בהצלחה. עובר להתקנה...';

        setTimeout(() => navigateTo('page-install', 4), 1000);

    } catch (e) {
        log(`הורדת ה-APK נכשלה: ${e.message}`, 'error');
        showToast("שגיאה בהורדת ה-APK: " + e.message);
        if (statusText) statusText.innerText = "ההורדה נכשלה";
        if (infoText) infoText.innerText = "שגיאה בהורדת ה-APK משרת GitHub: " + e.message;
        if (btn) {
            btn.style.display = 'inline-flex';
            btn.disabled = false;
        }
        apkBlob = null;
    }
}

export async function runInstallation() {
    if (!appState.adbConnected) return showToast("ADB Disconnected");
    const btn = document.getElementById('btn-install-start');
    btn.disabled = true;
    updateProgress(0);

    // Hide Video & Show Success placeholder
    document.getElementById('guide-video').style.display = 'none';
    document.querySelector('.phone-controls').style.display = 'none';
    document.getElementById('phone-success-message').style.display = 'flex';

    let step = "בדיקה מקדימה";
    let alreadyOwner = false; // DeviceControl is already Device Owner (reinstall / update)
    log("— התחלת התקנה —", 'info');

    try {
        // Pre-checks: check if another device owner is already configured
        log("> בדיקת מנהל מכשיר (Device Owner) קיים...", 'info');
        try {
            const shell = await appState.adbInstance.shell("dumpsys device_policy");
            const policy = await readAll(shell);
            const ownerSection = /Device Owner/i.test(policy)
                ? (policy.split(/Device Owner.*?:/i)[1]?.split(/Profile Owner|User \d+:|\n\s*\n/)[0] || "")
                : "";
            if (ownerSection.includes("admin=ComponentInfo")) {
                if (!ownerSection.includes(CONFIG.TARGET_PACKAGE)) {
                    throw new Error("קיים ניהול אחר (Device Owner) על המכשיר. יש לבצע איפוס יצרן.");
                }
                alreadyOwner = true;
                log("ℹ DeviceControl כבר מוגדר כמנהל המכשיר (התקנה חוזרת / עדכון).", 'info');
            } else {
                log("✓ לא מוגדר מנהל מכשיר אחר", 'success');
            }
        } catch (e) {
            if (e.message.includes("קיים ניהול אחר")) throw e;
            log(`⚠ לא ניתן היה לבדוק Device Owner קיים: ${e.message}`, 'warn');
        }
        
        // Ensure APK is loaded from remote URL
        step = "הורדת APK";
        if (!apkBlob) {
            log("> מוריד APK מהשרת...", 'info');
            const resp = await fetch(CONFIG.REMOTE_APK_URL);
            if (!resp.ok) throw new Error("שגיאה בהורדת ה-APK משרת GitHub (" + resp.status + ")");
            apkBlob = await resp.blob();
            log(`✓ APK הורד (${(apkBlob.size / (1024 * 1024)).toFixed(1)}MB)`, 'success');
        }

        // Push
        step = "העברת הקובץ למכשיר";
        log("> מעביר קובץ למכשיר...", 'info');
        const sync = await appState.adbInstance.sync();
        const file = new File([apkBlob], "app.apk");
        await sync.push(file, "/data/local/tmp/app.apk", 0o644, (s, t) => updateProgress(0.1 + (s/t)*0.3));
        await sync.quit();
        log("✓ הקובץ הועבר למכשיר", 'success');
        
        await wait(1000);

        // Install
        step = "התקנת האפליקציה";
        updateProgress(0.5);
        await executeAdbCommand(`pm install -r -g "/data/local/tmp/app.apk"`, "Install APK");
        
        await wait(2000);

        // Set Owner
        step = "הגדרת מנהל מכשיר";
        updateProgress(0.8);
        if (alreadyOwner) {
            log("✓ מנהל מכשיר כבר מוגדר — מדלג על שלב זה", 'success');
        } else {
            await setDeviceOwner();
        }
        
        // Grant Needed Permissions
        step = "מתן הרשאות";
        await executeAdbCommand(`pm grant ${CONFIG.TARGET_PACKAGE} android.permission.WRITE_SECURE_SETTINGS`, "Grant Secure Settings");

        // Battery / background reliability exemptions (platform-supported, non-fatal).
        step = "החרגה מחיסכון בסוללה";
        updateProgress(0.9);
        await applyBatteryExemptions();

        // Launch
        step = "הפעלת האפליקציה";
        updateProgress(1.0);
        await executeAdbCommand(`am start -n ${CONFIG.TARGET_PACKAGE}/.MainActivity`, "Launch");

        log("— ההתקנה הסתיימה בהצלחה —", 'success');
        showToast("הסתיים בהצלחה!");
    } catch (e) {
        // executeAdbCommand already logged the details of ADB failures.
        if (!e.logged) log(`✗ ${e.message}`, 'error');
        log(`— ההתקנה נכשלה בשלב: ${step} —`, 'error');
        showToast("התקנה נכשלה");
    } finally {
        if (appState.disabledPackages.length > 0) await restoreAccounts();
        btn.disabled = false;
    }
}

// Runs `dpm set-device-owner`. If Android reports that a device owner is already
// set AND that owner is our own component (pre-check couldn't read dumpsys),
// that is a successful reinstall, not a failure.
async function setDeviceOwner() {
    const component = `${CONFIG.TARGET_PACKAGE}/${CONFIG.DEVICE_ADMIN}`;
    log("> Set Owner...", 'info');
    const out = await executeAdbCommand(`dpm set-device-owner ${component}`, "Set Owner", true, { ignoreErrors: true });
    const current = out.match(/but device owner \(([^)]+)\) is already set/);
    if (current && current[1].startsWith(CONFIG.TARGET_PACKAGE + "/")) {
        log("✓ DeviceControl כבר מוגדר כמנהל המכשיר — אין צורך להגדיר שוב", 'success');
        return;
    }
    // Anything else: re-run the normal error mapping/logging on the same output.
    for (const [key, msg] of Object.entries(ADB_ERRORS)) {
        if (out.includes(key)) return failOwner(msg, out);
    }
    if (/\b(failure|failed|error|exception)\b/i.test(out)) return failOwner("הפעולה נכשלה במכשיר.", out);
    log("✓ Set Owner", 'success');
}

function failOwner(message, out) {
    log(`✗ Set Owner: ${message}`, 'error');
    log(`פלט המכשיר: ${summarizeOutput(out)}`, 'warn');
    const err = new Error(message);
    err.logged = true;
    throw err;
}
