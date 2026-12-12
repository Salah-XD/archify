// Font-stack hygiene shared by inference and export.

/** Split a font-family list on top-level commas (quotes respected). */
export function splitStack(stack: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  for (const ch of stack) {
    if (q) { cur += ch; if (ch === q) q = null; }
    else if (ch === '"' || ch === "'") { q = ch; cur += ch; }
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

const unquote = (f: string) => f.replace(/^(["'])(.*)\1$/, '$2');
const HASHED = /^__(.+?)_[0-9a-f]{5,8}$/i;
const HASHED_FALLBACK = /^__.+_Fallback_[0-9a-f]{5,8}$/i;

/**
 * next/font emits private hashed families ('__Inter_aaf875') that exist only on
 * that site. Map them to the readable family name and drop the generated
 * '__X_Fallback_hash' entries.
 */
export function cleanStack(stack: string): string {
  const parts: string[] = [];
  for (const p of splitStack(stack)) {
    const bare = unquote(p);
    if (HASHED_FALLBACK.test(bare)) continue;
    const m = HASHED.exec(bare);
    if (m) {
      const name = m[1].replace(/_/g, ' ');
      parts.push(/\s/.test(name) ? `"${name}"` : name);
    } else parts.push(p);
  }
  return parts.join(', ');
}

const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji|fangsong)$/i;
export type FontRole = 'sans' | 'serif' | 'mono';
const ROLE_GENERIC: Record<FontRole, string> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' };

/** Family names for export: cleaned, and always ending in a generic. */
export function exportFamilies(stack: string, role: FontRole): string[] {
  const parts = splitStack(cleanStack(stack));
  if (!parts.some((p) => GENERIC.test(unquote(p)))) parts.push(ROLE_GENERIC[role] ?? 'sans-serif');
  return parts;
}
