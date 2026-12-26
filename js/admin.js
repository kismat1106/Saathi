import { statements } from "./statements.js";
import { sendReset } from "./supabase.js";
import { assignments, roster } from "./assignments.js";
import {
  state,
  db,
  read,
  watch,
  el,
  row,
  actions,
  button,
  input,
  label,
  select,
  submit,
  save,
  update,
  remove,
  toast,
  refresh,
} from "./supabase.js";
import { queue } from "./print.js";
import { notices } from "./notices.js";
export function dashboard(view) {
  const stats = el("div", "grid"),
    tabs = actions();
  stats.classList.add("stats");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Admin tools");
  view.append(stats, tabs);
  for (const [title, table, key, value] of [
    ["Total students", "profiles", "role", "student"],
    ["Pending review", "notices", "status", "pending_review"],
    ["Pending prints", "print_requests", "status", "Pending"],
    ["Active assignments", "assignments"],
  ]) {
    if (state.legacy && (table === "assignments" || table === "notices"))
      continue;
    const count = el("strong", "", "…");
    stats.append(el("div", "card", el("small", "", title), count));
    watch(
      table,
      async () => {
        let q = db.from(table).select("id", { head: true, count: "exact" });
        if (table === "assignments")
          q = q.gte("due_date", new Date().toLocaleDateString("sv-SE"));
        if (key) q = q.eq(key, value);
        const result = await q;
        if (result.error) throw result.error;
        return result.count;
      },
      (n) => (count.textContent = n),
    );
  }
  const panels = [];
  for (const [name, render] of [
    ["Review & Confirm", (v) => notices(v, true)],
    ["Assignments", assignments],
    ["Faculty", roster],
    ["Print queue", (v) => queue(v, true)],
    ...(state.school ? [["Statements", statements]] : []),
    ["Users", users],
    ["Groups", groups],
    ["Notices", notices],
  ]) {
    if (
      state.legacy &&
      ["Assignments", "Faculty", "Review & Confirm"].includes(name)
    )
      continue;
    const panel = el("section", "stack");
    panel.setAttribute("aria-label", name);
    const reload = render(panel);
    const tab = button(name, () => {
      if (render === statements) reload();
      for (const [b, p] of panels) {
        p.hidden = p !== panel;
        b.setAttribute("aria-pressed", p === panel);
        b.classList.toggle("active", p === panel);
      }
    });
    panels.push([tab, panel]);
    tabs.append(tab);
    view.append(panel);
  }
  tabs.firstChild.click();
}
function users(view) {
  const filter = select(["All", ...state.sections]),
    list = el("div", "stack");
  view.append(label("Section", filter), list);
  const load = watch(
    "profiles",
    () => read(db.from("profiles").select().order("full_name")),
    (people) => {
      list.replaceChildren();
      for (const p of people) {
        if (filter.value !== "All" && filter.value !== p.section) continue;
        const line = row(
          el(
            "div",
            "",
            el("b", "", p.full_name + " · " + p.section),
            el("p", "", p.email + " · " + p.role),
          ),
        );
        line.append(
          button("Send reset email", async () => {
            if (!confirm("Send a password reset link to " + p.email + "?"))
              return;
            await sendReset(p.email);
            toast("Password reset requested.");
          }),
        );
        const role = p.role === "student" ? "admin" : "student";
        if (p.id !== state.me.id)
          line.append(
            button(role === "admin" ? "Promote" : "Demote", async () => {
              if (!confirm("Set " + p.email + " to " + role + "?")) return;
              await update("profiles", p.id, { role });
              refresh("profiles");
            }),
          );
        list.append(el("article", "", line));
      }
      if (!list.children.length)
        list.append(el("p", "card", "No users in this section."));
    },
    list,
  );
  filter.onchange = load;
}
function groups(view) {
  const sectionName = input("text", 32),
    groupName = input("text", 50),
    section = select(["All", ...state.sections]),
    list = el("div", "stack");
  const createSection = el(
    "form",
    "card",
    label("Section name", sectionName),
    save("Add section"),
  );
  const createGroup = el(
    "form",
    "card",
    label("Group name", groupName),
    label("Section", section),
    save("Create group"),
  );
  view.append(createSection, createGroup, list);
  submit(createSection, async () => {
    const name = sectionName.value.trim();
    await read(db.from("sections").insert({ name }));
    createSection.reset();
    if (!state.sections.includes(name)) state.sections.push(name);
    if (![...section.options].some((o) => o.value === name))
      section.add(new Option(name, name));
    section.value = name;
    toast("Section added");
  });
  submit(createGroup, async () => {
    await read(
      db.from("groups").insert({
        name: groupName.value.trim(),
        section: section.value === "All" ? null : section.value,
      }),
    );
    createGroup.reset();
    refresh("groups");
  });
  watch(
    "groups",
    () => read(db.from("groups").select().order("name")),
    (items) => {
      if (!items.length)
        return list.replaceChildren(
          el("p", "card", "No groups yet. Create one above."),
        );
      list.replaceChildren(
        ...items.map((g) =>
          el(
            "article",
            "",
            row(
              el("b", "", g.name + " · " + (g.section || "All")),
              actions(
                button("Rename", async () => {
                  const name = prompt("Group name", g.name)?.trim();
                  if (name) {
                    await update("groups", g.id, { name });
                    refresh("groups");
                  }
                }),
                button(
                  "Delete",
                  () =>
                    remove(
                      "groups",
                      g.id,
                      "Delete group and all messages?",
                      () => refresh("groups"),
                    ),
                  "danger",
                ),
              ),
            ),
          ),
        ),
      );
    },
    list,
  );
}
