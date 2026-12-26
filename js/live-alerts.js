import { db, read, refresh, state, admin } from "./supabase.js";
import { notify } from "./notifications.js";

export function liveAlerts() {
  const feeds = [
    [
      "messages",
      "id,created_at,sender_id",
      "created_at",
      (r) => (r.sender_id !== state.me.id ? "New chat message" : null),
    ],
    [
      "notices",
      "id,created_at,status",
      "created_at",
      (r) =>
        r.status === "published"
          ? "Check Notices for updates"
          : admin() && r.status === "pending_review"
            ? "New notice awaiting review"
            : null,
    ],
    [
      "print_requests",
      "id,created_at,status,user_id",
      "created_at",
      (r, prior) =>
        r.user_id === state.me.id
          ? prior
            ? "Your print request was updated"
            : null
          : admin() && !prior
            ? "New print request"
            : null,
    ],
  ];
  if (!state.legacy)
    feeds.push([
      "assignments",
      "id,created_at",
      "created_at",
      () => "New assignment",
    ]);
  if (state.school)
    feeds.push(
      [
        "school_posts",
        "id,created_at,board",
        "created_at",
        (r) => r.board + " announcement",
      ],
      [
        "receipts",
        "request_id,confirmed_at",
        "confirmed_at",
        () => "Payment received",
      ],
    );
  if (state.legacy) feeds.splice(1, 1);
  const snapshots = new Map();
  const announced = new Map();
  const fingerprint = (table, row) =>
    [table, row.id ?? row.request_id, row.status ?? ""].join(":");
  const messages = (table, row, previous) => {
    const feed = feeds.find(([name]) => name === table);
    if (
      !feed ||
      (previous && fingerprint(table, previous) === fingerprint(table, row))
    )
      return;
    if (
      table === "print_requests" &&
      previous &&
      previous.status === row.status
    )
      return;
    const message = feed[3](row, previous);
    if (!message) return;
    const key = fingerprint(table, row);
    if (announced.has(key)) return;
    announced.set(key, true);
    if (announced.size > 1024) announced.delete(announced.keys().next().value);
    return message;
  };
  function deliver(table, row, prior) {
    const message = messages(table, row, prior);
    if (message) notify(message);
  }
  let working = false;
  async function poll() {
    if (working) return;
    working = true;
    try {
      const changes = [];
      await Promise.allSettled(
        feeds.map(async ([table, columns, order]) => {
          const rows = await read(
            db
              .from(table)
              .select(columns)
              .order(order, { ascending: false })
              .limit(100),
          );
          const before = snapshots.get(table);
          const after = new Map(rows.map((r) => [r.id ?? r.request_id, r]));
          snapshots.set(table, after);
          if (!before) return;
          for (const [id, row] of after) {
            const msg = messages(table, row, before.get(id));
            if (msg) {
              changes.push(msg);
              refresh(table === "receipts" ? "print_requests" : table);
            }
          }
        }),
      );
      if (changes.length)
        notify(
          changes.length === 1
            ? changes[0]
            : changes.length + " new Saathi updates",
        );
    } finally {
      working = false;
    }
  }
  poll();
  setInterval(poll, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) poll();
  });
  return (table, event, row, old) => {
    if (event !== "INSERT" && event !== "UPDATE") return;
    if (event === "UPDATE" && !["notices", "print_requests"].includes(table))
      return;
    const before = snapshots.get(table)?.get(row.id);
    if (event === "UPDATE" && table === "notices" && row.status !== "published")
      return;
    deliver(table, row, event === "UPDATE" ? (before ?? old ?? {}) : null);
  };
}
