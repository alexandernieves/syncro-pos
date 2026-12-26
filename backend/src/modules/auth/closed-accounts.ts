/**
 * People removed from a business keep their old session token until it expires. Each request
 * checks whether the account is still open and syncs its live role/permissions; the answer is
 * remembered for a minute so this costs at most one small query per person per minute.
 */
const TTL = 60_000;

export type CachedAccountState = {
  open: boolean;
  role?: string;
  permissions?: string[];
  branchIds?: string[];
};

const seen = new Map<string, CachedAccountState & { at: number }>();

export async function activeUserState(
  userId: string,
  lookup: (id: string) => Promise<{ role: string; permissions?: string[]; branchIds?: string[] } | null>,
): Promise<CachedAccountState> {
  const hit = seen.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const user = await lookup(userId).catch(() => undefined);
  if (user === undefined) return hit ?? { open: true }; // database hiccup: don't lock everybody out
  const state: CachedAccountState = {
    open: !!user && user.role !== 'deleted',
    role: user?.role,
    permissions: Array.isArray(user?.permissions) ? user.permissions : [],
    branchIds: Array.isArray(user?.branchIds) ? user.branchIds : [],
  };
  seen.set(userId, { ...state, at: Date.now() });
  return state;
}

export async function accountOpen(userId: string, lookup: (id: string) => Promise<{ role: string } | null>) {
  return (await activeUserState(userId, lookup)).open;
}

/** Right after removing someone: their next request is already refused. */
export function forgetUser(userId: string) {
  seen.set(userId, { open: false, at: Date.now() });
}

/** Right after editing a user's role or permissions: force reload on next request. */
export function invalidateUserCache(userId: string) {
  seen.delete(userId);
}
