import path from 'node:path';

// Hooks send absolute paths, which carry the developer's home directory. Premise stores only
// paths relative to the repo root (STRICT 3, 16.3), and refuses anything outside it.

export class PathOutsideRepo extends Error {}

const MAX_DEPTH = 12;

/** `/Users/x/proj/src/a.ts` with root `/Users/x/proj` → `src/a.ts`. */
export function toRepoPath(root: string, filePath: string): string {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(root, filePath);
  const rel = path.relative(path.resolve(root), path.resolve(abs));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new PathOutsideRepo('Path is outside the repository');
  }
  const posix = rel.split(path.sep).join('/');
  if (posix.split('/').length > MAX_DEPTH) throw new PathOutsideRepo('Path is too deep');
  return posix;
}

// The repo roots each member's hooks have reported (their `cwd`), newest last. Kept in memory
// only: an absolute root names the developer's home directory, which is never stored (STRICT 3).
const roots = new Map<string, string[]>();
const MAX_ROOTS = 20;

type Member = { teamId: string; memberId: string };
const keyOf = (who: Member) => `${who.teamId}/${who.memberId}`;

export function rememberRoot(who: Member, cwd: unknown): void {
  if (typeof cwd !== 'string' || cwd.length > 500 || !path.isAbsolute(cwd)) return;
  const root = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!root) return;
  const list = (roots.get(keyOf(who)) ?? []).filter((r) => r !== root);
  list.push(root);
  roots.set(keyOf(who), list.slice(-MAX_ROOTS));
}

export function rootsOf(who: Member): string[] {
  return roots.get(keyOf(who)) ?? [];
}

/**
 * A path an agent sent to a tool, made repo-relative. An absolute path has the longest known
 * repo root stripped from it; only when no root contains it is the root guessed from the first
 * known top-level folder, which goes wrong for a checkout under a folder named like one.
 */
export function normalisePath(p: string, knownRoots: readonly string[] = []): string {
  const clean = p.replace(/\\/g, '/').replace(/^\.\//, '');
  if (clean.split('/').includes('..')) throw new PathOutsideRepo('Path must stay inside the repository');
  if (!clean.startsWith('/')) return clean;
  const root = knownRoots.filter((r) => clean.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0];
  if (root) return toRepoPath(root, clean);
  const parts = clean.split('/').filter(Boolean);
  const top = ['src', 'test', 'tests', 'lib', 'app', 'apps', 'packages', 'scripts', 'docs'];
  const i = parts.findIndex((s) => top.includes(s));
  if (i === -1) throw new PathOutsideRepo('Give the path relative to the repository root');
  return parts.slice(i).join('/');
}

/** Every folder above a file, nearest first: `src/wallet/a.ts` → [`src/wallet`, `src`, `.`]. */
export function foldersAbove(repoPath: string): string[] {
  const parts = repoPath.split('/').slice(0, -1);
  const out: string[] = [];
  for (let i = parts.length; i > 0; i--) out.push(parts.slice(0, i).join('/'));
  out.push('.');
  return out;
}

/** The folder a file or folder sits in: `src/wallet/a.ts` → `src/wallet`; `src` → `.`. */
export function parentOf(repoPath: string): string {
  const i = repoPath.lastIndexOf('/');
  return i === -1 ? '.' : repoPath.slice(0, i);
}
