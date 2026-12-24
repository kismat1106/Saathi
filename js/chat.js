import {
  state,
  db,
  admin,
  read,
  watch,
  el,
  row,
  button,
  date,
  input,
  submit,
  save,
  remove,
} from "./supabase.js";
export function chat(view) {
  const rooms = el("div", "rooms"),
    history = el("div", "history"),
    text = input("text", 3000),
    form = el("form", "", row(text, save("Send")));
  text.placeholder = "Write a message…";
  text.setAttribute("aria-label", "Message");
  history.setAttribute("role", "log");
  history.setAttribute("aria-label", "Chat history");
  history.tabIndex = 0;
  rooms.setAttribute("role", "group");
  rooms.setAttribute("aria-label", "Chat groups");
  view.append(
    el(
      "div",
      "chat",
      el("div", "room-list", rooms),
      el("section", "card", history, form),
    ),
  );
  let current,
    limit = 60,
    first = true,
    previous = "";
  form.hidden = true;
  const load = watch(
    "messages",
    () =>
      current
        ? read(
            db
              .from("messages")
              .select(
                state.classWorkflow ? "*, notices(title,body,status)" : "*",
              )
              .eq("group_id", current)
              .order("created_at", { ascending: false })
              .limit(limit),
          )
        : [],
    (items) => {
      const key =
        current + ":" + JSON.stringify(items.map((i) => [i.id, i.notices]));
      if (key === previous) return;
      previous = key;
      const height = history.scrollHeight,
        top = history.scrollTop;
      const bottom = first || height - top - history.clientHeight < 60;
      first = false;
      history.replaceChildren();
      if (items.length === limit && limit < 1000)
        history.append(
          button("Earlier messages", () => {
            limit = Math.min(1000, limit + 60);
            load();
          }),
        );
      if (!items.length)
        history.append(
          el(
            "p",
            "",
            current ? "Start the conversation." : "No groups available.",
          ),
        );
      for (const m of items.reverse()) {
        const own = m.sender_id === state.me.id;
        const head = el(
          "div",
          "",
          el("span", "", own ? "You" : m.sender_name),
          " · ",
          date(m.created_at),
        );
        if (admin())
          head.append(
            button(
              "Delete",
              () => remove("messages", m.id, "Delete message?", load),
              "danger",
            ),
          );
        const bubble = el("div", own ? "bubble mine" : "bubble", head);
        if (m.notice_id && m.notices?.status === "published") {
          const link = el("a", "", "Open Notices");
          link.href = "#notices";
          const details = el(
            "details",
            "",
            el("summary", "", m.notices.title),
            el("p", "", m.notices.body),
            link,
          );
          bubble.append(details);
        } else bubble.append(m.notice_id ? "Notice unavailable" : m.body);
        history.append(bubble);
      }
      history.scrollTo({
        top: bottom
          ? history.scrollHeight
          : top + Math.max(0, history.scrollHeight - height),
        behavior:
          bottom &&
          top > 0 &&
          matchMedia("(prefers-reduced-motion: no-preference)").matches
            ? "smooth"
            : "instant",
      });
    },
    history,
  );
  if (state.classWorkflow)
    watch(
      "notices",
      () => {
        load();
        return null;
      },
      () => {},
    );
  function choose(id) {
    if (current === id) return;
    current = id;
    first = true;
    limit = 60;
    text.value = "";
    form.hidden = !id;
    history.replaceChildren();
    for (const b of rooms.children) {
      b.classList.toggle("active", b.dataset.id === id);
      b.setAttribute("aria-pressed", b.dataset.id === id);
    }
    load();
  }
  watch(
    "groups",
    () => read(db.from("groups").select().order("created_at").order("name")),
    (groups) => {
      rooms.replaceChildren(
        ...groups.map((g) => {
          const b = button(
            "# " + g.name + (g.section ? " · " + g.section : ""),
            () => choose(g.id),
            g.id === current ? "active" : "",
          );
          b.dataset.id = g.id;
          b.setAttribute("aria-pressed", g.id === current);
          return b;
        }),
      );
      if (!groups.some((g) => g.id === current))
        choose((groups.find((g) => g.name === "General") || groups[0])?.id);
    },
    rooms,
  );
  submit(form, async () => {
    const body = text.value.trim(),
      id = current;
    if (!body) return;
    await read(db.from("messages").insert({ body, group_id: id }));
    if (id === current) {
      if (text.value.trim() === body) text.value = "";
      first = true;
      await load();
      text.focus();
    }
  });
}
