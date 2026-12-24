import {
  uploadId,
  state,
  db,
  admin,
  read,
  watch,
  refresh,
  el,
  row,
  actions,
  button,
  date,
  input,
  label,
  select,
  submit,
  save,
  update,
  remove,
  toast,
  modal,
} from "./supabase.js";
import { requestPrint } from "./print.js";

const tracks = ["Theory", "Practical"];
const lookup = (rows, id) => rows.find((r) => r.id === id);
const files = () => db.storage.from("assignments");
function options(control, rows, empty, value) {
  control.replaceChildren(
    new Option(empty, ""),
    ...rows.map((r) => new Option(r.name, r.id)),
  );
  if (lookup(rows, value)) control.value = value;
}
function tags(item = {}, required = false, filter = false) {
  const subject = select([]),
    teacher = select([]),
    track = select(
      [filter ? "All Physics" : "Select track", ...tracks],
      item.track,
    );
  track.options[0].value = "";
  const pills = actions();
  for (const option of track.options) {
    const b = button(option.text, () => {
      track.value = option.value;
      sync();
      track.dispatchEvent(new Event("change", { bubbles: true }));
    });
    pills.append(b);
  }
  function sync() {
    Array.from(pills.children).forEach((b, i) => {
      b.setAttribute("aria-pressed", i === track.selectedIndex);
      b.classList.toggle("active", i === track.selectedIndex);
    });
  }
  const trackField = filter ? pills : label("Physics track", track);
  const box = el(
    "div",
    "filters",
    label("Subject", subject),
    label("Teacher", teacher),
    trackField,
  );
  options(
    subject,
    state.subjects,
    required ? "Choose subject" : "All subjects",
    item.subject_id,
  );
  subject.required = teacher.required = required;
  function populate(value) {
    const physics = lookup(state.subjects, subject.value)?.physics;
    trackField.hidden = !physics;
    track.required = required && !!physics;
    if (!physics) track.value = "";
    sync();
    options(
      teacher,
      state.teachers.filter(
        (t) => t.subject_id === subject.value || (!subject.value && filter),
      ),
      required ? "Choose teacher" : "All teachers",
      value,
    );
    teacher.disabled = !filter && !subject.value;
  }
  populate(item.teacher_id);
  subject.onchange = () => populate();
  return {
    box,
    track,
    values: () => ({
      subject_id: subject.value || null,
      teacher_id: teacher.value || null,
      track: track.value || null,
    }),
  };
}

