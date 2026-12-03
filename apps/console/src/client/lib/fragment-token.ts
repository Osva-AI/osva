/** Reads a one-time token from the URL fragment without persisting it. */
export function readFragmentToken(hashValue: string): string {
  const hash = hashValue.startsWith("#") ? hashValue.slice(1) : hashValue;
  const params = new URLSearchParams(hash);
  return params.get("token")?.trim() ?? "";
}

/** Removes token material from the visible URL after it has been captured in memory. */
export function clearFragmentTokenFromHistory(): void {
  if (typeof window === "undefined") {
    return;
  }
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", `${pathname}${search}`);
}
