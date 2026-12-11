"use client";

import { useActionState } from "react";
import { createRateCard, updateRateCard, type RateCardFormState } from "@/app/actions/rate-cards";
import { Label, Input, RequiredMark } from "@/components/ui/field";
import { Button } from "@/components/ui/button";

type RateCard = {
  id: string;
  name: string;
  isDefault: boolean;
  freelancerPercent: number;
  ctoFeePercent: number;
  warrantyPercent: number;
  overheadPercent: number;
  ctoFeeDueDays: number;
};

export function RateCardForm({ rateCard }: { rateCard?: RateCard }) {
  const action = rateCard ? updateRateCard.bind(null, rateCard.id) : createRateCard;
  const [state, formAction, pending] = useActionState<RateCardFormState, FormData>(action, undefined);

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <Label htmlFor="name">
          Name
          <RequiredMark />
        </Label>
        <Input id="name" name="name" required defaultValue={rateCard?.name} placeholder="Standard web build" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="freelancerPercent">
            Freelancer budget (%)
            <RequiredMark />
          </Label>
          <Input
            id="freelancerPercent"
            name="freelancerPercent"
            type="number"
            min="0"
            max="100"
            step="0.01"
            required
            defaultValue={rateCard?.freelancerPercent}
          />
        </div>
        <div>
          <Label htmlFor="ctoFeePercent">
            CTO fee (%)
            <RequiredMark />
          </Label>
          <Input id="ctoFeePercent" name="ctoFeePercent" type="number" min="0" max="100" step="0.01" required defaultValue={rateCard?.ctoFeePercent} />
        </div>
        <div>
          <Label htmlFor="warrantyPercent">
            Warranty buffer (%)
            <RequiredMark />
          </Label>
          <Input
            id="warrantyPercent"
            name="warrantyPercent"
            type="number"
            min="0"
            max="100"
            step="0.01"
            required
            defaultValue={rateCard?.warrantyPercent}
          />
        </div>
        <div>
          <Label htmlFor="overheadPercent">
            Overhead (%)
            <RequiredMark />
          </Label>
          <Input
            id="overheadPercent"
            name="overheadPercent"
            type="number"
            min="0"
            max="100"
            step="0.01"
            required
            defaultValue={rateCard?.overheadPercent}
          />
        </div>
      </div>
      <p className="text-xs text-slate-400">
        Sales commission isn&apos;t set here — see Commission plans. Net profit is always whatever&apos;s left after
        every other layer, so these four don&apos;t need to add up to anything in particular.
      </p>

      <div>
        <Label htmlFor="ctoFeeDueDays">CTO fee due (days after the deal is won)</Label>
        <Input id="ctoFeeDueDays" name="ctoFeeDueDays" type="number" min="0" step="1" defaultValue={rateCard?.ctoFeeDueDays ?? 30} className="max-w-32" />
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
        <input
          type="checkbox"
          name="isDefault"
          defaultChecked={rateCard?.isDefault}
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-neutral-700"
        />
        Use as the default rate card for a deal with none picked
      </label>

      {state?.error && <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : rateCard ? "Save as new version" : "Create rate card"}
      </Button>
      {rateCard && (
        <p className="text-xs text-slate-400">
          Saving creates a new version — deals already won under this card keep their original numbers.
        </p>
      )}
    </form>
  );
}
