"use client";

import { useActionState } from "react";
import { createFreelancer, updateFreelancer, type FreelancerFormState } from "@/app/actions/freelancers";
import { Label, Input, Textarea, RequiredMark } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { PHONE_FORMAT_HINT } from "@/lib/phone";

type Freelancer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  skillTags: string | null;
  payoutMethod: string | null;
  bankName: string | null;
  bankAccountNo: string | null;
  bankAccountName: string | null;
  notes: string | null;
};

export function FreelancerForm({ freelancer }: { freelancer?: Freelancer }) {
  const action = freelancer ? updateFreelancer.bind(null, freelancer.id) : createFreelancer;
  const [state, formAction, pending] = useActionState<FreelancerFormState, FormData>(action, undefined);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="name">
            Name
            <RequiredMark />
          </Label>
          <Input id="name" name="name" required defaultValue={freelancer?.name} />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" defaultValue={freelancer?.email ?? ""} />
        </div>
        <div>
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" name="phone" type="tel" defaultValue={freelancer?.phone ?? ""} placeholder="+60 12 345 6789" />
          <p className="mt-1 text-xs text-slate-400">{PHONE_FORMAT_HINT}</p>
        </div>
        <div>
          <Label htmlFor="skillTags">Skills</Label>
          <Input id="skillTags" name="skillTags" defaultValue={freelancer?.skillTags ?? ""} placeholder="React, WordPress, copywriting" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="payoutMethod">Payout method</Label>
          <Input id="payoutMethod" name="payoutMethod" defaultValue={freelancer?.payoutMethod ?? ""} placeholder="Bank transfer" />
        </div>
        <div>
          <Label htmlFor="bankName">Bank name</Label>
          <Input id="bankName" name="bankName" defaultValue={freelancer?.bankName ?? ""} />
        </div>
        <div>
          <Label htmlFor="bankAccountNo">Bank account number</Label>
          <Input id="bankAccountNo" name="bankAccountNo" defaultValue={freelancer?.bankAccountNo ?? ""} />
        </div>
        <div>
          <Label htmlFor="bankAccountName">Bank account name</Label>
          <Input id="bankAccountName" name="bankAccountName" defaultValue={freelancer?.bankAccountName ?? ""} />
        </div>
      </div>

      <div>
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" rows={3} defaultValue={freelancer?.notes ?? ""} />
      </div>

      {state?.error && <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : freelancer ? "Save" : "Add freelancer"}
      </Button>
    </form>
  );
}
