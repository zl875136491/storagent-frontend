import type { KeyboardEvent, ReactNode } from "react"
import { RadioGroup, RadioGroupItem } from "./ui/radio-group"
import { cn } from "../lib/utils"

export type ListScope = "mine" | "all"

interface ListScopeFilterProps {
  value: ListScope
  onValueChange: (next: ListScope) => void
  ariaLabel: string
  mineCount?: number
  allCount?: number
  mineDisabled?: boolean
  hint?: ReactNode
  className?: string
}

function isListScope(value: string): value is ListScope {
  return value === "mine" || value === "all"
}

export function ListScopeFilter({
  value,
  onValueChange,
  ariaLabel,
  mineCount,
  allCount,
  mineDisabled = false,
  hint,
  className,
}: ListScopeFilterProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowLeft"
      && event.key !== "ArrowRight"
      && event.key !== "ArrowUp"
      && event.key !== "ArrowDown"
    ) {
      return
    }
    if (mineDisabled) return
    event.preventDefault()
    const next: ListScope = value === "mine" ? "all" : "mine"
    onValueChange(next)
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    const target = next === "mine" ? buttons[0] : buttons[1]
    target?.focus()
  }

  return (
    <div className={cn("mb-4 flex flex-wrap items-center justify-between gap-2", className)}>
      <RadioGroup
        variant="segmented"
        value={value}
        onValueChange={(next) => {
          if (isListScope(next)) onValueChange(next)
        }}
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
      >
        <RadioGroupItem
          value="mine"
          disabled={mineDisabled}
          tabIndex={value === "mine" ? 0 : -1}
          className="gap-1.5"
        >
          <span>我的</span>
          {typeof mineCount === "number" ? (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
                value === "mine"
                  ? "bg-primary/15 text-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {mineCount}
            </span>
          ) : null}
        </RadioGroupItem>
        <RadioGroupItem
          value="all"
          tabIndex={value === "all" || mineDisabled ? 0 : -1}
          className="gap-1.5"
        >
          <span>全部</span>
          {typeof allCount === "number" ? (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
                value === "all"
                  ? "bg-primary/15 text-foreground"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {allCount}
            </span>
          ) : null}
        </RadioGroupItem>
      </RadioGroup>
      {hint ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          {hint}
        </div>
      ) : null}
    </div>
  )
}
