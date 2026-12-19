import type { HTMLAttributes, ReactElement } from "react"
import { Children, cloneElement, isValidElement } from "react"
import { cn } from "@/lib/utils"

export type RadioGroupVariant = "pill" | "segmented"

export interface RadioGroupProps extends HTMLAttributes<HTMLDivElement> {
  value?: string
  onValueChange?: (next: string) => void
  variant?: RadioGroupVariant
}

export function RadioGroup({
  className,
  value,
  onValueChange,
  variant = "pill",
  children,
  ...props
}: RadioGroupProps) {
  return (
    <div
      role="radiogroup"
      className={cn(
        variant === "segmented"
          ? "inline-flex flex-nowrap items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
          : "flex flex-wrap gap-2",
        className,
      )}
      {...props}
    >
      {Children.map(children, (child) => {
        if (!isValidElement(child)) return child
        return cloneElement(child as ReactElement<RadioGroupItemProps>, {
          __groupValue: value,
          __onGroupValueChange: onValueChange,
          __variant: variant,
        })
      })}
    </div>
  )
}

export interface RadioGroupItemProps extends HTMLAttributes<HTMLButtonElement> {
  value: string
  disabled?: boolean
  __groupValue?: string
  __onGroupValueChange?: (next: string) => void
  __variant?: RadioGroupVariant
}

export function RadioGroupItem({
  className,
  value,
  disabled,
  __groupValue,
  __onGroupValueChange,
  __variant = "pill",
  children,
  ...props
}: RadioGroupItemProps) {
  const checked = __groupValue === value
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => __onGroupValueChange?.(value)}
      className={cn(
        __variant === "segmented"
          ? "inline-flex h-7 items-center justify-center rounded-md border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          : "inline-flex items-center justify-center rounded-full border px-3 py-1 text-xs transition-colors",
        __variant === "segmented"
          ? checked
            ? "border-transparent bg-background font-medium text-foreground shadow-sm"
            : "border-transparent bg-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground"
          : checked
            ? "border-primary/40 bg-primary/10 text-foreground"
            : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        disabled && "pointer-events-none opacity-60",
        className,
      )}
      {...props}
    >
      {children ?? value}
    </button>
  )
}
