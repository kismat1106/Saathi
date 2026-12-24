self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = tabs.find((client) =>
        client.url.startsWith(self.registration.scope),
      );
      if (tab) await tab.focus();
      else await self.clients.openWindow(self.registration.scope);
    })(),
  );
});