function edit(table, item = {}, review = false) {
  const assignment = table === "assignments";
  const dialog = modal(
    assignment
      ? item.id
        ? "Edit assignment"
        : "New assignment"
      : review
        ? "Review & Confirm"
        : item.id
          ? "Edit notice"
          : "Submit / Forward Notice",
  );
  const title = input("text", 150),
    body = input("textarea", 6000),
    due = input("date"),
    pdf = input("file", 80, false);
  const section = select(
    ["All", ...(admin() ? state.sections : [state.me.section])],
    item.section,
  );
  const category = select(
    ["General", "Academic", "Exam", "Event"],
    item.category,
  );
  const source = select(["Notice", "Forwarded email"], item.source);
  const fields = tags(item, assignment);
  title.value = item.title || "";
  body.value = item.body || "";
  due.value = item.due_date || "";
  pdf.accept = "application/pdf";
  const form = el(
    "form",
    "",
    label("Title", title),
    label(assignment ? "Instructions" : "Announcement or email text", body),
    fields.box,
    label("Section", section),
  );
  if (assignment) form.append(label("Due date", due));
  else {
    form.append(label("Category", category));
    if (!item.id) form.append(label("Source", source));
  }
  const chatGroup = select([]);
  if (review && state.classWorkflow) {
    const chatField = label("Post to chat on approval", chatGroup);
    form.append(chatField);
    loadChatGroups(chatGroup, item, section, chatField);
  }
  const detach = input("checkbox", 1, false);
  if (admin()) {
    if (item.pdf_path)
      form.append(
        attachment(item, false),
        el("label", "", detach, "Remove current PDF"),
      );
    form.append(
      label(
        item.pdf_path
          ? "Replace PDF (optional)"
          : "Attach PDF (optional, up to 10 MB)",
        pdf,
      ),
    );
  }
  form.append(
    save(
      review
        ? "Approve & Publish"
        : assignment
          ? "Save assignment"
          : item.id
            ? "Save notice"
            : "Submit for review",
    ),
  );
  dialog.append(form);
  title.focus();
  let uploaded;
  submit(form, async () => {
    const data = {
      title: title.value.trim(),
      body: body.value.trim(),
      section: section.value === "All" ? null : section.value,
      ...fields.values(),
    };
    if (!data.title || !data.body)
      throw Error("Enter a title and description.");
    if (assignment) data.due_date = due.value;
    else {
      data.category = category.value;
      if (!item.id) data.source = source.value;
      if (review) {
        data.status = "published";
        if (state.classWorkflow) {
          if (chatGroup.dataset.loading)
            throw Error(
              "Chat choices are unavailable. Reopen the review and try again.",
            );
          data.chat_group_id = chatGroup.value || null;
        }
      }
    }
    const file = pdf.files[0];
    if (file) {
      if (file.size > 10485760 || (await file.slice(0, 5).text()) !== "%PDF-")
        throw Error("Select a PDF up to 10 MB.");
      if (uploaded?.file !== file) {
        const path = uploadId() + ".pdf";
        await read(
          files().upload(path, file, { contentType: "application/pdf" }),
        );
        uploaded = { file, path };
      }
      data.pdf_path = uploaded.path;
    } else if (detach.checked) data.pdf_path = null;
    if (review) await decide(item, data);
    else if (item.id) await update(table, item.id, data);
    else await read(db.from(table).insert(data));
    dialog.close();
    refresh(table);
    toast(
      review
        ? "Notice published"
        : !assignment && !item.id
          ? "Submitted for review"
          : "Saved",
    );
  });
}
function loadChatGroups(control, item, section, field) {
  control.disabled = true;
  control.dataset.loading = "true";
  return read(db.from("groups").select("id,name,section").order("name"))
    .then((groups) => {
      function populate() {
        const value = control.value || item.chat_group_id;
        const eligible = groups.filter(
          (g) => section.value === "All" || g.section === section.value,
        );
        const subject = lookup(state.subjects, item.subject_id)?.name;
        const exact =
          subject === "Physics" && item.track
            ? "Physics - " + item.track
            : subject;
        const suggested = eligible.find((g) => g.name === exact);
        options(
          control,
          eligible.map((g) => ({
            ...g,
            name: g.name + (g.section ? " · " + g.section : ""),
          })),
          "No chat post",
          value || suggested?.id,
        );
      }
      control.disabled = false;
      delete control.dataset.loading;
      section.addEventListener("change", populate);
      populate();
    })
    .catch((error) => {
      field.append(el("p", "error", error.message));
    });
}

