import {
  db,
  read,
  button,
  actions,
  el,
  row,
  label,
  input,
  save,
  submit,
  modal,
  toast,
  attempt,
} from "./supabase.js";

const money = (paisa) =>
  "NPR " +
  (paisa / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const day = (value) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kathmandu" }).format(
    new Date(value),
  );

async function all(table, columns, key) {
  const rows = [];
  while (true) {
    const page = await read(
      db
        .from(table)
        .select(columns)
        .order(key)
        .range(rows.length, rows.length + 499),
    );
    if (!page.length) return rows;
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}

export function calculate(jobs, expenses, from, to) {
  const lines = [];
  let cash = 0,
    esewa = 0,
    outstanding = 0,
    spent = 0,
    missing = 0;
  let jobCount = 0,
    pages = 0;
  const within = (d) => (!from || d >= from) && (!to || d <= to);
  for (const job of jobs) {
    const paid = Array.isArray(job.receipts) ? job.receipts[0] : job.receipts;
    const date = day(paid?.confirmed_at || job.created_at);
    if (!within(date) || (!paid && job.status === "Rejected")) continue;
    jobCount++;
    pages += (job.pages_per_copy || 0) * (job.copies || 0);
    const amount = job.price_npr == null ? null : job.price_npr * 100;
    if (amount === null) missing++;
    else if (!paid) outstanding += amount;
    else if (job.payment_method === "eSewa") esewa += amount;
    else cash += amount;
    lines.push({
      date,
      description:
        (job.profiles?.full_name || "Unknown requester") +
        " · Print " +
        job.id.slice(0, 8),
      type: paid ? job.payment_method : "Unpaid",
      amount,
    });
  }
  for (const expense of expenses) {
    if (!within(expense.spent_on)) continue;
    spent += expense.amount_paisa;
    lines.push({
      date: expense.spent_on,
      description: expense.description,
      type: "Expense",
      amount: expense.amount_paisa,
    });
  }
  lines.sort((a, b) => b.date.localeCompare(a.date));
  return {
    lines,
    missing,
    summary: "Print jobs: " + jobCount + " · Pages including copies: " + pages,
    totals: {
      "Total priced": cash + esewa + outstanding,
      Cash: cash,
      eSewa: esewa,
      "Total received": cash + esewa,
      Unpaid: outstanding,
      Expenses: spent,
      "Net balance": cash + esewa - spent,
    },
  };
}

async function exportPDF(report, period) {
  const { PDFDocument } =
    await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const pdf = await PDFDocument.create();
  // Render with the browser's fonts so Nepali descriptions retain their shaping.
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext("2d");
  function write(value, x, y, size = 24, bold = false, right = false) {
    ctx.font = (bold ? "bold " : "") + size + "px system-ui";
    ctx.textAlign = right ? "right" : "left";
    ctx.fillText(value, x, y);
  }
  let y;
  function start() {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1240, 1754);
    ctx.fillStyle = "#162235";
    write("Saathi · Printing statement", 70, 90, 42, true);
    write(period + " · Nepal time", 70, 142);
    write("Page " + (pdf.getPageCount() + 1), 1170, 90, 22, false, true);
    y = 205;
    if (!pdf.getPageCount()) {
      write(report.summary, 70, y, 24, true);
      y += 48;
      for (const [name, value] of Object.entries(report.totals)) {
        write(name, 70, y, 24, true);
        write(money(value), 1170, y, 24, true, true);
        y += 43;
      }
      if (report.missing) {
        write(report.missing + " unpriced jobs excluded from totals", 70, y);
        y += 45;
      }
    }
    ctx.fillStyle = "#005cbb";
    for (const [text, x] of [
      ["Date", 70],
      ["Description", 265],
      ["Type", 770],
      ["Amount", 1170],
    ])
      write(text, x, y, 23, true, x === 1170);
    ctx.fillStyle = "#162235";
    y += 54;
  }
  async function finish() {
    const png = await pdf.embedPng(canvas.toDataURL("image/png"));
    pdf
      .addPage([595, 842])
      .drawImage(png, { x: 0, y: 0, width: 595, height: 842 });
  }
  start();
  for (const line of report.lines) {
    const parts = [""];
    ctx.font = "24px system-ui";
    for (const char of line.description.replace(/\s+/g, " ")) {
      if (ctx.measureText(parts.at(-1) + char).width > 470) parts.push("");
      parts[parts.length - 1] += char;
    }
    if (y + parts.length * 36 > 1680) {
      await finish();
      start();
    }
    write(line.date, 70, y);
    write(line.type, 770, y);
    write(
      line.amount === null ? "Unpriced" : money(line.amount),
      1170,
      y,
      24,
      false,
      true,
    );
    for (const part of parts) {
      write(part, 265, y);
      y += 36;
    }
    y += 16;
  }
  await finish();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([await pdf.save()], { type: "application/pdf" }),
  );
  link.download = "Saathi-statement-" + day(Date.now()) + ".pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function addExpense(reload) {
  const dialog = modal("Add expense");
  const date = input("date"),
    description = input("text", 100),
    amount = input("number");
  date.value = day(Date.now());
  Object.assign(amount, { min: 0.01, max: 21474836.47, step: 0.01 });
  const form = el(
    "form",
    "",
    label("Date", date),
    label("Description", description),
    label("Amount (NPR)", amount),
    save("Record expense"),
  );
  dialog.append(form);
  submit(form, async () => {
    if (!description.value.trim()) throw Error("Enter a description.");
    const paisa = Math.round(Number(amount.value) * 100);
    if (!confirm("Record " + money(paisa) + " for " + description.value + "?"))
      return;
    await read(
      db.from("print_expenses").insert({
        spent_on: date.value,
        description: description.value.trim(),
        amount_paisa: paisa,
      }),
    );
    dialog.close();
    toast("Expense recorded");
    reload();
  });
}

