export const GITHUB_URL = 'https://github.com/Salah-XD/archify';
export const GLASSWATCH_URL = 'https://glasswatch.vercel.app/?utm_source=archify_site&utm_medium=web&utm_campaign=landing';
export const WEBSTORE_URL = 'https://chromewebstore.google.com/detail/nhangkbdjnopgkgklfdkpfgmendlckpe?utm_source=item-share-cb';

/**
 * Whether the Chrome Web Store listing is currently reachable.
 *
 * The listing was taken down on 2026-08-20 over an unused `scripting` permission
 * (fixed in extension 0.2.1) and stays down until Google finishes reviewing the
 * resubmission. While this is false the site sends people to the source install
 * instead of a dead store page. Flip it back to true the moment the listing is
 * live again — that is the only change needed.
 */
export const WEBSTORE_AVAILABLE = false;

/** The README's load-unpacked instructions. */
export const INSTALL_URL = `${GITHUB_URL}#install`;
export const SITE_TITLE = 'Archify — Understand Software';
export const SITE_DESC = 'See components, APIs, libraries, and application behavior directly inside your browser.';
