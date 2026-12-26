import { remember, sendReset, modal, input, label, save } from "./supabase.js";
import { school } from "./school.js";
import { notificationControls, notify } from "./notifications.js";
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
  const recovery = hash.get("type") === "recovery" && hash.has("access_token");
  if (hash.has("error") || new URLSearchParams(location.search).has("error")) {
    history.replaceState(null, "", location.pathname);
    toast("This link is invalid or expired. Request a fresh link.");
  }
  if (!(await connect(recovery)))
    throw Error(
      "Connect your Supabase project in js/config.js to enable sign-in.",
    );
  const { session } = await read(db.auth.getSession());
  if (recovery) {
    if (session) return showRecovery(session);
    location.replace(new URL("./", location.href));
    return;
  }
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
        if (table === "receipts" && eventType === "INSERT") {
          refresh("print_requests");
          const message = "Payment received · " + record.request_id.slice(0, 8);
          notify(message);
        }
        if (eventType === "INSERT") {
          if (table === "assignments") notify("New assignment");
          if (
            admin() &&
            table === "notices" &&
            record.status === "pending_review"
          )
            notify("New notice awaiting review");
          if (
            admin() &&
            table === "print_requests" &&
            record.user_id !== state.me.id
          )
            notify("New print request");
        }
        if (table === "school_posts" && eventType === "INSERT")
          notify(record.board + " announcement");
        if (
          table === "messages" &&
          eventType === "INSERT" &&
          record.sender_id !== state.me.id
        )
          notify("New chat message");
        if (
          table === "notices" &&
          eventType === "UPDATE" &&
          record.status === "published" &&
          old?.status !== "published"
        )
          notify("Check Notices for updates");
        if (
          table === "print_requests" &&
          eventType === "UPDATE" &&
          record.user_id === state.me.id
        )
          notify("Your print request was updated");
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
