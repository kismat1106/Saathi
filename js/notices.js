import {
  state,
  db,
  admin,
  read,
  watch,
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
} from "./supabase.js";
export function notices(view) {
  const filter = select(["All", ...state.sections]);
  const list = el("div", "stack"),
    editor = el("div");
  const bar = actions(label("Section", filter));
  view.append(bar, editor, list);
  if (admin()) bar.append(button("+ New notice", () => edit(), "primary"));
  function edit(item = {}) {
    const title = input("text", 150),
      body = input("textarea", 6000),
      category = select(
        ["Academic", "Exam", "Event", "General"],
        item.category,
      ),
      section = select(["All", ...state.sections], item.section),
      pin = input("checkbox", 1, false);
    title.value = item.title || "";
    body.value = item.body || "";
    pin.checked = !!item.pinned;
    const form = el(
      "form",
      "card",
      label("Title", title),
      label("Announcement", body),
      row(label("Category", category), label("Section", section)),
      el("label", "", pin, "Pin to top"),
      actions(
        save("Save notice"),
        button("Cancel", () => editor.replaceChildren()),
      ),
    );
    editor.replaceChildren(form);
    title.focus();
    submit(form, async () => {
      const fields = {
        title: title.value.trim(),
        body: body.value.trim(),
        category: category.value,
        section: section.value === "All" ? null : section.value,
        pinned: pin.checked,
      };
      if (item.id) await update("notices", item.id, fields);
      else await read(db.from("notices").insert(fields));
      editor.replaceChildren();
      toast("Notice saved");
      load();
    });
  }
  const load = watch(
    "notices",
    () =>
      read(
        db
          .from("notices")
          .select()
          .order("pinned", { ascending: false })
          .order("created_at", { ascending: false }),
      ),
    (items) => {
      list.replaceChildren();
      for (const n of items) {
        if (filter.value !== "All" && n.section && filter.value !== n.section)
          continue;
        const post = el(
          "article",
          "",
          row(
            el(
              "span",
              "tag",
              (n.pinned ? "Pinned · " : "") +
                n.category +
                " · " +
                (n.section || "All"),
            ),
            date(n.created_at),
          ),
          el("h2", "", n.title),
          el("p", "", n.body),
        );
        if (admin())
          post.append(
            actions(
              button("Edit", () => edit(n)),
              button(n.pinned ? "Unpin" : "Pin", async () => {
                await update("notices", n.id, { pinned: !n.pinned });
                load();
              }),
              button(
                "Delete",
                () => remove("notices", n.id, "Delete notice?", load),
                "danger",
              ),
            ),
          );
        list.append(post);
      }
      if (!list.children.length)
        list.append(el("p", "card", "No notices for this section yet."));
    },
    list,
  );
  filter.onchange = load;
}
