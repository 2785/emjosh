/**
 * Whether this app instance is shown inside another Emjosh window (a remote computer's app in a
 * webview there). The remote control shim sets the flag; the embedded app then drops its own left
 * sidebar, because the hosting window's sidebar does that job.
 */
export function isEmbeddedInHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window as unknown as { __EMJOSH_EMBEDDED__?: boolean }).__EMJOSH_EMBEDDED__ === true
  );
}
