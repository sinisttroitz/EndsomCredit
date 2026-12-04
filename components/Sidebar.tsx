import React from 'react';
import { Users, FileText, Settings, LogOut, PieChart, Calendar, ArrowLeftRight } from 'lucide-react';
import { ViewState } from '../types';

interface SidebarProps {
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
  onLogout: () => void;
  onOpenAccountSwitcher?: () => void;
  userEmail?: string;
  userName?: string;
  logo?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  onNavigate,
  onLogout,
  onOpenAccountSwitcher,
  userEmail,
  userName
}) => {
  const displayName = userName || userEmail?.split('@')[0] || 'Conta';
  const initials = displayName.substring(0, 2).toUpperCase();
  const menuItems = [
    { id: 'reports', label: 'Relatórios', icon: PieChart },
    { id: 'collection-calendar', label: 'Calendário', icon: Calendar },
    { id: 'clients', label: 'Clientes', icon: Users },
    { id: 'loans', label: 'Empréstimos', icon: FileText },
  ];

  return (
    <aside className="hidden md:flex flex-col w-[116px] shrink-0 bg-background-light h-dvh sticky top-0 p-4 z-50">
      <div className="flex-1 bg-[#1E1E24] rounded-[20px] flex flex-col items-center py-8 px-2 shadow-2xl border border-white/5 overflow-hidden">
        {/* Top Branding Icon */}
        <div className="mb-12">
          <img
            src="https://wjltsjvdcbrbsunpsqwz.supabase.co/storage/v1/object/public/system/favicon.webp"
            alt="AgiCred"
            width={40}
            height={40}
            className="w-10 h-10 rounded-lg object-contain"
          />
        </div>

        {/* Navigation Group */}
        <nav className="flex flex-col items-center gap-3 flex-1 w-full px-2">
          {menuItems.map((item) => {
            const isActive = currentView === item.id ||
              (item.id === 'clients' && ['new-client', 'client-details', 'edit-client', 'client-loans'].includes(currentView)) ||
              (item.id === 'loans' && ['new-loan', 'loan-details', 'interest-details'].includes(currentView));

            return (
              <button
                type="button"
                key={item.id}
                onClick={() => onNavigate(item.id as ViewState)}
                title={item.label}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`w-14 h-14 flex items-center justify-center rounded-2xl transition-colors duration-200 relative group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${isActive
                  ? 'bg-white text-black shadow-lg shadow-white/10'
                  : 'text-zinc-500 hover:text-white'
                  }`}
              >
                <item.icon className="w-6 h-6 relative z-10" />
                {!isActive && (
                  <div className="absolute inset-0 bg-white/5 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity"></div>
                )}

              </button>
            );
          })}
        </nav>

        {/* Bottom Group */}
        <div className="flex flex-col items-center gap-4 mt-auto pb-4">
          {onOpenAccountSwitcher && (
            <button
              type="button"
              onClick={onOpenAccountSwitcher}
              title={`Conta ativa: ${displayName} — Trocar de conta`}
              aria-label={`Trocar de conta (${displayName})`}
              className="relative w-11 h-11 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs flex items-center justify-center border border-white/10 transition-[background-color,transform] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <span>{initials}</span>
              <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white text-black flex items-center justify-center shadow-sm">
                <ArrowLeftRight className="w-2.5 h-2.5" aria-hidden="true" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            title="Configurações"
            aria-label="Configurações"
            aria-current={currentView === 'profile' || currentView === 'pix-key-form' ? 'page' : undefined}
            className={`transition-colors p-2 rounded-xl hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${(currentView === 'profile' || currentView === 'pix-key-form') ? 'text-white' : 'text-zinc-500 hover:text-white'}`}
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-14 h-14 bg-zinc-800 hover:bg-zinc-700 text-white rounded-[20px] flex items-center justify-center transition-[background-color,transform] shadow-lg active:scale-95 mt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            title="Sair"
            aria-label="Sair da conta"
          >
            <LogOut className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
};
