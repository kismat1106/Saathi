import { button, el, toast } from "./supabase.js";

let worker;
const feedback = el("small", "");
feedback.setAttribute("role", "status");

function supported() {
  return (
    window.isSecureContext &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    typeof Notification.requestPermission === "function"
  );
}

async function show(body) {
  worker ??= navigator.serviceWorker
    .register(new URL("../notifications-sw.js", import.meta.url))
    .then(() => navigator.serviceWorker.ready);
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("Notification setup timed out.")),
        10000,
      );
    });
    const registration = await Promise.race([worker, timeout]);
    await registration.showNotification("Saathi", { body });
  } catch (error) {
    worker = undefined;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function notificationControls() {
  const panel = el("div", "notification-controls");
  const connection = el("small", "", "Connecting to live updates…");
  connection.setAttribute("role", "status");
  const test = button("Enable notifications", async () => {
    try {
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") {
        feedback.textContent =
          "Allow notifications in this site’s browser settings, then retry.";
        return;
      }
      test.textContent = "Test notifications";
      await show("Test notification from Saathi");
      feedback.textContent =
        "Test sent. If you missed it, check your device’s notification and Focus settings.";
    } catch (error) {
      feedback.textContent = "Notification failed. " + error.message;
    }
  });
  if (!window.isSecureContext) {
    const link = el("a", "", "Open Saathi over HTTPS for notifications");
    link.href = "https://" + location.host + location.pathname;
    panel.append(link);
  } else if (!supported()) {
    feedback.textContent =
      "Device alerts unavailable here. On iPhone, add Saathi to the Home Screen from Safari and open it there.";
  } else {
    if (Notification.permission === "granted")
      test.textContent = "Test notifications";
    if (Notification.permission === "denied")
      feedback.textContent =
        "Notifications blocked. Allow them in site settings.";
    panel.append(test);
  }
  panel.append(feedback, connection);
  document.querySelector("#profile").append(panel);
  return (status) => {
    connection.hidden = status === "SUBSCRIBED";
    connection.textContent = connection.hidden
      ? ""
      : "Live alerts disconnected. Check your connection and reload.";
  };
}

export async function notify(body) {
  if (!document.hidden) {
    toast(body);
    return;
  }
  if (!supported() || Notification.permission !== "granted") return;
  try {
    await show(body);
  } catch (error) {
    feedback.textContent = "Notification failed. " + error.message;
  }
}
