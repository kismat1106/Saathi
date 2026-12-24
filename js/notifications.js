import { toast } from "./supabase.js";

let worker;
async function register() {
  worker ??= navigator.serviceWorker
    .register(new URL("../notifications-sw.js", import.meta.url))
    .then(() => navigator.serviceWorker.ready);
  try {
    return await worker;
  } catch (error) {
    worker = undefined;
    throw error;
  }
}

export async function enableNotifications() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    toast("Allow notifications in your browser’s site settings and try again.");
    return;
  }
  await register();
  toast("Notifications enabled while Saathi is open.");
}

export async function notify(body) {
  if (
    typeof Notification === "undefined" ||
    Notification.permission !== "granted" ||
    !("serviceWorker" in navigator) ||
    !document.hidden
  )
    return;
  try {
    (await register()).showNotification("Saathi", { body }).catch(() => {});
  } catch {
    // Realtime updates inside Saathi continue if device notifications fail.
  }
}
