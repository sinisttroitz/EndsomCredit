import React, { useEffect, useState, useRef } from 'react';
import { Search, DollarSign, TrendingUp, TrendingDown, Users, AlertTriangle, Bell, CheckCircle, X, ChevronRight, ChevronDown, User, FileText, Calendar, HelpCircle, Plus, Award, ExternalLink, BarChart3, CalendarCheck, EyeOff, Eye, Clock, MessageCircle, Wallet, ArrowUpRight } from 'lucide-react';
import { openWhatsApp } from '../utils/whatsappUtils';
import { supabase } from '../supabaseClient';
import { Loan, Client, Profile as UserProfileData } from '../types';
import { generateInstallments, calculateDirectCycleProfit } from '../utils/loanUtils';
import { processRecurringInterest } from '../utils/interestUtils';
import { matchesClientSearch } from '../utils/searchUtils';
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';

interface DashboardProps {
    onClientSelect?: (id: string) => void;
    onLoanSelect?: (id: string) => void;
    onViewLateLoans?: () => void;
    onViewClients?: () => void;
    onViewInterestDetails?: () => void;
    onViewCollectionCalendar?: () => void;
    onViewReports?: () => void;
    onViewNotifications?: () => void;
    onViewSubscription?: () => void;
    onOpenAccountSwitcher?: () => void;
    userProfile?: UserProfileData | null;
}

