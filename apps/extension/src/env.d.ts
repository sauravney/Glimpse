/** API base URL, injected at build time from GLIMPSE_API_URL. */
declare const __API_BASE_URL__: string;

declare module '*.css?inline' {
  const css: string;
  export default css;
}
