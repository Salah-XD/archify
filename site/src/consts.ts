export const GITHUB_URL = 'https://github.com/Salah-XD/archify';
export const GLASSWATCH_URL = 'https://glasswatch.vercel.app/?utm_source=archify_site&utm_medium=web&utm_campaign=landing';
export const WEBSTORE_URL = 'https://chromewebstore.google.com/detail/nhangkbdjnopgkgklfdkpfgmendlckpe?utm_source=item-share-cb';

/**
 * Whether the Chrome Web Store listing is currently reachable.
 *
 * The listing was taken down on 2026-08-20 over an unused `scripting` permission
 * and reinstated on 2026-08-23 after the 0.2.1 resubmission was approved. Set this
 * to false if a listing ever goes down again: the hero and navbar fall back to
 * "Install from source", the hero explains why, and the footer drops its store
 * link — instead of sending every visitor to a removed-item page.
 */
export const WEBSTORE_AVAILABLE = true;

/** The README's load-unpacked instructions. */
export const INSTALL_URL = `${GITHUB_URL}#install`;
export const SITE_TITLE = 'Archify — Understand Software';
export const SITE_DESC = 'See components, APIs, libraries, and application behavior directly inside your browser.';
