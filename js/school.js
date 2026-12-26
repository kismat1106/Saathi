import {
  admin,
  state,
  db,
  read,
  watch,
  refresh,
  el,
  row,
  button,
  actions,
  date,
  modal,
  input,
  label,
  save,
  submit,
  remove,
  update,
  toast,
} from "./supabase.js";

function editor(board, post = {}) {
  const dialog = modal(post.id ? "Edit announcement" : "New announcement");
  const title = input("text", 150),
    body = input("textarea", 6000);
  title.value = post.title || "";
  body.value = post.body || "";
  const form = el(
    "form",
    "",
    label("Title", title),
    label("Announcement", body),
    save(post.id ? "Save" : "Publish to " + board),
  );
  dialog.append(form);
  title.focus();
  submit(form, async () => {
    const values = { title: title.value.trim(), body: body.value.trim() };
    if (post.id) await update("school_posts", post.id, values);
    else await read(db.from("school_posts").insert({ ...values, board }));
    dialog.close();
    refresh("school_posts");
  });
}

export function school(view, board) {
  const list = el("div", "stack");
  if (admin())
    view.append(button("New announcement", () => editor(board), "primary"));
  view.append(list);
  const load = watch(
    "school_posts",
    () =>
      read(
        db
          .from("school_posts")
          .select(
            admin()
              ? "*,interests(user_id,profiles(full_name,section))"
              : "*,interests(user_id)",
          )
          .eq("board", board)
          .order("created_at", { ascending: false }),
      ),
    (posts) => {
      list.replaceChildren();
      if (!posts.length) list.append(el("p", "card", "No announcements yet."));
      for (const post of posts) {
        const joined = post.interests.some((i) => i.user_id === state.me.id);
        const toggle = button(
          joined ? "Interested ✓" : "Interested",
          async () => {
            if (joined)
              await read(
                db
                  .from("interests")
                  .delete()
                  .eq("post_id", post.id)
                  .eq("user_id", state.me.id),
              );
            else await read(db.from("interests").insert({ post_id: post.id }));
            toast(joined ? "Interest withdrawn" : "Interest registered");
            load();
          },
          joined ? "active" : "primary",
        );
        toggle.setAttribute("aria-pressed", joined);
        const controls = actions(toggle);
        const card = el(
          "article",
          "",
          row(el("h2", "", post.title), date(post.created_at)),
          el("p", "", post.body),
          controls,
        );
        if (admin()) {
          controls.append(
            button("Interested (" + post.interests.length + ")", () => {
              const people = modal("Interested · " + post.title);
              if (!post.interests.length)
                people.append(el("p", "", "No responses yet."));
              for (const { profiles: p } of post.interests)
                people.append(el("p", "", p.full_name + " · " + p.section));
            }),
            button("Edit", () => editor(board, post)),
            button(
              "Delete",
              () =>
                remove(
                  "school_posts",
                  post.id,
                  "Delete announcement and responses?",
                  load,
                ),
              "danger",
            ),
          );
        }
        list.append(card);
      }
    },
    list,
  );
  watch(
    "interests",
    async () => null,
    () => load(),
  );
}
