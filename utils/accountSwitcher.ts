export interface SavedAccount {
    id: string;
    email: string;
    name: string;
    access_token: string;
    refresh_token: string;
    last_used_at: number;
}

const STORAGE_KEY = 'agicred_saved_accounts';

export const getSavedAccounts = (): SavedAccount[] => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(a => a && a.id && a.email && a.refresh_token)
            .sort((a, b) => (b.last_used_at || 0) - (a.last_used_at || 0));
    } catch {
        return [];
    }
};

const saveAccounts = (list: SavedAccount[]) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
        // ignore storage quota errors
    }
};

export const upsertSavedAccount = (session: any, customName?: string) => {
    if (!session?.user?.id || !session?.user?.email || !session?.access_token || !session?.refresh_token) {
        return;
    }

    const list = getSavedAccounts();
    const existing = list.find(a => a.id === session.user.id);
    const derivedName =
        customName?.trim() ||
        session.user.user_metadata?.full_name?.trim() ||
        existing?.name ||
        session.user.email.split('@')[0];

    const updated: SavedAccount = {
        id: session.user.id,
        email: session.user.email,
        name: derivedName,
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        last_used_at: Date.now()
    };

    const next = [updated, ...list.filter(a => a.id !== session.user.id)];
    saveAccounts(next);
};

export const updateSavedAccountName = (userId: string, fullName?: string) => {
    if (!userId || !fullName?.trim()) return;
    const list = getSavedAccounts();
    const idx = list.findIndex(a => a.id === userId);
    if (idx === -1) return;
    if (list[idx].name === fullName.trim()) return;
    list[idx] = { ...list[idx], name: fullName.trim() };
    saveAccounts(list);
};

export const removeSavedAccount = (userId: string) => {
    if (!userId) return;
    const next = getSavedAccounts().filter(a => a.id !== userId);
    saveAccounts(next);
};