async function decide(item, data) {
  await read(
    db
      .from("notices")
      .update(data)
      .eq("id", item.id)
      .eq("status", "pending_review")
      .select("id")
      .single(),
  );
  refresh("notices");
}
function attachment(item, print) {
  const controls = actions(
    button("View PDF", async () => {
      const { signedUrl } = await read(
        files().createSignedUrl(item.pdf_path, 60),
      );
      location.assign(signedUrl);
    }),
    button("Download", async () => {
      const { signedUrl } = await read(
        files().createSignedUrl(item.pdf_path, 60, { download: true }),
      );
      location.assign(signedUrl);
    }),
  );
  if (print)
    controls.append(
      button("Request Print", () => requestPrint(item), "primary"),
    );
  return controls;
}
export function assignments(view) {
  hub(view, "assignments");
}
export function hub(view, table, review = false) {
  const assignment = table === "assignments",
    filters = tags({}, false, true),
    section = select(["All", ...state.sections]);
  const list = el("div", "stack");
  const bar = row(filters.box);
  if (!assignment) filters.box.append(label("Section", section));
  if (review) view.append(el("h2", "", "Review & Confirm Queue"));
  else if (!state.legacy && (!assignment || admin()))
    bar.append(
      button(
        assignment ? "New assignment" : "Submit / Forward Notice",
        () => edit(table),
        "primary",
      ),
    );
  if (state.legacy) bar.replaceChildren(label("Section", section));
  view.append(bar, list);
  let items = [];
  function paint() {
    list.replaceChildren();
    const selected = filters.values();
    for (const item of items) {
      if (Object.entries(selected).some(([k, v]) => v && item[k] !== v))
        continue;
      if (
        section.value !== "All" &&
        item.section &&
        section.value !== item.section
      )
        continue;
      const subject = lookup(state.subjects, item.subject_id)?.name;
      const teacher = lookup(state.teachers, item.teacher_id)?.name;
      const badges = [
        item.pinned ? "Pinned" : null,
        subject,
        item.track,
        item.category,
        item.section,
        review ? item.source : null,
      ].filter(Boolean);
      const when = assignment
        ? el(
            "time",
            "",
            "Due " +
              new Date(item.due_date + "T00:00:00").toLocaleDateString(
                undefined,
                { dateStyle: "medium" },
              ),
          )
        : date(item.created_at);
      const card = el(
        "article",
        "",
        row(actions(...badges.map((b) => el("span", "tag", b))), when),
        el("h2", "", item.title),
      );
      if (teacher) card.append(el("small", "", teacher));
      card.append(el("p", "", item.body));
      if (item.pdf_path) card.append(attachment(item, !review));
      if (admin() && !state.legacy) {
        const controls = actions(
          button(review ? "Review & edit" : "Edit", () =>
            edit(table, item, review),
          ),
        );
        if (review)
          controls.append(
            button(
              "Reject",
              async () => {
                if (confirm("Reject this submission?"))
                  await decide(item, { status: "rejected" });
              },
              "danger",
            ),
          );
        else {
          if (!assignment)
            controls.append(
              button(item.pinned ? "Unpin" : "Pin", async () => {
                await update(table, item.id, { pinned: !item.pinned });
                refresh(table);
              }),
            );
          controls.append(
            button(
              "Delete",
              () =>
                remove(table, item.id, "Delete this item?", () =>
                  refresh(table),
                ),
              "danger",
            ),
          );
        }
        card.append(controls);
      }
      list.append(card);
    }
    if (!list.children.length)
      list.append(
        el(
          "p",
          "card",
          items.length
            ? "No matches. Try another filter."
            : assignment
              ? "No assignments yet."
              : review
                ? "No notices awaiting review."
                : "No published notices yet.",
        ),
      );
  }
  filters.box.onchange = filters.track.onchange = paint;
  watch(
    table,
    () => {
      const q = db.from(table).select();
      if (state.legacy)
        return read(
          q
            .order("pinned", { ascending: false })
            .order("created_at", { ascending: false }),
        );
      return read(
        assignment
          ? q.order("due_date")
          : q
              .eq("status", review ? "pending_review" : "published")
              .order("pinned", { ascending: false })
              .order("created_at", { ascending: false }),
      );
    },
    (rows) => {
      items = rows;
      paint();
    },
    list,
  );
}

export function roster(view) {
  function manage(table, item = {}) {
    const teacher = table === "teachers",
      dialog = modal(
        (item.id ? "Edit " : "Add ") + (teacher ? "teacher" : "subject"),
      );
    const name = input("text", teacher ? 80 : 60),
      subject = select([]);
    name.value = item.name || "";
    options(subject, state.subjects, "Choose subject", item.subject_id);
    subject.required = true;
    const form = el("form", "", label("Name", name));
    if (teacher) form.append(label("Subject", subject));
    form.append(save("Save"));
    dialog.append(form);
    submit(form, async () => {
      const data = { name: name.value.trim() };
      if (teacher) data.subject_id = subject.value;
      if (item.id) await update(table, item.id, data);
      else await read(db.from(table).insert(data));
      location.reload();
    });
  }
  view.append(
    actions(
      button("Add subject", () => manage("subjects")),
      button("Add teacher", () => manage("teachers")),
    ),
  );
  for (const subject of state.subjects) {
    const card = el(
      "article",
      "",
      row(
        el("h2", "", subject.name),
        button("Edit subject", () => manage("subjects", subject)),
      ),
    );
    for (const t of state.teachers.filter((t) => t.subject_id === subject.id))
      card.append(
        row(
          el("b", "", t.name),
          button("Edit teacher", () => manage("teachers", t)),
        ),
      );
    view.append(card);
  }
}
