const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

function csrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith("taskflow_csrf="))
    ?.slice("taskflow_csrf=".length);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  const token = csrfToken();
  if (token && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRF-Token", token);
  }

  const response = await fetch(`${apiUrl}/api/v1${path}`, {
    ...options,
    method,
    headers,
    credentials: "include",
  });
  if (response.status === 204) {
    if (!response.ok) throw new Error("The request could not be completed.");
    return undefined as T;
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    if (
      typeof payload === "object"
      && payload !== null
      && "detail" in payload
      && typeof payload.detail === "string"
    ) {
      throw new Error(payload.detail);
    }
    throw new Error("The request could not be completed.");
  }
  return payload as T;
}

export function selectedOrganizationId(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem("taskflow:organization") ?? "";
}
