import React from 'react';
import { Home, Users, Wallet, User, Plus } from 'lucide-react';
import { ViewState } from '../types';

interface BottomNavProps {
    currentView: ViewState;
    onNavigate: (view: ViewState) => void;
    isMenuOpen: boolean;
    setIsMenuOpen: (open: boolean) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentView, onNavigate, isMenuOpen, setIsMenuOpen }) => {

    // Hide nav on specific screens that should be full screen or have their own flow
    if (currentView === 'login' || currentView === 'new-loan' || currentView === 'new-client' || currentView === 'edit-client' || currentView === 'user-notifications' || currentView === 'pix-key-form') return null;

    return (
        <>
            {/* Overlay for FAB Menu */}
            {isMenuOpen && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity"
                    onClick={() => setIsMenuOpen(false)}
                ></div>
            )}

            {/* FAB Menu */}
            <div
                aria-hidden={!isMenuOpen}
                className={`fixed bottom-28 left-1/2 -translate-x-1/2 z-40 flex flex-row gap-3 w-[min(90vw,400px)] transition-[opacity,transform] duration-200 ${isMenuOpen ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-10 scale-90 pointer-events-none'}`}
            >
                <button
                    type="button"
                    tabIndex={isMenuOpen ? 0 : -1}
                    onClick={() => { setIsMenuOpen(false); onNavigate('new-loan'); }}
                    className="flex-1 flex flex-row items-center justify-center gap-2 bg-white text-primary px-3 py-3 rounded-2xl shadow-2xl font-bold hover:bg-gray-50 active:scale-95 transition-[background-color,transform] border border-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/30"
                >
                    <Wallet className="w-5 h-5 text-secondary shrink-0" aria-hidden="true" />
                    <span className="text-[11px] leading-none whitespace-nowrap">Novo Empréstimo</span>
                </button>
                <button
                    type="button"
                    tabIndex={isMenuOpen ? 0 : -1}
                    onClick={() => { setIsMenuOpen(false); onNavigate('new-client'); }}
                    className="flex-1 flex flex-row items-center justify-center gap-2 bg-white text-primary px-3 py-3 rounded-2xl shadow-2xl font-bold hover:bg-gray-50 active:scale-95 transition-[background-color,transform] border border-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/30"
                >
                    <Users className="w-5 h-5 text-accent-blue shrink-0" aria-hidden="true" />
                    <span className="text-[11px] leading-none whitespace-nowrap">Novo Cliente</span>
                </button>
            </div>

            {/* Bottom Nav Bar */}
            <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 pt-2 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] z-50">
                <div className="flex justify-between items-center max-w-sm mx-auto">
                    <button
                        type="button"
                        aria-current={currentView === 'dashboard' ? 'page' : undefined}
                        onClick={() => onNavigate('dashboard')}
                        className={`flex flex-col items-center justify-center min-w-[52px] h-12 transition-colors rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/20 ${currentView === 'dashboard' ? 'text-primary' : 'text-gray-400 hover:text-primary'}`}
                    >
                        <div className={`mb-1 p-1.5 rounded-full transition-colors ${currentView === 'dashboard' ? 'bg-primary/10' : ''}`}>
                            <Home className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="text-[10px] font-medium">Início</span>
                    </button>

                    <button
                        type="button"
                        aria-current={currentView === 'clients' ? 'page' : undefined}
                        onClick={() => onNavigate('clients')}
                        className={`flex flex-col items-center justify-center min-w-[52px] h-12 transition-colors rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/20 ${currentView === 'clients' ? 'text-primary' : 'text-gray-400 hover:text-primary'}`}
                    >
                        <div className={`mb-1 p-1.5 rounded-full transition-colors ${currentView === 'clients' ? 'bg-primary/10' : ''}`}>
                            <Users className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="text-[10px] font-medium">Clientes</span>
                    </button>

                    {/* FAB Trigger */}
                    <button
                        type="button"
                        aria-label={isMenuOpen ? 'Fechar menu rápido' : 'Abrir menu rápido'}
                        aria-expanded={isMenuOpen}
                        onClick={() => setIsMenuOpen(!isMenuOpen)}
                        className={`relative -top-5 bg-primary text-white w-14 h-14 rounded-full shadow-lg shadow-primary/40 flex items-center justify-center transform transition-[transform,background-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-gray-900 ${isMenuOpen ? 'rotate-45 bg-red-500' : 'active:scale-95 hover:scale-105'}`}
                    >
                        <Plus className="w-7 h-7" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        aria-current={currentView === 'loans' ? 'page' : undefined}
                        onClick={() => onNavigate('loans')}
                        className={`flex flex-col items-center justify-center min-w-[56px] h-12 transition-colors rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/20 ${currentView === 'loans' ? 'text-primary' : 'text-gray-400 hover:text-primary'}`}
                    >
                        <div className={`mb-1 p-1.5 rounded-full transition-colors ${currentView === 'loans' ? 'bg-primary/10' : ''}`}>
                            <Wallet className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="text-[10px] font-medium">Empréstimos</span>
                    </button>

                    <button
                        type="button"
                        aria-current={currentView === 'profile' ? 'page' : undefined}
                        onClick={() => onNavigate('profile')}
                        className={`flex flex-col items-center justify-center min-w-[52px] h-12 transition-colors rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/20 ${currentView === 'profile' ? 'text-primary' : 'text-gray-400 hover:text-primary'}`}
                    >
                        <div className={`mb-1 p-1.5 rounded-full transition-colors ${currentView === 'profile' ? 'bg-primary/10' : ''}`}>
                            <User className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="text-[10px] font-medium">Perfil</span>
                    </button>
                </div>
            </nav>
        </>
    );
};