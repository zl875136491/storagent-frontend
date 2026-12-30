import { useState } from "react"
import { Loader2 } from "lucide-react"
import type { ConsoleAccount } from "../../api/virtualStorage"
import { Modal } from "../Modal"
import { Button } from "../ui/button"
import { DialogFooter } from "../ui/dialog"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import {
  accountOccupiedObjects,
  composeBytes,
  decomposeBytes,
  formatObjectCount,
  formatQuotaBytes,
  OBJECTS_PER_GIB,
  parseQuotaObjects,
  QUOTA_UNITS,
  suggestQuotaObjects,
  type QuotaUnit,
} from "../../lib/virtualQuota"

interface DualQuotaInputsProps {
  idPrefix: string
  spaceAmount: string
  spaceUnit: QuotaUnit
  objectsValue: string
  autoObjects: boolean
  onSpaceAmountChange: (amount: string) => void
  onSpaceUnitChange: (unit: QuotaUnit) => void
  onObjectsChange: (objects: string) => void
  onAutoObjectsChange: (auto: boolean) => void
  spaceLabel?: string
  objectsLabel?: string
  spaceTestId?: string
  unitTestId?: string
  objectsTestId?: string
  minBytes?: number
  maxBytes?: number
  minObjects?: number
  maxObjects?: number
}

