import { printActions } from "./printer.js";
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
function total(amount, detail) {
  return el(
    "div",
    "price",
    el("small", "", "TOTAL PRICE"),
    el("strong", "", amount === null ? "Price pending" : "NPR " + amount),
    el("small", "", detail),
  );
}

async function countPages(source) {
  if (!source.size || source.size > 10485760)
    throw Error("Select a file up to 10 MB.");
  if (["image/png", "image/jpeg"].includes(source.type)) return 1;
  const { PDFDocument } =
    await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const pdf = await PDFDocument.load(await source.arrayBuffer(), {
    updateMetadata: false,
  });
  const count = pdf.getPageCount();
  if (!count || count > 10000) throw Error("Unsupported page count.");
  return count;
}

async function loadQR(image) {
  const { data, error } = await db.storage
    .from("school-payments")
    .download("esewa.png");
  if (error || !data) return false;
  const url = URL.createObjectURL(data);
  try {
    image.src = url;
    await image.decode();
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function showQR(amount) {
  const dialog = modal("eSewa");
  const image = el("img", "payment-qr");
  image.alt = "School eSewa payment QR";
  loadQR(image)
    .catch(() => false)
    .then((ok) => {
      if (!ok)
        image.replaceWith(
          el("p", "error", "QR unavailable. Please choose Cash."),
        );
    });
  dialog.append(
    image,
    total(amount, "Confirm the recipient and amount before paying."),
  );
}

export function printing(view, item) {
  const file = input("file", 80, false),
    link = input("url", 2048, false),
    copies = input("number"),
    color = select(["B&W", "Color"]),
    sides = select(["Single-sided", "Double-sided"]),
    size = select(["A4", "A3", "Letter"]),
    notes = input("textarea", 1000, false);
  let pages = null,
    revision = 0;
  const quote = el("output", "");
  quote.setAttribute("aria-live", "polite");
  const method = select(["Cash", "eSewa"]);
  const qrOption = method.options[1];
  qrOption.disabled = true;
  const qr = new Image();
  const qrHint = el(
    "small",
    "",
    "eSewa requires the school QR and a calculated total.",
  );
  const amount = () => Math.ceil((pages * Number(copies.value)) / 3) * 10;
  function updateQuote() {
    const valid = pages && copies.validity.valid;
    qrOption.disabled = !(valid && qr.naturalWidth);
    if (qrOption.disabled) method.value = "Cash";
    qrHint.hidden = !qrOption.disabled;
    quote.replaceChildren(
      total(
        valid ? amount() : null,
        pages
          ? pages +
              " pages × " +
              (copies.value || "–") +
              " copies · NPR 10 per 3 pages, rounded up"
          : link.value
            ? "Shared links need a price check at pickup."
            : "Choose a document to calculate the price.",
      ),
    );
  }
  if (state.school) {
    loadQR(qr)
      .then((ok) => {
        if (ok) updateQuote();
      })
      .catch(() => {
        qrHint.hidden = false;
      });
  }
  method.onchange = () => {
    if (method.value === "eSewa") showQR(amount());
  };
  async function inspect() {
    const version = ++revision;
    pages = null;
    updateQuote();
    if (!item && !file.files.length) return;
    quote.textContent = "Counting pages…";
    try {
      const source = item
        ? await read(db.storage.from("assignments").download(item.pdf_path))
        : file.files[0];
      const count = await countPages(source);
      if (version === revision) {
        pages = count;
        updateQuote();
      }
    } catch {
      if (version === revision)
        quote.replaceChildren(
          el(
            "p",
            "error",
            "Unable to count pages. Try an unlocked PDF, JPEG or PNG up to 10 MB.",
          ),
        );
    }
  }
  copies.oninput = updateQuote;
  file.onchange = inspect;
  link.oninput = () => {
    if (!file.files.length) updateQuote();
  };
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

      label("Ink", color),
      label("Sides", sides),
      label("Page size", size),
    ),
    quote,
    ...(state.school ? [label("Payment method", method), qrHint] : []),
    label("Notes (optional)", notes),
    save("Submit print request"),
  );
  view.append(form);
  inspect();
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
    if ((item || source) && !pages)
      throw Error("Wait for a valid page count before submitting.");
    if (state.classWorkflow && pages) job.pages_per_copy = pages;
    if (state.school) job.payment_method = method.value;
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
    inspect();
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
        .select(
          "*" +
            (manage ? ",profiles(full_name,section)" : "") +
            (state.school ? ",receipts(confirmed_at)" : ""),
        )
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
          card.append(total(j.price_npr, j.pages_per_copy + " pages per copy"));
        if (j.payment_method) {
          const paid = Array.isArray(j.receipts)
            ? j.receipts.length > 0
            : !!j.receipts;
          const reference = String(j.id).slice(0, 8);
          const payment = actions(
            el(
              "span",
              "tag",
              j.payment_method +
                " · " +
                (paid ? "Payment received" : "Unpaid") +
                " · " +
                reference,
            ),
          );
          if (!paid && j.status !== "Rejected") {
            if (manage)
              payment.append(
                button("Confirm payment received", async () => {
                  if (
                    !confirm(
                      "Have you verified receipt of " +
                        (j.price_npr ? "NPR " + j.price_npr : "the print fee") +
                        " for " +
                        reference +
                        "?",
                    )
                  )
                    return;
                  await read(db.from("receipts").insert({ request_id: j.id }));
                  load();
                }),
              );
            else if (j.payment_method === "eSewa")
              payment.append(button("Show QR", () => showQR(j.price_npr)));
          }
          card.append(payment);
        }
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
          if (!j.link && !j.cleaned_at && j.status !== "Rejected")
            card.append(printActions(j));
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
