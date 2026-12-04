/** Opens an https URL in a new tab once the user confirms leaving Foresight for its host. */
export function openExternalUrl(url: string): void {
  const { host } = new URL(url);
  if (window.confirm(`This opens ${host}, outside Foresight. Continue?`)) {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
