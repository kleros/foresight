/** Opens an https URL in a new tab once the user confirms leaving Foresight for its host. */
export function openExternalUrl(url: string): void {
  let host: string;
  try {
    ({ host } = new URL(url));
  } catch {
    return;
  }
  if (window.confirm(`This opens ${host}, outside Foresight. Continue?`)) {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
