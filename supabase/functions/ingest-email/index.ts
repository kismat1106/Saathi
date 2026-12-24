// HTTPS JSON relay. The shared secret is independent of project credentials.
Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("INGEST_SECRET");
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret)
    return new Response(null, { status: 401 });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  try {
    const decoder = new TextDecoder();
    let size = 0,
      raw = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32768) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      raw += decoder.decode(value, { stream: true });
    }
    const mail = JSON.parse(raw + decoder.decode());
    const title = mail?.subject?.trim(),
      body = mail?.text?.trim();
    if (
      typeof title !== "string" ||
      !title ||
      title.length > 150 ||
      typeof body !== "string" ||
      !body ||
      body.length > 6000
    )
      return new Response(null, { status: 422 });
    const messageId = mail?.message_id;
    if (
      messageId != null &&
      (typeof messageId !== "string" || !/^[a-f0-9]{1,64}$/.test(messageId))
    )
      return new Response(null, { status: 422 });
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const response = await fetch(
      Deno.env.get("SUPABASE_URL") +
        "/rest/v1/notices" +
        (messageId ? "?on_conflict=gmail_message_id" : ""),
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
          Prefer: messageId
            ? "resolution=ignore-duplicates,return=minimal"
            : "return=minimal",
        },
        body: JSON.stringify({
          ...(messageId ? { gmail_message_id: messageId } : {}),
          title,
          body,
          category: "General",
          source: "Webhook",
          status: "pending_review",
        }),
      },
    );
    return new Response(null, { status: response.ok ? 202 : 502 });
  } catch (error) {
    return new Response(null, {
      status:
        error instanceof SyntaxError || error instanceof TypeError ? 400 : 502,
    });
  }
});
