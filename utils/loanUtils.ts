import { Loan, Installment, InstallmentFine } from '../types';

// Feriados Nacionais Brasileiros (Fixos e Móveis)
const FIXED_HOLIDAYS_MM_DD = new Set([
    '01-01', // Ano Novo
    '04-21', // Tiradentes
    '05-01', // Dia do Trabalho
    '09-07', // Independência do Brasil
    '10-12', // Nossa Senhora Aparecida
    '11-02', // Finados
    '11-15', // Proclamação da República
    '11-20', // Consciência Negra (Lei 14.759/2023)
    '12-25', // Natal
]);

const MOBILE_HOLIDAYS_YYYY_MM_DD = new Set([
    // 2026
    '2026-02-16', '2026-02-17', '2026-04-03', '2026-06-04',
    // 2027
    '2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27',
    // 2028
    '2028-02-28', '2028-02-29', '2028-04-14', '2028-06-15',
]);

export const isNationalHoliday = (date: Date): boolean => {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    if (FIXED_HOLIDAYS_MM_DD.has(`${month}-${day}`)) return true;

    const yyyy = date.getFullYear();
    if (MOBILE_HOLIDAYS_YYYY_MM_DD.has(`${yyyy}-${month}-${day}`)) return true;

    return false;
};

export const generateInstallments = (loanData: Loan, fines: InstallmentFine[] = []): Installment[] => {
    const count = loanData.installments || 1;
    const installmentValue = loanData.installment_value || (loanData.amount / count);
    
    // Fix date parsing to avoid timezone issues
    let startDate: Date;
    if (loanData.due_date) {
        const [year, month, day] = loanData.due_date.split('-').map(Number);
        startDate = new Date(year, month - 1, day);
    } else {
        startDate = new Date(loanData.created_at || Date.now());
    }
    
    // Total Debt = installment_value * installments
    const totalDebt = (loanData.installment_value || 0) * (loanData.installments || 1);
    
    // Calculate actual base paid
    let actualPaidBase = 0;
    if (loanData.amount_paid !== undefined && loanData.amount_paid !== null) {
        actualPaidBase = Math.max(0, Number(loanData.amount_paid) - (Number(loanData.total_interest_paid) || 0));
    } else {
        // Fallback for missing amount_paid
        actualPaidBase = Math.max(0, totalDebt - Number(loanData.balance));
    }

    const trueAccumulatedInterest = Math.max(0, Number(loanData.balance) - totalDebt + actualPaidBase);
    const accumulatedInterestTotal = trueAccumulatedInterest;
    const totalPaid = actualPaidBase; // This is the amount that goes against the installments

    // Shift startDate BACKWARDS to recover the true original start date if it was advanced by processRecurringInterest
    if (accumulatedInterestTotal > 0 && loanData.interest_rate && loanData.amount) {
        const interestPerPeriod = (loanData.amount * (loanData.interest_rate / 100));
        if (interestPerPeriod > 0) {
            const periodsAdded = Math.round(accumulatedInterestTotal / interestPerPeriod);
            if (periodsAdded > 0) {
                if (loanData.frequency === 'Diária') {
                    startDate.setDate(startDate.getDate() - (periodsAdded * (loanData.installments || 1)));
                } else if (loanData.frequency === 'Semanal') {
                    startDate.setDate(startDate.getDate() - (periodsAdded * 7 * (loanData.installments || 1)));
                } else if (loanData.frequency === 'Quinzenal') {
                    startDate.setDate(startDate.getDate() - (periodsAdded * 15 * (loanData.installments || 1)));
                } else if (loanData.frequency === 'Mensal') {
                    startDate.setMonth(startDate.getMonth() - (periodsAdded * (loanData.installments || 1)));
                }
            }
        }
    }

    if (loanData.frequency === 'Aluguel') {
        const dailyFee = loanData.installment_value || 0;
        const totalPaidInterest = Number(loanData.total_interest_paid) || 0;
        const daysPaid = dailyFee > 0 ? Math.floor(totalPaidInterest / dailyFee) : 0;
        
        const list: Installment[] = [];
        let curDate = new Date(startDate);
        const today = new Date();
        const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        
        let dayIndex = 0;
        const isClosed = loanData.status === 'paid' || loanData.balance <= 0;
        
        while (true) {
            const dow = curDate.getDay();
            if (loanData.skip_saturday && dow === 6) {
                curDate.setDate(curDate.getDate() + 1);
                continue;
            }
            if (loanData.skip_sunday && dow === 0) {
                curDate.setDate(curDate.getDate() + 1);
                continue;
            }
            if (loanData.skip_holidays && isNationalHoliday(curDate)) {
                curDate.setDate(curDate.getDate() + 1);
                continue;
            }
            
            const curZero = new Date(curDate.getFullYear(), curDate.getMonth(), curDate.getDate());
            
            let status: 'paid' | 'pending' | 'late' | 'future' = 'future';
            if (isClosed) {
                status = 'paid';
            } else if (dayIndex < daysPaid) {
                status = 'paid';
            } else if (curZero < todayZero) {
                status = 'late';
            } else if (curZero.getTime() === todayZero.getTime()) {
                status = 'pending';
            } else {
                status = 'future';
            }
            
            list.push({
                number: dayIndex + 1,
                date: new Date(curDate),
                value: dailyFee,
                status: status,
                originalValue: dailyFee,
                accumulatedInterest: 0,
                originalDate: new Date(curDate)
            });
            
            dayIndex++;
            curDate.setDate(curDate.getDate() + 1);
            
            if (isClosed) {
                if (dayIndex >= Math.max(1, daysPaid)) break;
            } else {
                if (dayIndex >= daysPaid && curZero > todayZero) break;
            }
            
            if (dayIndex >= 365) break;
        }
        
        return list;
    }

    const list: Installment[] = [];
    let paidAccumulator = 0;
    let dailyDateTracker = new Date(startDate);

    for (let i = 0; i < count; i++) {
        let date: Date;

        if (loanData.frequency === 'Diária') {
            if (i === 0) {
                date = new Date(startDate);
            } else {
                date = new Date(dailyDateTracker);
                date.setDate(date.getDate() + 1);
            }

            while (true) {
                const day = date.getDay();
                if (loanData.skip_saturday && day === 6) {
                    date.setDate(date.getDate() + 1);
                    continue;
                }
                if (loanData.skip_sunday && day === 0) {
                    date.setDate(date.getDate() + 1);
                    continue;
                }
                if (loanData.skip_holidays && isNationalHoliday(date)) {
                    date.setDate(date.getDate() + 1);
                    continue;
                }
                break;
            }

            dailyDateTracker = new Date(date);
        } else {
            date = new Date(startDate);
            if (loanData.frequency === 'Semanal') {
                date.setDate(startDate.getDate() + (i * 7));
            } else if (loanData.frequency === 'Quinzenal') {
                date.setDate(startDate.getDate() + (i * 15));
            } else {
                date.setMonth(startDate.getMonth() + i);
            }
        }
        
        let status: 'paid' | 'pending' | 'late' | 'future' = 'future';
        
        // Check if this installment is "covered" by the totalPaid amount
        if (paidAccumulator + (installmentValue * 0.99) < totalPaid) {
            status = 'paid';
            paidAccumulator += installmentValue;
        } else {
            // Not paid
            const today = new Date();
            // Reset time part for accurate date comparison
            const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const dateZero = new Date(date.getFullYear(), date.getMonth(), date.getDate());
            
            if (dateZero < todayZero) status = 'late';
            else if (dateZero.getTime() === todayZero.getTime()) status = 'pending';
            else status = 'future';
        }

        if (loanData.balance <= 0) status = 'paid';

        let currentInstallmentValue = installmentValue;

        // Apply Fine Logic
        const fine = fines.find(f => f.installment_number === (i + 1));
        let finalValue = currentInstallmentValue;
        
        if (fine && status === 'late') {
            if (fine.fine_type === 'percent') {
                finalValue += (installmentValue * (fine.fine_value / 100));
            } else {
                finalValue += fine.fine_value;
            }
        }
        
        list.push({
            number: i + 1,
            date: date,
            value: finalValue,
            status: status,
            originalValue: installmentValue,
            accumulatedInterest: 0,
            originalDate: new Date(date), // Original date is the correctly backtracked date
            fine: fine
        });
    }

    // --- Post-pass: Distribute accumulated interest evenly across overdue installments ---
    if (accumulatedInterestTotal > 0) {
        const overdueInstallments = list.filter(i => i.status === 'late' || i.status === 'pending');
        if (overdueInstallments.length > 0) {
            const interestShare = accumulatedInterestTotal / overdueInstallments.length;
            for (const inst of overdueInstallments) {
                inst.accumulatedInterest = interestShare;
                inst.value += interestShare;
            }
        }
    }

    return list;
};

