"use client";

import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { createCommissionPlan, type CommissionPlanFormState } from "@/app/actions/commission-plans";
import { Label, Input } from "@/components/ui/field";
import { Button, buttonClasses } from "@/components/ui/button";

type Band = { minAmount: string; maxAmount: string; rate: string };

const EMPTY_BAND: Band = { minAmount: "0", maxAmount: "", rate: "" };

export function CommissionPlanForm({
  model,
  initialBands,
}: {
  model: "OWNER_FLAT" | "COMMISSION_ONLY" | "SALARIED";
  initialBands: Band[];
}) {
  const [bands, setBands] = useState<Band[]>(initialBands.length > 0 ? initialBands : [EMPTY_BAND]);
  const [state, formAction, pending] = useActionState<CommissionPlanFormState, FormData>(createCommissionPlan, undefined);

  function updateBand(index: number, field: keyof Band, value: string) {
    setBands((current) => current.map((band, i) => (i === index ? { ...band, [field]: value } : band)));
  }

  function addBand() {
    const last = bands[bands.length - 1];
    setBands((current) => [...current, { minAmount: last?.maxAmount || "0", maxAmount: "", rate: "" }]);
  }

  function removeBand(index: number) {
    setBands((current) => (current.length > 1 ? current.filter((_, i) => i !== index) : current));
  }

  return (
    <form
      action={(formData) => {
        formData.set("model", model);
        formData.set("bandsJson", JSON.stringify(bands));
        formAction(formData);
      }}
      className="space-y-3"
    >
      <div className="space-y-2">
        {bands.map((band, index) => (
          <div key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <div>
              {index === 0 && <Label className="text-xs">From</Label>}
              <Input
                type="number"
                min="0"
                step="0.01"
                value={band.minAmount}
                onChange={(e) => updateBand(index, "minAmount", e.target.value)}
                disabled={index === 0}
                required
              />
            </div>
            <div>
              {index === 0 && <Label className="text-xs">Up to (blank = no limit)</Label>}
              <Input
                type="number"
                min="0"
                step="0.01"
                value={band.maxAmount}
                onChange={(e) => updateBand(index, "maxAmount", e.target.value)}
                placeholder={index === bands.length - 1 ? "No limit" : undefined}
              />
            </div>
            <div>
              {index === 0 && <Label className="text-xs">Rate (%)</Label>}
              <Input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={band.rate}
                onChange={(e) => updateBand(index, "rate", e.target.value)}
                required
              />
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => removeBand(index)} disabled={bands.length === 1}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
      <button type="button" onClick={addBand} className={buttonClasses("secondary", "sm")}>
        <Plus className="h-3.5 w-3.5" />
        Add band
      </button>

      {state?.error && <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>}
      <div>
        <Button type="submit" disabled={pending} size="sm">
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
