import { INPUT } from "@/lib/ui";

interface MonthRangeProps {
  startDate: string;
  endDate: string;
  earliestDate: string;
  latestDate: string;
  onChange: (start: string, end: string) => void;
  /** Until a month or the end year is picked, choosing a year means that whole year. */
  wholeYear: boolean;
  onPickExact: () => void;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

function lastDayOf(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return `${key}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
}

/** Picks a range by month and year, kept inside the dates the archive covers. */
export function MonthRange({
  startDate,
  endDate,
  earliestDate,
  latestDate,
  onChange,
  wholeYear,
  onPickExact,
}: MonthRangeProps) {
  const [startYear, startMonth] = startDate.split("-").map(Number);
  const [endYear, endMonth] = endDate.split("-").map(Number);
  const firstMonth = earliestDate.slice(0, 7);
  const lastMonth = latestDate.slice(0, 7);
  const firstYear = Number(earliestDate.slice(0, 4));
  const years = Array.from({ length: Number(latestDate.slice(0, 4)) - firstYear + 1 }, (_, i) => firstYear + i);

  const apply = (from: string, to: string) => {
    const start = `${from}-01`;
    const end = lastDayOf(to);
    onChange(start < earliestDate ? earliestDate : start, end > latestDate ? latestDate : end);
  };

  const changeStart = (year: number, month: number) => {
    let from = monthKey(year, month);
    if (from < firstMonth) from = firstMonth;
    if (from > lastMonth) from = lastMonth;
    const to = endDate.slice(0, 7);
    apply(from, to < from ? monthKey(year, 12) : to);
  };

  const changeEnd = (year: number, month: number) => {
    const from = startDate.slice(0, 7);
    const to = monthKey(year, month);
    apply(from, to < from ? from : to);
  };

  const row = (
    label: string,
    year: number,
    month: number,
    earliestAllowed: string,
    onMonth: (month: number) => void,
    onYear: (year: number) => void
  ) => (
    <div className="grid grid-cols-[36px_1fr_1fr] items-center gap-2">
      <span className="text-[13px] text-[var(--text-secondary)]">{label}</span>
      <select
        aria-label={`${label} month`}
        value={month}
        onChange={(e) => {
          onPickExact();
          onMonth(Number(e.target.value));
        }}
        className={`${INPUT} min-w-0 px-2`}
      >
        {MONTHS.map((name, i) => {
          const key = monthKey(year, i + 1);
          return (
            <option key={name} value={i + 1} disabled={key < earliestAllowed || key > lastMonth}>
              {name}
            </option>
          );
        })}
      </select>
      <select
        aria-label={`${label} year`}
        value={year}
        onChange={(e) => onYear(Number(e.target.value))}
        className={`${INPUT} min-w-0 px-2`}
      >
        {years.map((y) => (
          <option key={y} value={y} disabled={y < Number(earliestAllowed.slice(0, 4))}>
            {y}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-2 pt-1">
      {row(
        "From",
        startYear,
        startMonth,
        firstMonth,
        (month) => changeStart(startYear, month),
        (year) => (wholeYear ? apply(monthKey(year, 1), monthKey(year, 12)) : changeStart(year, startMonth))
      )}
      {row(
        "To",
        endYear,
        endMonth,
        startDate.slice(0, 7),
        (month) => changeEnd(endYear, month),
        (year) => {
          onPickExact();
          changeEnd(year, endMonth);
        }
      )}
    </div>
  );
}
