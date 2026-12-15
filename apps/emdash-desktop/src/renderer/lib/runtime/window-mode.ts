/** Whether this window shows only the overview (opened with `?overview=1`) instead of the app. */
export const IS_OVERVIEW_WINDOW =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('overview') === '1';
