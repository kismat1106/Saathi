import {
  uploadId,
  state,
  modal,
  refresh,
  db,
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
  toast,
} from "./supabase.js";
const statuses = ["Pending", "Printing", "Printed", "Picked Up", "Rejected"];
const bucket = () => db.storage.from("print-files");
function safeLink(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Use a public HTTPS sharing link.");
  return url.href;
}
export function requestPrint(item) {
  const dialog = modal("Request Print");
  dialog.append(el("p", "", item.title + " · PDF"));
  printing(dialog, item);
}
export function printing(view, item) {
  const file = input("file", 80, false),
    link = input("url", 2048, false),
    copies = input("number"),
    color = select(["B&W", "Color"]),
    sides = select(["Single-sided", "Double-sided"]),
    size = select(["A4", "A3", "Letter"]),
    notes = input("textarea", 1000, false);
  const pages = input("number", 5, true);
  Object.assign(pages, { min: 1, max: 10000, step: 1 });
  const quote = el(
    "output",
    "",
    "Enter the number of pages to estimate the price.",
  );
  function updateQuote() {
    quote.textContent =
      pages.validity.valid && copies.validity.valid
        ? "Estimated total: NPR " +
          Math.ceil((+pages.value * +copies.value) / 3) * 10
        : "Enter the number of pages to estimate the price.";
  }
  pages.oninput = copies.oninput = updateQuote;
  file.accept = "application/pdf,image/jpeg,image/png";
  Object.assign(copies, { min: 1, max: 100, defaultValue: 1 });
  const form = el(
    "form",
    "card",
    ...(item
      ? []
      : [
          label("PDF, JPEG or PNG · up to 10 MB", file),
          label("Or paste an HTTPS sharing link", link),
        ]),
    el(
      "div",
      "grid",
      label("Copies", copies),
      ...(state.classWorkflow ? [label("Pages per copy", pages)] : []),
      label("Ink", color),
      label("Sides", sides),
      label("Page size", size),
    ),
    ...(state.classWorkflow ? [quote] : []),
    label("Notes (optional)", notes),
    save("Submit print request"),
  );
  view.append(form);
  if (!item) {
    view.append(el("h2", "", "My requests"));
    queue(view);
  }
  let uploaded;
  submit(form, async () => {
    const source = file.files[0];
    if (!item && !!source === !!link.value)
      throw Error("Choose one file or one link.");
    const job = {
      copies: +copies.value,
      color_mode: color.value,
      sides: sides.value,
      page_size: size.value,
      notes: notes.value.trim(),
    };
    if (state.classWorkflow) job.pages_per_copy = Number(pages.value);
    if (item) job.material_path = item.pdf_path;
    else if (source) {
      const ext = {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png",
      }[source.type];
      if (!ext || !source.size || source.size > 10485760)
        throw Error("Choose a PDF, JPEG or PNG up to 10 MB.");
      if (uploaded?.source !== source) {
        const path = state.me.id + "/" + uploadId() + "." + ext;
        await read(bucket().upload(path, source));
        uploaded = { source, path };
      }
      job.file_path = uploaded.path;
    } else job.link = safeLink(link.value);
    await read(db.from("print_requests").insert(job));
    uploaded = null;
    form.reset();
    updateQuote();
    toast("Request submitted");
    if (item) view.close();
    refresh("print_requests");
  });
}
export function queue(view, manage = false) {
  const filter = select(["All", ...statuses]),
    list = el("div", "stack");
  if (manage) view.append(label("Status", filter));
  view.append(list);
  const load = watch(
    "print_requests",
    () => {
      let query = db
        .from("print_requests")
        .select(manage ? "*, profiles(full_name,section)" : "*")
        .order("created_at", { ascending: false });
      if (!manage) query = query.eq("user_id", state.me.id);
      if (filter.value !== "All") query = query.eq("status", filter.value);
      return read(query);
    },
    (items) => {
      list.replaceChildren();
      if (!items.length)
        list.append(
          el(
            "p",
            "card",
            filter.value === "All"
              ? "No print requests yet."
              : "No requests match this status.",
          ),
        );
      for (const j of items) {
        const card = el(
          "article",
          "",
          row(el("span", "tag", j.status), date(j.created_at)),
        );
        if (manage)
          card.append(
            el("h2", "", j.profiles.full_name + " · " + j.profiles.section),
          );
        card.append(
          el(
            "p",
            "",
            [j.copies + " × " + j.page_size, j.color_mode, j.sides].join(" · "),
          ),
          el("p", "", j.notes || ""),
        );
        if (j.price_npr != null)
          card.append(
            el(
              "p",
              "",
              j.pages_per_copy + " pages per copy · NPR " + j.price_npr,
            ),
          );
        if (j.material_title) card.append(el("b", "", j.material_title));
        const controls = actions();
        if (j.link) {
          try {
            const href = safeLink(j.link);
            const a = el("a", "", "Open " + new URL(href).hostname);
            Object.assign(a, {
              href,
              target: "_blank",
              rel: "noopener noreferrer",
            });
            controls.append(a);
          } catch {
            controls.append("Invalid link");
          }
        } else if (j.cleaned_at) controls.append("File removed");
        else
          controls.append(
            button("Download file", async () => {
              const { signedUrl } = await read(
                (j.material_path
                  ? db.storage.from("assignments")
                  : bucket()
                ).createSignedUrl(j.material_path || j.file_path, 60, {
                  download: true,
                }),
              );
              location.assign(signedUrl);
            }),
          );
        if (manage) {
          const status = select(statuses, j.status);
          controls.append(
            label("Change status", status),
            button("Update", async () => {
              await update("print_requests", j.id, { status: status.value });
              toast("Status updated");
              load();
            }),
          );
          if (
            j.file_path &&
            !j.cleaned_at &&
            ["Picked Up", "Rejected"].includes(j.status)
          ) {
            controls.append(
              button(
                "Delete file & clean storage",
                async () => {
                  if (!confirm("Permanently remove this upload?")) return;
                  await read(bucket().remove([j.file_path]));
                  await read(db.rpc("mark_cleaned", { job_id: j.id }));
                  toast("File removed");
                  load();
                },
                "danger",
              ),
            );
          }
        }
        card.append(controls);
        list.append(card);
      }
    },
    list,
  );
  filter.onchange = load;
  return load;
}