export const Dashboard: React.FC<DashboardProps> = ({ onClientSelect, onLoanSelect, onViewLateLoans, onViewClients, onViewInterestDetails, onViewCollectionCalendar, onViewReports, onViewNotifications, onViewSubscription, onOpenAccountSwitcher, userProfile }) => {
    const [summary, setSummary] = useState({
        totalLent: 0,
        totalReceived: 0,
        receivedToday: 0,
        receivedThisMonth: 0,
        receivedInCycle: 0,
        receivedFromPaidLoans: 0,
        receivedFromActiveLoans: 0,
        totalActiveClients: 0,
        totalClients: 0,
        lateAmount: 0,
        activeCount: 0,
        lateCount: 0,
        totalInterestReceived: 0,
        cycleProfit: 0,
        cycleYieldPct: 0,
        interestFromPaidLoans: 0,
        interestFromActiveCoveredLoans: 0,
        interestFromRenewals: 0,
        todayChargesCount: 0,
        todayChargesValue: 0,
        userEmail: '',
        userName: '',
        monthlyChart: [] as { key: string; name: string; isCurrent: boolean; lent: number; received: number }[],
        activeLoansCount: 0,
        paidLoansCount: 0,
        lateLoansCount: 0,
        totalCapital: 0,
        totalPrincipalReceived: 0,
        totalPrincipalOpen: 0,
        totalInterestPending: 0,
        totalToReceive: 0,
        activeBalance: 0,
        portfolioYield: 0
    });
    const [closings, setClosings] = useState<any[]>([]);
    const [performanceToggle, setPerformanceToggle] = useState<'Empréstado' | 'Recebidos'>('Empréstado');
    const [loading, setLoading] = useState(true);
    const [lateLoansList, setLateLoansList] = useState<any[]>([]);
    const [todayChargesList, setTodayChargesList] = useState<any[]>([]);
    const [activeCardIndex, setActiveCardIndex] = useState(0);

    // Search State
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [searchResults, setSearchResults] = useState<{ clients: Client[], loans: any[] }>({ clients: [], loans: [] });
    const [isTotalReceivedExpanded, setIsTotalReceivedExpanded] = useState(false);
    const [isInterestReceivedExpanded, setIsInterestReceivedExpanded] = useState(false);
    const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
    const [hideValues, setHideValues] = useState(false);
    const [showNotificationToast, setShowNotificationToast] = useState(false);
    const [userNotifications, setUserNotifications] = useState<any[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [showNotifPanel, setShowNotifPanel] = useState(false);

    const handleSendWhatsAppReminder = (e: React.MouseEvent, clientName: string, phone?: string, amount?: number, type: 'today' | 'late' = 'today', daysLate?: number) => {
        e.stopPropagation();
        if (!phone) {
            alert('Este cliente não possui telefone cadastrado.');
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

    const fetchNotifications = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // Fetch all global notifications
            const { data: notifs, error } = await supabase
                .from('notifications')
                .select('*')
                .eq('is_global', true)
                .order('created_at', { ascending: false })
                .limit(20);

            if (error) throw error;

            // Fetch which ones the user has read
            const { data: reads } = await supabase
                .from('notification_reads')
                .select('notification_id')
                .eq('user_id', user.id);

            const readIds = new Set((reads || []).map(r => r.notification_id));

            const enriched = (notifs || []).map(n => ({
                ...n,
                isRead: readIds.has(n.id)
            }));

            setUserNotifications(enriched);
            setUnreadCount(enriched.filter(n => !n.isRead).length);
        } catch (err) {
            console.error('Error fetching notifications:', err);
        }
    };

    const markAllAsRead = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const unread = userNotifications.filter(n => !n.isRead);
            if (unread.length === 0) return;

            const inserts = unread.map(n => ({
                notification_id: n.id,
                user_id: user.id
            }));

            await supabase.from('notification_reads').upsert(inserts, { onConflict: 'notification_id,user_id' });

            setUserNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
            setUnreadCount(0);
        } catch (err) {
            console.error('Error marking notifications as read:', err);
        }
    };

    const handleBellClick = () => {
        // On mobile, navigate to dedicated notifications page
        if (window.innerWidth < 768 && onViewNotifications) {
            onViewNotifications();
            return;
        }
        // On desktop, toggle notification panel
        if (showNotifPanel) {
            setShowNotifPanel(false);
        } else {
            setShowNotifPanel(true);
            markAllAsRead();
        }
    };

    useEffect(() => {
        fetchDashboardData();
        fetchNotifications();
    }, []);

    useEffect(() => {
        const delayDebounceFn = setTimeout(async () => {
            if (searchQuery.trim().length >= 1) {
                setIsSearching(true);
                try {
                    // Search Clients (with accents & phone handling)
                    const { data: clientsData } = await supabase
                        .from('clients')
                        .select('*')
                        .order('name');

                    const matchedClients = (clientsData || [])
                        .filter(c => matchesClientSearch(c, searchQuery))
                        .slice(0, 5);

                    // Search Loans by ID or Client name
                    let loansData: any[] = [];
                    const cleanQuery = searchQuery.trim().replace(/^#/, '');
                    if (cleanQuery.length > 0) {
                        const { data } = await supabase
                            .from('loans')
                            .select('*, client:clients(name, phone, avatar_url)')
                            .ilike('id', `%${cleanQuery}%`)
                            .limit(5);
                        loansData = data || [];
                    }

                    setSearchResults({
                        clients: matchedClients,
                        loans: loansData
                    });

                } catch (error) {
                    console.error("Search error", error);
                } finally {
                    setIsSearching(false);
                }
            } else {
                setSearchResults({ clients: [], loans: [] });
                setIsSearching(false);
            }
        }, 300);

        return () => clearTimeout(delayDebounceFn);
    }, [searchQuery]);

    const isLoanLate = (loan: Loan, allFines: any[] = []): boolean => {
        if (loan.status === 'paid') return false;
        if (loan.status === 'late') return true;

        const loanFines = allFines.filter(f => f.loan_id === loan.id);
        const installments = generateInstallments(loan, loanFines);
        return installments.some(inst => inst.status === 'late');
    };

    const calculateOverdueAmount = (loan: Loan, allFines: any[] = []): number => {
        if (loan.status === 'paid') return 0;

        const loanFines = allFines.filter(f => f.loan_id === loan.id);
        const installments = generateInstallments(loan, loanFines);
        const overdueInsts = installments.filter(inst => inst.status === 'late');
        if (overdueInsts.length > 0) {
            return overdueInsts.reduce((sum, inst) => sum + inst.value, 0);
        }
        return loan.status === 'late' ? (Number(loan.balance) || 0) : 0;
    };

    const fetchDashboardData = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();

            // Fetch Loans first to process interest
            const { data: loans, error: loansError } = await supabase
                .from('loans')
                .select('*, client:clients(name, phone, avatar_url)')
                .order('created_at', { ascending: false });

            if (loansError) throw loansError;

            // Process recurring interest before calculating summary
            const updated = await processRecurringInterest(loans || []);

            // If any loan was updated, re-fetch to get fresh data for summary
            let finalLoans = loans;
            if (updated) {
                const { data: freshLoans } = await supabase.from('loans').select('*, client:clients(name, phone, avatar_url)');
                finalLoans = freshLoans;
            }

            // Fetch Clients
            const { data: clients, error: clientsError } = await supabase
                .from('clients')
                .select('id, status');

            if (clientsError) throw clientsError;

            // Fetch Fines
            const { data: fines } = await supabase.from('installment_fines').select('*');
            const allFines = fines || [];

            // Calculations
            let totalLent = 0;
            let totalReceived = 0;
            let receivedFromPaidLoans = 0;
            let receivedFromActiveLoans = 0;
            let lateAmount = 0;
            let activeCount = 0;
            let totalInterestReceived = 0;
            let interestFromPaidLoans = 0;
            let interestFromActiveCoveredLoans = 0;
            let interestFromRenewals = 0;
            let todayChargesCount = 0;
            let todayChargesValue = 0;
            let lateLoans: Loan[] = [];
            let lateClientIds = new Set<string>();
            let activeLoansCount = 0;
            let paidLoansCount = 0;
            let totalCapital = 0;
            let totalPrincipalReceived = 0;
            let totalPrincipalOpen = 0;
            let totalInterestPending = 0;
            let totalToReceive = 0;
            let activeBalance = 0;
            let activeContractualCapital = 0;
            let activeContractualInterest = 0;

            const today = new Date();
            const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());

            const monthNamesShort = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
            const chartBuckets: { key: string; name: string; isCurrent: boolean; lent: number; received: number }[] = [];
            const bucketMap = new Map<string, { key: string; name: string; isCurrent: boolean; lent: number; received: number }>();
            for (let offset = -3; offset <= 3; offset++) {
                const d = new Date(today.getFullYear(), today.getMonth() + offset, 1);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const bucket = {
                    key,
                    name: monthNamesShort[d.getMonth()],
                    isCurrent: offset === 0,
                    lent: 0,
                    received: 0,
                };
                chartBuckets.push(bucket);
                bucketMap.set(key, bucket);
            }

            finalLoans?.forEach((loan: Loan) => {
                const amount = Number(loan.amount);
                const balance = Number(loan.balance);
                const installmentValue = Number(loan.installment_value) || 0;
                const installments = Number(loan.installments) || 1;
                const isAluguel = loan.frequency === 'Aluguel';

                // Total Debt = Total Amount to be paid (Principal + Interest)
                const totalDebt = isAluguel ? amount : (installmentValue * installments);

                totalCapital += amount;

                // Nova Logica Categorica (Sync com Reports)
                if (loan.status === 'paid') {
                    paidLoansCount++;
                } else {
                    totalLent += amount; // Capital em Aberto
                    activeLoansCount++;

                    const cap = amount;
                    const rate = Number(loan.interest_rate) || 0;
                    const contractInterest = totalDebt > cap ? (totalDebt - cap) : (cap * (rate / 100));
                    activeContractualCapital += cap;
                    activeContractualInterest += contractInterest;
                }

                let loanReceived = 0;
                if (loan.amount_paid !== undefined && loan.amount_paid !== null) {
                    loanReceived = Number(loan.amount_paid);
                } else {
                    if (totalDebt > 0) {
                        loanReceived = Math.max(0, totalDebt - balance);
                    } else {
                        loanReceived = Math.max(0, amount - balance);
                    }
                    // Fallback logic missed interest paid during renewals
                    loanReceived += (Number(loan.total_interest_paid) || 0);
                }
                totalReceived += loanReceived;

                if (loan.status === 'paid') {
                    receivedFromPaidLoans += loanReceived;
                } else {
                    receivedFromActiveLoans += loanReceived;

                    const loanFines = allFines.filter(f => f.loan_id === loan.id);
                    const totalPendingFines = loanFines.reduce((sum, f) => sum + (Number(f.fine_value) || 0), 0);
                    totalToReceive += (loanReceived + balance + totalPendingFines);
                    activeBalance += (balance + totalPendingFines);
                }

                if (loan.created_at) {
                    const ld = new Date(loan.created_at);
                    const lKey = `${ld.getFullYear()}-${String(ld.getMonth() + 1).padStart(2, '0')}`;
                    const targetBucket = bucketMap.get(lKey);
                    if (targetBucket) {
                        targetBucket.lent += amount;
                    }
                }

                // Lucro realizado unificado (Diária/Semanal/Mensal 2+x só após quitação; Quinzenal proporcional por parcela; Mensal 1x e Aluguel na renovação/diária)
                const renewalsInt = Number(loan.total_interest_paid) || 0;
                const isRotatingLoan = isAluguel || (loan.frequency === 'Mensal' && installments <= 1);
                const isQuinzenalLoan = loan.frequency === 'Quinzenal';
                const loanFinesValue = loan.status !== 'paid'
                    ? allFines.filter(f => f.loan_id === loan.id).reduce((s, f) => s + (Number(f.fine_value) || 0), 0)
                    : 0;

                let currentLoanInt = 0;
                if (loan.status === 'paid') {
                    const exceededCapital = Math.max(0, loanReceived - amount);
                    const currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
                    currentLoanInt = renewalsInt + currentExceededProfit;
                    interestFromPaidLoans += currentLoanInt;
                } else if (isRotatingLoan) {
                    currentLoanInt = renewalsInt;
                    interestFromRenewals += renewalsInt;
                    const principalAlreadyPaid = Math.max(0, loanReceived - renewalsInt);
                    const remainingPrincipal = Math.max(0, amount - principalAlreadyPaid);
                    totalInterestPending += Math.max(0, (balance + loanFinesValue) - remainingPrincipal);
                } else if (isQuinzenalLoan) {
                    const totalContractInterest = Math.max(0, totalDebt - amount);
                    const basePaid = Math.max(0, loanReceived - renewalsInt);
                    const proportionalInt = totalDebt > 0 ? Math.min(totalContractInterest, basePaid * (totalContractInterest / totalDebt)) : 0;
                    currentLoanInt = renewalsInt + proportionalInt;
                    interestFromRenewals += renewalsInt;
                    totalInterestPending += Math.max(0, (loanReceived + balance + loanFinesValue) - amount - currentLoanInt);
                } else {
                    currentLoanInt = 0;
                    totalInterestPending += Math.max(0, (loanReceived + balance + loanFinesValue) - amount);
                }
                totalInterestReceived += currentLoanInt;

                // Capital breakdown considerando amortização parcial já recuperada
                const principalRecovered = loan.status === 'paid'
                    ? amount
                    : Math.min(amount, Math.max(0, loanReceived - renewalsInt));
                const principalRemaining = loan.status === 'paid'
                    ? 0
                    : Math.max(0, amount - principalRecovered);
                totalPrincipalReceived += principalRecovered;
                totalPrincipalOpen += principalRemaining;

                if (isLoanLate(loan, allFines)) {
                    lateAmount += calculateOverdueAmount(loan, allFines);
                    if (loan.client_id) {
                        lateClientIds.add(loan.client_id);
                    }
                    lateLoans.push(loan);
                }

                // Calculate today's charges
                if (loan.status !== 'paid') {
                    const loanFines = allFines.filter(f => f.loan_id === loan.id);
                    const loanInstallments = generateInstallments(loan, loanFines);
                    const todayInstallments = loanInstallments.filter(inst => {
                        const instDate = new Date(inst.date);
                        const instDateZero = new Date(instDate.getFullYear(), instDate.getMonth(), instDate.getDate());
                        return instDateZero.getTime() === todayZero.getTime() && inst.status !== 'paid';
                    });
                    todayChargesCount += todayInstallments.length;
                    todayChargesValue += todayInstallments.reduce((sum, inst) => sum + inst.value, 0);
                }
            });

            clients?.forEach((client: Client) => {
                if (client.status === 'active') activeCount++;
            });

            const portfolioYield = activeContractualCapital > 0
                ? (activeContractualInterest / activeContractualCapital) * 100
                : (totalCapital > 0 ? ((totalInterestReceived + totalInterestPending) / totalCapital) * 100 : 0);

            // Fetch monthly_closings for current cycle calculations
            let closingsList: any[] = [];
            try {
                const { data: closingsData } = await supabase
                    .from('monthly_closings')
                    .select('*')
                    .order('closing_date', { ascending: false });
                if (closingsData) closingsList = closingsData;
            } catch (err) {
                console.warn("monthly_closings fetch skipped:", err);
            }
            setClosings(closingsList);

            const latestClosing = closingsList.length > 0 ? closingsList[0] : null;

            // Query loan_amortizations for cycle profit, received today, current month, current cycle and chart
            let receivedToday = 0;
            let receivedThisMonth = 0;
            let receivedInCycle = 0;
            let amortRowsList: any[] = [];
            try {
                const nowDate = new Date();
                const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0);
                const monthStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1, 0, 0, 0, 0);
                const chartStart = new Date(nowDate.getFullYear(), nowDate.getMonth() - 3, 1, 0, 0, 0, 0);
                const cycleStartMs = latestClosing?.closing_date ? new Date(latestClosing.closing_date).getTime() : monthStart.getTime();
                const queryFromMs = Math.min(monthStart.getTime(), cycleStartMs, chartStart.getTime());

                const { data: amortRows } = await supabase
                    .from('loan_amortizations')
                    .select('loan_id, amount_paid, principal_paid, interest_paid, new_balance, created_at')
                    .order('created_at', { ascending: true });

                if (amortRows) {
                    amortRowsList = amortRows;
                    amortRows.forEach((row: any) => {
                        const val = Number(row.amount_paid) || 0;
                        const ts = row.created_at ? new Date(row.created_at).getTime() : 0;
                        if (ts >= todayStart.getTime()) receivedToday += val;
                        if (ts >= monthStart.getTime()) receivedThisMonth += val;
                        if (latestClosing?.closing_date ? ts > cycleStartMs : ts >= monthStart.getTime()) {
                            receivedInCycle += val;
                        }
                        if (ts >= queryFromMs && row.created_at) {
                            const ad = new Date(row.created_at);
                            const aKey = `${ad.getFullYear()}-${String(ad.getMonth() + 1).padStart(2, '0')}`;
                            const targetBucket = bucketMap.get(aKey);
                            if (targetBucket) {
                                targetBucket.received += val;
                            }
                        }
                    });
                }
            } catch (err) {
                console.error("Error fetching amortizations summary", err);
            }

            const cycleProfit = calculateDirectCycleProfit(finalLoans || [], amortRowsList, latestClosing);
            const cycleYieldPct = totalLent > 0 ? (cycleProfit / totalLent) * 100 : 0;

            // Collect todayChargesList and enrich lateLoansList
            const todayChargesArr: any[] = [];
            finalLoans?.forEach((loan: Loan) => {
                if (loan.status !== 'paid') {
                    const loanFines = allFines.filter(f => f.loan_id === loan.id);
                    const loanInstallments = generateInstallments(loan, loanFines);
                    const todayInsts = loanInstallments.filter(inst => {
                        const instDate = new Date(inst.date);
                        const instDateZero = new Date(instDate.getFullYear(), instDate.getMonth(), instDate.getDate());
                        return instDateZero.getTime() === todayZero.getTime() && inst.status !== 'paid';
                    });
                    todayInsts.forEach(inst => {
                        todayChargesArr.push({
                            loanId: loan.id,
                            clientId: loan.client_id,
                            clientName: (loan.client as any)?.name || 'Cliente',
                            clientPhone: (loan.client as any)?.phone,
                            clientAvatar: (loan.client as any)?.avatar_url,
                            installmentNumber: inst.number,
                            totalInstallments: loan.installments || 1,
                            amount: inst.value,
                            frequency: loan.frequency || 'Diária'
                        });
                    });
                }
            });

            // Enrich lateLoans with overdue details
            const enrichedLateLoans = lateLoans.map((loan: any) => {
                const loanFines = allFines.filter(f => f.loan_id === loan.id);
                const insts = generateInstallments(loan, loanFines);
                const overdueInsts = insts.filter(i => i.status === 'late');
                const oldestDate = overdueInsts[0]?.date;
                const daysLate = oldestDate
                    ? Math.max(1, Math.floor((todayZero.getTime() - new Date(oldestDate).getTime()) / (1000 * 60 * 60 * 24)))
                    : 1;
                return {
                    ...loan,
                    overdueAmount: calculateOverdueAmount(loan, allFines),
                    daysLate,
                    overdueCount: overdueInsts.length
                };
            }).sort((a, b) => (b.daysLate || 0) - (a.daysLate || 0));

            setSummary({
                totalLent,
                totalReceived,
                receivedToday,
                receivedThisMonth,
                receivedInCycle,
                receivedFromPaidLoans,
                receivedFromActiveLoans,
                totalActiveClients: activeCount,
                totalClients: clients?.length || 0,
                lateAmount,
                activeCount,
                lateCount: lateClientIds.size,
                totalInterestReceived,
                cycleProfit,
                cycleYieldPct,
                interestFromPaidLoans,
                interestFromActiveCoveredLoans,
                interestFromRenewals,
                todayChargesCount,
                todayChargesValue,
                userEmail: user?.email || 'Admin',
                userName: user?.user_metadata?.full_name || '',
                monthlyChart: chartBuckets,
                activeLoansCount,
                paidLoansCount,
                lateLoansCount: lateLoans.length,
                totalCapital,
                totalPrincipalReceived,
                totalPrincipalOpen,
                totalInterestPending,
                totalToReceive,
                activeBalance,
                portfolioYield
            });

            setLateLoansList(enrichedLateLoans);
            setTodayChargesList(todayChargesArr);

        } catch (error) {
            console.error("Error fetching dashboard data", error);
        } finally {
            setLoading(false);
        }
    };

    const displayName = summary.userName || summary.userEmail.split('@')[0];
    const userInitial = displayName.charAt(0).toUpperCase();

    const chartData = [
        { name: 'SEG', value: 4000 },
        { name: 'TER', value: 3000 },
        { name: 'QUA', value: 2000 },
        { name: 'QUI', value: summary.todayChargesValue > 0 ? summary.todayChargesValue : 5000, active: true },
        { name: 'SEX', value: 1890 },
        { name: 'SAB', value: 2390 },
        { name: 'DOM', value: 3490 },
    ];

    // Mock data for chart
    const now = new Date();
    const currentMonthIdx = now.getMonth();

    return (
        <div className="flex flex-col h-full bg-background-light dark:bg-background-dark">
            <header className="md:hidden bg-background-light dark:bg-background-dark pt-12 pb-6 px-4 sm:px-6 relative z-10 flex flex-col">
                {/* Notification Panel Mobile */}
                {showNotifPanel && (
                    <div className="fixed top-0 left-0 right-0 bottom-0 z-[100]">
                        <div className="absolute inset-0 bg-black/40" onClick={() => setShowNotifPanel(false)}></div>
                        <div className="absolute top-16 left-4 right-4 max-w-sm mx-auto bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                                <h4 className="text-sm font-bold text-gray-900 dark:text-white">Notificações</h4>
                                <button onClick={() => setShowNotifPanel(false)}><X className="w-4 h-4 text-gray-400" /></button>
                            </div>
                            <div className="max-h-80 overflow-y-auto">
                                {userNotifications.length === 0 ? (
                                    <div className="p-8 text-center">
                                        <Bell className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                                        <p className="text-sm text-gray-400 font-medium">Nenhuma notificação</p>
                                    </div>
                                ) : (
                                    userNotifications.map(n => (
                                        <div key={n.id} className={`px-4 py-3 border-b border-gray-50 dark:border-gray-800 last:border-0 ${!n.isRead ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}>
                                            <div className="flex items-start gap-3">
                                                <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${!n.isRead ? 'bg-blue-500' : 'bg-transparent'}`}></div>
                                                <div className="flex-1 min-w-0">
                                                    <h5 className="text-sm font-bold text-gray-900 dark:text-white truncate">{n.title}</h5>
                                                    <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mt-0.5">{n.message}</p>
                                                    <span className="text-[10px] text-gray-400 mt-1 block">{new Date(n.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={onOpenAccountSwitcher}
                            className="w-11 h-11 bg-gray-200 dark:bg-gray-800 text-gray-900 dark:text-white rounded-full flex items-center justify-center text-lg font-bold shrink-0 border border-gray-300 dark:border-gray-700 active:scale-95 transition-transform"
                            title="Trocar de conta"
                        >
                            {userInitial}
                        </button>
                        <div className="flex flex-col min-w-0">
                            <button
                                type="button"
                                onClick={onOpenAccountSwitcher}
                                className="flex items-center gap-1 text-left active:opacity-70 transition-opacity"
                            >
                                <span className="text-[18px] text-gray-900 dark:text-white font-bold leading-tight">Olá, {displayName}!</span>
                                {onOpenAccountSwitcher && (
                                    <ChevronDown className="w-4 h-4 text-gray-500 dark:text-gray-400 shrink-0 mt-0.5" />
                                )}
                            </button>
                            {!userProfile?.is_admin && (
                                <div
                                    className="flex items-center gap-1 cursor-pointer"
                                    onClick={() => onViewSubscription?.()}
                                >
                                    <Award className="w-3.5 h-3.5 text-[#00A859]" fill="currentColor" />
                                    <span className="text-[11px] font-bold text-[#00A859] tracking-wide">Premium</span>
                                </div>
                            )}
                        </div>
                    </div>
                    <button
                        onClick={handleBellClick}
                        className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800 flex items-center justify-center relative border border-gray-300 dark:border-gray-700 active:scale-95 transition-all"
                    >
                        <Bell className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                        {unreadCount > 0 && (
                            <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-lg animate-in zoom-in duration-200">
                                {unreadCount > 9 ? '9+' : unreadCount}
                            </span>
                        )}
                    </button>
                </div>

                {/* Mobile Cards Carousel (Dinheiro na Rua & Carteira Ativa) */}
                <div className="w-full mt-1">
                    <div
                        className="flex overflow-x-auto snap-x snap-mandatory gap-3 no-scrollbar pb-1"
                        onScroll={(e) => {
                            const el = e.currentTarget;
                            if (el.offsetWidth > 0) {
                                const idx = Math.round(el.scrollLeft / el.offsetWidth);
                                if (idx !== activeCardIndex) setActiveCardIndex(idx);
                            }
                        }}
                    >
                        {/* Dinheiro na Rua - Card Preto */}
                        <div className="w-full min-w-full max-w-full snap-center shrink-0 bg-[#1E1E24] dark:bg-card-dark rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
                            <div className="flex justify-between items-end gap-2">
                                <div className="flex flex-col min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 mb-1.5 min-w-0">
                                        <span className="text-white/50 text-[10px] font-bold uppercase tracking-wider shrink-0">Dinheiro na Rua</span>
                                        <span className="w-1 h-1 rounded-full bg-white/20 shrink-0"></span>
                                        <span className="text-white/40 text-[10px] font-medium tracking-normal truncate">capital emprestado</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-white text-[20px] xs:text-[23px] sm:text-[28px] font-manrope font-black tracking-tight leading-none whitespace-nowrap">
                                            {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.totalLent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                        </span>
                                        <button onClick={() => setHideValues(!hideValues)} className="text-white/40 hover:text-white transition-colors shrink-0 p-1 -m-1">
                                            {hideValues ? <Eye className="w-4 h-4 sm:w-5 sm:h-5" /> : <EyeOff className="w-4 h-4 sm:w-5 sm:h-5" />}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Carteira Ativa - Card Turquesa Escuro */}
                        <div className="w-full min-w-full max-w-full snap-center shrink-0 bg-[#073B3D] dark:bg-[#04282B] border border-teal-900/30 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xl shadow-teal-900/10 relative overflow-hidden">
                            <div className="flex justify-between items-end gap-2">
                                <div className="flex flex-col min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 mb-1.5 min-w-0">
                                        <span className="text-teal-100/70 text-[10px] font-bold uppercase tracking-wider shrink-0">Carteira Ativa</span>
                                        <span className="w-1 h-1 rounded-full bg-teal-100/40 shrink-0"></span>
                                        <span className="text-teal-100/50 text-[10px] font-medium tracking-normal truncate">falta receber</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-white text-[20px] xs:text-[23px] sm:text-[28px] font-manrope font-black tracking-tight leading-none whitespace-nowrap tabular-nums">
                                            {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.activeBalance.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                        </span>
                                        <button onClick={() => setHideValues(!hideValues)} className="text-teal-100/40 hover:text-white transition-colors shrink-0 p-1 -m-1">
                                            {hideValues ? <Eye className="w-4 h-4 sm:w-5 sm:h-5" /> : <EyeOff className="w-4 h-4 sm:w-5 sm:h-5" />}
                                        </button>
                                    </div>
                                    <span className="text-teal-100/55 text-[10px] font-medium mt-1.5 tabular-nums truncate">
                                        {hideValues ? 'Total contratual: R$ ••••' : `Total contratual: R$ ${summary.totalToReceive.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                    </span>
                                </div>

                                {/* Conteúdo de Rentabilidade Integrado (Opção A) */}
                                <div className="flex flex-col items-end justify-center shrink-0 pb-0.5">
                                    <div className="flex items-center gap-1 bg-white/10 dark:bg-black/20 px-2 py-1 rounded-lg backdrop-blur-sm border border-teal-500/20">
                                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={2.5} />
                                        <span className="font-manrope font-black text-[13px] sm:text-[15px] leading-none text-emerald-400">
                                            {loading ? '...' : `${summary.portfolioYield.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`}
                                        </span>
                                    </div>
                                    <span className="text-teal-100/60 text-[8px] font-bold uppercase tracking-tight leading-none mt-1 whitespace-nowrap">rentab. média</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    {/* Indicativo dinâmico para deslizar */}
                    <div className="flex justify-between items-center pt-2 px-1 pointer-events-none">
                        <div className="flex items-center gap-1.5">
                            <div className={`h-1.5 rounded-full transition-all duration-300 ${activeCardIndex === 0 ? 'w-5 bg-gray-900/70 dark:bg-white/80' : 'w-1.5 bg-gray-900/20 dark:bg-white/20'}`}></div>
                            <div className={`h-1.5 rounded-full transition-all duration-300 ${activeCardIndex === 1 ? 'w-5 bg-teal-600 dark:bg-teal-400' : 'w-1.5 bg-gray-900/20 dark:bg-white/20'}`}></div>
                        </div>
                        <div className="flex items-center gap-0.5 text-gray-400 dark:text-gray-500">
                            <span className="text-[9px] font-black uppercase tracking-widest">
                                {activeCardIndex === 0 ? 'Deslize para ver carteira' : 'Deslize para voltar'}
                            </span>
                            <ChevronRight className={`w-3.5 h-3.5 transition-transform duration-300 ${activeCardIndex === 1 ? 'rotate-180' : 'animate-pulse'}`} />
                        </div>
                    </div>
                </div>

            </header>

            {/* Desktop Header */}
            <header className="hidden md:flex items-center justify-between px-8 py-6 bg-white dark:bg-card-dark border-b border-gray-100 dark:border-gray-800">
                <div>
                    <h1 className="text-2xl font-black text-gray-900 dark:text-white">Dashboard</h1>
                    <div className="flex items-center gap-3">
                        <p className="text-sm text-gray-500">Bem-vindo de volta ao seu painel de controle.</p>
                        {!userProfile?.is_admin && (
                            <div
                                className="flex items-center bg-white dark:bg-card-dark rounded-full pl-0.5 pr-2.5 py-0.5 border border-gray-100 dark:border-gray-800 cursor-pointer active:scale-95 transition-all hover:bg-gray-50 dark:hover:bg-gray-800"
                                onClick={() => onViewSubscription?.()}
                            >
                                <div className="text-[#F59E0B]">
                                    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                                        <path d="M22.5 12.5c0-1.58-.875-2.95-2.148-3.6.154-.435.238-.905.238-1.4 0-2.21-1.71-3.998-3.818-3.998-.47 0-.92.084-1.336.25C14.818 2.415 13.51 1.5 12 1.5s-2.816.917-3.437 2.25c-.418-.165-.866-.25-1.336-.25-2.11 0-3.818 1.79-3.818 4 0 .495.083.965.238 1.4-1.272.65-2.147 2.018-2.147 3.6 0 1.495.782 2.798 1.942 3.486-.02.17-.032.34-.032.514 0 2.21 1.708 4 3.818 4 .47 0 .92-.086 1.335-.25.62 1.334 1.926 2.25 3.437 2.25 1.512 0 2.818-.916 3.437-2.25.415.163.865.248 1.336.248 2.11 0 3.818-1.79 3.818-4 0-.174-.012-.344-.033-.513 1.158-.687 1.943-1.99 1.943-3.484zm-6.616-3.334l-4.334 6.5c-.145.217-.382.334-.625.334-.143 0-.288-.04-.416-.126l-.115-.094-2.415-2.415c-.293-.293-.293-.768 0-1.06s.768-.294 1.06 0l1.77 1.767 3.825-5.74c.23-.345.696-.436 1.04-.207.346.23.44.696.21 1.04z" />
                                    </svg>
                                </div>
                                <span className="text-[10px] font-bold text-[#F59E0B] uppercase ml-0.5">premium</span>
                            </div>
                        )}
                    </div>
                </div>
                <div className="flex items-center gap-2">

                    <div className="relative">
                        <button
                            onClick={handleBellClick}
                            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-white transition-colors relative"
                        >
                            <Bell className="w-5 h-5" />
                            {unreadCount > 0 && (
                                <span className="absolute -top-0.5 -right-0.5 w-4.5 h-4.5 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow-lg min-w-[18px] h-[18px]">
                                    {unreadCount > 9 ? '9+' : unreadCount}
                                </span>
                            )}
                        </button>

                        {/* Desktop Notification Panel */}
                        {showNotifPanel && (
                            <div className="absolute right-0 top-12 w-96 bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                                <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                                    <h4 className="text-sm font-bold text-gray-900 dark:text-white">Notificações</h4>
                                    <button onClick={() => setShowNotifPanel(false)} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"><X className="w-4 h-4 text-gray-400" /></button>
                                </div>
                                <div className="max-h-96 overflow-y-auto">
                                    {userNotifications.length === 0 ? (
                                        <div className="p-10 text-center">
                                            <Bell className="w-8 h-8 text-gray-300 dark:text-gray-600 mx-auto mb-2" />
                                            <p className="text-sm text-gray-400 font-medium">Nenhuma notificação</p>
                                        </div>
                                    ) : (
                                        userNotifications.map(n => (
                                            <div key={n.id} className={`px-5 py-4 border-b border-gray-50 dark:border-gray-800 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors ${!n.isRead ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}>
                                                <div className="flex items-start gap-3">
                                                    <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${!n.isRead ? 'bg-blue-500' : 'bg-transparent'}`}></div>
                                                    <div className="flex-1 min-w-0">
                                                        <h5 className="text-sm font-bold text-gray-900 dark:text-white">{n.title}</h5>
                                                        <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-3 mt-0.5">{n.message}</p>
                                                        <span className="text-[10px] text-gray-400 mt-1 block">{new Date(n.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </header>

            <main className="flex-1 px-4 md:px-8 pt-2 pb-24 md:pb-8 overflow-y-auto no-scrollbar bg-background-light dark:bg-background-dark relative z-20">

                {/* Cards de Métricas Individuais Ultra-Compactos (Lista de 1) */}
                <div className="md:hidden space-y-2 mb-6">
                    {/* Recebido no Ciclo / Mês (Expansível) */}
                    <div className="bg-white dark:bg-card-dark rounded-2xl border border-gray-100 dark:border-white/5 shadow-sm overflow-hidden transition-all">
                        <button
                            type="button"
                            onClick={() => setIsTotalReceivedExpanded(!isTotalReceivedExpanded)}
                            className="w-full p-3.5 active:bg-gray-50 dark:active:bg-white/[0.02] transition-colors flex items-center justify-between text-left"
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-1.5 h-6 bg-[#5FB875] rounded-full opacity-60 shrink-0"></div>
                                <div className="flex flex-col leading-tight min-w-0">
                                    <span className="text-[11px] text-gray-500 font-bold uppercase tracking-wider">
                                        {closings.length > 0 ? 'Recebido no ciclo' : 'Recebido no mês'}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium mt-0.5 tabular-nums">
                                        {hideValues ? 'Hoje: R$ ••••' : `Hoje: R$ ${summary.receivedToday.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                    </span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="text-lg font-manrope font-black text-[#222222] dark:text-white tabular-nums">
                                    {hideValues ? 'R$ ••••' : (loading ? '...' : `R$ ${summary.receivedInCycle.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isTotalReceivedExpanded ? 'rotate-180' : ''}`} />
                            </div>
                        </button>

                        <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${isTotalReceivedExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                            <div className="overflow-hidden">
                                <div className="border-t border-gray-100 dark:border-white/5 bg-gray-50/60 dark:bg-white/[0.02] px-4 py-3 space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-gray-500 dark:text-gray-400">Recebido hoje</span>
                                        <span className="font-bold text-gray-900 dark:text-white tabular-nums">
                                            {hideValues ? 'R$ ••••' : `R$ ${summary.receivedToday.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-gray-500 dark:text-gray-400">Mês atual (calendário)</span>
                                        <span className="font-bold text-gray-900 dark:text-white tabular-nums">
                                            {hideValues ? 'R$ ••••' : `R$ ${summary.receivedThisMonth.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                        </span>
                                    </div>
                                    <div className="pt-2 border-t border-gray-200/60 dark:border-white/5 flex items-center justify-between">
                                        <span className="text-gray-500 dark:text-gray-400 font-medium">Total acumulado histórico</span>
                                        <span className="font-black text-gray-900 dark:text-white tabular-nums">
                                            {hideValues ? 'R$ ••••' : `R$ ${summary.totalReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Lucro / Juros do Ciclo Atual (Expansível com histórico) */}
                    <div className="bg-white dark:bg-card-dark rounded-2xl border border-gray-100 dark:border-white/5 shadow-sm overflow-hidden transition-all">
                        <button
                            type="button"
                            onClick={() => setIsInterestReceivedExpanded(!isInterestReceivedExpanded)}
                            className="w-full p-3.5 active:bg-gray-50 dark:active:bg-white/[0.02] transition-colors flex items-center justify-between text-left"
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-1.5 h-6 bg-[#05A4E8] rounded-full opacity-60 shrink-0"></div>
                                <div className="flex flex-col leading-tight min-w-0">
                                    <span className="text-[11px] text-gray-500 font-bold uppercase tracking-wider">
                                        {closings.length > 0 ? 'Lucro do ciclo' : 'Lucro do mês'}
                                    </span>
                                    <span className="text-[10px] text-gray-400 font-medium mt-0.5 tabular-nums">
                                        {summary.cycleYieldPct.toFixed(1)}% s/ capital
                                    </span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="text-lg font-manrope font-black text-[#222222] dark:text-white tabular-nums">
                                    {hideValues ? 'R$ ••••' : (loading ? '...' : `R$ ${summary.cycleProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isInterestReceivedExpanded ? 'rotate-180' : ''}`} />
                            </div>
                        </button>

                        <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${isInterestReceivedExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                            <div className="overflow-hidden">
                                <div className="border-t border-gray-100 dark:border-white/5 bg-gray-50/60 dark:bg-white/[0.02] px-4 py-3 space-y-2.5 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Ciclos anteriores</span>
                                        {closings.length > 0 && (
                                            <span className="text-[10px] text-gray-400 tabular-nums">{closings.length} {closings.length === 1 ? 'fechamento' : 'fechamentos'}</span>
                                        )}
                                    </div>

                                    {closings.length === 0 ? (
                                        <p className="text-[11px] text-gray-400">Nenhum fechamento registrado ainda. O fechamento mensal pode ser feito pelo computador.</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {closings.map((c: any) => {
                                                const cycProfit = Number(c.cycle_profit) || 0;
                                                const capActive = Number(c.capital_active) || 0;
                                                const pct = capActive > 0 ? (cycProfit / capActive) * 100 : 0;
                                                const [yr, mo] = String(c.reference_month || '').split('-');
                                                const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                                                const label = yr && mo && monthNames[Number(mo) - 1]
                                                    ? `${monthNames[Number(mo) - 1]}/${yr}`
                                                    : c.reference_month;

                                                return (
                                                    <div key={c.id} className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-semibold text-gray-700 dark:text-gray-300">{label}</span>
                                                            <span className="text-[10px] text-gray-400 tabular-nums">
                                                                {c.closing_date ? new Date(c.closing_date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : ''}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-baseline gap-2 tabular-nums">
                                                            <span className="font-bold text-gray-900 dark:text-white">
                                                                {hideValues ? 'R$ ••••' : `R$ ${cycProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                                            </span>
                                                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                                                {pct.toFixed(1)}%
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    <div className="pt-2 border-t border-gray-200/60 dark:border-white/5 flex items-center justify-between">
                                        <span className="text-gray-500 dark:text-gray-400 font-medium">Acumulado geral</span>
                                        <span className="font-black text-gray-900 dark:text-white tabular-nums">
                                            {hideValues ? 'R$ ••••' : `R$ ${summary.totalInterestReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Atrasados + Inadimplência (Side by Side) */}
                    <div className="grid grid-cols-2 gap-2">
                        {/* Atrasados */}
                        <div
                            onClick={onViewLateLoans}
                            className="bg-white dark:bg-card-dark p-3.5 rounded-2xl border border-gray-100 dark:border-white/5 shadow-sm active:scale-[0.98] transition-all flex items-center justify-between"
                        >
                            <div className="flex items-center gap-2">
                                <div className="w-1.5 h-6 bg-[#F28B9F] rounded-full opacity-60"></div>
                                <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Atrasados</span>
                            </div>
                            <span className="text-sm font-manrope font-black text-[#222222] dark:text-white">
                                {hideValues ? '••••' : (loading ? '...' : `R$ ${summary.lateAmount.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`)}
                            </span>
                        </div>

                        {/* Inadimplência */}
                        {(() => {
                            const pct = summary.activeLoansCount > 0 ? (summary.lateLoansCount / summary.activeLoansCount) * 100 : 0;
                            const radius = 12;
                            const circumference = 2 * Math.PI * radius;
                            const filled = (pct / 100) * circumference;
                            const empty = circumference - filled;
                            return (
                                <div
                                    onClick={onViewLateLoans}
                                    className="bg-white dark:bg-card-dark p-3.5 rounded-2xl border border-gray-100 dark:border-white/5 shadow-sm active:scale-[0.98] transition-all flex items-center justify-between"
                                >
                                    <div className="flex items-center gap-2">
                                        <div className="w-1.5 h-6 bg-[#E85D75] rounded-full opacity-60"></div>
                                        <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Inadimpl.</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-manrope font-black text-[#E85D75]">
                                            {loading ? '...' : `${pct.toFixed(1)}%`}
                                        </span>
                                        <svg width="28" height="28" viewBox="0 0 28 28" className="shrink-0 -rotate-90">
                                            <circle cx="14" cy="14" r={radius} fill="none" stroke="#F0F0F0" strokeWidth="3" className="dark:stroke-gray-700" />
                                            <circle
                                                cx="14" cy="14" r={radius} fill="none"
                                                stroke="#E85D75" strokeWidth="3"
                                                strokeDasharray={`${filled} ${empty}`}
                                                strokeLinecap="round"
                                                style={{ transition: 'stroke-dasharray 0.8s ease' }}
                                            />
                                        </svg>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>

                    {/* Clientes */}
                    <div
                        onClick={onViewClients}
                        className="bg-white dark:bg-card-dark p-3.5 rounded-2xl border border-gray-100 dark:border-white/5 shadow-sm active:scale-[0.98] transition-all flex items-center justify-between"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-1.5 h-6 bg-[#7254A0] rounded-full opacity-60"></div>
                            <span className="text-[11px] text-gray-500 font-bold uppercase tracking-wider">Clientes</span>
                        </div>
                        <div className="flex items-baseline gap-2 tabular-nums">
                            <span className="text-lg font-manrope font-black text-[#7254A0]">
                                {loading ? '..' : summary.totalClients}
                            </span>
                            <span className="text-[11px] font-medium text-gray-400">
                                {loading ? '' : `${summary.lateCount} em atraso`}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Calendário de Cobranças (Mobile) */}
                <div
                    onClick={onViewCollectionCalendar}
                    className="md:hidden bg-white dark:bg-card-dark px-4 py-4 rounded-[20px] border border-gray-50 dark:border-white/5 cursor-pointer active:scale-[0.98] transition-all mb-6 flex items-center justify-between"
                >
                    <div className="flex items-center gap-4">
                        {/* Ícone */}
                        <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center shrink-0">
                            <Calendar className="w-6 h-6 text-gray-700 dark:text-gray-300" strokeWidth={2} />
                        </div>

                        {/* Textos */}
                        <div className="flex flex-col min-w-0">
                            <span className="text-[15px] font-black text-[#222222] leading-tight truncate">
                                Calendário de Cobranças
                            </span>
                            <span className="text-[11px] font-medium text-gray-400 mt-0.5">
                                Vencimentos de Hoje
                            </span>
                        </div>
                    </div>

                    {/* Status e Arrow */}
                    <div className="flex items-center gap-4 shrink-0">
                        <div className="flex flex-col items-center justify-center shrink-0">
                            <span className="text-[17px] font-manrope font-black text-gray-900 tabular-nums leading-none">
                                {summary.todayChargesCount}
                            </span>
                            <span className="text-[9px] uppercase font-manrope font-black tracking-widest text-gray-500 leading-none mt-0.5">
                                HOJE
                            </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-600" strokeWidth={2.5} />
                    </div>
                </div>

                {/* Mobile Chart: Desempenho */}
                <div className="md:hidden bg-white dark:bg-[#1C1A17] rounded-3xl pt-8 pb-8 px-6 border border-gray-100 dark:border-white/5 mb-6">
                    <h2 className="text-xl font-black text-[#222222] dark:text-white mb-2 tracking-tighter text-center w-full">Desempenho</h2>

                    {(() => {
                        const sequence = summary.monthlyChart.length > 0
                            ? summary.monthlyChart
                            : (() => {
                                const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                                const now = new Date();
                                return Array.from({ length: 7 }, (_, i) => {
                                    const d = new Date(now.getFullYear(), now.getMonth() - 3 + i, 1);
                                    return {
                                        key: `${d.getFullYear()}-${d.getMonth()}`,
                                        name: months[d.getMonth()],
                                        isCurrent: i === 3,
                                        lent: 0,
                                        received: 0,
                                    };
                                });
                            })();

                        const maxValueEmprestado = Math.max(...sequence.map(m => m.lent), 1);
                        const maxValueRecebido = Math.max(...sequence.map(m => m.received), 1);

                        return (
                            <div className="flex flex-col gap-10 mt-6 pt-2">
                                {/* Emprestado */}
                                <div className="flex flex-col relative">
                                    <h3 className="text-[11px] font-black tracking-tight text-gray-800 dark:text-gray-200 mb-6 z-10 -ml-1">Emprestado</h3>
                                    <div
                                        className="w-full h-[120px] flex items-end justify-between px-1 overflow-visible relative"
                                        onClick={(e) => {
                                            if (e.target === e.currentTarget) setActiveTooltip(null);
                                        }}
                                    >
                                        {sequence.map((m) => {
                                            const val = m.lent;
                                            const rawPct = (val / maxValueEmprestado) * 100;
                                            const heightPct = val > 0 ? Math.max(15, rawPct) : 8;
                                            const isCurrent = m.isCurrent;
                                            const isActive = activeTooltip === `emp_${m.key}`;

                                            return (
                                                <div
                                                    key={`emp_${m.key}`}
                                                    className="h-full flex flex-col items-center justify-end gap-2 shrink-0 relative cursor-pointer"
                                                    style={{ width: '12%' }}
                                                    onClick={() => setActiveTooltip(isActive ? null : `emp_${m.key}`)}
                                                >
                                                    {isActive && (
                                                        <div className="absolute bottom-[calc(100%-10px)] left-1/2 -translate-x-1/2 mb-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 px-2.5 py-1.5 rounded-xl text-[10px] font-manrope font-black shadow-2xl z-50 animate-in fade-in zoom-in slide-in-from-bottom-2 duration-200 whitespace-nowrap border border-white/10"
                                                            style={{ bottom: `${heightPct}%`, marginBottom: '12px' }}>
                                                            R$ {val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-gray-900 dark:bg-white rotate-45"></div>
                                                        </div>
                                                    )}

                                                    <div
                                                        className={`w-full rounded-md transition-all duration-700 ease-[cubic-bezier(0.4,0,0.2,1)] ${isCurrent ? 'bg-[#2B2B2F] dark:bg-white shadow-[0_4px_12px_rgba(0,0,0,0.15)] scale-x-105' : 'bg-[#DEDBD8] dark:bg-[#32302D]'} ${isActive ? 'scale-x-110 !opacity-100 ring-2 ring-offset-2 ring-primary dark:ring-white' : ''}`}
                                                        style={{ height: `${heightPct}%` }}
                                                    ></div>
                                                    <span className={`text-[10px] font-manrope font-black tracking-tighter ${isCurrent ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                                                        {m.name}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Total Recebido no Caixa */}
                                <div className="flex flex-col relative pt-4">
                                    <h3 className="text-[11px] font-black tracking-tight text-gray-800 dark:text-gray-200 mb-6 z-10 -ml-1">Total Recebido</h3>
                                    <div
                                        className="w-full h-[120px] flex items-end justify-between px-1 overflow-visible relative"
                                        onClick={(e) => {
                                            if (e.target === e.currentTarget) setActiveTooltip(null);
                                        }}
                                    >
                                        {sequence.map((m) => {
                                            const val = m.received;
                                            const rawPct = (val / maxValueRecebido) * 100;
                                            const heightPct = val > 0 ? Math.max(15, rawPct) : 8;
                                            const isCurrent = m.isCurrent;
                                            const isActive = activeTooltip === `rec_${m.key}`;

                                            return (
                                                <div
                                                    key={`rec_${m.key}`}
                                                    className="h-full flex flex-col items-center justify-end gap-2 shrink-0 relative cursor-pointer"
                                                    style={{ width: '12%' }}
                                                    onClick={() => setActiveTooltip(isActive ? null : `rec_${m.key}`)}
                                                >
                                                    {isActive && (
                                                        <div className="absolute bottom-[calc(100%-10px)] left-1/2 -translate-x-1/2 mb-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 px-2.5 py-1.5 rounded-xl text-[10px] font-manrope font-black shadow-2xl z-50 animate-in fade-in zoom-in slide-in-from-bottom-2 duration-200 whitespace-nowrap border border-white/10"
                                                            style={{ bottom: `${heightPct}%`, marginBottom: '12px' }}>
                                                            R$ {val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-gray-900 dark:bg-white rotate-45"></div>
                                                        </div>
                                                    )}

                                                    <div
                                                        className={`w-full rounded-md transition-all duration-700 ease-[cubic-bezier(0.4,0,0.2,1)] ${isCurrent ? 'bg-[#3B5A9D] shadow-[0_4px_12px_rgba(59,90,157,0.25)] scale-x-105' : 'bg-[#DEDBD8] dark:bg-[#32302D]'} ${isActive ? 'scale-x-110 !opacity-100 ring-2 ring-offset-2 ring-primary dark:ring-white z-10' : ''}`}
                                                        style={{ height: `${heightPct}%` }}
                                                    ></div>
                                                    <span className={`text-[10px] font-manrope font-black tracking-tighter ${isCurrent ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                                                        {m.name}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                </div>

                {/* Status dos Empréstimos (Mobile) */}
                <div className="md:hidden bg-white dark:bg-[#1C1A17] rounded-3xl p-6 pt-8 pb-10 border border-gray-100 dark:border-white/5 mb-6">
                    <h2 className="text-[16px] font-black text-[#222222] dark:text-white mb-4 tracking-tighter text-center">Status dos Empréstimos</h2>
                    <div className="flex items-center justify-center gap-4 mb-4 mt-2">
                        <div className="flex items-center gap-1">
                            <div className="w-1.5 h-1.5 rounded-full bg-[#3B5A9D]"></div>
                            <span className="text-[10px] font-black uppercase tracking-tight">Em dia</span>
                        </div>
                        <div className="flex items-center gap-1">
                            <div className="w-1.5 h-1.5 rounded-full bg-[#00A859]"></div>
                            <span className="text-[10px] font-black uppercase tracking-tight">Quitados</span>
                        </div>
                        <div className="flex items-center gap-1">
                            <div className="w-1.5 h-1.5 rounded-full bg-[#E5222E]"></div>
                            <span className="text-[10px] font-black uppercase tracking-tight">Atrasados</span>
                        </div>
                    </div>

                    <div className="h-[240px] w-full relative">
                        {(() => {
                            const onTimeLoansCount = Math.max(0, summary.activeLoansCount - summary.lateLoansCount);
                            const total = onTimeLoansCount + summary.paidLoansCount + summary.lateLoansCount;
                            const validTotal = total > 0 ? total : 1;
                            const activePct = Math.round((onTimeLoansCount / validTotal) * 100);
                            const paidPct = Math.round((summary.paidLoansCount / validTotal) * 100);
                            const latePct = Math.round((summary.lateLoansCount / validTotal) * 100);

                            const pieData = [
                                { name: 'Em dia', value: onTimeLoansCount, color: '#3B5A9D', pct: activePct },
                                { name: 'Quitados', value: summary.paidLoansCount, color: '#00A859', pct: paidPct },
                                { name: 'Atrasados', value: summary.lateLoansCount, color: '#E5222E', pct: latePct }
                            ].filter(d => d.value > 0);

                            if (pieData.length === 0) {
                                return <div className="w-full h-full flex items-center justify-center text-[12px] font-medium text-gray-400">Nenhum dado</div>;
                            }

                            return (
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={pieData}
                                            cx="50%"
                                            cy="50%"
                                            innerRadius={65}
                                            outerRadius={95}
                                            paddingAngle={3}
                                            dataKey="value"
                                            stroke="none"
                                        >
                                            {pieData.map((entry, index) => (
                                                <Cell key={`cell-${index}`} fill={entry.color} />
                                            ))}
                                        </Pie>
                                        <Tooltip
                                            formatter={(value: number, name: string) => [`${value} contratos`, name]}
                                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 15px rgba(0,0,0,0.1)' }}
                                            itemStyle={{ fontWeight: 'bold' }}
                                        />
                                    </PieChart>
                                </ResponsiveContainer>
                            );
                        })()}
                    </div>
                </div>

                {/* Capital Emprestado (Mobile) */}
                <div className="md:hidden bg-white dark:bg-card-dark rounded-3xl p-5 border border-gray-100 dark:border-white/5 mb-3">
                    <h2 className="text-[13px] font-black text-[#222222] dark:text-white mb-4 tracking-tight">Capital Emprestado</h2>
                    <div className="space-y-3">
                        <div className="flex justify-between items-center pt-2 border-t border-gray-50 dark:border-white/5">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Capital Total</span>
                            <span className="text-sm font-black text-gray-900 dark:text-white">
                                R$ {summary.totalCapital.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Já Devolvido</span>
                            <span className="text-sm font-black text-emerald-600">
                                R$ {summary.totalPrincipalReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Capital em Aberto</span>
                            <span className="text-sm font-black text-blue-600">
                                R$ {summary.totalPrincipalOpen.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Rendimentos / Juros (Mobile) */}
                <div className="md:hidden bg-white dark:bg-card-dark rounded-3xl p-5 border border-gray-100 dark:border-white/5 mb-6">
                    <h2 className="text-[13px] font-black text-[#222222] dark:text-white mb-4 tracking-tight">Rendimentos (Juros)</h2>
                    <div className="space-y-3">
                        <div className="flex justify-between items-center bg-emerald-50/50 dark:bg-emerald-900/10 p-2.5 rounded-xl">
                            <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400">Juros Recebidos</span>
                            <span className="text-sm font-black text-emerald-600">
                                R$ {summary.totalInterestReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                        <div className="pl-2 space-y-2 border-l-2 border-emerald-100 dark:border-emerald-900/30 ml-1">
                            <div className="flex justify-between items-center text-[10px] uppercase tracking-wider">
                                <span className="text-gray-400 font-bold">Juros de quitados</span>
                                <span className="text-gray-600 dark:text-gray-300 font-black">
                                    R$ {summary.interestFromPaidLoans.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="flex justify-between items-center text-[10px] uppercase tracking-wider">
                                <span className="text-gray-400 font-bold">Juros de renovações</span>
                                <span className="text-gray-600 dark:text-gray-300 font-black">
                                    R$ {summary.interestFromRenewals.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            {summary.interestFromActiveCoveredLoans > 0 && (
                                <div className="flex justify-between items-center text-[10px] uppercase tracking-wider">
                                    <span className="text-gray-400 font-bold">Lucro de ativos</span>
                                    <span className="text-gray-600 dark:text-gray-300 font-black">
                                        R$ {summary.interestFromActiveCoveredLoans.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className="w-full h-px bg-gray-50 dark:bg-white/5"></div>
                        <div className="flex justify-between items-center bg-yellow-50/50 dark:bg-yellow-900/10 p-2.5 rounded-xl">
                            <span className="text-[11px] font-bold text-yellow-800 dark:text-yellow-400">Juros Pendentes</span>
                            <span className="text-sm font-black text-yellow-600">
                                R$ {summary.totalInterestPending.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                    </div>
                </div>

                {/* ========================================================= */}
                {/* NOVO DESKTOP DASHBOARD: COCKPIT OPERACIONAL & FINANCEIRO  */}
                {/* ========================================================= */}

                {/* 1. VISÃO DO DIA (A Janela Operacional de Hoje) */}
                <div className="hidden md:block mb-6">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                                Movimentação de Hoje
                            </h2>
                            <span className="text-xs text-gray-400">• {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}</span>
                        </div>
                        {onViewCollectionCalendar && (
                            <button
                                onClick={onViewCollectionCalendar}
                                className="text-xs font-semibold text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                            >
                                <Calendar className="w-3.5 h-3.5" />
                                Abrir Calendário
                            </button>
                        )}
                    </div>

                    <div className="grid grid-cols-4 gap-4">
                        {/* 1.1 A Receber Hoje */}
                        <div
                            onClick={onViewCollectionCalendar}
                            className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer group"
                        >
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">A Cobrar Hoje</span>
                                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 flex items-center justify-center text-blue-600 dark:text-blue-400 group-hover:scale-105 transition-transform">
                                    <Clock className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.todayChargesValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    {summary.todayChargesCount === 0 ? 'Nenhuma cobrança para hoje' : `${summary.todayChargesCount} ${summary.todayChargesCount === 1 ? 'cliente com vencimento' : 'clientes com vencimento hoje'}`}
                                </span>
                            </div>
                        </div>

                        {/* 1.2 Já Recebido Hoje */}
                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Já Recebido Hoje</span>
                                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-emerald-600 dark:text-emerald-400 leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.receivedToday.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    {summary.receivedToday > 0 ? 'Valores confirmados no caixa' : 'Aguardando primeiros pagamentos'}
                                </span>
                            </div>
                        </div>

                        {/* 1.3 Em Atraso (Urgente) */}
                        <div
                            onClick={onViewLateLoans}
                            className={`rounded-2xl p-5 border shadow-xs transition-all cursor-pointer group ${summary.lateAmount > 0
                                    ? 'bg-red-50/40 dark:bg-red-950/20 border-red-200/80 dark:border-red-900/40 hover:border-red-300'
                                    : 'bg-white dark:bg-card-dark border-gray-200/70 dark:border-gray-800'
                                }`}
                        >
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total em Atraso</span>
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${summary.lateAmount > 0
                                        ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                                        : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                    }`}>
                                    <AlertTriangle className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className={`text-2xl font-black font-manrope leading-none block ${summary.lateAmount > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'
                                    }`}>
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.lateAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className={`text-[11px] block mt-1.5 font-medium ${summary.lateAmount > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'
                                    }`}>
                                    {summary.lateCount > 0 ? `${summary.lateCount} ${summary.lateCount === 1 ? 'cliente com atraso pendente' : 'clientes com atrasos pendentes'}` : 'Nenhum atraso no momento'}
                                </span>
                            </div>
                        </div>

                        {/* 1.4 Clientes Ativos na Carteira */}
                        <div
                            onClick={onViewClients}
                            className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer group"
                        >
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Carteira de Clientes</span>
                                <div className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-700 dark:text-gray-300 group-hover:scale-105 transition-transform">
                                    <Users className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                    {loading ? '...' : `${summary.totalActiveClients} Ativos`}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    {summary.activeLoansCount} contratos em andamento
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 2. A FOTO REAL DA CARTEIRA ATIVA (Zero Calculadora!) */}
                <div className="hidden md:block mb-6">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                            Saúde da Carteira Ativa (Visão Global)
                        </h2>
                    </div>

                    <div className="grid grid-cols-4 gap-4">
                        {/* 2.1 Capital Próprio na Praça */}
                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Capital na Praça</span>
                                <div className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-700 dark:text-gray-300">
                                    <DollarSign className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-gray-900 dark:text-white leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.totalLent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    Dinheiro puro emprestado ativo
                                </span>
                            </div>
                        </div>

                        {/* 2.2 Saldo Devedor a Receber */}
                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total a Receber</span>
                                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                                    <Wallet className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-indigo-600 dark:text-indigo-400 leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.totalToReceive.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    Saldo total (Capital + Juros a vencer)
                                </span>
                            </div>
                        </div>

                        {/* 2.3 Lucro Projetado da Carteira */}
                        <div className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Lucro Previsto</span>
                                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 flex items-center justify-center text-teal-600 dark:text-teal-400">
                                    <TrendingUp className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-teal-600 dark:text-teal-400 leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${Math.max(0, summary.totalToReceive - summary.totalLent).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    Retorno bruto sobre contratos ativos
                                </span>
                            </div>
                        </div>

                        {/* 2.4 Lucro Já Realizado (Histórico) */}
                        <div
                            onClick={onViewInterestDetails}
                            className="bg-white dark:bg-card-dark rounded-2xl p-5 border border-gray-200/70 dark:border-gray-800 shadow-xs hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer group"
                        >
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Lucro Já Realizado</span>
                                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 group-hover:scale-105 transition-transform">
                                    <ArrowUpRight className="w-4 h-4" />
                                </div>
                            </div>
                            <div>
                                <span className="text-2xl font-black font-manrope text-emerald-600 dark:text-emerald-400 leading-none block">
                                    {hideValues ? 'R$ •••••••' : (loading ? '...' : `R$ ${summary.totalInterestReceived.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)}
                                </span>
                                <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-1.5">
                                    Juros já embolsados no caixa
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 3. COCKPIT OPERACIONAL (Fila de Atrasados & Vencimentos de Hoje) */}
                <div className="hidden md:grid grid-cols-12 gap-6 mb-6">
                    {/* 3.1 Coluna da Esquerda (7 colunas): Fila de Cobrança Urgente */}
                    <div className="col-span-7 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col">
                        <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                            <div className="flex items-center gap-2.5">
                                <h3 className="font-bold text-gray-900 dark:text-white text-base">Fila de Cobrança (Atrasados)</h3>
                                {lateLoansList.length > 0 && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                                        {lateLoansList.length} pendentes
                                    </span>
                                )}
                            </div>
                            <button onClick={onViewLateLoans} className="text-xs font-bold text-primary dark:text-white hover:underline cursor-pointer">
                                Ver todos
                            </button>
                        </div>

                        <div className="flex-1 overflow-x-auto">
                            {lateLoansList.length > 0 ? (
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
                                        {lateLoansList.slice(0, 6).map((loan: any) => (
                                            <tr
                                                key={loan.id}
                                                onClick={() => onLoanSelect?.(loan.id)}
                                                className="group hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors cursor-pointer"
                                            >
                                                <td className="py-3.5 pl-1">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 flex items-center justify-center text-xs font-bold border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0">
                                                            {(loan.client as any)?.avatar_url && !(loan.client as any).avatar_url.includes('ui-avatars.com') ? (
                                                                <img src={(loan.client as any).avatar_url} alt="Profile" className="w-full h-full object-cover" />
                                                            ) : (
                                                                <span>{(loan.client as any)?.name?.substring(0, 2).toUpperCase() || 'CL'}</span>
                                                            )}
                                                        </div>
                                                        <span className="text-sm font-semibold text-gray-900 dark:text-white truncate max-w-[140px]">
                                                            {(loan.client as any)?.name || 'Cliente'}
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
                                                    <span className="px-2 py-0.5 rounded-md bg-red-100/80 text-red-700 dark:bg-red-950/50 dark:text-red-400 text-[11px] font-bold whitespace-nowrap">
                                                        {loan.daysLate && loan.daysLate > 1 ? `Há ${loan.daysLate} dias` : 'Venceu ontem'}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 text-right pr-1">
                                                    <button
                                                        onClick={(e) => handleSendWhatsAppReminder(e, (loan.client as any)?.name, (loan.client as any)?.phone, loan.overdueAmount || loan.amount, 'late', loan.daysLate)}
                                                        title="Cobrar via WhatsApp"
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 dark:text-emerald-400 text-xs font-bold transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800/60"
                                                    >
                                                        <MessageCircle className="w-3.5 h-3.5" />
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
                                    <h4 className="font-bold text-gray-900 dark:text-white text-sm">Tudo em dia!</h4>
                                    <p className="text-xs text-gray-400 mt-0.5">Nenhum cliente com parcelas atrasadas no momento.</p>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* 3.2 Coluna da Direita (5 colunas): Vencimentos de Hoje */}
                    <div className="col-span-5 bg-white dark:bg-card-dark rounded-2xl p-6 border border-gray-200/70 dark:border-gray-800 shadow-xs flex flex-col">
                        <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
                            <div className="flex items-center gap-2">
                                <h3 className="font-bold text-gray-900 dark:text-white text-base">Vencimentos de Hoje</h3>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                                    {todayChargesList.length} hoje
                                </span>
                            </div>
                            {onViewCollectionCalendar && (
                                <button onClick={onViewCollectionCalendar} className="text-xs font-bold text-primary dark:text-white hover:underline cursor-pointer">
                                    Ver calendário
                                </button>
                            )}
                        </div>

                        <div className="flex-1 overflow-y-auto max-h-[340px] space-y-2.5 no-scrollbar pr-1">
                            {todayChargesList.length > 0 ? (
                                todayChargesList.slice(0, 6).map((charge, idx) => (
                                    <div
                                        key={`${charge.loanId}-${idx}`}
                                        onClick={() => onLoanSelect?.(charge.loanId)}
                                        className="p-3 bg-gray-50/80 dark:bg-gray-800/40 rounded-xl border border-gray-100 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 transition-all cursor-pointer flex items-center justify-between gap-3 group"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 flex items-center justify-center text-xs font-bold shrink-0">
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
                                                className="w-7 h-7 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 flex items-center justify-center transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800/50"
                                            >
                                                <MessageCircle className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="py-12 flex flex-col items-center justify-center text-center">
                                    <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-400 flex items-center justify-center mb-2">
                                        <CalendarCheck className="w-6 h-6" />
                                    </div>
                                    <h4 className="font-bold text-gray-900 dark:text-white text-sm">Nenhuma cobrança para hoje</h4>
                                    <p className="text-xs text-gray-400 mt-0.5">As próximas cobranças estão nos dias seguintes.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Página de Relatórios */}
                <div
                    onClick={onViewReports}
                    className="hidden md:block mt-4 bg-white/80 dark:bg-card-dark/80 backdrop-blur-md p-5 rounded-2xl border border-white/30 dark:border-gray-800 cursor-pointer active:scale-[0.99] transition-all"
                >
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4 flex-1">
                            <div className="w-14 h-14 rounded-2xl bg-[#333333]/10 dark:bg-white/10 flex items-center justify-center text-[#222222] dark:text-gray-300 shrink-0">
                                <BarChart3 className="w-7 h-7" />
                            </div>
                            <h2 className="text-base font-bold text-gray-900 dark:text-white">Relatórios Financeiros</h2>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-gray-50 dark:bg-gray-800 flex items-center justify-center shrink-0">
                            <ChevronRight className="w-4 h-4 text-gray-400" />
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
};
