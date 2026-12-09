let csrfToken = "";

export async function refreshCsrf() {
  const response = await fetch("/api/csrf/", { credentials: "same-origin" });
  const data = await response.json();
  csrfToken = data.csrfToken;
}

export async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== "string") {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(body);
  }
  if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) {
    if (!csrfToken) await refreshCsrf();
    headers.set("X-CSRFToken", csrfToken);
  }
  const response = await fetch(path, {
    ...options,
    method,
    body,
    headers,
    credentials: "same-origin",
  });
  const data =
    response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const validationMessage = Object.values(data)
      .flat(Infinity)
      .filter((item) => typeof item === "string")
      .join(" ");
    const error = new Error(
      data.error || data.detail || validationMessage || `Request failed (${response.status}).`,
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}
