import React, { useState, useEffect, useMemo } from 'react';
import { X, Copy, Check, MessageSquare, Calendar, ChevronLeft, ChevronRight, TrendingUp, Share2 } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { Loan } from '../types';
import { generateInstallments, calculateDirectCycleProfit } from '../utils/loanUtils';
import { openWhatsApp } from '../utils/whatsappUtils';

interface ShareReportModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: 'daily' | 'general';
}

const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const formatBRL = (val: number) =>
    val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatMonthRef = (refMonth?: string) => {
    if (!refMonth) return '';
    const [yr, mo] = String(refMonth).split('-');
    const idx = Number(mo) - 1;
    if (yr && MONTH_SHORT_PT[idx]) {
        return `${MONTH_SHORT_PT[idx]}/${yr.slice(-2)}`;
    }
    return refMonth;
};

export const ShareReportModal: React.FC<ShareReportModalProps> = ({
    isOpen,
    onClose,
    initialTab = 'daily'
}) => {
    const [activeTab, setActiveTab] = useState<'daily' | 'general'>(initialTab);
    const [selectedDate, setSelectedDate] = useState<Date>(new Date());
    const [loans, setLoans] = useState<any[]>([]);
    const [amortizations, setAmortizations] = useState<any[]>([]);
    const [closings, setClosings] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState(false);

    // Toggles de blocos do relatório único
    const [showEntries, setShowEntries] = useState(true);
    const [showDailyLoans, setShowDailyLoans] = useState(true);
    const [showClosings, setShowClosings] = useState(true);
    const [showScheduledSummary, setShowScheduledSummary] = useState(false);
    const [includeGeneralList, setIncludeGeneralList] = useState(true);

    useEffect(() => {
        if (isOpen) {
            fetchReportData();
            setSelectedDate(new Date());
            setCopied(false);
        }
    }, [isOpen]);

    const fetchReportData = async () => {
        setLoading(true);
        try {
            const [loansRes, amortRes] = await Promise.all([
                supabase
                    .from('loans')
                    .select(`
                        *,
                        client:clients (name, phone, avatar_url),
                        installment_fines (*)
                    `)
                    .order('created_at', { ascending: false }),
                supabase
                    .from('loan_amortizations')
                    .select('*')
                    .order('created_at', { ascending: true })
            ]);

            if (loansRes.error) throw loansRes.error;
            setLoans(loansRes.data || []);
            setAmortizations(amortRes.data || []);

            try {
                const { data: closingsData } = await supabase
                    .from('monthly_closings')
                    .select('*')
                    .order('closing_date', { ascending: false });
                setClosings(closingsData || []);
            } catch {
                setClosings([]);
            }
        } catch (err) {
            console.error('Error fetching report data:', err);
        } finally {
            setLoading(false);
        }
    };

    const isSameDay = (d1: Date, d2: Date) =>
        d1.getDate() === d2.getDate() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getFullYear() === d2.getFullYear();

    // --- CÁLCULOS UNIFICADOS DA CARTEIRA E FECHAMENTOS (Alinhado com Reports.tsx) ---
    const portfolioStats = useMemo(() => {
        let activeCapital = 0;
        let totalToReceive = 0;
        let activeBalance = 0;
        let globalTotalInterestReceived = 0;
        let totalExpectedInterest = 0;
        let lateAmount = 0;
        let lateContractsCount = 0;
        let activeContractualCapital = 0;
        let activeContractualInterest = 0;
        const activeClients = new Set<string>();
        const activeLoansList: any[] = [];

        loans.forEach(loan => {
            const cap = Number(loan.amount) || 0;
            const bal = Number(loan.balance) || 0;
            const instVal = Number(loan.installment_value) || 0;
            const instCount = Number(loan.installments) || 1;
            const isAluguel = loan.frequency === 'Aluguel';
            const isQuinzenal = loan.frequency === 'Quinzenal';
            const isRotatingLoan = isAluguel || (loan.frequency === 'Mensal' && instCount <= 1);
            const totalDebt = isAluguel ? cap : (instVal * instCount);
            const renewalsInt = Number(loan.total_interest_paid) || 0;

            let loanReceived = 0;
            if (loan.amount_paid !== undefined && loan.amount_paid !== null) {
                loanReceived = Number(loan.amount_paid);
            } else {
                loanReceived = (totalDebt > 0 ? Math.max(0, totalDebt - bal) : Math.max(0, cap - bal)) + renewalsInt;
            }

            if (loan.status === 'paid') {
                const exceededCapital = Math.max(0, loanReceived - cap);
                const currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
                globalTotalInterestReceived += (renewalsInt + currentExceededProfit);
                return;
            }

            let currentLoanInt = 0;
            if (isRotatingLoan) {
                currentLoanInt = renewalsInt;
                globalTotalInterestReceived += currentLoanInt;
            } else if (isQuinzenal) {
                const totalContractInterest = Math.max(0, totalDebt - cap);
                const basePaid = Math.max(0, loanReceived - renewalsInt);
                const proportionalInt = totalDebt > 0 ? Math.min(totalContractInterest, basePaid * (totalContractInterest / totalDebt)) : 0;
                currentLoanInt = renewalsInt + proportionalInt;
                globalTotalInterestReceived += currentLoanInt;
            }

            const loanFines = loan.installment_fines || [];
            const loanFinesValue = loanFines.reduce((s: number, f: any) => s + (Number(f.fine_value) || 0), 0);

            activeCapital += cap;
            totalToReceive += (loanReceived + bal + loanFinesValue);
            activeBalance += (bal + loanFinesValue);

            if (isRotatingLoan) {
                const principalAlreadyPaid = Math.max(0, loanReceived - renewalsInt);
                const remainingPrincipal = Math.max(0, cap - principalAlreadyPaid);
                totalExpectedInterest += Math.max(0, (bal + loanFinesValue) - remainingPrincipal);
            } else if (isQuinzenal) {
                totalExpectedInterest += Math.max(0, (loanReceived + bal + loanFinesValue) - cap - currentLoanInt);
            } else {
                totalExpectedInterest += Math.max(0, (loanReceived + bal + loanFinesValue) - cap);
            }

            const contractTotal = totalDebt > 0 ? totalDebt : cap;
            activeContractualCapital += cap;
            activeContractualInterest += Math.max(0, contractTotal - cap);

            if (loan.client_id) activeClients.add(loan.client_id);

            const insts = generateInstallments(loan, loanFines);
            const overdueInsts = insts.filter(i => i.status === 'late');
            const isLate = overdueInsts.length > 0 || loan.status === 'late';
            if (isLate) {
                lateContractsCount++;
                lateAmount += overdueInsts.length > 0
                    ? overdueInsts.reduce((s, i) => s + i.value, 0)
                    : bal;
            }

            activeLoansList.push({
                clientName: loan.client?.name || 'Cliente',
                amount: cap,
                balance: bal,
                frequency: loan.frequency || 'Mensal',
                installments: instCount,
                isLate
            });
        });

        const defaultRate = totalToReceive > 0 ? (lateAmount / totalToReceive) * 100 : 0;
        const portfolioYield = activeContractualCapital > 0
            ? (activeContractualInterest / activeContractualCapital) * 100
            : 0;

        const latestClosing = closings.length > 0 ? closings[0] : null;
        const cycleProfit = calculateDirectCycleProfit(loans, amortizations, latestClosing);
        const cycleYieldPct = activeCapital > 0 ? (cycleProfit / activeCapital) * 100 : 0;

        return {
            activeClientsCount: activeClients.size,
            activeLoansCount: activeLoansList.length,
            activeCapital,
            totalToReceive,
            activeBalance,
            globalTotalInterestReceived,
            totalExpectedInterest,
            portfolioYield,
            lateAmount,
            lateContractsCount,
            defaultRate,
            cycleProfit,
            cycleYieldPct,
            activeLoansList
        };
    }, [loans, amortizations, closings]);

    // --- MOVIMENTO REAL DO DIA SELECIONADO (ENTRADAS E EMPRÉSTIMOS) ---
    const dailyMovement = useMemo(() => {
        const targetZero = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
        const loanById = new Map<string, any>(loans.map(l => [l.id, l]));

        // 1. Entradas reais no caixa via loan_amortizations
        const entries: {
            id: string;
            clientName: string;
            amount: number;
            label: string;
        }[] = [];

        amortizations.forEach(a => {
            const rawDate = a.created_at || a.payment_date;
            if (!rawDate) return;
            const pDate = new Date(rawDate);
            if (!isSameDay(pDate, selectedDate)) return;

            const amt = Number(a.amount_paid) || 0;
            if (amt <= 0) return;

            const loan = loanById.get(a.loan_id);
            const clientName = loan?.client?.name || 'Cliente';
            const intPaid = Number(a.interest_paid) || 0;
            const prinPaid = Number(a.principal_paid) || 0;
            const prevBal = Number(a.previous_balance) || 0;
            const newBal = Number(a.new_balance) || 0;
            const instVal = Number(loan?.installment_value) || 0;
            const instCount = Number(loan?.installments) || 1;
            const isAluguel = loan?.frequency === 'Aluguel';
            const isMensal = loan?.frequency === 'Mensal' && instCount <= 1;
            const totalDebt = instVal * instCount;

            // Ignora registros históricos de carga inicial
            const isImportRecord = !isMensal && !isAluguel && totalDebt > 0 && Math.abs(prevBal - totalDebt) < 1 && newBal > 0 && prinPaid > 0 && loan?.created_at && Math.abs(new Date(loan.created_at).getTime() - pDate.getTime()) < 10000;
            if (isImportRecord) return;

            const isCreditOnlyAV = Math.abs(prevBal - newBal) < 0.01 && prinPaid === 0 && intPaid === 0;
            const isMixedCreditAV = !isMensal && !isAluguel && prinPaid > 0 && Math.abs(amt - (prinPaid + intPaid)) > 0.01;

            let label = 'Pagamento';
            if (isCreditOnlyAV) {
                label = 'AV';
            } else if (isMixedCreditAV) {
                if (newBal <= 0.01) {
                    label = 'Quitação c/ AV';
                } else {
                    const nInst = instVal > 0 ? Math.round(prinPaid / instVal) : 0;
                    label = nInst > 0 ? `AV • ${nInst} ${nInst === 1 ? 'parcela' : 'parcelas'}` : 'AV';
                }
            } else if (newBal <= 0.01 && (prinPaid > 0 || amt >= prevBal)) {
                label = 'Quitação';
            } else if (prinPaid <= 0.01 && intPaid > 0) {
                label = 'Juros';
            } else if (isAluguel) {
                label = 'Diária';
            } else if (prinPaid > 0) {
                const nInst = instVal > 0 ? Math.max(1, Math.round(prinPaid / instVal)) : 1;
                label = `${nInst} ${nInst === 1 ? 'parcela' : 'parcelas'}`;
            }

            entries.push({
                id: a.id || `${a.loan_id}-${rawDate}`,
                clientName,
                amount: amt,
                label
            });
        });

        const totalReceivedDay = entries.reduce((sum, e) => sum + e.amount, 0);

        // 2. Novos empréstimos concedidos no dia selecionado
        const newLoansDay: {
            id: string;
            clientName: string;
            amount: number;
            tag: string;
        }[] = [];

        loans.forEach(loan => {
            if (!loan.created_at) return;
            const cDate = new Date(loan.created_at);
            if (!isSameDay(cDate, selectedDate)) return;

            const cap = Number(loan.amount) || 0;
            const freq = loan.frequency || 'Mensal';
            const insts = Number(loan.installments) || 1;
            const tag = freq === 'Aluguel' || (freq === 'Mensal' && insts <= 1)
                ? freq
                : `${freq} ${insts}x`;

            newLoansDay.push({
                id: loan.id,
                clientName: loan.client?.name || 'Cliente',
                amount: cap,
                tag
            });
        });

        const totalLentDay = newLoansDay.reduce((sum, l) => sum + l.amount, 0);

        // 3. Previsão do dia (vencimentos agendados na data)
        let scheduledCount = 0;
        let scheduledAmount = 0;
        let paidScheduledCount = 0;
        let paidScheduledAmount = 0;
        let pendingScheduledCount = 0;
        let pendingScheduledAmount = 0;

        loans.forEach(loan => {
            const insts = generateInstallments(loan, loan.installment_fines || []);
            insts.forEach(inst => {
                const instDateZero = new Date(inst.date.getFullYear(), inst.date.getMonth(), inst.date.getDate());
                if (instDateZero.getTime() === targetZero.getTime()) {
                    scheduledCount++;
                    scheduledAmount += inst.value;
                    if (inst.status === 'paid') {
                        paidScheduledCount++;
                        paidScheduledAmount += inst.value;
                    } else {
                        pendingScheduledCount++;
                        pendingScheduledAmount += inst.value;
                    }
                }
            });
        });

        const effectiveness = scheduledAmount > 0
            ? Math.min(100, (paidScheduledAmount / scheduledAmount) * 100)
            : (totalReceivedDay > 0 ? 100 : 0);

        return {
            entries,
            totalReceivedDay,
            newLoansDay,
            totalLentDay,
            scheduledCount,
            scheduledAmount,
            paidScheduledCount,
            pendingScheduledCount,
            pendingScheduledAmount,
            effectiveness
        };
    }, [loans, amortizations, selectedDate]);

    // --- FORMATAÇÃO LIMPA PARA WHATSAPP ---
    const formattedDailyMessage = useMemo(() => {
        const dateStr = selectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const weekday = selectedDate.toLocaleDateString('pt-BR', { weekday: 'long' });
        const capWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);

        const sections: string[] = [];
        sections.push(`*FECHAMENTO DO DIA - ${dateStr}*\n${capWeekday}`);

        if (showEntries) {
            const lines: string[] = ['*ENTRADAS NO CAIXA*'];
            if (dailyMovement.entries.length === 0) {
                lines.push('• Nenhuma entrada registrada nesta data.');
            } else {
                dailyMovement.entries.forEach(e => {
                    lines.push(`• ${e.clientName} — R$ ${formatBRL(e.amount)} (${e.label})`);
                });
                lines.push(`*Total recebido:* R$ ${formatBRL(dailyMovement.totalReceivedDay)} (${dailyMovement.entries.length} ${dailyMovement.entries.length === 1 ? 'pagamento' : 'pagamentos'})`);
            }
            sections.push(lines.join('\n'));
        }

        if (showDailyLoans) {
            const lines: string[] = ['*EMPRÉSTIMOS NO DIA*'];
            if (dailyMovement.newLoansDay.length === 0) {
                lines.push('• Nenhum empréstimo concedido nesta data.');
            } else {
                dailyMovement.newLoansDay.forEach(l => {
                    lines.push(`• ${l.clientName} — R$ ${formatBRL(l.amount)} (${l.tag})`);
                });
                lines.push(`*Total emprestado:* R$ ${formatBRL(dailyMovement.totalLentDay)} (${dailyMovement.newLoansDay.length} ${dailyMovement.newLoansDay.length === 1 ? 'contrato' : 'contratos'})`);
            }
            sections.push(lines.join('\n'));
        }

        if (showScheduledSummary) {
            const lines: string[] = [
                '*COBRANÇAS PREVISTAS*',
                `• Previsto: ${dailyMovement.scheduledCount} (${`R$ ${formatBRL(dailyMovement.scheduledAmount)}`})`,
                `• Em aberto do dia: ${dailyMovement.pendingScheduledCount} (${`R$ ${formatBRL(dailyMovement.pendingScheduledAmount)}`})`,
                `• Efetividade: ${dailyMovement.effectiveness.toFixed(1)}%`
            ];
            sections.push(lines.join('\n'));
        }

        if (showClosings) {
            const lines: string[] = ['*FECHAMENTO & CARTEIRA*'];
            lines.push(`• Ciclo atual: R$ ${formatBRL(portfolioStats.cycleProfit)} (${portfolioStats.cycleYieldPct.toFixed(1)}%)`);

            closings.slice(0, 3).forEach(c => {
                const cycProfit = Number(c.cycle_profit) || 0;
                const capActive = Number(c.capital_active) || 0;
                const pct = capActive > 0 ? (cycProfit / capActive) * 100 : 0;
                const label = formatMonthRef(c.reference_month);
                lines.push(`• Fechamento ${label}: R$ ${formatBRL(cycProfit)} (${pct.toFixed(1)}%)`);
            });

            lines.push(`• Acumulado geral: R$ ${formatBRL(portfolioStats.globalTotalInterestReceived)}`);
            lines.push(`• Capital na praça: R$ ${formatBRL(portfolioStats.activeCapital)}`);
            lines.push(`• Falta receber: R$ ${formatBRL(portfolioStats.activeBalance)}`);
            lines.push(`• Inadimplência (PAR): ${portfolioStats.defaultRate.toFixed(1)}%`);
            sections.push(lines.join('\n'));
        }

        return sections.join('\n\n');
    }, [selectedDate, dailyMovement, portfolioStats, closings, showEntries, showDailyLoans, showScheduledSummary, showClosings]);

    const formattedGeneralMessage = useMemo(() => {
        const todayStr = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const sections: string[] = [];

        sections.push([
            `*POSIÇÃO DA CARTEIRA - ${todayStr}*`,
            `• Clientes ativos: ${portfolioStats.activeClientsCount} (${portfolioStats.activeLoansCount} contratos)`,
            `• Capital na praça: R$ ${formatBRL(portfolioStats.activeCapital)}`,
            `• Falta receber: R$ ${formatBRL(portfolioStats.activeBalance)}`,
            `• Ciclo atual: R$ ${formatBRL(portfolioStats.cycleProfit)} (${portfolioStats.cycleYieldPct.toFixed(1)}%)`,
            `• Lucro acumulado: R$ ${formatBRL(portfolioStats.globalTotalInterestReceived)}`,
            `• Em atraso (PAR ${portfolioStats.defaultRate.toFixed(1)}%): R$ ${formatBRL(portfolioStats.lateAmount)}`
        ].join('\n'));

        if (includeGeneralList && portfolioStats.activeLoansList.length > 0) {
            const lines = [`*CONTRATOS EM ABERTO (${portfolioStats.activeLoansList.length})*`];
            portfolioStats.activeLoansList.slice(0, 40).forEach(c => {
                lines.push(`• ${c.clientName} — R$ ${formatBRL(c.amount)} (${c.frequency})${c.isLate ? ' [Atrasado]' : ''}`);
            });
            if (portfolioStats.activeLoansList.length > 40) {
                lines.push(`... e mais ${portfolioStats.activeLoansList.length - 40} contratos.`);
            }
            sections.push(lines.join('\n'));
        }

        return sections.join('\n\n');
    }, [portfolioStats, includeGeneralList]);

    const activeMessage = activeTab === 'daily' ? formattedDailyMessage : formattedGeneralMessage;

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(activeMessage);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            const textArea = document.createElement('textarea');
            textArea.value = activeMessage;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const handleShareWhatsApp = () => {
        openWhatsApp(undefined, activeMessage);
    };

    const changeDate = (days: number) => {
        const d = new Date(selectedDate);
        d.setDate(d.getDate() + days);
        setSelectedDate(d);
    };

    if (!isOpen) return null;

    return (
        <div role="dialog" aria-modal="true" aria-label="Relatório WhatsApp" className="fixed inset-0 z-[150] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200 overscroll-contain">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose}></div>

            <div className="relative bg-white border border-gray-200/80 rounded-3xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center shrink-0 border border-gray-200/70">
                            <Share2 className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-base font-bold text-gray-900 leading-tight truncate">
                                Relatório WhatsApp
                            </h3>
                            <p className="text-xs text-gray-400 truncate">
                                Resumo único pronto para copiar ou enviar
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        aria-label="Fechar"
                        onClick={onClose}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer shrink-0"
                    >
                        <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                </div>

                {/* Tabs */}
                <div className="px-5 pt-3">
                    <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 dark:bg-white/5 rounded-xl">
                        <button
                            onClick={() => setActiveTab('daily')}
                            className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'daily'
                                    ? 'bg-white dark:bg-card-dark text-gray-900 dark:text-white shadow-xs'
                                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'
                            }`}
                        >
                            <Calendar className="w-3.5 h-3.5" />
                            Fechamento do Dia
                        </button>
                        <button
                            onClick={() => setActiveTab('general')}
                            className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                activeTab === 'general'
                                    ? 'bg-white dark:bg-card-dark text-gray-900 dark:text-white shadow-xs'
                                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'
                            }`}
                        >
                            <TrendingUp className="w-3.5 h-3.5" />
                            Posição da Carteira
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 no-scrollbar">
                    {activeTab === 'daily' ? (
                        <div className="space-y-3">
                            {/* Seletor de Data */}
                            <div className="flex items-center justify-between bg-gray-50 dark:bg-white/[0.03] px-2 py-1.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                <button
                                    onClick={() => changeDate(-1)}
                                    className="p-1.5 rounded-lg hover:bg-gray-200/70 dark:hover:bg-white/10 text-gray-500 transition-colors cursor-pointer"
                                    title="Dia anterior"
                                >
                                    <ChevronLeft className="w-4 h-4" />
                                </button>
                                <div className="text-center">
                                    <span className="text-xs font-bold text-gray-900 dark:text-white block tabular-nums">
                                        {selectedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}
                                    </span>
                                    <span className="text-[10px] text-gray-400 capitalize block">
                                        {isSameDay(selectedDate, new Date()) ? 'Hoje • ' : ''}
                                        {selectedDate.toLocaleDateString('pt-BR', { weekday: 'long' })}
                                    </span>
                                </div>
                                <button
                                    onClick={() => changeDate(1)}
                                    className="p-1.5 rounded-lg hover:bg-gray-200/70 dark:hover:bg-white/10 text-gray-500 transition-colors cursor-pointer"
                                    title="Próximo dia"
                                >
                                    <ChevronRight className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Mini KPIs neutros */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Recebido</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {loading ? '...' : `R$ ${formatBRL(dailyMovement.totalReceivedDay)}`}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium tabular-nums">
                                        {dailyMovement.entries.length} {dailyMovement.entries.length === 1 ? 'entrada' : 'entradas'}
                                    </span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Emprestado</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {loading ? '...' : `R$ ${formatBRL(dailyMovement.totalLentDay)}`}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium tabular-nums">
                                        {dailyMovement.newLoansDay.length} {dailyMovement.newLoansDay.length === 1 ? 'contrato' : 'contratos'}
                                    </span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Ciclo Atual</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {loading ? '...' : `R$ ${formatBRL(portfolioStats.cycleProfit)}`}
                                    </span>
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                                        {portfolioStats.cycleYieldPct.toFixed(1)}% s/ capital
                                    </span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Capital Rua</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {loading ? '...' : `R$ ${formatBRL(portfolioStats.activeCapital)}`}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium tabular-nums">
                                        PAR {portfolioStats.defaultRate.toFixed(1)}%
                                    </span>
                                </div>
                            </div>

                            {/* Chavinhas rápidas dos blocos */}
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {[
                                    { label: 'Entradas', active: showEntries, toggle: () => setShowEntries(v => !v) },
                                    { label: 'Empréstimos do dia', active: showDailyLoans, toggle: () => setShowDailyLoans(v => !v) },
                                    { label: 'Fechamentos & Carteira', active: showClosings, toggle: () => setShowClosings(v => !v) },
                                    { label: 'Previsto vs Realizado', active: showScheduledSummary, toggle: () => setShowScheduledSummary(v => !v) }
                                ].map((chip) => (
                                    <button
                                        key={chip.label}
                                        type="button"
                                        onClick={chip.toggle}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border ${
                                            chip.active
                                                ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900 dark:border-white'
                                                : 'bg-white dark:bg-transparent text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-gray-300'
                                        }`}
                                    >
                                        {chip.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Clientes</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {portfolioStats.activeClientsCount}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium tabular-nums">
                                        {portfolioStats.activeLoansCount} contratos
                                    </span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Capital Rua</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        R$ {formatBRL(portfolioStats.activeCapital)}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium">em aberto</span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Falta Receber</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        R$ {formatBRL(portfolioStats.activeBalance)}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium">saldo ativo</span>
                                </div>

                                <div className="bg-gray-50/70 dark:bg-white/[0.03] p-2.5 rounded-xl border border-gray-200/70 dark:border-white/5">
                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider block">Inadimpl.</span>
                                    <span className="text-xs font-black text-gray-900 dark:text-white block mt-0.5 tabular-nums">
                                        {portfolioStats.defaultRate.toFixed(1)}%
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium tabular-nums">
                                        {portfolioStats.lateContractsCount} atrasados
                                    </span>
                                </div>
                            </div>

                            <label className="flex items-center gap-2 cursor-pointer px-0.5">
                                <input
                                    type="checkbox"
                                    checked={includeGeneralList}
                                    onChange={(e) => setIncludeGeneralList(e.target.checked)}
                                    className="w-4 h-4 rounded text-gray-900 focus:ring-gray-500 border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800"
                                />
                                <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
                                    Incluir lista de contratos em aberto na mensagem
                                </span>
                            </label>
                        </div>
                    )}

                    {/* WhatsApp Preview Box */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between px-0.5">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                <MessageSquare className="w-3.5 h-3.5 text-gray-400" /> Prévia da Mensagem
                            </span>
                            <span className="text-[10px] text-gray-400 font-mono tabular-nums">
                                {activeMessage.length} caracteres
                            </span>
                        </div>
                        <div className="bg-[#EFEAE2] dark:bg-[#0C1317] p-3.5 rounded-2xl border border-[#D1D7DB] dark:border-[#222E35] font-mono text-[11px] leading-relaxed text-[#111B21] dark:text-[#E9EDEF] whitespace-pre-wrap max-h-60 overflow-y-auto no-scrollbar">
                            {loading ? 'Carregando dados...' : activeMessage}
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="px-5 py-4 border-t border-gray-100 dark:border-white/5 flex items-center gap-3">
                    <button
                        onClick={handleCopy}
                        className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                            copied
                                ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white'
                                : 'bg-white dark:bg-card-dark text-gray-800 dark:text-white border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-white/5'
                        }`}
                    >
                        {copied ? (
                            <>
                                <Check className="w-4 h-4" /> Copiado
                            </>
                        ) : (
                            <>
                                <Copy className="w-4 h-4" /> Copiar Texto
                            </>
                        )}
                    </button>

                    <button
                        onClick={handleShareWhatsApp}
                        className="flex-1 flex items-center justify-center gap-2 py-3 bg-gray-900 hover:bg-black dark:bg-white dark:hover:bg-gray-100 text-white dark:text-gray-900 text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer"
                    >
                        <MessageSquare className="w-4 h-4" />
                        Enviar no WhatsApp
                    </button>
                </div>
            </div>
        </div>
    );
};
