import React, { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, TrendingUp, DollarSign, Users, AlertTriangle, Download, Calendar, Filter, Phone, CheckCircle, Clock, ArrowDown, Wallet, PieChart as PieIcon, Info, Search, Bell, Share2, Zap, Layers, RefreshCw, X, MessageCircle, ArrowUpRight, ArrowDownRight, Copy, Check, Lock, Trash2, History } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { Loan, Client } from '../types';
import { generateInstallments, calculateDirectCycleProfit } from '../utils/loanUtils';
import { processRecurringInterest } from '../utils/interestUtils';
import { Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import * as XLSX from 'xlsx';
import { ShareReportModal } from '../components/ShareReportModal';
import { openWhatsApp } from '../utils/whatsappUtils';

interface ReportsProps {
    onBack: () => void;
    onLoanSelect?: (id: string) => void;
}

export const Reports: React.FC<ReportsProps> = ({ onBack, onLoanSelect }) => {
    const [loading, setLoading] = useState(true);
    const [loans, setLoans] = useState<any[]>([]);
    const [amortizations, setAmortizations] = useState<any[]>([]);
    const [fines, setFines] = useState<any[]>([]);
    const [showReportModal, setShowReportModal] = useState(false);

    // Filters
    const [filterPeriod, setFilterPeriod] = useState<'all' | 'today' | 'week' | 'month'>('all');
    const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'paid' | 'late'>('all');
    const [filterClient, setFilterClient] = useState('');
    const [filterFrequency, setFilterFrequency] = useState<'all' | 'Diária' | 'Quinzenal' | 'Mensal'>('all');
    const [profitSearch, setProfitSearch] = useState('');
    const [profitStatusFilter, setProfitStatusFilter] = useState<'all' | 'active' | 'late' | 'paid'>('active');
    const [copiedProfit, setCopiedProfit] = useState(false);

    // Desktop Enterprise States
    const [pcPeriodFilter, setPcPeriodFilter] = useState<'this_month' | 'last_month' | 'last_3m' | 'last_6m' | 'all'>('this_month');
    const [chartMonthsCount, setChartMonthsCount] = useState<6 | 12>(6);
    const [chartViewMode, setChartViewMode] = useState<'cashflow' | 'profit'>('cashflow');
    const [agingFilter, setAgingFilter] = useState<'all' | '1-7' | '8-30' | '30+'>('all');
    const [bottomTab, setBottomTab] = useState<'profit' | 'closings'>('profit');

    // Monthly Closings State
    const [closings, setClosings] = useState<any[]>([]);
    const [closingsTableMissing, setClosingsTableMissing] = useState(false);
    const [showClosingModal, setShowClosingModal] = useState(false);
    const [savingClosing, setSavingClosing] = useState(false);
    const [closingMonth, setClosingMonth] = useState('');
    const [closingDate, setClosingDate] = useState('');
    const [closingCycleProfitInput, setClosingCycleProfitInput] = useState('');
    const [closingCapitalInput, setClosingCapitalInput] = useState('');
    const [closingNotes, setClosingNotes] = useState('');

    const [alertModal, setAlertModal] = useState<{
        open: boolean;
        title: string;
        message: string;
        onConfirm?: () => void;
        confirmText?: string;
    }>({ open: false, title: '', message: '' });

    useEffect(() => {
        fetchData();
    }, []);

    const fetchData = async () => {
        setLoading(true);
        try {
            const { data: loansData, error: loansError } = await supabase
                .from('loans')
                .select('*, client:clients(name, phone)');

            if (loansError) throw loansError;

            // Process recurring interest before calculating summary (Sync with Dashboard)
            const updated = await processRecurringInterest(loansData || []);

            let finalLoansData = loansData;
            if (updated) {
                const { data: freshLoans } = await supabase
                    .from('loans')
                    .select('*, client:clients(name, phone)');
                finalLoansData = freshLoans;
            }

            const { data: amortData, error: amortError } = await supabase
                .from('loan_amortizations')
                .select('*')
                .order('created_at', { ascending: true });

            if (amortError) throw amortError;

            const { data: finesData } = await supabase
                .from('installment_fines')
                .select('*');

            setLoans(finalLoansData || []);
            setAmortizations(amortData || []);
            setFines(finesData || []);

            try {
                const { data: closingsData, error: closingsError } = await supabase
                    .from('monthly_closings')
                    .select('*')
                    .order('closing_date', { ascending: false });

                if (closingsError) {
                    if (closingsError.code === '42P01' || closingsError.message?.toLowerCase().includes('monthly_closings')) {
                        setClosingsTableMissing(true);
                    }
                } else {
                    setClosingsTableMissing(false);
                    setClosings(closingsData || []);
                }
            } catch (closingErr) {
                console.warn("Tabela monthly_closings ainda não criada:", closingErr);
            }
        } catch (error) {
            console.error("Erro ao buscar dados do relatório:", error);
        } finally {
            setLoading(false);
        }
    };

    // --- PROCESSAMENTO DE DADOS COM FILTROS ---
    const filteredLoans = useMemo(() => {
        return loans.filter(loan => {
            if (filterStatus !== 'all' && loan.status !== filterStatus) return false;
            if (filterFrequency !== 'all' && loan.frequency !== filterFrequency) return false;
            if (filterClient && !loan.client?.name?.toLowerCase().includes(filterClient.toLowerCase())) return false;
            return true;
        });
    }, [loans, filterStatus, filterFrequency, filterClient]);

    // Radiografia Comparativa por Modalidade (Diária, Quinzenal, Mensal)
    const frequencyBreakdown = useMemo(() => {
        const modalities: { key: 'Diária' | 'Quinzenal' | 'Mensal'; label: string }[] = [
            { key: 'Diária', label: 'Diárias' },
            { key: 'Quinzenal', label: 'Quinzenais' },
            { key: 'Mensal', label: 'Mensais' }
        ];

        return modalities.map(mod => {
            const freqLoans = loans.filter(l => l.frequency === mod.key);
            const activeLoans = freqLoans.filter(l => l.status === 'active' || l.status === 'late');

            let capitalLent = 0;
            let totalContractual = 0;
            let amountPaid = 0;
            let balanceOpen = 0;
            let lateSum = 0;
            const activeClients = new Set();

            freqLoans.forEach(loan => {
                const cap = Number(loan.amount) || 0;
                const bal = Number(loan.balance) || 0;
                const instVal = Number(loan.installment_value) || 0;
                const instCount = Number(loan.installments) || 1;
                const isAluguel = loan.frequency === 'Aluguel';
                const totalDebt = isAluguel ? cap : (instVal * instCount);
                const paid = loan.amount_paid !== undefined && loan.amount_paid !== null
                    ? Number(loan.amount_paid)
                    : Math.max(0, totalDebt - bal);

                capitalLent += cap;
                amountPaid += paid;
                balanceOpen += bal;
                totalContractual += (totalDebt > 0 ? totalDebt : cap);

                if (loan.status !== 'paid') {
                    activeClients.add(loan.client_id);
                }

                const insts = generateInstallments(loan);
                insts.forEach(inst => {
                    if (inst.status === 'late') {
                        lateSum += inst.value;
                    }
                });
            });

            const totalInterest = Math.max(0, totalContractual - capitalLent);
            const yieldRate = capitalLent > 0 ? (totalInterest / capitalLent) * 100 : 0;
            const progress = totalContractual > 0 ? Math.round((amountPaid / totalContractual) * 100) : 0;

            return {
                ...mod,
                count: freqLoans.length,
                activeCount: activeLoans.length,
                activeClientsCount: activeClients.size,
                capitalLent,
                totalContractual,
                totalInterest,
                amountPaid,
                balanceOpen,
                lateSum,
                yieldRate,
                progress
            };
        });
    }, [loans]);

    // Função única de cálculo de lucro (Regra: Parcelados só após quitação; Mensal 1x e Aluguel na renovação/diária)
    const calculateLoanProfitMetrics = (loan: any, allFines: any[]) => {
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
            if (totalDebt > 0) {
                loanReceived = Math.max(0, totalDebt - bal);
            } else {
                loanReceived = Math.max(0, cap - bal);
            }
            loanReceived += renewalsInt;
        }

        const loanFinesValue = allFines
            .filter(f => f.loan_id === loan.id)
            .reduce((s, f) => s + (Number(f.fine_value) || 0), 0);

        let realizedProfit = 0;
        let currentExceededProfit = 0;
        let pendingProfit = 0;

        if (loan.status === 'paid') {
            const exceededCapital = Math.max(0, loanReceived - cap);
            currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
            realizedProfit = renewalsInt + currentExceededProfit;
        } else if (isRotatingLoan) {
            realizedProfit = renewalsInt;
            const principalAlreadyPaid = Math.max(0, loanReceived - renewalsInt);
            const remainingPrincipal = Math.max(0, cap - principalAlreadyPaid);
            pendingProfit = Math.max(0, (bal + loanFinesValue) - remainingPrincipal);
        } else if (isQuinzenal) {
            const totalContractInterest = Math.max(0, totalDebt - cap);
            const basePaid = Math.max(0, loanReceived - renewalsInt);
            const proportionalInt = totalDebt > 0 ? Math.min(totalContractInterest, basePaid * (totalContractInterest / totalDebt)) : 0;
            realizedProfit = renewalsInt + proportionalInt;
            pendingProfit = Math.max(0, (loanReceived + bal + loanFinesValue) - cap - realizedProfit);
        } else {
            // Parcelados ativos: lucro só é contabilizado após a quitação total do contrato
            realizedProfit = 0;
            pendingProfit = Math.max(0, (loanReceived + bal + loanFinesValue) - cap);
        }

        const contractTotal = totalDebt > 0 ? totalDebt : cap;
        const expectedProfit = loan.status === 'paid'
            ? realizedProfit
            : isAluguel
                ? realizedProfit + pendingProfit
                : Math.max(realizedProfit + pendingProfit, Math.max(0, contractTotal - cap));

        return {
            cap,
            bal,
            totalDebt,
            contractTotal,
            renewalsInt: loan.status !== 'paid' && isRotatingLoan ? renewalsInt : 0,
            loanReceived,
            currentExceededProfit,
            realizedProfit,
            pendingProfit,
            expectedProfit,
            loanFinesValue,
        };
    };

    // Resumo Cards
    const summary = useMemo(() => {
        let totalLent = 0;
        let totalReceived = 0;
        let totalToReceive = 0;
        let totalPrincipalOpen = 0;
        let lateAmount = 0;
        let activeClients = new Set();
        let totalInterestReceived = 0;
        let interestFromPaidLoans = 0;
        let interestFromRenewals = 0;
        let interestFromActiveExceeded = 0;
        let totalInterestPending = 0;
        let totalPrincipalReceived = 0;
        let activeContractualCapital = 0;
        let activeContractualInterest = 0;
        let activeBalance = 0;

        filteredLoans.forEach(loan => {
            const m = calculateLoanProfitMetrics(loan, fines);
            totalReceived += m.loanReceived;

            const isCapitalCovered = loan.status === 'paid' || (m.loanReceived >= m.cap && m.cap > 0);
            if (isCapitalCovered) {
                totalPrincipalReceived += m.cap;
            } else {
                totalPrincipalOpen += m.cap;
            }

            if (loan.status !== 'paid') {
                totalToReceive += (m.loanReceived + m.bal + m.loanFinesValue);
                activeBalance += m.bal;
                activeClients.add(loan.client_id);

                activeContractualCapital += m.cap;
                activeContractualInterest += Math.max(0, m.contractTotal - m.cap);
            }

            totalLent += m.cap;

            if (loan.status !== 'paid') {
                const loanFines = fines.filter(f => f.loan_id === loan.id);
                const insts = generateInstallments(loan, loanFines);
                const overdueInsts = insts.filter(inst => inst.status === 'late');
                if (overdueInsts.length > 0) {
                    lateAmount += overdueInsts.reduce((sum, inst) => sum + inst.value, 0);
                } else if (loan.status === 'late') {
                    lateAmount += m.bal;
                }
            }

            totalInterestReceived += m.realizedProfit;
            interestFromRenewals += m.renewalsInt;

            if (loan.status === 'paid') {
                interestFromPaidLoans += m.realizedProfit;
            } else {
                interestFromActiveExceeded += m.currentExceededProfit;
                totalInterestPending += m.pendingProfit;
            }
        });

        const defaultRate = totalToReceive > 0 ? (lateAmount / totalToReceive) * 100 : 0;

        const portfolioYield = activeContractualCapital > 0
            ? (activeContractualInterest / activeContractualCapital) * 100
            : (totalLent > 0 ? ((totalInterestReceived + totalInterestPending) / totalLent) * 100 : 0);

        return {
            totalLent,
            totalReceived,
            totalToReceive,
            totalPrincipalOpen,
            lateAmount,
            activeClientsCount: activeClients.size,
            defaultRate,
            totalInterestReceived,
            interestFromPaidLoans,
            interestFromRenewals,
            interestFromActiveExceeded,
            totalInterestPending,
            totalPrincipalReceived,
            portfolioYield,
            activeCapital: activeContractualCapital,
            activeBalance,
            activeContractualInterest
        };
    }, [filteredLoans, fines]);

    // Installments List
    const allInstallments = useMemo(() => {
        let list: any[] = [];
        const now = new Date();
        const startOfWeek = new Date(now);
        startOfWeek.setDate(now.getDate() - now.getDay());
        const endOfWeek = new Date(now);
        endOfWeek.setDate(now.getDate() - now.getDay() + 6);

        filteredLoans.forEach(loan => {
            const insts = generateInstallments(loan);
            insts.forEach(inst => {
                if (filterPeriod !== 'all') {
                    const d = inst.date;
                    if (filterPeriod === 'today' && d.toDateString() !== now.toDateString()) return;
                    if (filterPeriod === 'week' && (d < startOfWeek || d > endOfWeek)) return;
                    if (filterPeriod === 'month' && (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear())) return;
                }
                list.push({
                    ...inst,
                    loan,
                    client: loan.client
                });
            });
        });
        return list.sort((a, b) => a.date.getTime() - b.date.getTime());
    }, [filteredLoans, filterPeriod]);

    // Clientes Inadimplentes
    const lateClients = useMemo(() => {
        const clientMap = new Map();
        allInstallments.forEach(inst => {
            if (inst.status === 'late') {
                const cId = inst.loan.client_id;
                if (!clientMap.has(cId)) {
                    clientMap.set(cId, {
                        client: inst.client,
                        loanId: inst.loan.id,
                        frequency: inst.loan?.frequency || 'Mensal',
                        lateAmount: 0,
                        lateInstallments: 0,
                        maxDaysLate: 0
                    });
                }
                const data = clientMap.get(cId);
                data.lateAmount += inst.value;
                data.lateInstallments += 1;

                const daysLate = Math.floor((new Date().getTime() - inst.date.getTime()) / (1000 * 3600 * 24));
                if (daysLate > data.maxDaysLate) data.maxDaysLate = daysLate;
            }
        });
        return Array.from(clientMap.values()).sort((a, b) => b.lateAmount - a.lateAmount);
    }, [allInstallments]);



    // Data for Status Pie Chart
    const statusData = useMemo(() => {
        let active = 0, paid = 0, late = 0;
        filteredLoans.forEach(l => {
            if (l.status === 'active') active++;
            else if (l.status === 'paid') paid++;
            else if (l.status === 'late') late++;
        });
        return [
            { name: 'Ativos', value: active, color: '#3B82F6' },
            { name: 'Quitados', value: paid, color: '#10B981' },
            { name: 'Atrasados', value: late, color: '#EF4444' }
        ];
    }, [filteredLoans]);

    // Cálculos Operacionais do Dia
    const todayStart = useMemo(() => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return d;
    }, []);

    const todayZero = useMemo(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }, []);

    const receivedToday = useMemo(() => {
        const freqLoanIds = new Set(filteredLoans.map(l => l.id));
        return amortizations
            .filter(a => {
                if (filterFrequency !== 'all' && !freqLoanIds.has(a.loan_id)) return false;
                return a.created_at && new Date(a.created_at).getTime() >= todayStart.getTime();
            })
            .reduce((sum, a) => sum + (Number(a.amount_paid) || 0), 0);
    }, [amortizations, todayStart, filteredLoans, filterFrequency]);

    const todayCharges = useMemo(() => {
        const list: any[] = [];
        loans.forEach(loan => {
            if (filterFrequency !== 'all' && loan.frequency !== filterFrequency) return;
            if (loan.status !== 'paid') {
                const loanFines = fines.filter(f => f.loan_id === loan.id);
                const insts = generateInstallments(loan, loanFines);
                const todayInsts = insts.filter(inst => {
                    const instDate = new Date(inst.date);
                    const instDateZero = new Date(instDate.getFullYear(), instDate.getMonth(), instDate.getDate());
                    return instDateZero.getTime() === todayZero.getTime() && inst.status !== 'paid';
                });

                todayInsts.forEach(inst => {
                    list.push({
                        loanId: loan.id,
                        clientId: loan.client_id,
                        clientName: loan.client?.name || 'Cliente',
                        clientPhone: loan.client?.phone,
                        clientAvatar: loan.client?.avatar_url,
                        installmentNumber: inst.number,
                        totalInstallments: loan.installments || 1,
                        amount: inst.value,
                        frequency: loan.frequency || 'Diária'
                    });
                });
            }
        });
        return list;
    }, [loans, fines, todayZero, filterFrequency]);

    const enrichedLateLoans = useMemo(() => {
        const list: any[] = [];
        loans.forEach(loan => {
            if (filterFrequency !== 'all' && loan.frequency !== filterFrequency) return;
            if (loan.status !== 'paid') {
                const loanFines = fines.filter(f => f.loan_id === loan.id);
                const insts = generateInstallments(loan, loanFines);
                const overdueInsts = insts.filter(inst => inst.status === 'late');
                if (overdueInsts.length > 0 || loan.status === 'late') {
                    const overdueAmount = overdueInsts.reduce((sum, i) => sum + i.value, 0) || Number(loan.balance);
                    const oldestDate = overdueInsts[0]?.date;
                    const daysLate = oldestDate 
                        ? Math.max(1, Math.floor((todayZero.getTime() - new Date(oldestDate).getTime()) / (1000 * 60 * 60 * 24)))
                        : 1;

                    list.push({
                        ...loan,
                        overdueAmount,
                        daysLate,
                        overdueCount: overdueInsts.length
                    });
                }
            }
        });
        return list.sort((a, b) => (b.daysLate || 0) - (a.daysLate || 0));
    }, [loans, fines, todayZero, filterFrequency]);

    // Aging (Envelhecimento da fila de atraso)
    const agingStats = useMemo(() => {
        const b1_7 = { count: 0, amount: 0 };
        const b8_30 = { count: 0, amount: 0 };
        const b30p = { count: 0, amount: 0 };

        enrichedLateLoans.forEach(l => {
            const d = l.daysLate || 1;
            const amt = Number(l.overdueAmount) || 0;
            if (d <= 7) {
                b1_7.count += 1;
                b1_7.amount += amt;
            } else if (d <= 30) {
                b8_30.count += 1;
                b8_30.amount += amt;
            } else {
                b30p.count += 1;
                b30p.amount += amt;
            }
        });

        return { b1_7, b8_30, b30p };
    }, [enrichedLateLoans]);

    const filteredLateLoans = useMemo(() => {
        if (agingFilter === 'all') return enrichedLateLoans;
        return enrichedLateLoans.filter(l => {
            const d = l.daysLate || 1;
            if (agingFilter === '1-7') return d <= 7;
            if (agingFilter === '8-30') return d > 7 && d <= 30;
            return d > 30;
        });
    }, [enrichedLateLoans, agingFilter]);

    const openClosingModal = () => {
        const now = new Date();
        // Se estamos nos primeiros 5 dias do mês e ainda não fechamos o mês passado, sugerimos o mês passado
        const refDate = now.getDate() <= 5
            ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
            : new Date(now.getFullYear(), now.getMonth(), 1);
        const refMonth = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`;
        const defaultClosingDate = now.getDate() <= 5
            ? new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0]
            : now.toISOString().split('T')[0];

        const defaultEndMs = new Date(`${defaultClosingDate}T23:59:59`).getTime();
        const directCycleProfit = calculateDirectCycleProfit(loans, amortizations, latestClosing, defaultEndMs);

        setClosingMonth(refMonth);
        setClosingDate(defaultClosingDate);
        setClosingCycleProfitInput(directCycleProfit.toFixed(2));
        setClosingCapitalInput(globalActiveCapital.toFixed(2));
        setClosingNotes('');
        setShowClosingModal(true);
    };

    const parseClosingNumber = (raw: string) => {
        const cleaned = raw.trim().replace(/\s+/g, '');
        if (!cleaned) return NaN;
        if (cleaned.includes(',')) {
            return Number(cleaned.replace(/\./g, '').replace(',', '.'));
        }
        return Number(cleaned);
    };

    const handleSaveClosing = async (e: React.FormEvent) => {
        e.preventDefault();
        if (closingsTableMissing) {
            setAlertModal({
                open: true,
                title: 'Tabela não encontrada',
                message: 'Execute primeiro o script SQL "criar_fechamentos_mensais.sql" no SQL Editor do Supabase para habilitar os fechamentos mensais.'
            });
            return;
        }
        const parsedCycleProfit = parseClosingNumber(closingCycleProfitInput);
        const parsedCapital = parseClosingNumber(closingCapitalInput);
        if (isNaN(parsedCycleProfit) || parsedCycleProfit < 0 || isNaN(parsedCapital) || parsedCapital < 0) {
            setAlertModal({
                open: true,
                title: 'Valor Inválido',
                message: 'Informe valores válidos para o lucro do ciclo e o capital na praça.'
            });
            return;
        }

        setSavingClosing(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error('Usuário não autenticado.');

            const cycleProfit = parsedCycleProfit;

            // Métricas do mês de referência para histórico completo
            const [yStr, mStr] = closingMonth.split('-');
            const mStart = new Date(Number(yStr), Number(mStr) - 1, 1, 0, 0, 0, 0);
            const mEnd = new Date(Number(yStr), Number(mStr), 0, 23, 59, 59, 999);

            const lentMonth = loans
                .filter(l => l.created_at && new Date(l.created_at) >= mStart && new Date(l.created_at) <= mEnd)
                .reduce((s, l) => s + (Number(l.amount) || 0), 0);

            const receivedMonth = amortizations
                .filter(a => a.created_at && new Date(a.created_at) >= mStart && new Date(a.created_at) <= mEnd)
                .reduce((s, a) => s + (Number(a.amount_paid) || 0), 0);

            const { error } = await supabase.from('monthly_closings').insert({
                user_id: user.id,
                reference_month: closingMonth,
                closing_date: closingDate ? new Date(`${closingDate}T23:59:59`).toISOString() : new Date().toISOString(),
                cumulative_profit: globalTotalInterestReceived,
                cycle_profit: cycleProfit,
                capital_active: parsedCapital,
                total_lent_month: lentMonth,
                total_received_month: receivedMonth,
                default_rate: Number(summary.defaultRate.toFixed(2)),
                notes: closingNotes.trim() || null
            });

            if (error) throw error;

            setShowClosingModal(false);
            await fetchData();
            setAlertModal({
                open: true,
                title: 'Ciclo Fechado!',
                message: `Fechamento de ${closingMonth} registrado (Lucro do ciclo: R$ ${cycleProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}). A contagem do novo ciclo foi iniciada.`
            });
        } catch (err: any) {
            console.error('Erro ao salvar fechamento:', err);
            setAlertModal({
                open: true,
                title: 'Erro ao Fechar Mês',
                message: err.message || 'Não foi possível salvar o fechamento no banco de dados.'
            });
        } finally {
            setSavingClosing(false);
        }
    };

    const handleDeleteClosing = (closing: any) => {
        setAlertModal({
            open: true,
            title: 'Excluir Fechamento',
            message: `Deseja remover o fechamento de ${closing.reference_month} (R$ ${Number(closing.cycle_profit).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})?`,
            confirmText: 'Excluir',
            onConfirm: async () => {
                setAlertModal(prev => ({ ...prev, open: false }));
                try {
                    const { error } = await supabase.from('monthly_closings').delete().eq('id', closing.id);
                    if (error) throw error;
                    await fetchData();
                } catch (err: any) {
                    setAlertModal({
                        open: true,
                        title: 'Erro',
                        message: err.message || 'Erro ao excluir fechamento.'
                    });
                }
            }
        });
    };

    // Lista detalhada de lucro por cliente e contrato (Unificada com Recuperação de Capital)
    const clientProfitList = useMemo(() => {
        return loans.map(loan => {
            const m = calculateLoanProfitMetrics(loan, fines);
            const profitMargin = m.cap > 0 ? (m.expectedProfit / m.cap) * 100 : 0;

            return {
                id: loan.id,
                clientId: loan.client_id,
                clientName: loan.client?.name || 'Cliente',
                clientPhone: loan.client?.phone,
                frequency: loan.frequency || 'Diária',
                amount: m.cap,
                contractTotal: m.contractTotal,
                expectedProfit: m.expectedProfit,
                profitMargin,
                realizedProfit: m.realizedProfit,
                pendingProfit: m.pendingProfit,
                status: loan.status,
                balance: m.bal
            };
        });
    }, [loans, fines]);

    // Lucro e Capital global acumulados (independente do filtro de modalidade) e Lucro do Ciclo Atual
    const globalTotalInterestReceived = useMemo(() => {
        return loans.reduce((sum, loan) => sum + calculateLoanProfitMetrics(loan, fines).realizedProfit, 0);
    }, [loans, fines]);

    const globalActiveCapital = useMemo(() => {
        return loans
            .filter(loan => loan.status !== 'paid')
            .reduce((sum, loan) => sum + (Number(loan.amount) || 0), 0);
    }, [loans]);

    const latestClosing = closings.length > 0 ? closings[0] : null;

    const cycleProfitInfo = useMemo(() => {
        const baseline = latestClosing ? Number(latestClosing.cumulative_profit) || 0 : 0;
        const cycleProfit = calculateDirectCycleProfit(loans, amortizations, latestClosing);
        const lastClosingDate = latestClosing?.closing_date ? new Date(latestClosing.closing_date) : null;
        const cycleYieldPct = globalActiveCapital > 0 ? (cycleProfit / globalActiveCapital) * 100 : 0;
        return {
            cycleProfit,
            cumulativeProfit: globalTotalInterestReceived,
            baseline,
            lastClosingDate,
            lastClosingMonth: latestClosing?.reference_month || null,
            lastCycleProfit: latestClosing ? Number(latestClosing.cycle_profit) || 0 : null,
            cycleYieldPct,
        };
    }, [loans, amortizations, globalTotalInterestReceived, globalActiveCapital, latestClosing]);

    // Métricas do período selecionado no PC (Emprestado e Recebido com variação % vs mês anterior)
    const periodMetrics = useMemo(() => {
        const now = new Date();
        let currentStart: Date | null = null;
        let currentEnd: Date | null = null;
        let prevStart: Date | null = null;
        let prevEnd: Date | null = null;

        if (pcPeriodFilter === 'this_month') {
            currentStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
            currentEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
            prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
            prevEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        } else if (pcPeriodFilter === 'last_month') {
            currentStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
            currentEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
            prevStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0);
            prevEnd = new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59, 999);
        } else if (pcPeriodFilter === 'last_3m') {
            currentStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0);
            currentEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
            prevStart = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
            prevEnd = new Date(now.getFullYear(), now.getMonth() - 2, 0, 23, 59, 59, 999);
        } else if (pcPeriodFilter === 'last_6m') {
            currentStart = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
            currentEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
            prevStart = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
            prevEnd = new Date(now.getFullYear(), now.getMonth() - 5, 0, 23, 59, 59, 999);
        }

        const inRange = (dateStr: string | undefined, start: Date | null, end: Date | null) => {
            if (!start || !end) return true;
            if (!dateStr) return false;
            const t = new Date(dateStr).getTime();
            return t >= start.getTime() && t <= end.getTime();
        };

        const frequencyLoanIds = new Set(filteredLoans.map(l => l.id));

        let lentInPeriod = 0;
        let lentCountInPeriod = 0;
        let lentPrevPeriod = 0;

        filteredLoans.forEach(l => {
            const cap = Number(l.amount) || 0;
            if (inRange(l.created_at, currentStart, currentEnd)) {
                lentInPeriod += cap;
                lentCountInPeriod += 1;
            }
            if (prevStart && prevEnd && inRange(l.created_at, prevStart, prevEnd)) {
                lentPrevPeriod += cap;
            }
        });

        let receivedInPeriod = 0;
        let receivedCountInPeriod = 0;
        let receivedPrevPeriod = 0;

        amortizations.forEach(a => {
            if (filterFrequency !== 'all' && !frequencyLoanIds.has(a.loan_id)) return;
            const val = Number(a.amount_paid) || 0;
            if (inRange(a.created_at, currentStart, currentEnd)) {
                receivedInPeriod += val;
                receivedCountInPeriod += 1;
            }
            if (prevStart && prevEnd && inRange(a.created_at, prevStart, prevEnd)) {
                receivedPrevPeriod += val;
            }
        });

        const calcDelta = (curr: number, prev: number | null) => {
            if (prev === null || pcPeriodFilter === 'all') return null;
            if (prev === 0) return curr > 0 ? 100 : 0;
            return ((curr - prev) / prev) * 100;
        };

        return {
            lentInPeriod,
            lentCountInPeriod,
            lentDeltaPct: calcDelta(lentInPeriod, prevStart ? lentPrevPeriod : null),
            receivedInPeriod,
            receivedCountInPeriod,
            receivedDeltaPct: calcDelta(receivedInPeriod, prevStart ? receivedPrevPeriod : null),
        };
    }, [filteredLoans, amortizations, filterFrequency, pcPeriodFilter]);

    // Dados do Gráfico de Evolução Mensal (6M / 12M)
    const monthlyEvolutionData = useMemo(() => {
        const monthsPt = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        if (chartViewMode === 'profit') {
            const ordered = [...closings].sort((a, b) => new Date(a.closing_date).getTime() - new Date(b.closing_date).getTime());
            const items = ordered.slice(-chartMonthsCount).map(c => {
                const [y, m] = (c.reference_month || '').split('-');
                const mIdx = Number(m) - 1;
                const label = (mIdx >= 0 && mIdx < 12 && y) ? `${monthsPt[mIdx]}/${y.slice(2)}` : c.reference_month;
                return {
                    label,
                    lucro: Number(c.cycle_profit) || 0,
                    acumulado: Number(c.cumulative_profit) || 0,
                    isCurrent: false
                };
            });
            if (ordered.length > 0) {
                items.push({
                    label: 'Atual',
                    lucro: cycleProfitInfo.cycleProfit,
                    acumulado: cycleProfitInfo.cumulativeProfit,
                    isCurrent: true
                });
            }
            return items;
        }

        const now = new Date();
        const buckets: { key: string; label: string; emprestado: number; recebido: number; saldo: number }[] = [];
        const bucketMap = new Map<string, { key: string; label: string; emprestado: number; recebido: number; saldo: number }>();

        for (let i = chartMonthsCount - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const label = `${monthsPt[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`;
            const entry = { key, label, emprestado: 0, recebido: 0, saldo: 0 };
            buckets.push(entry);
            bucketMap.set(key, entry);
        }

        const frequencyLoanIds = new Set(filteredLoans.map(l => l.id));

        filteredLoans.forEach(l => {
            if (!l.created_at) return;
            const d = new Date(l.created_at);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const b = bucketMap.get(key);
            if (b) b.emprestado += Number(l.amount) || 0;
        });

        amortizations.forEach(a => {
            if (filterFrequency !== 'all' && !frequencyLoanIds.has(a.loan_id)) return;
            if (!a.created_at) return;
            const d = new Date(a.created_at);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const b = bucketMap.get(key);
            if (b) b.recebido += Number(a.amount_paid) || 0;
        });

        buckets.forEach(b => {
            b.saldo = b.recebido - b.emprestado;
        });

        return buckets;
    }, [filteredLoans, amortizations, filterFrequency, chartMonthsCount, chartViewMode, closings, cycleProfitInfo]);

    // Raio-X da Carteira Ativa por Modalidade (para gráfico Donut + KPIs no PC)
    const desktopModalityData = useMemo(() => {
        const specs: { key: string; label: string; color: string }[] = [
            { key: 'Diária', label: 'Diária', color: '#111827' },
            { key: 'Mensal', label: 'Mensal', color: '#0D9488' },
            { key: 'Quinzenal', label: 'Quinzenal', color: '#4F46E5' },
            { key: 'Aluguel', label: 'Aluguel', color: '#D97706' }
        ];

        const activeTotalCapital = loans
            .filter(l => l.status !== 'paid')
            .reduce((s, l) => s + (Number(l.amount) || 0), 0);

        return specs.map(spec => {
            const activeFreqLoans = loans.filter(l => l.status !== 'paid' && l.frequency === spec.key);
            let activeCapital = 0;
            let contractualInterest = 0;
            let lateSum = 0;

            activeFreqLoans.forEach(loan => {
                const m = calculateLoanProfitMetrics(loan, fines);
                activeCapital += m.cap;
                contractualInterest += m.expectedProfit;

                const loanFines = fines.filter(f => f.loan_id === loan.id);
                const insts = generateInstallments(loan, loanFines);
                insts.forEach(inst => {
                    if (inst.status === 'late') lateSum += inst.value;
                });
            });

            const yieldRate = activeCapital > 0 ? (contractualInterest / activeCapital) * 100 : 0;
            const sharePct = activeTotalCapital > 0 ? (activeCapital / activeTotalCapital) * 100 : 0;

            return {
                ...spec,
                activeCount: activeFreqLoans.length,
                activeCapital,
                lateSum,
                yieldRate,
                sharePct
            };
        }).filter(item => item.key !== 'Aluguel' || item.activeCount > 0);
    }, [loans, fines]);

    const filteredClientProfitList = useMemo(() => {
        return clientProfitList
            .filter(item => {
                if (filterFrequency !== 'all' && item.frequency !== filterFrequency) return false;
                if (profitStatusFilter !== 'all') {
                    if (profitStatusFilter === 'active' && item.status === 'paid') return false;
                    if (profitStatusFilter === 'late' && item.status !== 'late') return false;
                    if (profitStatusFilter === 'paid' && item.status !== 'paid') return false;
                }
                if (profitSearch && !item.clientName.toLowerCase().includes(profitSearch.toLowerCase())) {
                    return false;
                }
                return true;
            })
            .sort((a, b) => a.clientName.localeCompare(b.clientName, 'pt-BR', { sensitivity: 'base' }));
    }, [clientProfitList, filterFrequency, profitStatusFilter, profitSearch]);

    const profitTotals = useMemo(() => {
        return filteredClientProfitList.reduce((acc, item) => {
            acc.amount += item.amount;
            acc.contractTotal += item.contractTotal;
            acc.expectedProfit += item.expectedProfit;
            acc.realizedProfit += item.realizedProfit;
            acc.pendingProfit += item.pendingProfit;
            acc.balance += item.balance;
            return acc;
        }, {
            amount: 0,
            contractTotal: 0,
            expectedProfit: 0,
            realizedProfit: 0,
            pendingProfit: 0,
            balance: 0
        });
    }, [filteredClientProfitList]);

    const handleCopyProfitSummary = () => {
        if (filteredClientProfitList.length === 0) return;
        let text = `📊 *DEMONSTRATIVO DE LUCRO POR CLIENTE (AGICRED)*\n`;
        text += `Data: ${new Date().toLocaleDateString('pt-BR')}\n\n`;
        filteredClientProfitList.forEach(item => {
            const exp = item.expectedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const real = item.realizedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            text += `• *${item.clientName}* (${item.frequency})\n   Lucro Previsto: R$ ${exp} (${item.profitMargin.toFixed(0)}%) | Realizado: R$ ${real}\n`;
        });
        text += `\n-----------------------------\n`;
        text += `💰 *LUCRO TOTAL PREVISTO:* R$ ${profitTotals.expectedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
        text += `✅ *LUCRO JÁ REALIZADO:* R$ ${profitTotals.realizedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
        text += `⏳ *LUCRO A REALIZAR:* R$ ${profitTotals.pendingProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;

        navigator.clipboard.writeText(text);
        setCopiedProfit(true);
        setTimeout(() => setCopiedProfit(false), 2500);
    };

    const handleSendWhatsAppReminder = (e: React.MouseEvent, clientName: string, phone?: string, amount?: number, type: 'today' | 'late' = 'today', daysLate?: number) => {
        e.stopPropagation();
        if (!phone) {
            setAlertModal({
                open: true,
                title: 'Telefone Ausente',
                message: 'Este cliente não possui telefone cadastrado.'
            });
            return;
        }
        const formattedAmount = (amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        let message = '';
        if (type === 'late') {
            const lateText = daysLate && daysLate > 1 ? `está em atraso há ${daysLate} dias` : 'venceu e encontra-se pendente';
            message = `Olá, ${clientName}! Tudo bem?\nPassando para lembrar que sua parcela de R$ ${formattedAmount} ${lateText}. Poderia nos dar um retorno sobre a previsão de pagamento, por gentileza? Obrigado!`;
        } else {
            message = `Olá, ${clientName}! Tudo bem?\nPassando para lembrar que sua parcela de R$ ${formattedAmount} vence hoje. Segue a chave Pix para pagamento quando puder realizar. Tenha um ótimo dia!`;
        }
        openWhatsApp(phone, message);
    };

    const handleWhatsApp = (phone: string, name: string, amount: number) => {
        if (!phone) {
            setAlertModal({
                open: true,
                title: 'Telefone Ausente',
                message: 'Cliente não possui telefone cadastrado.'
            });
            return;
        }
        const text = `Olá ${name}, identificamos pendências em seu empréstimo no valor de R$ ${amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Gostaríamos de conversar para regularizar sua situação.`;
        openWhatsApp(phone, text);
    };

    const exportToExcel = () => {
        const data = allInstallments.map(i => ({
            Cliente: i.client?.name || 'N/A',
            Modalidade: i.loan?.frequency || 'Mensal',
            Parcela: i.number,
            Vencimento: i.date.toLocaleDateString('pt-BR'),
            Valor: i.value,
            Status: i.status === 'late' ? 'Atrasada' : i.status === 'paid' ? 'Paga' : 'Pendente'
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Parcelas");
        XLSX.writeFile(workbook, `Relatorio_Parcelas_${filterFrequency}.xlsx`);
    };

    const exportToCSV = () => {
        const headers = ["Cliente", "Modalidade", "Parcela", "Vencimento", "Valor", "Status"];
        const rows = allInstallments.map(i => [
            i.client?.name || 'N/A',
            i.loan?.frequency || 'Mensal',
            i.number,
            i.date.toLocaleDateString('pt-BR'),
            i.value,
            i.status === 'late' ? 'Atrasada' : i.status === 'paid' ? 'Paga' : 'Pendente'
        ]);

        const csvContent = "data:text/csv;charset=utf-8,"
            + headers.join(",") + "\n"
            + rows.map(e => e.join(",")).join("\n");

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `Relatorio_Parcelas_${filterFrequency}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <div className="flex flex-col h-full bg-background-light dark:bg-gray-900 pb-20 md:pb-0">
            {/* Header Mobile */}
            <header className="md:hidden bg-black text-white px-6 pt-8 pb-5 rounded-b-[40px] relative z-10 sticky top-0">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                        <button type="button" onClick={onBack} aria-label="Voltar" className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center backdrop-blur-sm border border-white/20 hover:bg-white/20 transition-colors">
                            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                        </button>
                        <h1 className="text-xl font-bold tracking-tight">Painel de Controle</h1>
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setShowReportModal(true)}
                            className="p-2 bg-white/10 rounded-lg hover:bg-white/20 text-white transition active:scale-95"
                            title="Relatório WhatsApp"
                            aria-label="Relatório WhatsApp"
                        >
                            <Share2 className="w-5 h-5" aria-hidden="true" />
                        </button>
                        <button type="button" onClick={exportToExcel} className="p-2 bg-white/10 rounded-lg hover:bg-white/20 transition" title="Exportar Excel" aria-label="Exportar Excel">
                            <Download className="w-5 h-5" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Filtro de Modalidade Mobile */}
                <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
                    {[
                        { id: 'all', label: 'Todas' },
                        { id: 'Diária', label: 'Diárias' },
                        { id: 'Quinzenal', label: 'Quinzenais' },
                        { id: 'Mensal', label: 'Mensais' }
                    ].map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setFilterFrequency(tab.id as any)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                                filterFrequency === tab.id
                                    ? 'bg-white text-black shadow-md'
                                    : 'bg-white/10 text-white/70 hover:bg-white/20'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </header>

            {loading ? (
                <div className="flex-1 flex items-center justify-center p-10">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                </div>
            ) : (
                <>
                    {/* --- MOBILE VIEW --- */}
                    <main className="md:hidden flex-1 px-4 pt-6 overflow-y-auto space-y-6 w-full">

                        {/* 1 - CARDS DE RESUMO FINANCEIRO (REDESIGNED STYLE) */}
                        <section className="space-y-4">
                            {/* 1.1 - Carteira Ativa (Main Card) */}
                            <div className="bg-gray-900 rounded-2xl p-6 shadow-sm border border-gray-800 text-white relative">
                                <div>
                                    <div className="flex items-center gap-1.5 mb-2 group/tooltip">
                                        <p className="text-gray-400 text-[10px] font-bold uppercase tracking-wider">Carteira Ativa</p>
                                        <Info className="w-3.5 h-3.5 text-gray-400 cursor-help" />
                                        {/* Tooltip Content */}
                                        <div className="absolute top-8 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-0 w-64 sm:w-72 p-3 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl text-xs font-normal text-gray-200 opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-[100] pointer-events-none">
                                            Soma total de todo o capital emprestado + juros previstos que ainda não foram pagos pelos clientes.
                                            <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-4 w-3 h-3 bg-gray-900 border-t border-l border-gray-700 rotate-45"></div>
                                        </div>
                                    </div>
                                    <div className="flex items-baseline gap-2 mb-4">
                                        <span className="text-lg font-bold opacity-70">R$</span>
                                        <h2 className="text-3xl font-black tracking-tight leading-none whitespace-nowrap">
                                            {summary.totalToReceive.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </h2>
                                    </div>
                                    <div className="flex items-center gap-2 text-xs font-medium text-gray-400 pt-3 border-t border-gray-800 dark:border-gray-700">
                                        <PieIcon className="w-3.5 h-3.5" />
                                        <span>Capital + Juros Totais Previstos</span>
                                    </div>
                                </div>
                            </div>

                            {/* 1.2 - Em Atraso & Inadimplência (Grid) */}
                            <div className="grid grid-cols-2 gap-4">
                                {/* Em Atraso */}
                                <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 shadow-sm border border-gray-100 dark:border-gray-700 relative">
                                    <div className="w-10 h-10 bg-amber-50 dark:bg-amber-900/20 rounded-full flex items-center justify-center mb-3">
                                        <Clock className="w-5 h-5 text-amber-500" />
                                    </div>
                                    <div className="flex items-center gap-1 mb-1 group/tooltip">
                                        <p className="text-gray-400 text-[10px] font-bold uppercase tracking-wider">Em Atraso</p>
                                        <Info className="w-3 h-3 text-gray-300 dark:text-gray-600 cursor-help" />
                                        {/* Tooltip Content */}
                                        <div className="absolute top-8 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-0 w-48 p-3 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl text-xs font-normal text-gray-200 opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-[100] pointer-events-none">
                                            Somatório de todas as parcelas que já venceram e ainda não foram pagas.
                                            <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-4 w-3 h-3 bg-gray-900 border-t border-l border-gray-700 rotate-45"></div>
                                        </div>
                                    </div>
                                    <h3 className="text-lg font-black text-gray-900 dark:text-white mb-2">
                                        R$ {summary.lateAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </h3>

                                </div>

                                {/* Inadimplência */}
                                <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 shadow-sm border border-gray-100 dark:border-gray-700 relative">
                                    <div className="w-10 h-10 bg-rose-50 dark:bg-rose-900/20 rounded-full flex items-center justify-center mb-3">
                                        <AlertTriangle className="w-5 h-5 text-rose-500" />
                                    </div>
                                    <div className="flex items-center gap-1 mb-1 group/tooltip">
                                        <p className="text-gray-400 text-[10px] font-bold uppercase tracking-wider">Inadimplência</p>
                                        <Info className="w-3 h-3 text-gray-300 dark:text-gray-600 cursor-help" />
                                        {/* Tooltip Content */}
                                        <div className="absolute top-8 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-0 w-48 p-3 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl text-xs font-normal text-gray-200 opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-[100] pointer-events-none">
                                            Porcentagem da sua carteira total (saldo devedor) que está em risco por atraso.
                                            <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-4 w-3 h-3 bg-gray-900 border-t border-l border-gray-700 rotate-45"></div>
                                        </div>
                                    </div>
                                    <h3 className="text-lg font-black text-gray-900 dark:text-white mb-2">
                                        {summary.defaultRate.toFixed(2)}%
                                    </h3>
                                    <div className="w-full h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden mt-3">
                                        <div className="h-full bg-rose-500 rounded-full" style={{ width: `${Math.min(100, summary.defaultRate)}%` }}></div>
                                    </div>
                                </div>
                            </div>



                            {/* 1.4 - Clientes (Horizontal) */}
                            <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-700 flex items-center justify-between">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 bg-gray-50 dark:bg-gray-700 rounded-2xl flex items-center justify-center">
                                        <Users className="w-6 h-6 text-gray-400" />
                                    </div>
                                    <div>
                                        <h3 className="text-base font-black text-gray-900 dark:text-white leading-none">CLIENTES ATIVOS</h3>
                                    </div>
                                </div>
                                <span className="text-3xl font-black text-blue-600">{summary.activeClientsCount}</span>
                            </div>
                        </section>
                        {/* GRÁFICOS */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* 3 - GRÁFICO DE STATUS (REDESIGNED) */}
                            <section className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 col-span-full">
                                <h2 className="text-sm font-black text-gray-400 uppercase tracking-widest mb-6">STATUS DA CARTEIRA</h2>

                                <div className="flex flex-row items-center justify-center max-w-2xl mx-auto gap-10 sm:gap-16">
                                    {/* O Gráfico */}
                                    <div className="h-32 w-32 sm:h-48 sm:w-48 relative flex-shrink-0">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <PieChart>
                                                <Pie
                                                    data={statusData}
                                                    innerRadius={35}
                                                    outerRadius={55}
                                                    paddingAngle={8}
                                                    cornerRadius={10}
                                                    dataKey="value"
                                                    stroke="none"
                                                    className="sm:hidden"
                                                >
                                                    {statusData.map((entry, index) => (
                                                        <Cell key={`cell-${index}`} fill={entry.color} />
                                                    ))}
                                                </Pie>
                                                <Pie
                                                    data={statusData}
                                                    innerRadius={60}
                                                    outerRadius={80}
                                                    paddingAngle={10}
                                                    cornerRadius={10}
                                                    dataKey="value"
                                                    stroke="none"
                                                    className="hidden sm:block"
                                                >
                                                    {statusData.map((entry, index) => (
                                                        <Cell key={`cell-lg-${index}`} fill={entry.color} />
                                                    ))}
                                                </Pie>
                                                <Tooltip
                                                    contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                                                />
                                            </PieChart>
                                        </ResponsiveContainer>
                                        {/* Centro do Donut */}
                                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                            <span className="text-[8px] sm:text-xs text-gray-400 font-bold uppercase">Total</span>
                                            <span className="text-sm sm:text-xl font-black text-gray-900 dark:text-white">
                                                {statusData.reduce((a, b) => a + b.value, 0)}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Legendas Estilo Conceito */}
                                    <div className="flex flex-col gap-3 flex-1">
                                        {statusData.map((item, idx) => (
                                            <div key={idx} className="flex items-center gap-2 sm:gap-3">
                                                <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }}></div>
                                                <div className="min-w-0">
                                                    <div className="flex items-baseline gap-1">
                                                        <span className="text-base sm:text-lg font-black text-gray-900 dark:text-white">{item.value}</span>
                                                        <span className="text-[8px] sm:text-[10px] font-bold text-gray-400 uppercase truncate">Empréstimos</span>
                                                    </div>
                                                    <p className="text-[10px] sm:text-xs text-gray-500 font-medium truncate">{item.name}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </section>
                        </div>

                        {/* 6 & 7 - RELATÓRIOS DE CAPITAL E JUROS */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Capital Emprestado */}
                            <div className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                                <h2 className="text-sm font-black text-gray-800 dark:text-white mb-4">Capital Emprestado</h2>
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center group/item pt-2 border-t border-gray-50 dark:border-gray-700/50">
                                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Capital Total</span>
                                        <span className="text-base font-black text-gray-900 dark:text-white">R$ {summary.totalLent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Já Devolvido (Principal)</span>
                                        <span className="text-base font-black text-emerald-600">R$ {summary.totalPrincipalReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Capital em Aberto</span>
                                        <span className="text-base font-black text-blue-600">R$ {summary.totalPrincipalOpen.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                </div>
                            </div>
                            <section className="bg-white dark:bg-gray-800 p-5 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700">
                                <h2 className="text-sm font-bold text-gray-800 dark:text-gray-200 mb-4 border-b pb-2 dark:border-gray-700">Rendimento (Juros)</h2>
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center bg-emerald-50/50 dark:bg-emerald-900/10 p-2 rounded-lg">
                                        <span className="text-sm font-bold text-emerald-800 dark:text-emerald-400">Juros Recebidos (Total)</span>
                                        <span className="font-black text-emerald-600">R$ {summary.totalInterestReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div className="pl-2 space-y-2 border-l-2 border-emerald-100 dark:border-emerald-900/30 ml-1">
                                        <div className="flex justify-between items-center text-[11px] uppercase tracking-wider">
                                            <span className="text-gray-400 font-bold">Juros de quitados</span>
                                            <span className="text-gray-600 dark:text-gray-300 font-black">R$ {summary.interestFromPaidLoans.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>
                                        <div className="flex justify-between items-center text-[11px] uppercase tracking-wider">
                                            <span className="text-gray-400 font-bold">Juros de renovações</span>
                                            <span className="text-gray-600 dark:text-gray-300 font-black">R$ {summary.interestFromRenewals.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>
                                        <div className="flex justify-between items-center text-[11px] uppercase tracking-wider">
                                            <span className="text-gray-400 font-bold">Lucro de ativos</span>
                                            <span className="text-gray-600 dark:text-gray-300 font-black">R$ {summary.interestFromActiveExceeded.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>
                                    </div>
                                    <div className="w-full h-px bg-gray-50 dark:bg-gray-700"></div>
                                    <div className="flex justify-between items-center bg-yellow-50/50 dark:bg-yellow-900/10 p-2 rounded-lg">
                                        <span className="text-sm font-bold text-yellow-800 dark:text-yellow-400">Juros Pendentes</span>
                                        <span className="font-black text-yellow-600">
                                            R$ {summary.totalInterestPending.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>
                            </section>
                        </div>

                        {/* 5 - CLIENTES INADIMPLENTES */}
                        <section>
                            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-3 px-1">Maiores Inadimplentes</h2>
                            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden divide-y divide-gray-50 dark:divide-gray-700 max-h-80 overflow-y-auto">
                                {lateClients.length === 0 ? (
                                    <div className="p-6 text-center text-sm text-gray-400">Nenhum cliente inadimplente. Ótimo trabalho!</div>
                                ) : (
                                    lateClients.map((item, idx) => (
                                        <div key={idx} className="p-4 flex items-center justify-between">
                                            <div>
                                                <p className="font-bold text-sm text-gray-900 dark:text-white">{item.client?.name || 'Cliente'}</p>
                                                <p className="text-xs text-red-500 font-medium">
                                                    {item.lateInstallments} parcelas • {item.maxDaysLate} dias atraso
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="font-black text-red-600">R$ {item.lateAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                <button
                                                    onClick={() => handleWhatsApp(item.client?.phone, item.client?.name, item.lateAmount)}
                                                    className="p-2 bg-green-50 text-green-600 rounded-full hover:bg-green-100 transition"
                                                >
                                                    <Phone className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>



                    </main>

                    {/* --- DESKTOP VIEW (ENTERPRISE COCKPIT) --- */}
                    <main className="hidden md:flex flex-col flex-1 p-8 overflow-y-auto no-scrollbar bg-background-light dark:bg-background-dark">
                        <div className="max-w-[1440px] w-full mx-auto space-y-6">
                            {/* Header Desktop */}
                            <div className="flex flex-col gap-4">
                                <div className="flex items-center justify-between gap-4 flex-wrap">
                                    <div>
                                        <div className="flex items-center gap-3">
                                            <h1 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Painel de Controle</h1>
                                            {filterFrequency !== 'all' && (
                                                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700">
                                                    <span>{filterFrequency}</span>
                                                    <button onClick={() => setFilterFrequency('all')} className="text-gray-400 hover:text-gray-900 dark:hover:text-white ml-0.5 cursor-pointer" title="Limpar filtro">
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        <p className="text-xs font-medium text-gray-500 mt-1">
                                            Visão executiva de fluxo mensal, evolução da carteira, risco de crédito e operação diária.
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-2.5">
                                        <button
                                            onClick={openClosingModal}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-gray-900 dark:bg-white hover:bg-black dark:hover:bg-gray-100 text-white dark:text-gray-900 text-sm font-semibold rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer"
                                            title="Registrar fechamento mensal e zerar o lucro do ciclo atual"
                                        >
                                            <Lock className="w-4 h-4" /> Fechar Mês
                                        </button>
                                        <button
                                            onClick={() => setShowReportModal(true)}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 text-sm font-semibold rounded-xl transition-all shadow-xs active:scale-95 cursor-pointer"
                                        >
                                            <Share2 className="w-4 h-4 text-gray-500 dark:text-gray-400" /> Relatório WhatsApp
                                        </button>
                                        <button
                                            onClick={exportToExcel}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-sm font-semibold rounded-xl transition-all border border-gray-200 dark:border-gray-700 shadow-xs cursor-pointer"
                                            title="Exportar Planilha Excel"
                                        >
                                            <Download className="w-4 h-4" /> Exportar Excel
                                        </button>
                                    </div>
                                </div>

                                {/* Barra Executiva de Filtros (Modalidade + Período) */}
                                <div className="flex items-center justify-between gap-4 flex-wrap">
                                    <div className="flex items-center gap-3 flex-wrap">
                                        {/* Modalidade */}
                                        <div className="bg-gray-200/60 dark:bg-gray-800/60 p-1 rounded-xl flex items-center border border-gray-200 dark:border-gray-700/60">
                                            {[
                                                { id: 'all', label: 'Todas', count: loans.length },
                                                { id: 'Diária', label: 'Diária', count: loans.filter(l => l.frequency === 'Diária').length },
                                                { id: 'Quinzenal', label: 'Quinzenal', count: loans.filter(l => l.frequency === 'Quinzenal').length },
                                                { id: 'Mensal', label: 'Mensal', count: loans.filter(l => l.frequency === 'Mensal').length }
                                            ].map((opt) => (
                                                <button
                                                    key={opt.id}
                                                    onClick={() => setFilterFrequency(opt.id as any)}
                                                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                                                        filterFrequency === opt.id
                                                            ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                                                    }`}
                                                >
                                                    <span>{opt.label}</span>
                                                    <span className="text-[10px] opacity-60">({opt.count})</span>
                                                </button>
                                            ))}
                                        </div>

                                        {/* Período */}
                                        <div className="bg-gray-200/60 dark:bg-gray-800/60 p-1 rounded-xl flex items-center border border-gray-200 dark:border-gray-700/60">
                                            {[
                                                { id: 'this_month', label: 'Este Mês' },
                                                { id: 'last_month', label: 'Mês Passado' },
                                                { id: 'last_3m', label: '3 Meses' },
                                                { id: 'last_6m', label: '6 Meses' },
                                                { id: 'all', label: 'Histórico' }
                                            ].map((p) => (
                                                <button
                                                    key={p.id}
                                                    onClick={() => setPcPeriodFilter(p.id as any)}
                                                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                                                        pcPeriodFilter === p.id
                                                            ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                                                    }`}
                                                >
                                                    {p.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="text-xs font-medium text-gray-400 flex items-center gap-2">
                                        <span>{filteredLoans.filter(l => l.status !== 'paid').length} contratos ativos</span>
                                        <span>•</span>
                                        <span>{summary.activeClientsCount} clientes ativos</span>
                                    </div>
                                </div>
                            </div>

                            {/* 1. PERFORMANCE DO PERÍODO & CICLO DE LUCRO */}
                            <div>
                                <div className="flex items-center justify-between mb-3">
                                    <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                                        Performance do Período & Ciclo Financeiro
                                    </h2>
                                    <span className="text-xs text-gray-400">
                                        {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
                                    </span>
                                </div>

                                <div className="grid grid-cols-4 gap-4">
                                    {/* 1.1 Emprestado no Período */}
                                    <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Emprestado no Período</span>
                                            {periodMetrics.lentDeltaPct !== null ? (
                                                <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${
                                                    periodMetrics.lentDeltaPct >= 0
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-red-600 dark:text-red-400'
                                                }`}>
                                                    {periodMetrics.lentDeltaPct >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                                                    {Math.abs(periodMetrics.lentDeltaPct).toFixed(1)}%
                                                </span>
                                            ) : (
                                                <DollarSign className="w-4 h-4 text-gray-400 dark:text-gray-500" />
                                            )}
                                        </div>
                                        <div>
                                            <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                                R$ {periodMetrics.lentInPeriod.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2">
                                                {periodMetrics.lentCountInPeriod} {periodMetrics.lentCountInPeriod === 1 ? 'novo contrato' : 'novos contratos'} {periodMetrics.lentDeltaPct !== null ? 'vs. período anterior' : ''}
                                            </span>
                                        </div>
                                    </div>

                                    {/* 1.2 Recebido no Período */}
                                    <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Recebido no Período</span>
                                            {periodMetrics.receivedDeltaPct !== null ? (
                                                <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${
                                                    periodMetrics.receivedDeltaPct >= 0
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-red-600 dark:text-red-400'
                                                }`}>
                                                    {periodMetrics.receivedDeltaPct >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                                                    {Math.abs(periodMetrics.receivedDeltaPct).toFixed(1)}%
                                                </span>
                                            ) : (
                                                <CheckCircle className="w-4 h-4 text-gray-400 dark:text-gray-500" />
                                            )}
                                        </div>
                                        <div>
                                            <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                                R$ {periodMetrics.receivedInPeriod.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2">
                                                {periodMetrics.receivedCountInPeriod} movimentações em caixa
                                            </span>
                                        </div>
                                    </div>

                                    {/* 1.3 Lucro do Ciclo Atual (Zerado no Fechamento) */}
                                    <div
                                        onClick={openClosingModal}
                                        className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer group"
                                        title="Clique para registrar fechamento mensal"
                                    >
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                                {filterFrequency === 'all' ? 'Lucro do Ciclo Atual' : `Lucro (${filterFrequency})`}
                                            </span>
                                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                                {(filterFrequency === 'all'
                                                    ? cycleProfitInfo.cycleYieldPct
                                                    : (summary.activeCapital > 0 ? (summary.totalInterestReceived / summary.activeCapital) * 100 : 0)
                                                ).toFixed(1)}% s/ capital
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-2xl font-black font-manrope text-emerald-600 dark:text-emerald-400 leading-none block">
                                                R$ {(filterFrequency === 'all' ? cycleProfitInfo.cycleProfit : summary.totalInterestReceived).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2 truncate">
                                                {filterFrequency !== 'all'
                                                    ? 'Acumulado histórico da modalidade'
                                                    : cycleProfitInfo.lastClosingDate
                                                        ? `Acum. geral: R$ ${cycleProfitInfo.cumulativeProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • Fechou ${cycleProfitInfo.lastClosingDate.toLocaleDateString('pt-BR')}`
                                                        : 'Sem fechamento • Clique para zerar ciclo'}
                                            </span>
                                        </div>
                                    </div>

                                    {/* 1.4 Inadimplência Real (PAR) */}
                                    <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs transition-all">
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Inadimplência (PAR)</span>
                                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300 tabular-nums">
                                                <span className={`w-1.5 h-1.5 rounded-full ${
                                                    summary.defaultRate > 15
                                                        ? 'bg-red-500'
                                                        : summary.defaultRate > 0
                                                            ? 'bg-amber-500'
                                                            : 'bg-emerald-500'
                                                }`} />
                                                {summary.defaultRate.toFixed(1)}%
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-2xl font-black font-manrope leading-none block text-gray-900 dark:text-white tabular-nums">
                                                R$ {summary.lateAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <div className="w-full h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mt-2.5">
                                                <div
                                                    className={`h-full rounded-full transition-all duration-500 ${
                                                        summary.lateAmount > 0 ? 'bg-red-500' : 'bg-emerald-500'
                                                    }`}
                                                    style={{ width: `${Math.min(100, summary.defaultRate)}%` }}
                                                ></div>
                                            </div>
                                            <span className="text-[11px] block mt-1.5 font-medium text-gray-500 dark:text-gray-400">
                                                {enrichedLateLoans.length > 0 ? `${enrichedLateLoans.length} contratos com atraso pendente` : 'Carteira 100% em dia'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 2. OPERAÇÃO DO DIA & SAÚDE DA CARTEIRA ATIVA */}
                            {(() => {
                                const todayExpected = todayCharges.reduce((acc, c) => acc + c.amount, 0);
                                const todayTotalGoal = receivedToday + todayExpected;
                                const todayProgressPct = todayTotalGoal > 0 ? Math.min(100, Math.round((receivedToday / todayTotalGoal) * 100)) : 0;
                                return (
                                    <div className="grid grid-cols-4 gap-4">
                                        {/* 2.1 Movimento de Hoje (Meta Diária) */}
                                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Movimento de Hoje</span>
                                                <span className="text-[11px] font-black text-blue-600 dark:text-blue-400">{todayProgressPct}%</span>
                                            </div>
                                            <div className="flex items-baseline justify-between gap-2">
                                                <span className="text-xl font-black font-manrope text-emerald-600 dark:text-emerald-400 leading-none">
                                                    R$ {receivedToday.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                                <span className="text-[11px] font-semibold text-gray-400 whitespace-nowrap">
                                                    / R$ {todayExpected.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a cobrar
                                                </span>
                                            </div>
                                            <div className="w-full h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mt-2.5">
                                                <div
                                                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                                                    style={{ width: `${todayProgressPct}%` }}
                                                ></div>
                                            </div>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                                {todayCharges.length === 0 ? 'Nenhum vencimento pendente hoje' : `${todayCharges.length} vencimentos restantes hoje`}
                                            </span>
                                        </div>

                                        {/* 2.2 Capital na Praça */}
                                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Capital na Praça</span>
                                                <div className="w-8 h-8 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-700 dark:text-gray-300">
                                                    <DollarSign className="w-4 h-4" />
                                                </div>
                                            </div>
                                            <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                                R$ {summary.activeCapital.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2">
                                                Capital puro em {filteredLoans.filter(l => l.status !== 'paid').length} contratos ativos
                                            </span>
                                        </div>

                                        {/* 2.3 Total a Receber */}
                                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total a Receber</span>
                                                <Wallet className="w-4 h-4 text-gray-400 dark:text-gray-500" />
                                            </div>
                                            <span className="text-2xl font-black font-manrope text-indigo-600 dark:text-indigo-400 leading-none block">
                                                R$ {summary.totalToReceive.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2">
                                                Restam R$ {summary.activeBalance.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} em aberto
                                            </span>
                                        </div>

                                        {/* 2.4 Lucro Previsto */}
                                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                                            <div className="flex items-center justify-between mb-2">
                                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Lucro Previsto</span>
                                                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 tabular-nums">
                                                    {summary.portfolioYield.toFixed(1)}% rentab.
                                                </span>
                                            </div>
                                            <span className="text-2xl font-black font-manrope text-teal-600 dark:text-teal-400 leading-none block">
                                                R$ {Math.max(0, summary.totalToReceive - summary.activeCapital).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-2">
                                                Retorno bruto projetado na carteira
                                            </span>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* 3. CENTRAL DE GRÁFICOS (Evolução Mensal & Raio-X por Modalidade) */}
                            <div className="grid grid-cols-12 gap-6">
                                {/* 3.1 Evolução Mensal (8 colunas) */}
                                <div className="col-span-8 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col">
                                    <div className="flex items-center justify-between gap-4 mb-5 flex-wrap">
                                        <div>
                                            <h3 className="font-bold text-gray-900 dark:text-white text-base">
                                                {chartViewMode === 'cashflow' ? 'Evolução Mensal (Emprestado × Recebido)' : 'Evolução do Lucro por Fechamento'}
                                            </h3>
                                            <p className="text-xs text-gray-400 mt-0.5">
                                                {chartViewMode === 'cashflow'
                                                    ? 'Comparativo mês a mês entre capital liberado e entradas confirmadas no caixa'
                                                    : 'Lucro apurado em cada ciclo fechado mais o ciclo aberto atual'}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-xl flex items-center text-xs">
                                                <button
                                                    onClick={() => setChartViewMode('cashflow')}
                                                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                                        chartViewMode === 'cashflow'
                                                            ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                    }`}
                                                >
                                                    Fluxo
                                                </button>
                                                <button
                                                    onClick={() => setChartViewMode('profit')}
                                                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                                        chartViewMode === 'profit'
                                                            ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                            : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                    }`}
                                                >
                                                    Lucro
                                                </button>
                                            </div>

                                            <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-xl flex items-center text-xs">
                                                {([6, 12] as const).map(n => (
                                                    <button
                                                        key={n}
                                                        onClick={() => setChartMonthsCount(n)}
                                                        className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                                                            chartMonthsCount === n
                                                                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                        }`}
                                                    >
                                                        {n}M
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="h-[270px] w-full">
                                        {chartViewMode === 'profit' && monthlyEvolutionData.length === 0 ? (
                                            <div className="h-full flex flex-col items-center justify-center text-center px-6">
                                                <div className="w-11 h-11 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-400 mb-3">
                                                    <History className="w-5 h-5" />
                                                </div>
                                                <p className="text-sm font-bold text-gray-900 dark:text-white">Nenhum fechamento mensal registrado ainda</p>
                                                <p className="text-xs text-gray-400 mt-1 max-w-sm">
                                                    Registre seu primeiro fechamento no botão <strong>"Fechar Mês"</strong> para acompanhar aqui a evolução do lucro mês a mês.
                                                </p>
                                                <button
                                                    onClick={openClosingModal}
                                                    className="mt-4 px-4 py-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-xs font-bold rounded-xl cursor-pointer hover:opacity-90 transition-opacity"
                                                >
                                                    Registrar Primeiro Fechamento
                                                </button>
                                            </div>
                                        ) : (
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart data={monthlyEvolutionData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" opacity={0.5} />
                                                    <XAxis
                                                        dataKey="label"
                                                        axisLine={false}
                                                        tickLine={false}
                                                        tick={{ fill: '#9CA3AF', fontSize: 11, fontWeight: 600 }}
                                                    />
                                                    <YAxis
                                                        axisLine={false}
                                                        tickLine={false}
                                                        tick={{ fill: '#9CA3AF', fontSize: 11, fontWeight: 600 }}
                                                        tickFormatter={(v) => v >= 1000 ? `R$${Math.round(v / 1000)}k` : `R$${v}`}
                                                    />
                                                    <Tooltip
                                                        cursor={{ fill: 'rgba(156, 163, 175, 0.08)' }}
                                                        contentStyle={{
                                                            borderRadius: '14px',
                                                            border: '1px solid rgba(229,231,235,0.6)',
                                                            boxShadow: '0 10px 25px -5px rgba(0,0,0,0.1)',
                                                            fontSize: '12px'
                                                        }}
                                                        formatter={(value: any, name: string) => [
                                                            `R$ ${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                                                            name === 'emprestado' ? 'Emprestado' : name === 'recebido' ? 'Recebido' : 'Lucro do Ciclo'
                                                        ]}
                                                    />
                                                    {chartViewMode === 'cashflow' ? (
                                                        <>
                                                            <Bar dataKey="emprestado" name="emprestado" fill="#374151" radius={[6, 6, 0, 0]} maxBarSize={28} />
                                                            <Bar dataKey="recebido" name="recebido" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={28} />
                                                        </>
                                                    ) : (
                                                        <Bar dataKey="lucro" name="lucro" radius={[6, 6, 0, 0]} maxBarSize={36}>
                                                            {monthlyEvolutionData.map((entry: any, idx: number) => (
                                                                <Cell key={`profit-cell-${idx}`} fill={entry.isCurrent ? '#0D9488' : '#10B981'} />
                                                            ))}
                                                        </Bar>
                                                    )}
                                                </BarChart>
                                            </ResponsiveContainer>
                                        )}
                                    </div>

                                    {chartViewMode === 'cashflow' && (
                                        <div className="flex items-center justify-end gap-5 mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 text-xs">
                                            <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 font-medium">
                                                <span className="w-2.5 h-2.5 rounded-xs bg-[#374151] inline-block"></span>
                                                Emprestado
                                            </div>
                                            <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 font-medium">
                                                <span className="w-2.5 h-2.5 rounded-xs bg-[#10B981] inline-block"></span>
                                                Recebido
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* 3.2 Raio-X por Modalidade (4 colunas) */}
                                <div className="col-span-4 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col justify-between">
                                    <div>
                                        <h3 className="font-bold text-gray-900 dark:text-white text-base">Raio-X por Modalidade</h3>
                                        <p className="text-xs text-gray-400 mt-0.5">Distribuição do capital ativo e rentabilidade</p>
                                    </div>

                                    <div className="h-[150px] w-full relative my-2">
                                        {desktopModalityData.some(d => d.activeCapital > 0) ? (
                                            <>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <PieChart>
                                                        <Pie
                                                            data={desktopModalityData.filter(d => d.activeCapital > 0)}
                                                            dataKey="activeCapital"
                                                            nameKey="label"
                                                            cx="50%"
                                                            cy="50%"
                                                            innerRadius={44}
                                                            outerRadius={66}
                                                            paddingAngle={4}
                                                            stroke="none"
                                                        >
                                                            {desktopModalityData.filter(d => d.activeCapital > 0).map((entry, idx) => (
                                                                <Cell key={`mod-${idx}`} fill={entry.color} />
                                                            ))}
                                                        </Pie>
                                                        <Tooltip
                                                            formatter={(value: any, name: string) => [
                                                                `R$ ${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                                                                name
                                                            ]}
                                                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 8px 20px rgba(0,0,0,0.12)', fontSize: '12px' }}
                                                        />
                                                    </PieChart>
                                                </ResponsiveContainer>
                                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                                    <span className="text-[10px] font-bold text-gray-400 uppercase">Ativos</span>
                                                    <span className="text-base font-black text-gray-900 dark:text-white">
                                                        {loans.filter(l => l.status !== 'paid').length}
                                                    </span>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="h-full flex items-center justify-center text-xs text-gray-400">
                                                Sem contratos ativos
                                            </div>
                                        )}
                                    </div>

                                    <div className="space-y-2.5 pt-2 border-t border-gray-100 dark:border-gray-800">
                                        {desktopModalityData.map(mod => (
                                            <div key={mod.key} className="flex items-center justify-between text-xs">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: mod.color }}></span>
                                                    <div className="min-w-0">
                                                        <span className="font-bold text-gray-900 dark:text-white">{mod.label}</span>
                                                        <span className="text-gray-400 ml-1.5 text-[11px]">({mod.activeCount})</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-3 shrink-0">
                                                    <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400">
                                                        {mod.yieldRate.toFixed(0)}% ROI
                                                    </span>
                                                    <span className="font-bold text-gray-900 dark:text-white tabular-nums">
                                                        {mod.sharePct.toFixed(0)}%
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* 4. COCKPIT OPERACIONAL (Fila de Atrasados com Aging & Vencimentos de Hoje) */}
                            <div className="grid grid-cols-12 gap-6">
                                {/* 4.1 Coluna da Esquerda (7 colunas): Fila de Cobrança Urgente + Aging */}
                                <div className="col-span-7 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                                        <div className="flex items-center gap-2.5">
                                            <h3 className="font-bold text-gray-900 dark:text-white text-base">Fila de Cobrança (Atrasados)</h3>
                                            {enrichedLateLoans.length > 0 && (
                                                <span className="text-xs font-medium text-gray-400 dark:text-gray-500 tabular-nums">
                                                    · {enrichedLateLoans.length} pendentes
                                                </span>
                                            )}
                                        </div>

                                        {/* Aging Pills */}
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            {[
                                                { id: 'all', label: `Todos (${enrichedLateLoans.length})` },
                                                { id: '1-7', label: `1–7d (${agingStats.b1_7.count})` },
                                                { id: '8-30', label: `8–30d (${agingStats.b8_30.count})` },
                                                { id: '30+', label: `+30d (${agingStats.b30p.count})` }
                                            ].map(bucket => (
                                                <button
                                                    key={bucket.id}
                                                    onClick={() => setAgingFilter(bucket.id as any)}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                        agingFilter === bucket.id
                                                            ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                                                            : 'bg-gray-100 dark:bg-gray-800 text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                    }`}
                                                >
                                                    {bucket.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex-1 overflow-x-auto">
                                        {filteredLateLoans.length > 0 ? (
                                            <table className="w-full text-left">
                                                <thead>
                                                    <tr className="text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100 dark:border-gray-800">
                                                        <th className="pb-3 pl-1">Cliente</th>
                                                        <th className="pb-3">Modalidade</th>
                                                        <th className="pb-3">Valor Vencido</th>
                                                        <th className="pb-3">Atraso</th>
                                                        <th className="pb-3 text-right pr-1">Ação</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60">
                                                    {filteredLateLoans.slice(0, 8).map((loan: any) => (
                                                        <tr
                                                            key={loan.id}
                                                            onClick={() => onLoanSelect?.(loan.id)}
                                                            className="group hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors cursor-pointer"
                                                        >
                                                            <td className="py-3.5 pl-1">
                                                                <div className="flex items-center gap-2.5">
                                                                    <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 flex items-center justify-center text-xs font-bold border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0">
                                                                        {loan.client?.avatar_url && !loan.client.avatar_url.includes('ui-avatars.com') ? (
                                                                            <img src={loan.client.avatar_url} alt="Profile" className="w-full h-full object-cover" />
                                                                        ) : (
                                                                            <span>{loan.client?.name?.substring(0, 2).toUpperCase() || 'CL'}</span>
                                                                        )}
                                                                    </div>
                                                                    <span className="text-sm font-semibold text-gray-900 dark:text-white truncate max-w-[140px]">
                                                                        {loan.client?.name || 'Cliente'}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="py-3.5 text-xs text-gray-500 font-medium">
                                                                {loan.frequency || 'Diária'}
                                                            </td>
                                                            <td className="py-3.5 text-sm font-bold text-red-600 dark:text-red-400 whitespace-nowrap">
                                                                R$ {Number(loan.overdueAmount || loan.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-3.5">
                                                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap tabular-nums">
                                                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                                        loan.daysLate > 30
                                                                            ? 'bg-red-500'
                                                                            : loan.daysLate > 7
                                                                                ? 'bg-amber-500'
                                                                                : 'bg-gray-400'
                                                                    }`} />
                                                                    {loan.daysLate && loan.daysLate > 1 ? `Há ${loan.daysLate} dias` : 'Venceu ontem'}
                                                                </span>
                                                            </td>
                                                            <td className="py-3.5 text-right pr-1">
                                                                <button
                                                                    onClick={(e) => handleSendWhatsAppReminder(e, loan.client?.name, loan.client?.phone, loan.overdueAmount || loan.amount, 'late', loan.daysLate)}
                                                                    title="Cobrar via WhatsApp"
                                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-gray-50 text-gray-700 hover:text-gray-900 dark:bg-gray-800/80 dark:hover:bg-gray-800 dark:text-gray-200 text-xs font-semibold transition-colors cursor-pointer border border-gray-200 dark:border-gray-700"
                                                                >
                                                                    <MessageCircle className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                                                                    Cobrar
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        ) : (
                                            <div className="py-12 flex flex-col items-center justify-center text-center">
                                                <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-2">
                                                    <CheckCircle className="w-6 h-6" />
                                                </div>
                                                <h4 className="font-bold text-gray-900 dark:text-white text-sm">
                                                    {agingFilter === 'all' ? 'Tudo em dia!' : 'Nenhum atraso nesta faixa'}
                                                </h4>
                                                <p className="text-xs text-gray-400 mt-0.5">
                                                    {agingFilter === 'all' ? 'Nenhum cliente com parcelas atrasadas no momento.' : 'Tente selecionar outra faixa de dias em atraso.'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* 4.2 Coluna da Direita (5 colunas): Vencimentos de Hoje */}
                                <div className="col-span-5 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col">
                                    <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-bold text-gray-900 dark:text-white text-base">Vencimentos de Hoje</h3>
                                            <span className="text-xs font-medium text-gray-400 dark:text-gray-500 tabular-nums">
                                                · {todayCharges.length} hoje
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex-1 overflow-y-auto max-h-[360px] space-y-2.5 no-scrollbar pr-1">
                                        {todayCharges.length > 0 ? (
                                            todayCharges.slice(0, 8).map((charge, idx) => (
                                                <div
                                                    key={`${charge.loanId}-${idx}`}
                                                    onClick={() => onLoanSelect?.(charge.loanId)}
                                                    className="p-3 bg-gray-50/80 dark:bg-gray-800/40 rounded-xl border border-gray-100 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer flex items-center justify-between gap-3 group"
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200/70 dark:border-gray-700 text-gray-700 dark:text-gray-300 flex items-center justify-center text-xs font-bold shrink-0">
                                                            {charge.clientName.substring(0, 2).toUpperCase()}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                                                {charge.clientName}
                                                            </p>
                                                            <p className="text-[11px] text-gray-400">
                                                                {(charge.frequency === 'Mensal' && (charge.totalInstallments || 1) <= 1) ? 'Juros do mês' : `Parcela ${charge.installmentNumber}/${charge.totalInstallments}`} • {charge.frequency}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="text-sm font-black text-gray-900 dark:text-white">
                                                            R$ {charge.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                        </span>
                                                        <button
                                                            onClick={(e) => handleSendWhatsAppReminder(e, charge.clientName, charge.clientPhone, charge.amount, 'today')}
                                                            title="Enviar lembrete via WhatsApp"
                                                            className="w-7 h-7 rounded-lg bg-white hover:bg-gray-50 text-gray-500 hover:text-gray-900 dark:bg-gray-800/80 dark:hover:bg-gray-800 dark:text-gray-400 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer border border-gray-200 dark:border-gray-700"
                                                        >
                                                            <MessageCircle className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))
                                        ) : (
                                            <div className="py-12 flex flex-col items-center justify-center text-center">
                                                <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-400 flex items-center justify-center mb-2">
                                                    <Calendar className="w-6 h-6" />
                                                </div>
                                                <h4 className="font-bold text-gray-900 dark:text-white text-sm">Nenhuma cobrança para hoje</h4>
                                                <p className="text-xs text-gray-400 mt-0.5">As próximas cobranças estão nos dias seguintes.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* 5. DEMONSTRATIVO DE LUCRO POR CLIENTE & HISTÓRICO DE FECHAMENTOS */}
                            <section className="bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs space-y-5">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-gray-800">
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-xl flex items-center text-xs">
                                            <button
                                                onClick={() => setBottomTab('profit')}
                                                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                                                    bottomTab === 'profit'
                                                        ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                        : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                }`}
                                            >
                                                Lucro por Cliente ({filteredClientProfitList.length})
                                            </button>
                                            <button
                                                onClick={() => setBottomTab('closings')}
                                                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                                                    bottomTab === 'closings'
                                                        ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                        : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                }`}
                                            >
                                                <span>Histórico de Fechamentos</span>
                                                <span className="text-[10px] opacity-60">({closings.length})</span>
                                            </button>
                                        </div>
                                    </div>

                                    {bottomTab === 'profit' ? (
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <div className="relative">
                                                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                                <input
                                                    type="text"
                                                    value={profitSearch}
                                                    onChange={(e) => setProfitSearch(e.target.value)}
                                                    placeholder="Buscar cliente..."
                                                    className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 w-44"
                                                />
                                            </div>

                                            <div className="bg-gray-200/60 dark:bg-gray-800/60 p-1 rounded-xl flex items-center border border-gray-200 dark:border-gray-700/60 text-xs">
                                                {[
                                                    { id: 'active', label: 'Ativos' },
                                                    { id: 'all', label: 'Todos' },
                                                    { id: 'late', label: 'Atrasados' },
                                                    { id: 'paid', label: 'Quitados' },
                                                ].map(tab => (
                                                    <button
                                                        key={tab.id}
                                                        onClick={() => setProfitStatusFilter(tab.id as any)}
                                                        className={`py-1 px-2.5 rounded-lg font-bold transition-all cursor-pointer ${
                                                            profitStatusFilter === tab.id
                                                                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                                                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                                                        }`}
                                                    >
                                                        {tab.label}
                                                    </button>
                                                ))}
                                            </div>

                                            <button
                                                onClick={handleCopyProfitSummary}
                                                className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-semibold rounded-xl transition-all cursor-pointer border border-gray-200 dark:border-gray-700"
                                                title="Copiar lista de lucros formatada"
                                            >
                                                {copiedProfit ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-gray-500" />}
                                                {copiedProfit ? 'Copiado!' : 'Copiar Lista'}
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            onClick={openClosingModal}
                                            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-xs font-bold rounded-xl transition-all cursor-pointer hover:opacity-90"
                                        >
                                            <Lock className="w-3.5 h-3.5" /> Novo Fechamento
                                        </button>
                                    )}
                                </div>

                                {bottomTab === 'profit' ? (
                                    <>
                                        {/* 3 Mini Cards de Resumo (Unificados com Recuperação de Capital) */}
                                        <div className="grid grid-cols-3 gap-4">
                                            <div className="bg-gray-50/80 dark:bg-gray-800/40 p-4 rounded-xl border border-gray-100 dark:border-gray-800">
                                                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Lucro Total Previsto</span>
                                                <span className="text-xl font-black font-manrope text-teal-600 dark:text-teal-400 block mt-1">
                                                    R$ {profitTotals.expectedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                                <span className="text-[11px] text-gray-400 block mt-0.5">Juros totais da seleção</span>
                                            </div>
                                            <div className="bg-gray-50/80 dark:bg-gray-800/40 p-4 rounded-xl border border-gray-100 dark:border-gray-800">
                                                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Lucro Já Realizado</span>
                                                <span className="text-xl font-black font-manrope text-emerald-600 dark:text-emerald-400 block mt-1">
                                                    R$ {profitTotals.realizedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                                <span className="text-[11px] text-gray-400 block mt-0.5">Regra de Recuperação de Capital</span>
                                            </div>
                                            <div className="bg-gray-50/80 dark:bg-gray-800/40 p-4 rounded-xl border border-gray-100 dark:border-gray-800">
                                                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">Lucro a Realizar</span>
                                                <span className="text-xl font-black font-manrope text-indigo-600 dark:text-indigo-400 block mt-1">
                                                    R$ {profitTotals.pendingProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                                <span className="text-[11px] text-gray-400 block mt-0.5">Juros pendentes a entrar</span>
                                            </div>
                                        </div>

                                        {/* Tabela Elegante de Lucro */}
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left">
                                                <thead>
                                                    <tr className="text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100 dark:border-gray-800">
                                                        <th className="pb-3 pl-2">Cliente</th>
                                                        <th className="pb-3">Modalidade</th>
                                                        <th className="pb-3 text-right">Capital</th>
                                                        <th className="pb-3 text-right">Total a Receber</th>
                                                        <th className="pb-3 text-right text-teal-600 dark:text-teal-400">Lucro Previsto</th>
                                                        <th className="pb-3 text-right text-emerald-600 dark:text-emerald-400">Lucro Realizado</th>
                                                        <th className="pb-3 text-right text-indigo-600 dark:text-indigo-400">Lucro Pendente</th>
                                                        <th className="pb-3 text-center">Status</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60 text-sm">
                                                    {filteredClientProfitList.length > 0 ? (
                                                        filteredClientProfitList.map((item) => (
                                                            <tr
                                                                key={item.id}
                                                                onClick={() => onLoanSelect?.(item.id)}
                                                                className="group hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors cursor-pointer"
                                                            >
                                                                <td className="py-3 pl-2 font-semibold text-gray-900 dark:text-white">
                                                                    {item.clientName}
                                                                </td>
                                                                <td className="py-3 text-xs text-gray-500 font-medium">
                                                                    {item.frequency}
                                                                </td>
                                                                <td className="py-3 text-right font-medium text-gray-600 tabular-nums">
                                                                    R$ {item.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                                <td className="py-3 text-right font-medium text-gray-900 tabular-nums">
                                                                    R$ {item.contractTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                                <td className="py-3 text-right font-bold text-teal-600 tabular-nums whitespace-nowrap">
                                                                    R$ {item.expectedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                    <span className="text-[10px] ml-1 opacity-70 font-normal">
                                                                        (+{item.profitMargin.toFixed(0)}%)
                                                                    </span>
                                                                </td>
                                                                <td className="py-3 text-right font-bold text-emerald-600 tabular-nums whitespace-nowrap">
                                                                    R$ {item.realizedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                                <td className="py-3 text-right font-bold text-indigo-600 tabular-nums whitespace-nowrap">
                                                                    R$ {item.pendingProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </td>
                                                                <td className="py-3 text-center">
                                                                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-300">
                                                                        <span className={`w-1.5 h-1.5 rounded-full ${
                                                                            item.status === 'paid'
                                                                                ? 'bg-gray-400'
                                                                                : item.status === 'late'
                                                                                    ? 'bg-red-500'
                                                                                    : 'bg-emerald-500'
                                                                        }`} />
                                                                        {item.status === 'paid' ? 'Quitado' : item.status === 'late' ? 'Atrasado' : 'Em dia'}
                                                                    </span>
                                                                </td>
                                                            </tr>
                                                        ))
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={8} className="py-8 text-center text-xs text-gray-400">
                                                                Nenhum contrato encontrado para este filtro.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                                {filteredClientProfitList.length > 0 && (
                                                    <tfoot>
                                                        <tr className="border-t-2 border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 font-black text-sm">
                                                            <td className="py-3.5 pl-2 text-gray-900 dark:text-white" colSpan={2}>
                                                                TOTAL ({filteredClientProfitList.length} contratos)
                                                            </td>
                                                            <td className="py-3.5 text-right text-gray-900 tabular-nums">
                                                                R$ {profitTotals.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-3.5 text-right text-gray-900 tabular-nums">
                                                                R$ {profitTotals.contractTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-3.5 text-right text-teal-600 tabular-nums whitespace-nowrap">
                                                                R$ {profitTotals.expectedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                {profitTotals.amount > 0 && (
                                                                    <span className="text-[10px] ml-1 opacity-75 font-bold">
                                                                        (+{((profitTotals.expectedProfit / profitTotals.amount) * 100).toFixed(1)}%)
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-3.5 text-right text-emerald-600 tabular-nums whitespace-nowrap">
                                                                R$ {profitTotals.realizedProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                {profitTotals.amount > 0 && (
                                                                    <span className="text-[10px] ml-1 opacity-75 font-bold">
                                                                        (+{((profitTotals.realizedProfit / profitTotals.amount) * 100).toFixed(1)}%)
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-3.5 text-right text-indigo-600 tabular-nums">
                                                                R$ {profitTotals.pendingProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td></td>
                                                        </tr>
                                                    </tfoot>
                                                )}
                                            </table>
                                        </div>
                                    </>
                                ) : (
                                    /* Aba Histórico de Fechamentos */
                                    <div className="overflow-x-auto">
                                        {closingsTableMissing ? (
                                            <div className="p-8 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-center">
                                                <p className="text-sm font-bold text-amber-900 dark:text-amber-300">
                                                    Tabela de fechamentos ainda não criada no Supabase
                                                </p>
                                                <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                                                    Execute o script <code>criar_fechamentos_mensais.sql</code> no SQL Editor do Supabase para habilitar o histórico de ciclos.
                                                </p>
                                            </div>
                                        ) : closings.length === 0 ? (
                                            <div className="py-12 text-center">
                                                <p className="text-sm font-bold text-gray-900 dark:text-white">Nenhum fechamento registrado</p>
                                                <p className="text-xs text-gray-400 mt-1">
                                                    Clique em <strong>"Novo Fechamento"</strong> para registrar o fechamento do mês e zerar o contador do ciclo atual.
                                                </p>
                                            </div>
                                        ) : (
                                            <table className="w-full text-left">
                                                <thead>
                                                    <tr className="text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100 dark:border-gray-800">
                                                        <th className="pb-3.5 pl-2">Período</th>
                                                        <th className="pb-3.5 text-right">Capital na Praça</th>
                                                        <th className="pb-3.5 text-right">Emprestado</th>
                                                        <th className="pb-3.5 text-right">Recebido</th>
                                                        <th className="pb-3.5 text-right text-emerald-600 dark:text-emerald-400">Lucro do Ciclo</th>
                                                        <th className="pb-3.5 text-right">PAR</th>
                                                        <th className="pb-3.5 text-right pr-2">Ação</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60 text-sm">
                                                    {closings.map((c) => {
                                                        const capActive = Number(c.capital_active) || 0;
                                                        const cycProfit = Number(c.cycle_profit) || 0;
                                                        const profitPct = capActive > 0 ? (cycProfit / capActive) * 100 : 0;
                                                        const monthsPt = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                                                        const [refY, refM] = (c.reference_month || '').split('-');
                                                        const mIdx = Number(refM) - 1;
                                                        const monthLabel = (mIdx >= 0 && mIdx < 12 && refY) ? `${monthsPt[mIdx]}/${refY}` : c.reference_month;
                                                        return (
                                                        <tr key={c.id} className="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors">
                                                            <td className="py-4 pl-2">
                                                                <div className="font-bold text-gray-900 dark:text-white leading-tight">{monthLabel}</div>
                                                                <div className="text-[11px] text-gray-400 mt-0.5 truncate max-w-[230px]" title={c.notes || ''}>
                                                                    {new Date(c.closing_date).toLocaleDateString('pt-BR')}
                                                                    {c.notes ? ` • ${c.notes}` : ''}
                                                                </div>
                                                            </td>
                                                            <td className="py-4 text-right font-semibold text-gray-700 dark:text-gray-200 whitespace-nowrap">
                                                                R$ {capActive.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-4 text-right text-gray-600 dark:text-gray-300 whitespace-nowrap">
                                                                R$ {Number(c.total_lent_month || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-4 text-right text-gray-600 dark:text-gray-300 whitespace-nowrap">
                                                                R$ {Number(c.total_received_month || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>
                                                            <td className="py-4 text-right whitespace-nowrap">
                                                                <div className="inline-flex items-baseline justify-end gap-2 tabular-nums">
                                                                    <span className="font-bold text-gray-900 dark:text-white">
                                                                        R$ {cycProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                    </span>
                                                                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                                                        {profitPct.toFixed(1)}%
                                                                    </span>
                                                                </div>
                                                                <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                                                                    Acumulado: R$ {Number(c.cumulative_profit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </div>
                                                            </td>
                                                            <td className="py-4 text-right text-xs font-bold text-gray-500 whitespace-nowrap">
                                                                {Number(c.default_rate || 0).toFixed(1)}%
                                                            </td>
                                                            <td className="py-4 text-right pr-2">
                                                                <button
                                                                    onClick={() => handleDeleteClosing(c)}
                                                                    title="Remover fechamento"
                                                                    className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        )}
                                    </div>
                                )}
                            </section>
                        </div>
                    </main>
                </>
            )}

            {/* Alert Modal */}
            {alertModal.open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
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
            {/* Modal de Fechamento Mensal (Zerar Ciclo de Lucro) */}
            {showClosingModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !savingClosing && setShowClosingModal(false)}></div>
                    <div className="relative bg-white dark:bg-gray-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-gray-800 animate-in fade-in zoom-in duration-200">
                        <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                            <div>
                                <h3 className="text-lg font-black text-gray-900 dark:text-white">Fechar Ciclo / Mês</h3>
                                <p className="text-xs text-gray-500 mt-0.5">Registra o lucro do mês e zera a contagem do ciclo atual.</p>
                            </div>
                            <button
                                onClick={() => setShowClosingModal(false)}
                                disabled={savingClosing}
                                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {closingsTableMissing ? (
                            <div className="space-y-4">
                                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                                    A tabela <code>monthly_closings</code> ainda não foi criada no seu Supabase. Execute o arquivo <code>database_scripts/criar_fechamentos_mensais.sql</code> no SQL Editor do Supabase e atualize a página.
                                </div>
                                <button
                                    onClick={() => setShowClosingModal(false)}
                                    className="w-full py-3 rounded-xl font-bold bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm cursor-pointer"
                                >
                                    Entendi
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleSaveClosing} className="space-y-4">
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">Mês de Referência</label>
                                        <input
                                            type="month"
                                            value={closingMonth}
                                            onChange={(e) => setClosingMonth(e.target.value)}
                                            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm font-semibold text-gray-900 dark:text-white"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">Data do Fechamento</label>
                                        <input
                                            type="date"
                                            value={closingDate}
                                            onChange={(e) => {
                                                const newDate = e.target.value;
                                                setClosingDate(newDate);
                                                if (newDate) {
                                                    const endMs = new Date(`${newDate}T23:59:59`).getTime();
                                                    setClosingCycleProfitInput(calculateDirectCycleProfit(loans, amortizations, latestClosing, endMs).toFixed(2));
                                                }
                                            }}
                                            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm font-semibold text-gray-900 dark:text-white"
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                                            Lucro do Ciclo (R$)
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={closingCycleProfitInput}
                                            onChange={(e) => setClosingCycleProfitInput(e.target.value)}
                                            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm font-black text-gray-900 dark:text-white"
                                            required
                                        />
                                        <p className="text-[10px] text-gray-400 mt-1">
                                            Acum. geral: R$ {globalTotalInterestReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                                            Capital na Praça (R$)
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={closingCapitalInput}
                                            onChange={(e) => setClosingCapitalInput(e.target.value)}
                                            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm font-black text-gray-900 dark:text-white"
                                            required
                                        />
                                        <p className="text-[10px] text-gray-400 mt-1">
                                            Hoje: R$ {globalActiveCapital.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </p>
                                    </div>
                                </div>

                                <div>
                                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">Observação (opcional)</label>
                                    <input
                                        type="text"
                                        value={closingNotes}
                                        onChange={(e) => setClosingNotes(e.target.value)}
                                        placeholder="Ex: Conferido com saldo da conta de lucro"
                                        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm text-gray-900 dark:text-white"
                                    />
                                </div>

                                {(() => {
                                    const parsedRaw = parseClosingNumber(closingCycleProfitInput);
                                    const previewCycle = isNaN(parsedRaw) ? 0 : Math.max(0, parsedRaw);
                                    const capRaw = parseClosingNumber(closingCapitalInput);
                                    const capParsed = isNaN(capRaw) ? 0 : capRaw;
                                    const previewNext = closingDate
                                        ? calculateDirectCycleProfit(loans, amortizations, { closing_date: `${closingDate}T23:59:59` })
                                        : 0;
                                    return (
                                        <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 space-y-1.5 text-xs">
                                            <div className="flex justify-between">
                                                <span className="text-gray-500">Lucro fechado neste ciclo:</span>
                                                <span className="font-black text-emerald-600 dark:text-emerald-400">
                                                    R$ {previewCycle.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-gray-500">Rentabilidade s/ capital na praça:</span>
                                                <span className="font-black text-emerald-600 dark:text-emerald-400">
                                                    {(capParsed > 0 ? (previewCycle / capParsed) * 100 : 0).toFixed(1)}%
                                                </span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-gray-500">Lucro do novo ciclo após fechar:</span>
                                                <span className="font-black text-gray-900 dark:text-white">
                                                    R$ {previewNext.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                <div className="flex gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowClosingModal(false)}
                                        disabled={savingClosing}
                                        className="flex-1 py-3 rounded-xl font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 text-sm hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingClosing}
                                        className="flex-1 py-3 rounded-xl font-bold bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
                                    >
                                        {savingClosing ? 'Salvando...' : 'Confirmar Fechamento'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* Modal de Compartilhamento / Relatório WhatsApp */}
            <ShareReportModal
                isOpen={showReportModal}
                onClose={() => setShowReportModal(false)}
            />
        </div>
    );
};
