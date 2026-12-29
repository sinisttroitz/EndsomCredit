import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Search, Plus, Minus, Check, AlertTriangle, DollarSign, TrendingUp, Layers, Copy, Share2, Image as ImageIcon } from 'lucide-react';
import html2canvas from 'html2canvas';
import { supabase } from '../supabaseClient';
import { Client } from '../types';
import { isNationalHoliday } from '../utils/loanUtils';
import { matchesClientSearch } from '../utils/searchUtils';
import { openWhatsApp } from '../utils/whatsappUtils';
import { DatePicker } from '../components/DatePicker';

interface NewLoanProps {
  onBack: () => void;
  onSuccess: (newLoanId?: string) => void;
  preSelectedClientId: string | null;
  initialData?: {
    amount?: number;
    interestRate?: number;
    installments?: number;
    frequency?: string;
    skipSaturday?: boolean;
    skipSunday?: boolean;
    skipHolidays?: boolean;
  };
}

export const NewLoan: React.FC<NewLoanProps> = ({ onBack, onSuccess, preSelectedClientId, initialData }) => {
  const adjustDateForSkippedDays = (dateStr: string, sat: boolean, sun: boolean, hol: boolean) => {
    if (!dateStr) return dateStr;
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    while (true) {
      const dow = date.getDay();
      if (sat && dow === 6) {
        date.setDate(date.getDate() + 1);
        continue;
      }
      if (sun && dow === 0) {
        date.setDate(date.getDate() + 1);
        continue;
      }
      if (hol && isNationalHoliday(date)) {
        date.setDate(date.getDate() + 1);
        continue;
      }
      break;
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getDueDateByFrequency = (freq: string, sat: boolean = false, sun: boolean = true, hol: boolean = true) => {
    const date = new Date();
    switch (freq) {
      case 'Diária':
        date.setDate(date.getDate() + 1);
        break;
      case 'Semanal':
        date.setDate(date.getDate() + 7);
        break;
      case 'Quinzenal':
        date.setDate(date.getDate() + 15);
        break;
      case 'Mensal':
        date.setDate(date.getDate() + 30);
        break;
      case 'Aluguel':
        date.setDate(date.getDate() + 1);
        break;
      default:
        date.setDate(date.getDate() + 30);
    }
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const rawDate = `${year}-${month}-${day}`;
    if (freq === 'Diária' || freq === 'Aluguel') {
      return adjustDateForSkippedDays(rawDate, sat, sun, hol);
    }
    return rawDate;
  };

  const [clientId, setClientId] = useState<string | null>(preSelectedClientId);
  const [frequency, setFrequency] = useState(initialData?.frequency || 'Diária');
  const [skipSaturday, setSkipSaturday] = useState(initialData?.skipSaturday || false);
  const [skipSunday, setSkipSunday] = useState(initialData?.skipSunday ?? true);
  const [skipHolidays, setSkipHolidays] = useState(initialData?.skipHolidays ?? true);
  const [amount, setAmount] = useState(initialData?.amount?.toString() || '5000');
  const [interestRate, setInterestRate] = useState(initialData?.interestRate?.toString() || '30');
  const [dailyRentFee, setDailyRentFee] = useState(initialData?.installmentValue?.toString() || '20');
  const [installments, setInstallments] = useState(initialData?.installments || 12);
  const [dueDate, setDueDate] = useState(
    getDueDateByFrequency(
      initialData?.frequency || 'Diária',
      initialData?.skipSaturday || false,
      initialData?.skipSunday ?? true,
      initialData?.skipHolidays ?? true
    )
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [allClients, setAllClients] = useState<Client[]>([]);
  const [searchResults, setSearchResults] = useState<Client[]>([]);
  const [selectedClientName, setSelectedClientName] = useState('');
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [previewCopied, setPreviewCopied] = useState(false);
  const [sharingPreviewImage, setSharingPreviewImage] = useState(false);
  const desktopPreviewRef = useRef<HTMLDivElement>(null);
  const mobilePreviewRef = useRef<HTMLDivElement>(null);

  const [alertModal, setAlertModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
    confirmText?: string;
  }>({ open: false, title: '', message: '' });

  // Load all clients for instant, accent-free search
  useEffect(() => {
    supabase
      .from('clients')
      .select('*')
      .order('name')
      .then(({ data }) => {
        if (data) setAllClients(data);
      });
  }, []);

  // Load pre-selected client if any
  useEffect(() => {
    if (preSelectedClientId) {
      supabase.from('clients').select('*').eq('id', preSelectedClientId).single()
        .then(({ data }) => {
          if (data) {
            setSelectedClientName(data.name);
            setSearchQuery(data.name);
          }
        });
    }
  }, [preSelectedClientId]);

  // Instant accent-insensitive and phone-friendly client filter
  useEffect(() => {
    if (searchQuery.trim().length >= 1 && !clientId) {
      const filtered = allClients
        .filter(c => matchesClientSearch(c, searchQuery))
        .slice(0, 10);
      setSearchResults(filtered);
    } else {
      setSearchResults([]);
    }
  }, [searchQuery, clientId, allClients]);

  const selectClient = (client: Client) => {
    setClientId(client.id);
    setSelectedClientName(client.name);
    setSearchQuery(client.name);
    setSearchResults([]);
  };

  const clearClient = () => {
    setClientId(null);
    setSelectedClientName('');
    setSearchQuery('');
  };

  // Calculations
  const principal = parseFloat(amount.replace(/\./g, '').replace(',', '.')) || 0;
  const rate = parseFloat(interestRate) || 0;
  const dailyFee = parseFloat(dailyRentFee.replace(/\./g, '').replace(',', '.')) || 0;

  const isAluguel = frequency === 'Aluguel';
  const totalInterest = isAluguel ? 0 : principal * (rate / 100);
  const totalAmount = isAluguel ? principal : principal + totalInterest;
  const monthlyPayment = isAluguel ? dailyFee : (installments > 0 ? totalAmount / installments : 0);

  const effectiveDueDate = (frequency === 'Diária' || frequency === 'Aluguel')
    ? adjustDateForSkippedDays(dueDate, skipSaturday, skipSunday, skipHolidays)
    : dueDate;

  const formatBRL = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const buildSimulationText = () => {
    const [dy, dm, dd] = (effectiveDueDate || '').split('-');
    const dueFormatted = dy && dm && dd ? `${dd}/${dm}/${dy}` : effectiveDueDate;
    const lines: string[] = ['*Simulação de Empréstimo*'];
    if (selectedClientName) {
      lines.push(`Cliente: *${selectedClientName}*`);
    }
    lines.push('');
    lines.push(`• *Valor:* R$ ${formatBRL(principal)}`);
    if (isAluguel) {
      lines.push(`• *Modalidade:* Aluguel (Diária)`);
      lines.push(`• *Diária:* R$ ${formatBRL(dailyFee)} / dia`);
      if (dueFormatted) lines.push(`• *Início:* ${dueFormatted}`);
    } else {
      lines.push(`• *Modalidade:* ${frequency}`);
      lines.push(`• *Parcelas:* ${installments}x de R$ ${formatBRL(monthlyPayment)}`);
      if (dueFormatted) lines.push(`• *1º vencimento:* ${dueFormatted}`);
      lines.push(`• *Total a pagar:* R$ ${formatBRL(totalAmount)}`);
    }
    return lines.join('\n');
  };

  const handleCopySimulation = async () => {
    try {
      await navigator.clipboard.writeText(buildSimulationText());
      setPreviewCopied(true);
      setTimeout(() => setPreviewCopied(false), 2000);
    } catch {
      setAlertModal({
        open: true,
        title: 'Erro',
        message: 'Não foi possível copiar a simulação.'
      });
    }
  };

  const handleWhatsAppSimulation = () => {
    const text = buildSimulationText();
    const selectedClient = clientId ? allClients.find(c => c.id === clientId) : null;
    if (selectedClient?.phone) {
      openWhatsApp(selectedClient.phone, text);
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleShareSimulationImage = async (targetRef: React.RefObject<HTMLDivElement | null>) => {
    if (!targetRef.current || sharingPreviewImage) return;
    setSharingPreviewImage(true);
    try {
      const canvas = await html2canvas(targetRef.current, {
        scale: 2,
        backgroundColor: '#FFFFFF',
        useCORS: true,
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Falha ao gerar imagem');

      const file = new File([blob], 'simulacao-emprestimo.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Prévia do Contrato',
        });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'simulacao-emprestimo.png';
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setAlertModal({
          open: true,
          title: 'Erro',
          message: 'Não foi possível gerar a imagem da prévia.'
        });
      }
    } finally {
      setSharingPreviewImage(false);
    }
  };

  const renderPreviewShareActions = (targetRef: React.RefObject<HTMLDivElement | null>) => (
    <div className="grid grid-cols-3 gap-2 mt-3">
      <button
        type="button"
        onClick={handleWhatsAppSimulation}
        className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors active:scale-[0.98] cursor-pointer"
      >
        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>WhatsApp</span>
      </button>
      <button
        type="button"
        onClick={handleCopySimulation}
        className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors active:scale-[0.98] cursor-pointer ${previewCopied
          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
          : 'bg-white hover:bg-gray-50 border-gray-200 text-gray-700'
          }`}
      >
        {previewCopied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        <span>{previewCopied ? 'Copiado!' : 'Copiar'}</span>
      </button>
      <button
        type="button"
        disabled={sharingPreviewImage}
        onClick={() => handleShareSimulationImage(targetRef)}
        className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-xs font-semibold transition-colors active:scale-[0.98] disabled:opacity-60 cursor-pointer"
      >
        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{sharingPreviewImage ? 'Gerando…' : 'Imagem'}</span>
      </button>
    </div>
  );

  const handleSave = async () => {
    if (!clientId) {
      setAlertModal({
        open: true,
        title: 'Aviso',
        message: 'Selecione um cliente para prosseguir com o empréstimo.'
      });
      return;
    }

    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("No user");

      const saveRate = isAluguel
        ? (principal > 0 ? Number(((dailyFee / principal) * 100).toFixed(2)) : 0)
        : rate;

      const { data: insertedLoan, error } = await supabase.from('loans').insert([{
        client_id: clientId,
        user_id: user.id,
        amount: principal,
        balance: isAluguel ? principal : totalAmount, // In aluguel, debt is capital to return
        interest_rate: saveRate,
        installments: isAluguel ? 1 : installments,
        installment_value: isAluguel ? dailyFee : monthlyPayment,
        due_date: (frequency === 'Diária' || frequency === 'Aluguel')
          ? adjustDateForSkippedDays(dueDate, skipSaturday, skipSunday, skipHolidays)
          : dueDate,
        status: 'active',
        frequency: frequency,
        skip_saturday: skipSaturday,
        skip_sunday: skipSunday,
        skip_holidays: skipHolidays,
        progress: 0,
        amount_paid: 0,
        total_interest_paid: 0
      }]).select().single();

      if (error) throw error;
      onSuccess(insertedLoan?.id);
    } catch (e) {
      console.error(e);
      setAlertModal({
        open: true,
        title: 'Erro',
        message: 'Erro ao criar empréstimo'
      });
    } finally {
      setLoading(false);
    }
  };

  // Shared search results dropdown component
  const SearchResultsDropdown = () => (
    searchResults.length > 0 && !clientId ? (
      <div className="absolute top-full left-0 right-0 bg-white dark:bg-gray-800 rounded-xl shadow-xl mt-2 z-50 border border-gray-100 dark:border-gray-700 overflow-hidden max-h-60 overflow-y-auto">
        {searchResults.map(client => (
          <div
            key={client.id}
            onClick={() => selectClient(client)}
            className="p-3 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer flex items-center gap-3 border-b border-gray-50 dark:border-gray-700/50 last:border-0"
          >
            <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-[10px] font-bold text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700 overflow-hidden">
              {client.avatar_url && !client.avatar_url.includes('ui-avatars.com') ? (
                <img src={client.avatar_url} alt={client.name} className="w-full h-full object-cover" />
              ) : (
                <span>{client.name.substring(0, 2).toUpperCase()}</span>
              )}
            </div>
            <div>
              <p className="font-bold text-sm text-gray-800 dark:text-gray-200">{client.name}</p>
              <p className="text-xs text-gray-400">{client.phone || client.cpf || 'Sem contato'}</p>
            </div>
          </div>
        ))}
      </div>
    ) : null
  );

  return (
    <>
      {/* ===== DESKTOP VIEW ===== */}
      <div className="hidden md:flex flex-col h-full bg-gray-50 dark:bg-[#0B0B0F] overflow-y-auto no-scrollbar">
        {/* Desktop Header */}
        <header className="bg-white dark:bg-[#111] border-b border-gray-100 dark:border-gray-800 px-8 py-5 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-4">
            <button onClick={onBack} className="p-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
              <ArrowLeft className="w-5 h-5 text-gray-500 dark:text-gray-400" />
            </button>
            <div>
              <h1 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Novo Empréstimo</h1>
              <p className="text-sm text-gray-500 mt-0.5">Preencha os dados para gerar um novo contrato</p>
            </div>
          </div>
          <button
            onClick={handleSave}
            disabled={loading}
            className="px-8 py-3 bg-black dark:bg-white text-white dark:text-black font-bold rounded-xl hover:bg-black/80 dark:hover:bg-gray-100 transition-all shadow-md active:scale-95 disabled:opacity-60 flex items-center gap-2 text-sm"
          >
            {loading ? <div className="w-4 h-4 border-2 border-white/30 dark:border-black/30 border-t-white dark:border-t-black rounded-full animate-spin"></div> : <Check className="w-4 h-4" />}
            {loading ? 'Processando...' : 'Gerar Empréstimo'}
          </button>
        </header>

        {/* Two-column layout */}
        <div className="flex-1 p-8">
          <div className="max-w-[1200px] mx-auto grid grid-cols-5 gap-8">
            {/* LEFT COLUMN - Form (3 cols) */}
            <div className="col-span-3 space-y-6">
              {/* Client Search Card */}
              <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                <h2 className="text-[11px] font-black text-gray-400 uppercase tracking-[0.15em] mb-4">Cliente</h2>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                    {clientId ? <Check className="text-green-500 w-5 h-5" /> : <Search className="text-gray-400 w-5 h-5" />}
                  </div>
                  <input
                    className={`w-full pl-12 pr-4 py-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border focus:ring-2 focus:ring-black/10 dark:focus:ring-white/10 focus:border-transparent outline-none transition-all text-sm font-medium ${clientId ? 'border-green-500 text-green-700 dark:text-green-400 font-bold' : 'border-gray-200 dark:border-gray-700'}`}
                    placeholder="Buscar cliente por nome ou telefone..."
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      if (clientId) clearClient();
                      setSearchQuery(e.target.value);
                    }}
                  />
                  <SearchResultsDropdown />
                </div>
              </div>

              {/* Value + Interest + Installments Grid */}
              <div className="grid grid-cols-3 gap-4">
                {/* Amount */}
                <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm col-span-1">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-8 h-8 bg-blue-50 dark:bg-blue-900/20 rounded-lg flex items-center justify-center">
                      <DollarSign className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <span className="text-[11px] font-black text-gray-400 uppercase tracking-[0.1em]">Valor</span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-bold text-gray-400 dark:text-gray-500">R$</span>
                    <input
                      className="w-full bg-transparent text-3xl font-black text-gray-900 dark:text-white tracking-tight outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-blue-500 appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      type="number"
                      value={amount}
                      onChange={e => setAmount(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                </div>

                {/* Interest Rate or Daily Rent */}
                <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm col-span-1">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-8 h-8 bg-amber-50 dark:bg-amber-900/20 rounded-lg flex items-center justify-center">
                      <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <span className="text-[11px] font-black text-gray-400 uppercase tracking-[0.1em]">
                      {frequency === 'Aluguel' ? 'Diária R$' : 'Juros %'}
                    </span>
                  </div>
                  {frequency === 'Aluguel' ? (
                    <input
                      className="w-full bg-transparent text-3xl font-black text-gray-900 dark:text-white outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-amber-500 appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      type="number"
                      value={dailyRentFee}
                      onChange={e => setDailyRentFee(e.target.value)}
                      placeholder="0"
                    />
                  ) : (
                    <input
                      className="w-full bg-transparent text-3xl font-black text-gray-900 dark:text-white outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-amber-500 appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      type="number"
                      value={interestRate}
                      onChange={e => setInterestRate(e.target.value)}
                      placeholder="0"
                    />
                  )}
                </div>

                {/* Installments */}
                <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm col-span-1">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-8 h-8 bg-violet-50 dark:bg-violet-900/20 rounded-lg flex items-center justify-center">
                      <Layers className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                    </div>
                    <span className="text-[11px] font-black text-gray-400 uppercase tracking-[0.1em]">Parcelas</span>
                  </div>
                  {frequency === 'Aluguel' ? (
                    <p className="text-xl font-black text-gray-900 dark:text-white mt-1">Livre</p>
                  ) : (
                    <div className="flex items-center gap-3">
                      <button onClick={() => setInstallments(Math.max(1, installments - 1))} className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:border-gray-300 active:scale-95 transition-all">
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        className="w-full bg-transparent text-3xl font-black text-gray-900 dark:text-white text-center outline-none caret-violet-500 appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                        type="number"
                        value={installments}
                        onChange={e => setInstallments(parseInt(e.target.value) || 1)}
                      />
                      <button onClick={() => setInstallments(installments + 1)} className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:border-gray-300 active:scale-95 transition-all">
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Frequency + Date Row */}
              <div className="grid grid-cols-2 gap-4">
                {/* Frequency */}
                <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                  <h2 className="text-[11px] font-black text-gray-400 uppercase tracking-[0.15em] mb-4">Frequência</h2>
                  <div className="flex p-1 bg-gray-100 dark:bg-gray-800 rounded-xl gap-1">
                    {['Diária', 'Semanal', 'Quinzenal', 'Mensal', 'Aluguel'].map((freq) => (
                      <button
                        key={freq}
                        onClick={() => {
                          setFrequency(freq);
                          if (freq === 'Mensal' || freq === 'Aluguel') {
                            setInstallments(1);
                          } else if (freq === 'Quinzenal') {
                            setInstallments(2);
                          }
                          setDueDate(getDueDateByFrequency(freq, skipSaturday, skipSunday, skipHolidays));
                        }}
                        className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition-all duration-200 
                        ${frequency === freq ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900 shadow-md' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                      >
                        {freq}
                      </button>
                    ))}
                  </div>
                  {(frequency === 'Diária' || frequency === 'Aluguel') && (
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">Sábado</span>
                        <div onClick={() => {
                          const next = !skipSaturday;
                          setSkipSaturday(next);
                          setDueDate(prev => adjustDateForSkippedDays(prev, next, skipSunday, skipHolidays));
                        }} className={`w-8 h-4 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipSaturday ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}>
                          <div className={`bg-white dark:bg-gray-900 w-3 h-3 rounded-full shadow-md transform duration-300 ease-in-out ${skipSaturday ? 'translate-x-[14px]' : 'translate-x-0'}`}></div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">Domingo</span>
                        <div onClick={() => {
                          const next = !skipSunday;
                          setSkipSunday(next);
                          setDueDate(prev => adjustDateForSkippedDays(prev, skipSaturday, next, skipHolidays));
                        }} className={`w-8 h-4 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipSunday ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}>
                          <div className={`bg-white dark:bg-gray-900 w-3 h-3 rounded-full shadow-md transform duration-300 ease-in-out ${skipSunday ? 'translate-x-[14px]' : 'translate-x-0'}`}></div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-2.5 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">Feriados</span>
                        <div onClick={() => {
                          const next = !skipHolidays;
                          setSkipHolidays(next);
                          setDueDate(prev => adjustDateForSkippedDays(prev, skipSaturday, skipSunday, next));
                        }} className={`w-8 h-4 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipHolidays ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}>
                          <div className={`bg-white dark:bg-gray-900 w-3 h-3 rounded-full shadow-md transform duration-300 ease-in-out ${skipHolidays ? 'translate-x-[14px]' : 'translate-x-0'}`}></div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Due Date */}
                <div className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
                  <h2 className="text-[11px] font-black text-gray-400 uppercase tracking-[0.15em] mb-4">Primeiro Vencimento</h2>
                  <DatePicker value={dueDate} onChange={setDueDate} />
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN - Live Preview (2 cols) */}
            <div className="col-span-2">
              <div className="sticky top-28 space-y-6">
                {/* Contract Preview Card */}
                <div ref={desktopPreviewRef} className="bg-white dark:bg-[#111] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
                  {/* Header strip */}
                  <div className="bg-gray-900 dark:bg-gray-800 px-6 py-4 flex items-center justify-between">
                    <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Prévia do Contrato</span>
                    <span className="text-[10px] font-mono text-gray-500">#{Date.now().toString().slice(-6)}</span>
                  </div>

                  {/* Hero value */}
                  <div className="px-6 pt-8 pb-6 text-center">
                    <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-2">Valor da Parcela</p>
                    <p className="text-5xl font-black text-gray-900 dark:text-white tracking-tight">
                      R$ {monthlyPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-sm text-gray-400 mt-2 font-semibold">
                      {frequency === 'Aluguel'
                        ? `Diária de R$ ${dailyFee.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : `${installments}x de R$ ${monthlyPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </p>
                  </div>

                  {/* Tear line */}
                  <div className="relative flex items-center my-1">
                    <div className="w-5 h-10 bg-gray-50 dark:bg-[#0B0B0F] rounded-r-full -ml-[1px] border-r border-y border-gray-100 dark:border-gray-800"></div>
                    <div className="flex-1 border-t-2 border-dashed border-gray-200 dark:border-gray-700 mx-1"></div>
                    <div className="w-5 h-10 bg-gray-50 dark:bg-[#0B0B0F] rounded-l-full -mr-[1px] border-l border-y border-gray-100 dark:border-gray-800"></div>
                  </div>

                  {/* Detail rows */}
                  <div className="px-6 pb-6 pt-3 space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-400 font-medium">Capital</span>
                      <span className="text-sm font-bold text-gray-700 dark:text-gray-300 font-mono">
                        R$ {principal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    {frequency === 'Aluguel' ? (
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-400 font-medium">Taxa de Aluguel</span>
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                          R$ {dailyFee.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / dia
                        </span>
                      </div>
                    ) : (
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-400 font-medium">Juros ({interestRate}%)</span>
                        <span className="text-sm font-bold text-gray-700 dark:text-gray-300 font-mono">
                          + R$ {totalInterest.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-400 font-medium">Frequência</span>
                      <span className="text-sm font-bold text-gray-700 dark:text-gray-300">{frequency}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-400 font-medium">Prazo</span>
                      <span className="text-sm font-bold text-gray-700 dark:text-gray-300">{frequency === 'Aluguel' ? 'Livre (até quitação)' : `${installments}x`}</span>
                    </div>
                    {selectedClientName && (
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-400 font-medium">Cliente</span>
                        <span className="text-sm font-bold text-gray-700 dark:text-gray-300">{selectedClientName}</span>
                      </div>
                    )}
                    <div className="h-px bg-gray-100 dark:bg-gray-800"></div>
                    <div className="flex justify-between items-center">
                      <span className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wide">Total</span>
                      <span className="text-2xl font-black text-gray-900 dark:text-white font-mono">
                        R$ {totalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                </div>
                {renderPreviewShareActions(desktopPreviewRef)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ===== MOBILE VIEW (unchanged) ===== */}
      <div className="md:hidden flex flex-col h-full bg-background-light dark:bg-background-dark">
        <header className="bg-black text-white px-6 pt-8 pb-8 rounded-b-[40px] relative z-10">
          <div className="flex items-center mb-4">
            <button onClick={onBack} className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center backdrop-blur-sm border border-white/20 mr-4 hover:bg-white/20 transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-xl font-bold tracking-tight">Novo Empréstimo</h1>
          </div>
          <p className="text-gray-300 text-[10px] pl-1 font-medium">Preencha os dados abaixo para simular um contrato.</p>
        </header>

        <main className="flex-1 px-5 pt-6 pb-8 overflow-y-auto space-y-6 no-scrollbar">
          <section className="relative">
            <label className="block text-sm font-semibold text-text-main-light dark:text-text-main-dark mb-2 pl-1">Cliente</label>
            <div className="flex gap-3">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  {clientId ? <Check className="text-green-500 w-5 h-5" /> : <Search className="text-gray-400 w-5 h-5" />}
                </div>
                <input
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-card-light dark:bg-card-dark border focus:ring-2 focus:ring-primary dark:focus:ring-white focus:border-transparent outline-none transition-shadow shadow-sm text-sm ${clientId ? 'border-green-500 text-green-700 font-bold' : 'border-gray-200 dark:border-gray-700'}`}
                  placeholder="Buscar cliente por nome ou telefone..."
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    if (clientId) clearClient();
                    setSearchQuery(e.target.value);
                  }}
                />
              </div>
            </div>

            {/* Search Results Dropdown */}
            {searchResults.length > 0 && !clientId && (
              <div className="absolute top-full left-0 right-0 bg-white dark:bg-gray-800 rounded-xl shadow-xl mt-2 z-50 border border-gray-100 dark:border-gray-700 overflow-hidden">
                {searchResults.map(client => (
                  <div
                    key={client.id}
                    onClick={() => selectClient(client)}
                    className="p-3 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer flex items-center gap-3 border-b border-gray-50 dark:border-gray-700/50 last:border-0"
                  >
                    <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-[10px] font-bold text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                      {client.avatar_url && !client.avatar_url.includes('ui-avatars.com') ? (
                        <img src={client.avatar_url} alt={client.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{client.name.substring(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-sm text-gray-800 dark:text-gray-200">{client.name}</p>
                      <p className="text-xs text-gray-400">{client.phone || client.cpf || 'Sem contato'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* === HERO FINTECH VALUE CARD === */}
          <section className="relative overflow-hidden rounded-3xl shadow-lg border border-gray-100 dark:border-gray-800 bg-white dark:bg-card-dark">

            <div className="relative z-10 p-6 pt-5">
              {/* Header label */}
              <div className="flex items-center gap-2 mb-6">
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Valor do Empréstimo</span>
              </div>

              {/* Large value input area */}
              <div className="mb-6">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-gray-400 dark:text-gray-500 select-none">R$</span>
                  <input
                    className="w-full bg-transparent text-5xl font-black text-gray-900 dark:text-white tracking-tight outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-primary appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                    type="number"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    placeholder="0"
                    style={{ fontFamily: "'Inter', sans-serif" }}
                  />
                </div>
                {/* Animated underline */}
                <div className="mt-2 h-[2px] w-full bg-gray-200 dark:bg-gray-700 rounded-full relative overflow-hidden">
                  <div className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-gray-900 to-gray-700 dark:from-white dark:to-gray-300 rounded-full animate-pulse"></div>
                </div>
                <p className="text-[10px] text-gray-500 mt-2 font-medium tracking-wide">
                  {principal > 0 ? `${principal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} em valor principal` : 'Digite o valor desejado'}
                </p>
              </div>

              {/* Compact secondary fields row */}
              <div className="flex gap-3">
                {/* Interest Rate or Daily Rent */}
                <div className="flex-1 bg-gray-50 dark:bg-gray-800/50 rounded-2xl p-4 border border-gray-100 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 transition-colors group">
                  <div className="flex items-center gap-1.5 mb-2">
                    <TrendingUp className="w-3 h-3 text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-300 transition-colors" />
                    <label className="text-[9px] font-bold text-gray-400 uppercase tracking-widest group-hover:text-gray-500 transition-colors">
                      {frequency === 'Aluguel' ? 'Diária R$' : 'Juros %'}
                    </label>
                  </div>
                  {frequency === 'Aluguel' ? (
                    <input
                      className="w-full bg-transparent text-2xl font-black text-gray-900 dark:text-white outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-primary appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      type="number"
                      value={dailyRentFee}
                      onChange={e => setDailyRentFee(e.target.value)}
                      placeholder="0"
                      style={{ fontFamily: "'Inter', sans-serif" }}
                    />
                  ) : (
                    <input
                      className="w-full bg-transparent text-2xl font-black text-gray-900 dark:text-white outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-primary appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                      type="number"
                      value={interestRate}
                      onChange={e => setInterestRate(e.target.value)}
                      placeholder="0"
                      style={{ fontFamily: "'Inter', sans-serif" }}
                    />
                  )}
                </div>

                {/* Installments */}
                {frequency !== 'Aluguel' && (
                  <div className="flex-1 bg-gray-50 dark:bg-gray-800/50 rounded-2xl p-4 border border-gray-100 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 transition-colors group">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Layers className="w-3 h-3 text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-300 transition-colors" />
                      <label className="text-[9px] font-bold text-gray-400 uppercase tracking-widest group-hover:text-gray-500 transition-colors">Parcelas</label>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setInstallments(Math.max(1, installments - 1))}
                        className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:border-gray-300 active:scale-95 transition-all"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        className="w-full bg-transparent text-2xl font-black text-gray-900 dark:text-white text-center outline-none placeholder-gray-300 dark:placeholder-gray-600 caret-primary appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [-moz-appearance:textfield]"
                        type="number"
                        value={installments}
                        onChange={e => setInstallments(parseInt(e.target.value) || 1)}
                        style={{ fontFamily: "'Inter', sans-serif" }}
                      />
                      <button
                        onClick={() => setInstallments(installments + 1)}
                        className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white hover:border-gray-300 active:scale-95 transition-all"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="bg-white dark:bg-card-dark p-5 rounded-3xl shadow-lg border border-gray-100 dark:border-gray-800">
            <div className="mb-5">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3 block">Frequência</span>
              <div className="flex p-1 bg-gray-100 dark:bg-gray-800 rounded-2xl gap-1">
                {['Diária', 'Semanal', 'Quinzenal', 'Mensal', 'Aluguel'].map((freq) => (
                  <button
                    key={freq}
                    onClick={() => {
                      setFrequency(freq);
                      if (freq === 'Mensal' || freq === 'Aluguel') {
                        setInstallments(1);
                      } else if (freq === 'Quinzenal') {
                        setInstallments(2);
                      }
                      setDueDate(getDueDateByFrequency(freq, skipSaturday, skipSunday, skipHolidays));
                    }}
                    className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 
                        ${frequency === freq ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900 shadow-md' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                  >
                    {freq}
                  </button>
                ))}
              </div>
              {(frequency === 'Diária' || frequency === 'Aluguel') && (
                <div className="mt-4 flex gap-2">
                  <div className="flex-1 flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-3 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">Sáb</span>
                    <div
                      onClick={() => {
                        const next = !skipSaturday;
                        setSkipSaturday(next);
                        setDueDate(prev => adjustDateForSkippedDays(prev, next, skipSunday, skipHolidays));
                      }}
                      className={`w-10 h-5 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipSaturday ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <div className={`bg-white dark:bg-gray-900 w-4 h-4 rounded-full shadow-md transform duration-300 ease-in-out ${skipSaturday ? 'translate-x-[18px]' : 'translate-x-0'}`}></div>
                    </div>
                  </div>
                  <div className="flex-1 flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-3 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">Dom</span>
                    <div
                      onClick={() => {
                        const next = !skipSunday;
                        setSkipSunday(next);
                        setDueDate(prev => adjustDateForSkippedDays(prev, skipSaturday, next, skipHolidays));
                      }}
                      className={`w-10 h-5 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipSunday ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <div className={`bg-white dark:bg-gray-900 w-4 h-4 rounded-full shadow-md transform duration-300 ease-in-out ${skipSunday ? 'translate-x-[18px]' : 'translate-x-0'}`}></div>
                    </div>
                  </div>
                  <div className="flex-1 flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 px-3 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700">
                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">Feriados</span>
                    <div
                      onClick={() => {
                        const next = !skipHolidays;
                        setSkipHolidays(next);
                        setDueDate(prev => adjustDateForSkippedDays(prev, skipSaturday, skipSunday, next));
                      }}
                      className={`w-10 h-5 flex items-center rounded-full p-0.5 cursor-pointer transition-colors duration-300 ${skipHolidays ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-600'}`}
                    >
                      <div className={`bg-white dark:bg-gray-900 w-4 h-4 rounded-full shadow-md transform duration-300 ease-in-out ${skipHolidays ? 'translate-x-[18px]' : 'translate-x-0'}`}></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div>
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-2 block">Primeiro Vencimento</span>
              <DatePicker
                value={dueDate}
                onChange={setDueDate}
                buttonClassName="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-100 dark:border-gray-700 focus:ring-2 focus:ring-gray-900/10 dark:focus:ring-white/10 outline-none transition-all font-bold text-gray-900 dark:text-white flex items-center justify-between cursor-pointer"
              />
            </div>
          </section>

          {/* === TICKET / COMPROVANTE === */}
          <section className="relative">
            {/* Ticket body */}
            <div ref={mobilePreviewRef} className="bg-white dark:bg-card-dark rounded-3xl shadow-lg border border-gray-100 dark:border-gray-800 overflow-hidden">

              {/* Ticket header strip */}
              <div className="bg-gray-900 dark:bg-gray-800 px-5 py-3 flex items-center justify-between">
                <span className="text-[9px] font-black text-gray-400 uppercase tracking-[0.25em]">Prévia do Contrato</span>
                <span className="text-[9px] font-mono text-gray-500">#{Date.now().toString().slice(-6)}</span>
              </div>

              {/* Main value - ticket hero */}
              <div className="px-5 pt-5 pb-4 text-center">
                <p className="text-[10px] text-gray-400 font-semibold uppercase tracking-widest mb-1">
                  {isAluguel ? 'Diária do Aluguel' : 'Valor da Parcela'}
                </p>
                <p className="text-4xl font-black text-gray-900 dark:text-white" style={{ fontFamily: "'Inter', sans-serif" }}>
                  R$ {monthlyPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs text-gray-400 mt-1.5 font-semibold">
                  {isAluguel
                    ? 'Prazo Livre • R$ ' + monthlyPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' / dia'
                    : `${installments}x de R$ ${monthlyPayment.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </p>
              </div>

              {/* Perforated tear line */}
              <div className="relative flex items-center my-1">
                <div className="w-4 h-8 bg-background-light dark:bg-background-dark rounded-r-full -ml-[1px] border-r border-y border-gray-100 dark:border-gray-800"></div>
                <div className="flex-1 border-t-2 border-dashed border-gray-200 dark:border-gray-700 mx-1"></div>
                <div className="w-4 h-8 bg-background-light dark:bg-background-dark rounded-l-full -mr-[1px] border-l border-y border-gray-100 dark:border-gray-800"></div>
              </div>

              {/* Detail rows */}
              <div className="px-5 pb-5 pt-2 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-gray-400 font-medium">Capital</span>
                  <span className="text-sm font-bold text-gray-700 dark:text-gray-300 font-mono tracking-tight">
                    R$ {principal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                {isAluguel ? (
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-400 font-medium">Taxa de Aluguel</span>
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono tracking-tight">
                      R$ {dailyFee.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / dia
                    </span>
                  </div>
                ) : (
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-400 font-medium">Juros ({interestRate}%)</span>
                    <span className="text-sm font-bold text-gray-700 dark:text-gray-300 font-mono tracking-tight">
                      + R$ {totalInterest.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
                <div className="h-px bg-gray-100 dark:bg-gray-800"></div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wide">
                    {isAluguel ? 'Capital a Devolver' : 'Total'}
                  </span>
                  <span className="text-lg font-black text-gray-900 dark:text-white font-mono">
                    R$ {totalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
            {renderPreviewShareActions(mobilePreviewRef)}
          </section>

          <div className="pt-4 pb-12">
            <button
              onClick={handleSave}
              disabled={loading}
              className="w-full bg-primary dark:bg-white text-white dark:text-primary py-4 rounded-xl font-bold shadow-lg shadow-primary/20 hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-70"
            >
              {loading ? 'Processando...' : (isAluguel ? 'Cadastrar Aluguel' : 'Gerar Empréstimo')}
            </button>
          </div>
        </main>
      </div>

      {/* Alert Modal (shared) */}
      {alertModal.open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setAlertModal(prev => ({ ...prev, open: false }))}></div>
          <div className="relative bg-white dark:bg-gray-900 rounded-3xl p-6 w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex flex-col items-center text-center mb-6">
              <div className="w-16 h-16 bg-yellow-100 dark:bg-yellow-900/30 rounded-full flex items-center justify-center mb-4">
                <AlertTriangle className="w-8 h-8 text-yellow-600 dark:text-yellow-500" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{alertModal.title}</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {alertModal.message}
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setAlertModal(prev => ({ ...prev, open: false }))}
                className={`flex-1 py-3 px-4 rounded-xl font-bold transition-colors ${alertModal.onConfirm ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700' : 'bg-primary text-white hover:bg-primary/90'}`}
              >
                Entendi
              </button>
              {alertModal.onConfirm && (
                <button
                  onClick={alertModal.onConfirm}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-white bg-primary hover:bg-primary/90 transition-colors"
                >
                  {alertModal.confirmText || 'Confirmar'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};