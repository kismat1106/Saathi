import { db, read, el, modal, button, actions, refresh } from "./supabase.js";

async function prepare(job, pass) {
  const path = job.material_path || job.file_path;
  const bucket = job.material_path ? "assignments" : "print-files";
  const file = await read(db.storage.from(bucket).download(path));
  if (/\.(png|jpg)$/i.test(path)) {
    const type = path.endsWith(".png") ? "image/png" : "image/jpeg";
    return file.slice(0, file.size, type);
  }
  if (pass === "all") return file.slice(0, file.size, "application/pdf");
  const { PDFDocument } =
    await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const source = await PDFDocument.load(await file.arrayBuffer());
  const pages = source
    .getPageIndices()
    .filter((index) => index % 2 === (pass === "odd" ? 0 : 1));
  if (!pages.length) throw Error("This document has no even pages.");
  const result = await PDFDocument.create();
  for (const page of await result.copyPages(source, pages))
    result.addPage(page);
  return new Blob([await result.save()], { type: "application/pdf" });
}

async function printJob(job, pass) {
  const dialog = modal("Print · " + pass + " pages");
  const progress = el("p", "", "Preparing document…");
  dialog.append(progress);
  try {
    const file = await prepare(job, pass);
    if (!dialog.open) return;
    const url = URL.createObjectURL(file);
    dialog.addEventListener("close", () => URL.revokeObjectURL(url), {
      once: true,
    });
    const frame = el("iframe", "print-preview");
    frame.title = "Print preview";
    const image = file.type.startsWith("image/");
    const open = el("a", "", "Open file");
    Object.assign(open, { href: url, target: "_blank", rel: "noopener" });
    function print() {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        progress.textContent =
          "Use Open file and print from your device’s viewer.";
      }
    }
    const repeat = button("Print again", print);
    repeat.disabled = true;
    frame.onload = async () => {
      if (image) {
        const img = frame.contentDocument.createElement("img");
        img.style.cssText = "width:100%;height:95vh;object-fit:contain";
        img.src = url;
        frame.contentDocument.body.append(img);
        try {
          await img.decode();
        } catch {
          progress.textContent = "Image could not be opened.";
          return;
        }
      }
      if (!dialog.open) return;
      repeat.disabled = false;
      progress.textContent = "If the print dialog didn’t open, use Open file.";
      print();
    };
    const settings = [
      job.copies + " × " + job.page_size,
      job.color_mode,
      pass === "all" ? job.sides : "Single-sided",
    ];
    dialog.append(el("b", "", settings.join(" · ")), actions(repeat, open));
    if (image) frame.srcdoc = "<!doctype html><body></body>";
    else frame.src = url;
    dialog.append(frame);
    if (job.status === "Pending") {
      await read(
        db
          .from("print_requests")
          .update({ status: "Printing" })
          .eq("id", job.id)
          .eq("status", "Pending"),
      );
      refresh("print_requests");
    }
  } catch (error) {
    progress.textContent = error.message;
  }
}

export function printActions(job) {
  const bar = actions(
    button("Print all", () => printJob(job, "all"), "primary"),
  );
  if (
    job.sides === "Double-sided" &&
    /\.pdf$/i.test(job.material_path || job.file_path)
  ) {
    bar.append(
      button("Even pages", () => printJob(job, "even")),
      button("Odd pages", () => printJob(job, "odd")),
    );
  }
  return bar;
}
