export const CONFIG = {
    ENABLE_WEB_UPDATE: true,
    REMOTE_APK_URL: "https://devicecontrol-app.github.io/files/DeviceControl.apk",
    TARGET_PACKAGE: "aiv.diy.control",
    DEVICE_ADMIN: ".DeviceOwnerReceiver"
};

// Packages that must NEVER be disabled
export const PROTECTED_PACKAGES = [
    'com.android.settings',      
    'com.android.systemui',      
    'android',                   
    'com.google.android.setupwizard',
    'com.android.phone',
    'com.android.providers.telephony',
    CONFIG.TARGET_PACKAGE               
];

// Apps to check for explicitly
export const KNOWN_OFFENDERS = [
    'com.facebook.katana',
    'com.facebook.orca',
    'com.instagram.android',
    'com.whatsapp',
    'com.microsoft.office.outlook',
    'com.google.android.gm',
    'com.samsung.android.email.provider'
];

// Static mapping for account types
export const ACCOUNT_PKG_MAP = {
    'com.google': 'com.google.android.gms', 
    'com.google.work': 'com.google.android.gms',
    'com.osp.app.signin': 'com.samsung.android.mobileservice', 
    'com.samsung.android.mobileservice': 'com.samsung.android.mobileservice',
    'com.whatsapp': 'com.whatsapp',
    'com.facebook.auth.login': 'com.facebook.katana',
    'com.facebook.messenger': 'com.facebook.orca'
};

// Ordered most-specific -> most-generic: the FIRST key found in the device output
// wins, so generic markers (e.g. IllegalStateException) must stay at the bottom.
export const ADB_ERRORS = {
    // --- pm install ---
    "INSTALL_FAILED_ALREADY_EXISTS": "האפליקציה כבר מותקנת וההתקנה מחדש נכשלה.",
    "INSTALL_FAILED_VERSION_DOWNGRADE": "במכשיר מותקנת גרסה חדשה יותר מזו שבשרת. יש למחוק אותה ידנית.",
    "INSTALL_FAILED_INSUFFICIENT_STORAGE": "אין מספיק מקום פנוי במכשיר.",
    "INSTALL_FAILED_UPDATE_INCOMPATIBLE": "קיימת גרסה קודמת עם חתימה שונה. יש למחוק אותה ידנית.",
    "INSTALL_FAILED_USER_RESTRICTED": "המכשיר חוסם התקנה דרך USB. יש לאפשר 'התקנה דרך USB' באפשרויות המפתח.",
    "INSTALL_FAILED_VERIFICATION_FAILURE": "אימות האפליקציה נכשל (Play Protect). יש לכבות 'אימות אפליקציות דרך USB'.",
    "INSTALL_PARSE_FAILED": "קובץ ה-APK פגום. נסו להוריד מחדש.",
    "INSTALL_FAILED_INVALID_APK": "קובץ ה-APK פגום. נסו להוריד מחדש.",
    // --- dpm set-device-owner ---
    "is already set": "האפליקציה כבר מוגדרת כמנהל המכשיר (Device Owner) — אין צורך להגדיר שוב.",
    "already a device owner": "שגיאה: כבר קיים מנהל מכשיר (Device Owner). יש לבצע איפוס יצרן.",
    "there are already some accounts": "שגיאה: נמצאו חשבונות פעילים במכשיר. חובה להסירם.",
    "already several users": "שגיאה: קיימים במכשיר מספר משתמשים / פרופיל עבודה / Secure Folder. יש להסירם.",
    "already provisioned": "שגיאה: המכשיר כבר הוגדר (provisioned). יש לבצע איפוס יצרן.",
    "already been provisioned": "שגיאה: המכשיר כבר הוגדר (provisioned). יש לבצע איפוס יצרן.",
    "Unknown admin": "רכיב הניהול לא נמצא באפליקציה. ייתכן שההתקנה לא הושלמה.",
    "Trying to set the device owner": "שגיאה: הגדרת הבעלים נכשלה. המכשיר אינו 'נקי' מחשבונות.",
    // --- general ---
    "Unknown package": "החבילה לא מותקנת במכשיר.",
    "Permission denied": "אין הרשאה לביצוע הפעולה. וודא שאישרת 'ניפוי באגים' במכשיר.",
    "SecurityException": "המכשיר חסם את הפעולה (SecurityException). בשיאומי יש לאפשר 'ניפוי באגים USB (הגדרות אבטחה)'.",
    "device unauthorized": "המכשיר לא מאושר. בדוק את מסך המכשיר ואשר את החיבור.",
    ": not found": "הפקודה אינה נתמכת בגרסת האנדרואיד של המכשיר.",
    "java.lang.IllegalStateException": "המכשיר דחה את הפעולה (IllegalStateException). ראו את פלט המכשיר למטה."
};