function uploadQR() {
  const dialog = modal("School eSewa QR");
  const file = input("file"),
    image = el("img", "payment-qr");
  file.accept = "image/png";
  image.hidden = true;
  image.alt = "Selected QR preview";
  let preview;
  dialog.addEventListener("close", () => {
    if (preview) URL.revokeObjectURL(preview);
  });
  file.onchange = () => {
    if (preview) URL.revokeObjectURL(preview);
    const selected = file.files[0];
    image.hidden = !selected;
    if (selected) image.src = preview = URL.createObjectURL(selected);
  };
  const form = el(
    "form",
    "",
    label("Approved school QR · PNG up to 2 MB", file),
    image,
    save("Save QR"),
  );
  dialog.append(form);
  submit(form, async () => {
    const selected = file.files[0];
    if (selected.size > 2097152 || selected.type !== "image/png")
      throw Error("Choose a PNG up to 2 MB.");
    await image.decode();
    if (
      !confirm(
        "Have you checked the QR recipient? This replaces the school QR for all students.",
      )
    )
      return;
    await read(
      db.storage
        .from("school-payments")
        .upload("esewa.png", selected, { upsert: true, cacheControl: "0" }),
    );
    dialog.close();
    toast("School QR saved");
  });
}

export function statements(view) {
  const from = input("date", 10, false),
    to = input("date", 10, false),
    content = el("div", "stack");
  let jobs = [],
    expenses = [],
    report,
    period,
    revision = 0;
  const download = button(
    "Export PDF",
    () => exportPDF(report, period),
    "primary",
  );
  function render() {
    download.disabled = true;
    if (from.value && to.value && from.value > to.value) {
      content.replaceChildren(
        el("p", "error", "End date must follow the start date."),
      );
      return;
    }
    report = calculate(jobs, expenses, from.value, to.value);
    period = (from.value || "Beginning") + " to " + (to.value || "latest");
    const stats = el("div", "grid stats");
    for (const [name, value] of Object.entries(report.totals))
      stats.append(
        el(
          "div",
          "card",
          el("small", "", name),
          el("strong", "", money(value)),
        ),
      );
    content.replaceChildren(
      el("b", "", report.summary),
      stats,
      el(
        "p",
        "",
        "Receipts use payment dates. Unpaid jobs use request dates. All dates use Nepal time.",
      ),
    );
    if (report.missing)
      content.append(
        el(
          "p",
          "error",
          report.missing + " unpriced jobs excluded from totals.",
        ),
      );
    if (!report.lines.length)
      content.append(el("p", "card", "No entries in this period."));
    for (const line of report.lines)
      content.append(
        el(
          "article",
          "",
          row(el("b", "", line.description), el("span", "tag", line.type)),
          row(
            el("time", "", line.date),
            el("b", "", line.amount === null ? "Unpriced" : money(line.amount)),
          ),
        ),
      );
    download.disabled = false;
  }
  function load() {
    const version = ++revision;
    download.disabled = true;
    content.replaceChildren(el("p", "", "Loading statement…"));
    from.disabled = to.disabled = true;
    return attempt(async () => {
      try {
        const result = await Promise.all([
          all(
            "print_requests",
            "id,created_at,status,pages_per_copy,copies,price_npr,payment_method,profiles(full_name),receipts(confirmed_at)",
            "id",
          ),
          all("print_expenses", "id,description,spent_on,amount_paisa", "id"),
        ]);
        if (version !== revision) return;
        [jobs, expenses] = result;
        from.disabled = to.disabled = false;
        render();
      } catch (error) {
        if (version === revision)
          content.replaceChildren(el("p", "error", error.message));
      }
    });
  }
  from.onchange = to.onchange = render;
  view.append(
    row(el("h2", "", "Printing statement"), download),
    actions(
      label("From", from),
      label("To", to),
      button("Refresh", load),
      button("Add expense", () => addExpense(load)),
      button("School eSewa QR", uploadQR),
    ),
    content,
  );
  return load;
}
