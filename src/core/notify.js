const { spawn } = require("node:child_process");

const NOTIFICATION_TIMEOUT_MS = 5000;

function desktopNotificationsEnabled() {
  const value = String(process.env.DESKTOP_NOTIFICATIONS || "").trim().toLowerCase();
  if (["0", "false", "off", "no"].includes(value)) return false;
  return process.platform === "darwin";
}

function runOsascript(args) {
  return new Promise((resolve) => {
    const child = spawn("osascript", args, {
      stdio: ["ignore", "ignore", "pipe"]
    });
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      resolve({
        sent: false,
        reason: `osascript notification timed out after ${NOTIFICATION_TIMEOUT_MS}ms`
      });
    }, NOTIFICATION_TIMEOUT_MS);

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      resolve({ sent: false, reason: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve({ sent: true, reason: "" });
        return;
      }
      resolve({
        sent: false,
        reason: stderr.trim() || `osascript exited with code ${code}`
      });
    });
  });
}

async function sendDesktopNotification(options = {}) {
  if (!desktopNotificationsEnabled()) {
    return {
      sent: false,
      reason: process.platform === "darwin" ? "desktop notifications disabled" : "not macOS"
    };
  }

  const title = String(options.title || process.env.DESKTOP_NOTIFICATION_TITLE || "财报雷达").trim();
  const subtitle = String(options.subtitle || "").trim();
  const message = String(options.message || "").trim();
  const sound = String(options.sound || process.env.DESKTOP_NOTIFICATION_SOUND || "").trim();
  if (!message) return { sent: false, reason: "empty notification message" };

  const script = `
on run argv
  set notificationTitle to item 1 of argv
  set notificationSubtitle to item 2 of argv
  set notificationMessage to item 3 of argv
  set notificationSound to item 4 of argv
  if notificationSound is "" then
    if notificationSubtitle is "" then
      display notification notificationMessage with title notificationTitle
    else
      display notification notificationMessage with title notificationTitle subtitle notificationSubtitle
    end if
  else
    if notificationSubtitle is "" then
      display notification notificationMessage with title notificationTitle sound name notificationSound
    else
      display notification notificationMessage with title notificationTitle subtitle notificationSubtitle sound name notificationSound
    end if
  end if
end run`;

  return runOsascript(["-e", script, title, subtitle, message, sound]);
}

module.exports = {
  desktopNotificationsEnabled,
  sendDesktopNotification
};
