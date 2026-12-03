import React, { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { isNationalHoliday } from '../utils/loanUtils';

interface DatePickerProps {
    value: string; // YYYY-MM-DD
    onChange: (newValue: string) => void;
    buttonClassName?: string;
}

const MONTH_NAMES = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const WEEKDAY_HEADERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const parseYMD = (ymd: string): Date => {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
};

const formatYMD = (date: Date): string => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

export const DatePicker: React.FC<DatePickerProps> = ({ value, onChange, buttonClassName }) => {
    const selectedDate = parseYMD(value);
    const [isOpen, setIsOpen] = useState(false);
    const [openUpwards, setOpenUpwards] = useState(false);
    const [viewYear, setViewYear] = useState(selectedDate.getFullYear());
    const [viewMonth, setViewMonth] = useState(selectedDate.getMonth());
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const parsed = parseYMD(value);
        setViewYear(parsed.getFullYear());
        setViewMonth(parsed.getMonth());
    }, [value]);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    const toggleOpen = () => {
        if (!isOpen && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            setOpenUpwards(spaceBelow < 360 && rect.top > spaceBelow);
            const parsed = parseYMD(value);
            setViewYear(parsed.getFullYear());
            setViewMonth(parsed.getMonth());
        }
        setIsOpen(prev => !prev);
    };

    const goToPrevMonth = () => {
        if (viewMonth === 0) {
            setViewMonth(11);
            setViewYear(y => y - 1);
        } else {
            setViewMonth(m => m - 1);
        }
    };

    const goToNextMonth = () => {
        if (viewMonth === 11) {
            setViewMonth(0);
            setViewYear(y => y + 1);
        } else {
            setViewMonth(m => m + 1);
        }
    };

    const handleSelectDate = (date: Date) => {
        onChange(formatYMD(date));
        setIsOpen(false);
    };

    const handleQuickOffset = (daysToAdd: number, useMonthOffset = false) => {
        const now = new Date();
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (useMonthOffset) {
            target.setMonth(target.getMonth() + 1);
        } else {
            target.setDate(target.getDate() + daysToAdd);
        }
        handleSelectDate(target);
    };

    const today = new Date();
    const todayYMD = formatYMD(today);
    const selectedYMD = formatYMD(selectedDate);

    // Montar matriz de 42 células (6 semanas completas) para altura fixa elegante
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { date: Date; inCurrentMonth: boolean }[] = [];
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
        cells.push({
            date: new Date(viewYear, viewMonth - 1, daysInPrevMonth - i),
            inCurrentMonth: false
        });
    }
    for (let d = 1; d <= daysInMonth; d++) {
        cells.push({
            date: new Date(viewYear, viewMonth, d),
            inCurrentMonth: true
        });
    }
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
        cells.push({
            date: new Date(viewYear, viewMonth + 1, d),
            inCurrentMonth: false
        });
    }

    const formattedDisplay = `${String(selectedDate.getDate()).padStart(2, '0')}/${String(selectedDate.getMonth() + 1).padStart(2, '0')}/${selectedDate.getFullYear()}`;
    const weekdayDisplay = WEEKDAY_SHORT[selectedDate.getDay()];

    const calendarBody = (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-gray-200/80 dark:border-gray-800 shadow-2xl p-4 w-full sm:w-[300px] select-none">
            {/* Header Mês/Ano + Navegação */}
            <div className="flex items-center justify-between mb-3 px-0.5">
                <button
                    type="button"
                    onClick={goToPrevMonth}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                    aria-label="Mês anterior"
                >
                    <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-gray-900 dark:text-white tracking-tight">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                </span>
                <button
                    type="button"
                    onClick={goToNextMonth}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                    aria-label="Próximo mês"
                >
                    <ChevronRight className="w-4 h-4" />
                </button>
            </div>

            {/* Dias da semana */}
            <div className="grid grid-cols-7 gap-1 mb-1.5">
                {WEEKDAY_HEADERS.map((h, idx) => (
                    <div
                        key={idx}
                        className="h-7 flex items-center justify-center text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500"
                    >
                        {h}
                    </div>
                ))}
            </div>

            {/* Grade de dias */}
            <div className="grid grid-cols-7 gap-1">
                {cells.map(({ date, inCurrentMonth }, idx) => {
                    const cellYMD = formatYMD(date);
                    const isSelected = cellYMD === selectedYMD;
                    const isToday = cellYMD === todayYMD;
                    const isHoliday = inCurrentMonth && isNationalHoliday(date);

                    return (
                        <button
                            key={idx}
                            type="button"
                            onClick={() => handleSelectDate(date)}
                            title={isHoliday ? 'Feriado nacional' : undefined}
                            className={`relative h-9 rounded-xl text-xs font-semibold tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                                isSelected
                                    ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold shadow-xs'
                                    : inCurrentMonth
                                        ? isToday
                                            ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-bold ring-1 ring-gray-300 dark:ring-gray-700'
                                            : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                                        : 'text-gray-300 dark:text-gray-600 hover:bg-gray-50 dark:hover:bg-gray-800/40'
                            }`}
                        >
                            {date.getDate()}
                            {isHoliday && !isSelected && (
                                <span className="absolute bottom-1 w-1 h-1 rounded-full bg-amber-500" />
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Atalhos rápidos */}
            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-1.5">
                <button
                    type="button"
                    onClick={() => handleQuickOffset(1)}
                    className="flex-1 py-1.5 rounded-lg text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                    Amanhã
                </button>
                <button
                    type="button"
                    onClick={() => handleQuickOffset(7)}
                    className="flex-1 py-1.5 rounded-lg text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                    +7 dias
                </button>
                <button
                    type="button"
                    onClick={() => handleQuickOffset(15)}
                    className="flex-1 py-1.5 rounded-lg text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                    +15 dias
                </button>
                <button
                    type="button"
                    onClick={() => handleQuickOffset(0, true)}
                    className="flex-1 py-1.5 rounded-lg text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                    +1 mês
                </button>
            </div>
        </div>
    );

    return (
        <div ref={containerRef} className="relative">
            <button
                type="button"
                onClick={toggleOpen}
                className={
                    buttonClassName ||
                    'w-full px-4 py-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 focus:ring-2 focus:ring-black/10 dark:focus:ring-white/10 outline-none transition-all font-bold text-gray-900 dark:text-white text-sm flex items-center justify-between cursor-pointer'
                }
            >
                <div className="flex items-center gap-2 tabular-nums">
                    <span>{formattedDisplay}</span>
                    <span className="text-xs font-medium text-gray-400 dark:text-gray-500 capitalize">
                        ({weekdayDisplay})
                    </span>
                </div>
                <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
            </button>

            {isOpen && (
                <>
                    {/* Mobile Modal */}
                    <div
                        className="sm:hidden fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                        onClick={() => setIsOpen(false)}
                    >
                        <div className="w-full max-w-[330px]" onClick={e => e.stopPropagation()}>
                            {calendarBody}
                        </div>
                    </div>

                    {/* Desktop Popover */}
                    <div
                        className={`hidden sm:block absolute right-0 z-[120] animate-in fade-in zoom-in-95 duration-150 ${
                            openUpwards ? 'bottom-full mb-2' : 'top-full mt-2'
                        }`}
                    >
                        {calendarBody}
                    </div>
                </>
            )}
        </div>
    );
};