export const isLoanEligibleForRenegotiation = (loan: Loan, fines: InstallmentFine[] = []): boolean => {
    if (!loan || loan.status === 'paid' || Number(loan.balance) <= 0) return false;
    if (loan.frequency === 'Aluguel' || (loan.frequency === 'Mensal' && (loan.installments || 1) <= 1)) return false;

    const installments = generateInstallments(loan, fines);
    if (!installments || installments.length === 0) return false;

    const hasUnpaid = installments.some(inst => inst.status === 'late' || inst.status === 'pending');
    if (!hasUnpaid) return false;

    const lastInstallment = installments[installments.length - 1];
    if (!lastInstallment || !lastInstallment.date) return false;

    const today = new Date();
    const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const lastDateZero = new Date(lastInstallment.date.getFullYear(), lastInstallment.date.getMonth(), lastInstallment.date.getDate());

    return lastDateZero < todayZero;
};

export interface CycleClosingLike {
    closing_date?: string | null;
    cumulative_profit?: number | null;
    cycle_profit?: number | null;
    reference_month?: string | null;
}

export interface CycleAmortizationLike {
    loan_id?: string | null;
    amount_paid?: number | null;
    principal_paid?: number | null;
    interest_paid?: number | null;
    fine_paid?: number | null;
    new_balance?: number | null;
    created_at?: string | null;
}

