import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
export let db;
export const state = { sections: ["ASB"] };
export function remember(enabled) {
  sessionStorage.setItem("saathi.remember", String(enabled));
}
export async function sendReset(email) {
  await read(
    db.auth.resetPasswordForEmail(email, {
      redirectTo: new URL("./", location.href).href,
    }),
  );
}

export async function connect(recovery = false) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  const { createClient } =
    await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm");
  const storage = {
    getItem(key) {
      return sessionStorage.getItem(key) ?? localStorage.getItem(key);
    },
    setItem(key, value) {
      const preference = sessionStorage.getItem("saathi.remember");
      const persistent =
        preference === null
          ? localStorage.getItem(key) !== null
          : preference === "true";
      (persistent ? sessionStorage : localStorage).removeItem(key);
      (persistent ? localStorage : sessionStorage).setItem(key, value);
    },
    removeItem(key) {
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
    },
  };
  const auth = recovery
    ? {
        storageKey: "saathi-recovery",
        persistSession: false,
        detectSessionInUrl: false,
        autoRefreshToken: false,
      }
    : { storage };
  db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth });
  return true;
}
export async function read(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
export const admin = () => state.me.role === "admin";
export function el(tag, cls = "", ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
export const row = (...items) => el("div", "row", ...items);
export const actions = (...items) => el("div", "actions", ...items);
export const date = (s) =>
  el(
    "time",
    "",
    new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
  );
let timer;
export function toast(msg) {
  const node = document.querySelector("#toast");
  node.textContent = msg;
  node.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (node.hidden = true), 5000);
}
export async function attempt(fn, button) {
  if (button?.hasAttribute("aria-busy")) return;
  const form = button?.type === "submit" ? button.form : null;
  form?.querySelector(".error")?.remove();
  try {
    const result = fn();
    if (result?.then) {
      button?.setAttribute("aria-busy", "true");
      await result;
    }
  } catch (error) {
    const message = error.message || String(error);
    if (!form) return toast(message);
    const feedback = el("p", "error", message);
    feedback.setAttribute("role", "alert");
    button.before(feedback);
  } finally {
    button?.removeAttribute("aria-busy");
  }
}
export function button(label, fn, cls = "") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = () => attempt(fn, b);
  return b;
}
export function select(items, value) {
  const s = el("select");
  for (const item of items) s.add(new Option(item, item));
  if (items.includes(value)) s.value = value;
  return s;
}
export function input(type = "text", maxLength = 80, required = true) {
  const i = el(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") i.type = type;
  i.maxLength = maxLength;
  i.required = required;
  return i;
}
export const label = (name, control) => el("label", "", name, control);
export function submit(form, fn) {
  form.onsubmit = (e) => {
    e.preventDefault();
    const b = e.submitter || form.querySelector("button");
    if (!b.disabled) attempt(fn, b);
  };
}
export const save = (text) => el("button", "primary", text);
export const update = (table, id, fields) =>
  read(db.from(table).update(fields).eq("id", id).select("id").single());
export async function remove(table, id, question, refresh) {
  if (!confirm(question)) return;
  await read(db.from(table).delete().eq("id", id).select("id").single());
  refresh();
}
// Keep subscriptions scoped to the current tab and ignore stale responses.
const listeners = new Map();
export function clearListeners() {
  listeners.clear();
}
export function refresh(table) {
  listeners.get(table)?.forEach((fn) => fn());
}
export function watch(table, fetchRows, paint, target) {
  let revision = 0;
  const set = listeners.get(table) || new Set();
  listeners.set(table, set);
  const status = el("div", "load-state");
  status.setAttribute("role", "status");
  target?.before(status);
  const name = table.replaceAll("_", " ");
  let ready = false;
  async function load() {
    const version = ++revision;
    const active = () => version === revision && listeners.get(table) === set;
    if (target && !ready) {
      target.setAttribute("aria-busy", "true");
      status.textContent = "Loading " + name + "…";
      status.hidden = false;
    }
    try {
      const data = await fetchRows();
      if (!active()) return;
      paint(data);
      ready = true;
      status.hidden = true;
    } catch (error) {
      if (!active()) return;
      if (!target) return toast(error.message);
      ready = false;
      status.replaceChildren(
        el("p", "error", "Could not load " + name + ". " + error.message),
        button("Retry", load),
      );
      status.hidden = false;
    } finally {
      if (active()) target?.removeAttribute("aria-busy");
    }
  }
  set.add(load);
  load();
  return load;
}

export function modal(title) {
  const dialog = el("dialog");
  const close = button("Close", () => dialog.close());
  dialog.setAttribute("aria-label", title);
  dialog.append(row(el("h2", "", title), close));
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  return dialog;
}

// Some browsers expose getRandomValues even when randomUUID is unavailable.
export function uploadId() {
  const browserCrypto = globalThis.crypto;
  if (typeof browserCrypto?.randomUUID === "function")
    return browserCrypto.randomUUID();
  if (typeof browserCrypto?.getRandomValues !== "function")
    throw Error(
      "File uploads require a current browser. Open Saathi over HTTPS and try again.",
    );
  const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
