import React, { useEffect, useState } from 'react';
import { X, Check, Plus, Trash2, ArrowLeft, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { supabase } from '../supabaseClient';
import {
    SavedAccount,
    getSavedAccounts,
    upsertSavedAccount,
    removeSavedAccount
} from '../utils/accountSwitcher';

interface AccountSwitcherModalProps {
    isOpen: boolean;
    onClose: () => void;
    currentUserId?: string;
    onAccountSwitched: (newSession: any) => void;
}

export const AccountSwitcherModal: React.FC<AccountSwitcherModalProps> = ({
    isOpen,
    onClose,
    currentUserId,
    onAccountSwitched
}) => {
    const [accounts, setAccounts] = useState<SavedAccount[]>([]);
    const [mode, setMode] = useState<'list' | 'add' | 'reauth'>('list');
    const [reauthAccount, setReauthAccount] = useState<SavedAccount | null>(null);

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [switchingId, setSwitchingId] = useState<string | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        if (isOpen) {
            setAccounts(getSavedAccounts());
            setMode('list');
            setReauthAccount(null);
            setEmail('');
            setPassword('');
            setShowPassword(false);
            setErrorMsg(null);
            setSwitchingId(null);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const handleSelectAccount = async (acc: SavedAccount) => {
        if (acc.id === currentUserId) {
            onClose();
            return;
        }

        setSwitchingId(acc.id);
        setErrorMsg(null);

        try {
            const { data, error } = await supabase.auth.setSession({
                access_token: acc.access_token,
                refresh_token: acc.refresh_token
            });

            if (error || !data?.session) {
                setReauthAccount(acc);
                setEmail(acc.email);
                setPassword('');
                setMode('reauth');
                setErrorMsg('Sessão expirada neste aparelho. Digite a senha para entrar.');
                return;
            }

            upsertSavedAccount(data.session, acc.name);
            onAccountSwitched(data.session);
            onClose();
        } catch {
            setReauthAccount(acc);
            setEmail(acc.email);
            setPassword('');
            setMode('reauth');
            setErrorMsg('Não foi possível restaurar a sessão. Digite a senha para continuar.');
        } finally {
            setSwitchingId(null);
        }
    };

    const handlePasswordLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email.trim() || !password) return;

        setSubmitting(true);
        setErrorMsg(null);

        try {
            const { data, error } = await supabase.auth.signInWithPassword({
                email: email.trim(),
                password
            });

            if (error || !data?.session) {
                throw new Error(error?.message || 'E-mail ou senha inválidos.');
            }

            upsertSavedAccount(data.session);
            try {
                localStorage.setItem('agicred_saved_email', email.trim());
            } catch {
                // ignore
            }
            onAccountSwitched(data.session);
            onClose();
        } catch (err: any) {
            setErrorMsg(err?.message || 'Erro ao entrar na conta.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleRemove = (e: React.MouseEvent, acc: SavedAccount) => {
        e.stopPropagation();
        if (acc.id === currentUserId) return;
        removeSavedAccount(acc.id);
        setAccounts(getSavedAccounts());
    };

    return (
        <div role="dialog" aria-modal="true" aria-label="Trocar de conta" className="fixed inset-0 z-[160] flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150 overscroll-contain">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose}></div>

            <div className="relative bg-white border border-gray-200/80 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200 pb-[env(safe-area-inset-bottom)]">
                {/* Handle bar on mobile */}
                <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                    <div className="w-9 h-1 rounded-full bg-gray-200 dark:bg-gray-700" />
                </div>

                {/* Header */}
                <div className="px-5 py-3.5 border-b border-gray-100 dark:border-white/5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        {mode !== 'list' && (
                            <button
                                type="button"
                                onClick={() => { setMode('list'); setErrorMsg(null); }}
                                className="p-1 -ml-1 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                            >
                                <ArrowLeft className="w-4 h-4" />
                            </button>
                        )}
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                            {mode === 'list' ? 'Trocar de conta' : mode === 'reauth' ? 'Confirmar senha' : 'Adicionar conta'}
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Content */}
                <div className="p-4">
                    {mode === 'list' ? (
                        <div className="space-y-2">
                            {accounts.map((acc) => {
                                const isActive = acc.id === currentUserId;
                                const isSwitching = switchingId === acc.id;
                                const initials = (acc.name || acc.email).substring(0, 2).toUpperCase();

                                return (
                                    <div
                                        key={acc.id}
                                        onClick={() => !switchingId && handleSelectAccount(acc)}
                                        className={`w-full p-3 rounded-2xl border flex items-center justify-between gap-3 transition-all cursor-pointer ${
                                            isActive
                                                ? 'bg-gray-50 dark:bg-white/[0.04] border-gray-300 dark:border-white/20'
                                                : 'bg-white dark:bg-transparent border-gray-100 dark:border-white/5 hover:bg-gray-50 dark:hover:bg-white/[0.03]'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                                isActive
                                                    ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                                                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                                            }`}>
                                                {initials}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                                    {acc.name}
                                                </p>
                                                <p className="text-[11px] text-gray-400 truncate">
                                                    {acc.email}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {isSwitching ? (
                                                <div className="w-4 h-4 border-2 border-gray-300 border-t-gray-900 dark:border-t-white rounded-full animate-spin" />
                                            ) : isActive ? (
                                                <span className="w-6 h-6 rounded-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 flex items-center justify-center">
                                                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={(e) => handleRemove(e, acc)}
                                                    title="Remover deste aparelho"
                                                    className="p-1.5 text-gray-300 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                            <button
                                type="button"
                                onClick={() => {
                                    setEmail('');
                                    setPassword('');
                                    setErrorMsg(null);
                                    setMode('add');
                                }}
                                className="w-full mt-2 p-3 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 flex items-center gap-3 text-left transition-colors cursor-pointer group"
                            >
                                <div className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-600 dark:text-gray-300 group-hover:bg-gray-200 dark:group-hover:bg-gray-700 transition-colors shrink-0">
                                    <Plus className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-gray-900 dark:text-white">Adicionar outra conta</p>
                                    <p className="text-[11px] text-gray-400">Fazer login sem sair da conta atual</p>
                                </div>
                            </button>
                        </div>
                    ) : (
                        <form onSubmit={handlePasswordLogin} className="space-y-3">
                            {mode === 'reauth' && reauthAccount && (
                                <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200/70 dark:border-white/5">
                                    <div className="w-9 h-9 rounded-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 flex items-center justify-center text-xs font-bold shrink-0">
                                        {reauthAccount.name.substring(0, 2).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{reauthAccount.name}</p>
                                        <p className="text-[11px] text-gray-400 truncate">{reauthAccount.email}</p>
                                    </div>
                                </div>
                            )}

                            {errorMsg && (
                                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/40 text-xs text-red-600 dark:text-red-400 font-medium">
                                    {errorMsg}
                                </div>
                            )}

                            {mode === 'add' && (
                                <div>
                                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1 block">E-mail</label>
                                    <div className="relative">
                                        <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="email"
                                            value={email}
                                            onChange={e => setEmail(e.target.value)}
                                            placeholder="email@exemplo.com"
                                            autoComplete="email"
                                            required
                                            autoFocus
                                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-gray-900/10 dark:focus:ring-white/10"
                                        />
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1 block">Senha</label>
                                <div className="relative">
                                    <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        onChange={e => setPassword(e.target.value)}
                                        placeholder="Digite a senha"
                                        autoComplete="current-password"
                                        required
                                        autoFocus={mode === 'reauth'}
                                        className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-gray-900/10 dark:focus:ring-white/10"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(v => !v)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                                    >
                                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={submitting}
                                className="w-full py-3 rounded-xl bg-gray-900 hover:bg-black dark:bg-white dark:hover:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold transition-all disabled:opacity-60 cursor-pointer"
                            >
                                {submitting ? 'Entrando...' : 'Entrar e Salvar Conta'}
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};