export function DualQuotaInputs({
  idPrefix,
  spaceAmount,
  spaceUnit,
  objectsValue,
  autoObjects,
  onSpaceAmountChange,
  onSpaceUnitChange,
  onObjectsChange,
  onAutoObjectsChange,
  spaceLabel = "空间配额",
  objectsLabel = "对象配额",
  spaceTestId,
  unitTestId,
  objectsTestId,
  minBytes,
  maxBytes,
  minObjects,
  maxObjects,
}: DualQuotaInputsProps) {
  const bytes = composeBytes(spaceAmount, spaceUnit)
  const objects = parseQuotaObjects(objectsValue)
  const suggestedObjects = bytes !== null ? suggestQuotaObjects(bytes) : null

  const errors: string[] = []
  if (bytes !== null) {
    if (minBytes !== undefined && bytes < minBytes) {
      errors.push(`空间配额不能低于 ${formatQuotaBytes(minBytes)}`)
    }
    if (maxBytes !== undefined && bytes > maxBytes) {
      errors.push(`空间配额不能超过剩余可分配额度 ${formatQuotaBytes(maxBytes)}`)
    }
  } else if (spaceAmount.trim() !== "") {
    errors.push("请输入有效的非负空间数值")
  }

  if (objects !== null) {
    if (minObjects !== undefined && objects < minObjects) {
      errors.push(`对象配额不能低于 ${formatObjectCount(minObjects)} 个`)
    }
    if (maxObjects !== undefined && objects > maxObjects) {
      errors.push(`对象配额不能超过剩余可分配额度 ${formatObjectCount(maxObjects)} 个`)
    }
  } else if (objectsValue.trim() !== "") {
    errors.push("请输入有效的非负整数对象数")
  }

  function handleAmountChange(nextAmount: string) {
    onSpaceAmountChange(nextAmount)
    if (autoObjects) {
      const nextBytes = composeBytes(nextAmount, spaceUnit)
      if (nextBytes !== null) {
        onObjectsChange(String(suggestQuotaObjects(nextBytes)))
      }
    }
  }

  function handleUnitChange(nextUnit: QuotaUnit) {
    onSpaceUnitChange(nextUnit)
    if (autoObjects) {
      const nextBytes = composeBytes(spaceAmount, nextUnit)
      if (nextBytes !== null) {
        onObjectsChange(String(suggestQuotaObjects(nextBytes)))
      }
    }
  }

  function handleObjectsInput(nextValue: string) {
    onAutoObjectsChange(false)
    onObjectsChange(nextValue)
  }

  function handleResetSuggested() {
    onAutoObjectsChange(true)
    if (suggestedObjects !== null) {
      onObjectsChange(String(suggestedObjects))
    }
  }

  const unitOptions: QuotaUnit[] = spaceUnit === "B" || spaceUnit === "KB"
    ? QUOTA_UNITS.slice()
    : ["MB", "GB", "TB"]

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${idPrefix}-space`}>{spaceLabel}</Label>
          <div className="mt-1.5 flex h-9 overflow-hidden rounded-xl border border-input bg-background shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ring-offset-background">
            <input
              id={`${idPrefix}-space`}
              data-testid={spaceTestId}
              type="text"
              inputMode="decimal"
              value={spaceAmount}
              onChange={(event) => handleAmountChange(event.target.value)}
              placeholder="0"
              className="min-w-0 flex-1 bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <select
              id={`${idPrefix}-unit`}
              data-testid={unitTestId}
              aria-label={`${spaceLabel}单位`}
              value={spaceUnit}
              onChange={(event) => handleUnitChange(event.target.value as QuotaUnit)}
              className="h-full w-16 shrink-0 cursor-pointer border-l border-border bg-muted/40 px-2 text-xs font-medium text-foreground focus:outline-none"
            >
              {unitOptions.map((unit) => (
                <option key={unit} value={unit} className="bg-background text-foreground">{unit}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`${idPrefix}-objects`}>{objectsLabel}</Label>
            {!autoObjects && suggestedObjects !== null ? (
              <button
                type="button"
                className="text-[11px] font-medium text-primary hover:underline"
                onClick={handleResetSuggested}
              >
                按空间重算（推荐 {formatObjectCount(suggestedObjects)}）
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">已自动联动</span>
            )}
          </div>
          <Input
            id={`${idPrefix}-objects`}
            data-testid={objectsTestId}
            inputMode="numeric"
            value={objectsValue}
            onChange={(event) => handleObjectsInput(event.target.value)}
            className="mt-1.5"
          />
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {bytes !== null ? `折合 ${formatQuotaBytes(bytes)}（${bytes.toLocaleString("zh-CN")} B）` : "请输入空间配额"}
        {" · "}
        默认按 {formatObjectCount(OBJECTS_PER_GIB)} 对象/GB 估算（可手动修改）
      </p>
      {errors.length > 0 ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          {errors.join("；")}
        </p>
      ) : null}
    </div>
  )
}

interface AccountQuotaModalProps {
  account: ConsoleAccount
  submitting: boolean
  onClose: () => void
  onSubmit: (payload: {
    quota_bytes: number
    quota_objects: number
    revision: number
    reason: string
  }) => Promise<void>
}

export function AccountQuotaModal({
  account,
  submitting,
  onClose,
  onSubmit,
}: AccountQuotaModalProps) {
  const initialSpace = decomposeBytes(account.quota_bytes_total, "GB")
  const [spaceAmount, setSpaceAmount] = useState(initialSpace.amount)
  const [spaceUnit, setSpaceUnit] = useState<QuotaUnit>(initialSpace.unit)
  const [objectsValue, setObjectsValue] = useState(String(account.quota_objects_total))
  const [autoObjects, setAutoObjects] = useState(
    account.quota_objects_total === suggestQuotaObjects(account.quota_bytes_total),
  )
  const [reason, setReason] = useState("")

  const occupiedBytes = account.occupied_bytes
  const occupiedObjects = accountOccupiedObjects(account)
  const minBytes = Math.max(account.quota_bytes_allocated, occupiedBytes)
  const minObjects = Math.max(account.quota_objects_allocated, occupiedObjects)

  const targetBytes = composeBytes(spaceAmount, spaceUnit)
  const targetObjects = parseQuotaObjects(objectsValue)
  const invalid = targetBytes === null
    || targetObjects === null
    || targetBytes < minBytes
    || targetObjects < minObjects

  async function handleConfirm() {
    if (submitting || targetBytes === null || targetObjects === null || invalid) return
    await onSubmit({
      quota_bytes: targetBytes,
      quota_objects: targetObjects,
      revision: account.revision,
      reason: reason.trim(),
    })
  }

  return (
    <Modal
      title={`调整虚拟账号配额 · ${account.public_account_id || account.app_name}`}
      onClose={() => { if (!submitting) onClose() }}
      disableClose={submitting}
    >
      <div className="space-y-4 text-sm" data-testid="account-quota-modal">
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-border/70 bg-muted/40 p-3 text-xs sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground">空间配额现状</div>
            <div className="mt-1 font-medium text-foreground">总额 {formatQuotaBytes(account.quota_bytes_total)}</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              已分配 {formatQuotaBytes(account.quota_bytes_allocated)} · 已占用 {formatQuotaBytes(occupiedBytes)}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              可调下限 {formatQuotaBytes(minBytes)}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">对象配额现状</div>
            <div className="mt-1 font-medium text-foreground">总额 {formatObjectCount(account.quota_objects_total)} 个</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              已分配 {formatObjectCount(account.quota_objects_allocated)} · 已占用 {formatObjectCount(occupiedObjects)} 个
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              可调下限 {formatObjectCount(minObjects)} 个
            </div>
          </div>
        </div>

        <DualQuotaInputs
          idPrefix="account-quota"
          spaceAmount={spaceAmount}
          spaceUnit={spaceUnit}
          objectsValue={objectsValue}
          autoObjects={autoObjects}
          onSpaceAmountChange={setSpaceAmount}
          onSpaceUnitChange={setSpaceUnit}
          onObjectsChange={setObjectsValue}
          onAutoObjectsChange={setAutoObjects}
          spaceLabel="新空间配额"
          objectsLabel="新对象配额"
          spaceTestId="account-quota-space"
          unitTestId="account-quota-unit"
          objectsTestId="account-quota-objects"
          minBytes={minBytes}
          minObjects={minObjects}
        />

        <div>
          <Label htmlFor="account-quota-reason">调整说明（可选，用于审计留痕）</Label>
          <Input
            id="account-quota-reason"
            data-testid="account-quota-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="例如：配合新业务开通扩容对象数配额"
            className="mt-1"
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={onClose}>取消</Button>
          <Button
            type="button"
            size="sm"
            data-testid="account-quota-submit"
            disabled={submitting || invalid}
            onClick={() => void handleConfirm()}
          >
            {submitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            {submitting ? "保存中" : "确认调整"}
          </Button>
        </DialogFooter>
      </div>
    </Modal>
  )
}
