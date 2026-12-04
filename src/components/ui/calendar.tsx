"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { DayPicker, useNavigation } from "react-day-picker"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

export type CalendarProps = React.ComponentProps<typeof DayPicker>

const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  const currentYear = new Date().getFullYear()

  const [viewMode, setViewMode] = React.useState<'day' | 'month' | 'year'>('day')
  const [calMonth, setCalMonth] = React.useState<Date>(() => {
    const sel = (props as any).selected
    return (props as any).defaultMonth || (sel instanceof Date ? sel : new Date())
  })
  const [yearRangeStart, setYearRangeStart] = React.useState(() =>
    Math.floor(calMonth.getFullYear() / 16) * 16
  )

  // Keep calMonth in sync when parent passes a selected date
  React.useEffect(() => {
    const sel = (props as any).selected
    if (sel instanceof Date) setCalMonth(sel)
  }, [(props as any).selected])

  const handleMonthChange = (date: Date) => {
    setCalMonth(date)
    ;(props as any).onMonthChange?.(date)
  }

  // Stable caption component (useMemo so React doesn't recreate the type each render)
  const CaptionComponent = React.useMemo(() => {
    return function CustomCaption({ displayMonth }: { displayMonth: Date }) {
      const { goToMonth, nextMonth, previousMonth } = useNavigation()
      return (
        <div className="flex items-center justify-between w-full pt-1 pb-2 px-1">
          <button
            type="button"
            onClick={() => previousMonth && goToMonth(previousMonth)}
            disabled={!previousMonth}
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'h-7 w-7 p-0 opacity-70 hover:opacity-100'
            )}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('month')}
            className="text-sm font-semibold hover:text-primary transition-colors px-2 rounded-md hover:bg-accent"
          >
            {MONTHS[displayMonth.getMonth()]}, {displayMonth.getFullYear()}
          </button>
          <button
            type="button"
            onClick={() => nextMonth && goToMonth(nextMonth)}
            disabled={!nextMonth}
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'h-7 w-7 p-0 opacity-70 hover:opacity-100'
            )}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setViewMode])

  /* ── Month picker ─────────────────────────────────────────── */
  if (viewMode === 'month') {
    return (
      <div className="p-3 w-[280px] min-h-[300px] space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setCalMonth(d => new Date(d.getFullYear() - 1, d.getMonth(), 1))}
            className={cn(buttonVariants({ variant: 'outline' }), 'h-7 w-7 p-0 opacity-70 hover:opacity-100')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setYearRangeStart(Math.floor(calMonth.getFullYear() / 16) * 16)
              setViewMode('year')
            }}
            className="text-sm font-semibold hover:text-primary transition-colors px-2 rounded-md hover:bg-accent"
          >
            {calMonth.getFullYear()}
          </button>
          <button
            type="button"
            onClick={() => setCalMonth(d => new Date(d.getFullYear() + 1, d.getMonth(), 1))}
            className={cn(buttonVariants({ variant: 'outline' }), 'h-7 w-7 p-0 opacity-70 hover:opacity-100')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((m, i) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setCalMonth(new Date(calMonth.getFullYear(), i, 1))
                setViewMode('day')
              }}
              className={cn(
                'rounded-md py-2 text-sm font-medium transition-colors hover:bg-accent',
                calMonth.getMonth() === i &&
                  'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
              )}
            >
              {m.slice(0, 3)}
            </button>
          ))}
        </div>
      </div>
    )
  }

  /* ── Year picker ──────────────────────────────────────────── */
  if (viewMode === 'year') {
    const years = Array.from({ length: 16 }, (_, i) => yearRangeStart + i)
    return (
      <div className="p-3 w-[280px] min-h-[300px] space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setYearRangeStart(y => y - 16)}
            className={cn(buttonVariants({ variant: 'outline' }), 'h-7 w-7 p-0 opacity-70 hover:opacity-100')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold text-muted-foreground">
            {yearRangeStart} – {yearRangeStart + 15}
          </span>
          <button
            type="button"
            onClick={() => setYearRangeStart(y => y + 16)}
            className={cn(buttonVariants({ variant: 'outline' }), 'h-7 w-7 p-0 opacity-70 hover:opacity-100')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {years.map(y => (
            <button
              key={y}
              type="button"
              onClick={() => {
                setCalMonth(new Date(y, calMonth.getMonth(), 1))
                setViewMode('month')
              }}
              className={cn(
                'rounded-md py-1.5 text-sm font-medium transition-colors hover:bg-accent',
                calMonth.getFullYear() === y &&
                  'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
              )}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
    )
  }

  /* ── Day picker (default) ─────────────────────────────────── */
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('p-3', className)}
      month={calMonth}
      onMonthChange={handleMonthChange}
      fromYear={1920}
      toYear={currentYear + 10}
      classNames={{
        months: 'flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0',
        month: 'space-y-3',
        caption: 'relative',
        caption_label: 'hidden',
        caption_dropdowns: 'hidden',
        nav: 'hidden',
        nav_button: 'hidden',
        nav_button_previous: 'hidden',
        nav_button_next: 'hidden',
        table: 'w-full border-collapse',
        head_row: 'flex',
        head_cell: 'text-muted-foreground w-9 font-medium text-[0.7rem] uppercase tracking-wide',
        row: 'flex w-full mt-1',
        cell: cn(
          'h-9 w-9 text-center text-sm p-0 relative',
          '[&:has([aria-selected].day-range-end)]:rounded-r-md',
          '[&:has([aria-selected].day-outside)]:bg-accent/50',
          '[&:has([aria-selected])]:bg-accent',
          'first:[&:has([aria-selected])]:rounded-l-md',
          'last:[&:has([aria-selected])]:rounded-r-md',
          'focus-within:relative focus-within:z-20'
        ),
        day: cn(
          buttonVariants({ variant: 'ghost' }),
          'h-9 w-9 p-0 font-normal rounded-md aria-selected:opacity-100 hover:bg-accent transition-colors'
        ),
        day_range_end: 'day-range-end',
        day_selected:
          'bg-primary text-primary-foreground font-semibold hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground rounded-md',
        day_today:
          'bg-accent/60 text-accent-foreground font-bold ring-1 ring-primary/40 rounded-md',
        day_outside:
          'day-outside text-muted-foreground/40 aria-selected:bg-accent/50 aria-selected:text-muted-foreground',
        day_disabled: 'text-muted-foreground/30 opacity-40',
        day_range_middle: 'aria-selected:bg-accent aria-selected:text-accent-foreground',
        day_hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Caption: CaptionComponent,
        IconLeft: ({ className, ...iconProps }) => (
          <ChevronLeft className={cn('h-4 w-4', className)} {...iconProps} />
        ),
        IconRight: ({ className, ...iconProps }) => (
          <ChevronRight className={cn('h-4 w-4', className)} {...iconProps} />
        ),
      }}
      footer={
        <div className="border-t mt-2 pt-2 flex justify-center">
          <button
            type="button"
            className="text-xs text-primary font-medium hover:underline underline-offset-2"
            onClick={() => {
              const today = new Date()
              setCalMonth(today)
              if (typeof (props as any).onSelect === 'function') {
                ;(props as any).onSelect(today)
              }
            }}
          >
            Today
          </button>
        </div>
      }
      {...props}
    />
  )
}
Calendar.displayName = 'Calendar'

export { Calendar }