/**
 * Calcula a divisão proporcional entre capital e juros contratuais para contratos Quinzenais.
 */
export const splitQuinzenalInstallmentAmount = (
    loan: Loan,
    baseAmount: number
): { principalPaid: number; interestPaid: number } => {
    const cap = Number(loan.amount) || 0;
    const instVal = Number(loan.installment_value) || 0;
    const instCount = Number(loan.installments) || 1;
    const totalDebt = instVal * instCount;

    if (loan.frequency === 'Quinzenal' && totalDebt > cap && cap > 0 && baseAmount > 0) {
        const interestRatio = Math.max(0, totalDebt - cap) / totalDebt;
        const interestPaid = Number((baseAmount * interestRatio).toFixed(2));
        const principalPaid = Number(Math.max(0, baseAmount - interestPaid).toFixed(2));
        return { principalPaid, interestPaid };
    }

    return { principalPaid: baseAmount, interestPaid: 0 };
};

/**
 * Calcula o lucro direto que entrou no ciclo atual (após a data do último fechamento,
 * ou a partir do dia 1º do mês corrente quando ainda não há fechamento).
 * - Aluguel e Mensal 1x: soma o interest_paid das movimentações dentro do período.
 * - Quinzenal: soma o interest_paid das movimentações (juros proporcionais de cada quinzena
 *   paga e renovações) dentro do período, com fallback proporcional para baixas legadas.
 * - Demais parcelados (Diária, Semanal, Mensal 2+x): soma o lucro realizado total
 *   do contrato quando a quitação ocorreu dentro do período.
 */
