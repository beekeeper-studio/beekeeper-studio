/**
 * URL of a file in a theme. The desktop app serves themes over the
 * `theme://` protocol; the browser build has no custom protocols, so it
 * sets `window.bksThemeBaseUrl` (e.g. `/theme`) and themes are fetched
 * over HTTP from the web engine instead.
 */
export function themeUrl(themeId: string, file = "style.css"): string {
  const base = typeof window !== "undefined" ? window.bksThemeBaseUrl : undefined;
  return base ? `${base}/${themeId}/${file}` : `theme://${themeId}/${file}`;
}
