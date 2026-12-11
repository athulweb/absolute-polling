(() => {
  if (location.pathname.startsWith("/admin")) return;
  fetch("/api/track", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}", keepalive: true }).catch(() => {});
})();