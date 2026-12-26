import { liveAlerts } from "./live-alerts.js";
import { remember, sendReset, modal, input, label, save } from "./supabase.js";
import { school } from "./school.js";
import { notificationControls } from "./notifications.js";
import { assignments } from "./assignments.js";
import {
  state,
  connect,
  db,
  read,
  toast,
  attempt,
  button,
  el,
  submit,
  watch,
  clearListeners,
  refresh,
  admin,
} from "./supabase.js";
import { notices } from "./notices.js";
import { chat } from "./chat.js";
import { printing } from "./print.js";
import { dashboard } from "./admin.js";
const $ = (s) => document.querySelector(s);
function theme(light) {
  document.documentElement.classList.toggle("light", light);
  $("#theme").setAttribute("aria-pressed", light);
  $("#theme").textContent = light ? "☾" : "☼";
  localStorage.setItem("theme", light ? "light" : "dark");
}
theme(localStorage.getItem("theme") !== "dark");
$("#theme").onclick = () =>
  theme(!document.documentElement.classList.contains("light"));
const form = $("#account"),
  fields = form.elements;
let signup = false;
function mode(create) {
  signup = create;
  $("#login-tools").hidden = create;
  $("fieldset").hidden = $("fieldset").disabled = !create;
  $("#signin").classList.toggle("active", !create);
  $("#signup").classList.toggle("active", create);
  $("#signin").setAttribute("aria-pressed", !create);
  $("#signup").setAttribute("aria-pressed", create);
  $("#account .error")?.remove();
  $("#auth-title").textContent = create ? "Create account" : "Welcome back";
  $("#intro").textContent = create
    ? "Join your class on Saathi."
    : "Sign in to your class portal.";
  fields.password.autocomplete = create ? "new-password" : "current-password";
  $(".primary").textContent = (create ? "Sign up" : "Sign in") + "  →";
}
$("#signin").onclick = () => mode(false);
$("#signup").onclick = () => mode(true);
submit(form, async () => {
  if (!db) return toast("Configure Supabase in js/config.js first.");
  remember(!signup && fields.remember.checked);
  const credentials = {
    email: fields.email.value.trim(),
    password: fields.password.value,
  };
  if (signup) {
    const { session } = await read(
      db.auth.signUp({
        ...credentials,
        options: {
          data: {
            full_name: fields.full_name.value.trim(),
            section: fields.section.value,
          },
          emailRedirectTo: location.href.split("#")[0],
        },
      }),
    );
    if (!session) {
      mode(false);
      toast("Check your email to confirm your account.");
    }
  } else await read(db.auth.signInWithPassword(credentials));
});
function route() {
  document.querySelectorAll("dialog").forEach((d) => d.close());
  clearListeners();
  const pages = {
    Assignments: assignments,
    Notices: notices,
    Chat: chat,
    Print: printing,
  };
  if (state.school) {
    for (const board of ["SAS EVENTS", "VISTAS"])
      pages[board] = (v) => school(v, board);
  }
  if (state.legacy) delete pages.Assignments;
  if (admin()) pages.Admin = dashboard;
  const current =
    Object.keys(pages).find(
      (k) => k.toLowerCase().replaceAll(" ", "-") === location.hash.slice(1),
    ) || (state.legacy ? "Notices" : "Assignments");
  $("nav").replaceChildren(
    ...Object.keys(pages).map((k) =>
      button(
        k,
        () => (location.hash = k.toLowerCase().replaceAll(" ", "-")),
        k === current ? "active" : "",
      ),
    ),
  );
  const view = $("#view");
  $("nav .active").setAttribute("aria-current", "page");
  document.title = current + " · Saathi";
  const heading = el("h1", "", current);
  heading.tabIndex = -1;
  heading.id = "page-title";
  view.replaceChildren(heading);
  $("#skip").hidden = false;
  $("#skip").onclick = () => heading.focus();
  heading.focus();
  watch(
    "sections",
    () => read(db.from("sections").select().order("name")),
    (rows) => (state.sections = rows.map((r) => r.name)),
  );
  if (state.legacy && admin())
    view.append(
      el(
        "p",
        "card",
        "Run the Saathi Academics upgrade in Supabase to enable assignments and notice review.",
      ),
    );
  pages[current](view);
}
$("#forgot").onclick = () => {
  const dialog = modal("Forgot password?");
  const email = input("email", 254);
  email.value = fields.email.value;
  const request = el(
    "form",
    "",
    label("Account email", email),
    save("Send reset link"),
  );
  dialog.append(request);
  email.focus();
  submit(request, async () => {
    if (!db) throw Error("Wait for Saathi to connect and try again.");
    await sendReset(email.value.trim());
    request.replaceChildren(
      el(
        "p",
        "",
        "If this email has an account, check its inbox for a password reset link.",
      ),
    );
  });
};
function showRecovery(session) {
  const reset = $("#reset-password");
  form.hidden = $(".tabs").hidden = true;
  $("#auth-title").textContent = "Reset password";
  $("#intro").textContent = "Choose a new password for " + session.user.email;
  reset.hidden = false;
  reset.elements.password.focus();
  submit(reset, async () => {
    const password = reset.elements.password.value;
    if (password !== reset.elements.confirm.value)
      throw Error("The passwords don’t match.");
    await read(db.auth.updateUser({ password }));
    await db.auth.signOut({ scope: "local" });
    location.replace(new URL("./", location.href));
  });
}
async function boot() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const tokenHash =
    query.get("type") === "recovery" ? query.get("token_hash") : null;
  const recovery = !!tokenHash || hash.get("type") === "recovery";
  const error =
    hash.get("error_description") ||
    query.get("error_description") ||
    hash.get("error") ||
    query.get("error");
  if (recovery || error) history.replaceState(null, "", location.pathname);
  if (!(await connect(recovery)))
    throw Error(
      "Connect your Supabase project in js/config.js to enable sign-in.",
    );
  function resetFailed(message) {
    $("#setup").hidden = false;
    $("#setup").textContent =
      message + " Request a fresh link via Forgot password.";
  }
  if (error) resetFailed("This reset link is invalid or expired.");
  if (recovery && !error) {
    const result = tokenHash
      ? await db.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" })
      : hash.has("access_token") && hash.has("refresh_token")
        ? await db.auth.setSession({
            access_token: hash.get("access_token"),
            refresh_token: hash.get("refresh_token"),
          })
        : null;
    if (result?.data?.session && !result.error)
      return showRecovery(result.data.session);
    resetFailed("This reset link could not be opened.");
    return;
  }
  const { session } = await read(db.auth.getSession());
  db.auth.onAuthStateChange((event, next) => {
    if (event !== "INITIAL_SESSION" && session?.user.id !== next?.user.id)
      location.reload();
  });
  state.sections = (await read(db.from("sections").select().order("name"))).map(
    (r) => r.name,
  );
  fields.section.replaceChildren(
    ...state.sections.map((s) => new Option(s, s, false, s === "ASB")),
  );
  if (!session) return;
  state.me = await read(
    db.from("profiles").select().eq("id", session.user.id).single(),
  );
  try {
    [state.subjects, state.teachers] = await Promise.all(
      ["subjects", "teachers"].map((table) =>
        read(db.from(table).select().order("name")),
      ),
    );
  } catch (error) {
    if (!["PGRST205", "42P01"].includes(error.code)) throw error;
    state.legacy = true;
    state.subjects = [];
    state.teachers = [];
  }
  if (!state.legacy) {
    const { error } = await db.from("notices").select("chat_group_id").limit(0);
    if (error && !["42703", "PGRST204"].includes(error.code)) throw error;
    state.classWorkflow = !error;
  }
  if (state.classWorkflow) {
    const { error } = await db
      .from("print_requests")
      .select("payment_method")
      .limit(0);
    state.school = !error;
  }
  $("#gate").hidden = true;
  $("#portal").hidden = false;
  $("#profile").append(
    el("b", "", state.me.full_name),
    el("small", "", state.me.section + " · " + state.me.role),
    button("Sign out", () => read(db.auth.signOut({ scope: "local" }))),
  );
  const setConnection = notificationControls();
  window.onhashchange = route;
  route();
  const checkAlert = liveAlerts();
  const channel = db.channel("portal");
  const tables = [
    ...(state.legacy ? [] : ["assignments"]),
    "messages",
    "notices",
    "groups",
    "sections",
    "print_requests",
    ...(state.school ? ["school_posts", "interests", "receipts"] : []),
  ];
  for (const table of tables)
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table },
      ({ eventType, new: record, old }) => {
        refresh(table);
        if (table === "receipts") refresh("print_requests");
        checkAlert(table, eventType, record, old);
      },
    );
  channel.subscribe((status) => {
    setConnection(status);
    if (status === "SUBSCRIBED") tables.forEach(refresh);
  });
  setInterval(() => {
    if (!document.hidden) tables.forEach(refresh);
  }, 60000);
}
const authSubmit = $("#account .primary");
authSubmit.disabled = true;
authSubmit.setAttribute("aria-busy", "true");
boot()
  .then(() => {
    authSubmit.disabled = false;
  })
  .catch((e) => {
    $("#setup").hidden = false;
    $("#setup").textContent = e.message;
    authSubmit.disabled = true;
  })
  .finally(() => authSubmit.removeAttribute("aria-busy"));