export const calculateDirectCycleProfit = (
    loans: Loan[],
    amortizations: CycleAmortizationLike[],
    latestClosing?: CycleClosingLike | null,
    endDateMs?: number
): number => {
    const now = new Date();
    const monthStartMs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
    const hasClosingDate = Boolean(latestClosing?.closing_date);
    const cycleStartMs = hasClosingDate
        ? new Date(latestClosing!.closing_date!).getTime()
        : monthStartMs;

    const isInCycle = (ts: number) => {
        if (!ts || isNaN(ts)) return false;
        const afterStart = hasClosingDate ? ts > cycleStartMs : ts >= cycleStartMs;
        if (!afterStart) return false;
        return endDateMs !== undefined ? ts <= endDateMs : true;
    };

    const amortsByLoan = new Map<string, CycleAmortizationLike[]>();
    amortizations.forEach(a => {
        if (!a?.loan_id) return;
        const list = amortsByLoan.get(a.loan_id) || [];
        list.push(a);
        amortsByLoan.set(a.loan_id, list);
    });

    let cycleProfit = 0;

    loans.forEach((loan) => {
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

        const loanAmorts = (amortsByLoan.get(loan.id) || [])
            .filter(a => a.created_at)
            .sort((a, b) => new Date(a.created_at!).getTime() - new Date(b.created_at!).getTime());

        if (isRotatingLoan) {
            let interestInCycle = 0;
            loanAmorts.forEach(a => {
                const intVal = Number(a.interest_paid) || 0;
                const ts = a.created_at ? new Date(a.created_at).getTime() : 0;
                if (isInCycle(ts) && intVal > 0) {
                    interestInCycle += intVal;
                }
            });

            // Fallback apenas quando o contrato rotativo foi quitado sem histórico em loan_amortizations
            if (loanAmorts.length === 0 && loan.status === 'paid') {
                const exceededCapital = Math.max(0, loanReceived - cap);
                const currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
                const realizedProfit = renewalsInt + currentExceededProfit;
                const updatedAtMs = (loan as any).updated_at ? new Date((loan as any).updated_at).getTime() : 0;
                if (isInCycle(updatedAtMs)) {
                    interestInCycle = realizedProfit;
                }
            }

            cycleProfit += interestInCycle;
        } else if (isQuinzenal) {
            const totalContractInterest = Math.max(0, totalDebt - cap);
            const interestRatio = totalDebt > 0 ? totalContractInterest / totalDebt : 0;
            let interestInCycle = 0;

            loanAmorts.forEach(a => {
                const ts = a.created_at ? new Date(a.created_at).getTime() : 0;
                if (!isInCycle(ts)) return;
                const intVal = Number(a.interest_paid) || 0;
                const prinVal = Number(a.principal_paid) || 0;
                if (intVal > 0) {
                    interestInCycle += intVal;
                } else if (prinVal > 0 && interestRatio > 0) {
                    // Compatibilidade com baixas Quinzenais antigas registradas antes da divisão proporcional
                    interestInCycle += prinVal * interestRatio;
                }
            });

            if (loanAmorts.length === 0 && loan.status === 'paid') {
                const exceededCapital = Math.max(0, loanReceived - cap);
                const currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
                const realizedProfit = renewalsInt + currentExceededProfit;
                const updatedAtMs = (loan as any).updated_at ? new Date((loan as any).updated_at).getTime() : 0;
                if (isInCycle(updatedAtMs)) {
                    interestInCycle = realizedProfit;
                }
            }

            cycleProfit += interestInCycle;
        } else if (loan.status === 'paid') {
            const exceededCapital = Math.max(0, loanReceived - cap);
            const currentExceededProfit = Math.max(0, exceededCapital - renewalsInt);
            const realizedProfit = renewalsInt + currentExceededProfit;
            if (realizedProfit <= 0) return;

            const payoffRow = [...loanAmorts].reverse().find(a => Number(a.new_balance) <= 0.01) || loanAmorts[loanAmorts.length - 1];
            const payoffTs = payoffRow?.created_at
                ? new Date(payoffRow.created_at).getTime()
                : ((loan as any).updated_at ? new Date((loan as any).updated_at).getTime() : 0);

            if (isInCycle(payoffTs)) {
                cycleProfit += realizedProfit;
            }
        }
    });

    return cycleProfit;
};
