import { withBasePath } from "@/lib/base-path";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessagesSquare, Pencil, Plus, Smartphone, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { deleteContact } from "@/app/actions/contacts";
import { inviteToPortal, revokePortalAccess } from "@/app/actions/client-portal";
import { enrollContact, stopEnrollment } from "@/app/actions/sequence-enrollments";
import { setContactEmailOptOut } from "@/app/actions/newsletter-unsubscribe";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { CopyLinkButton } from "@/components/ui/copy-link-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { ActivityFeed } from "@/components/activity/activity-feed";
import { ActivityForm } from "@/components/activity/activity-form";
import { WhatsAppLink, MailLink } from "@/components/ui/channel-links";
import { TaskList } from "@/components/tasks/task-list";
import { TaskQuickForm } from "@/components/tasks/task-quick-form";
import { AiInsightsPanel } from "@/components/ai/ai-insights-panel";
import { TestimonialRequestRow } from "@/components/testimonials/testimonial-request-row";
import { TestimonialRequestButton } from "@/components/testimonials/testimonial-request-button";
import { SectionBoard } from "@/components/layout/section-board";
import { Linkify } from "@/components/ui/linkify";
import { ContactAvatarZoom } from "@/components/contacts/contact-avatar-zoom";
import { BusinessCardPhotos } from "@/components/contacts/business-card-photos";
import { LifecycleStageSelect } from "@/components/contacts/lifecycle-stage-select";
import { TagInput } from "@/components/contacts/tag-input";
import { SendEmailButton } from "@/components/contacts/send-email-button";
import { SendWhatsAppButton } from "@/components/contacts/send-whatsapp-button";
import {
  ENROLLMENT_STATUS_BADGE_CLASSES,
  ENROLLMENT_STATUS_LABELS,
  stageBadgeClasses,
} from "@/lib/labels";
import { formatCurrency, formatDate, formatMinutes, fullName } from "@/lib/format";
import { getCurrency } from "@/lib/settings";
import { getActiveSequences } from "@/lib/sequences";
import { requireSales } from "@/lib/auth/dal";
import { getSiteOrigin } from "@/lib/site-url";
import { readSectionLayout } from "@/lib/section-layout";

const DEFAULT_LAYOUT = {
  // Testimonials in main, not sidebar — a submitted quote is often a full
  // paragraph plus a rating and byline, which reads cramped in the sidebar
  // column's narrower width (its header wrapped awkwardly against the
  // "Request testimonial" button there).
  main: ["deals", "testimonials"],
  sidebar: ["aiAssistant", "tasks", "activity", "sequences", "clientPortal"],
};

export default async function ContactDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const currentUser = await requireSales();
  const [currency, contact, hasEmailAccount, hasWhatsAppAccount, timeLogged, siteOrigin, activeSequences, users, allTags] = await Promise.all([
    getCurrency(),
    db.contact.findUnique({
      where: { id },
      include: {
        company: true,
        tags: { include: { tag: true }, orderBy: { tag: { name: "asc" } } },
        deals: { orderBy: { createdAt: "desc" }, include: { pipelineStage: true } },
        tasks: {
          orderBy: [{ completed: "asc" }, { dueDate: "asc" }, { priority: "desc" }],
          include: {
            assignees: { include: { user: { select: { id: true, name: true } } } },
            _count: { select: { followers: true } },
          },
        },
        activities: {
          orderBy: { createdAt: "desc" },
          take: 30,
          include: { attachments: { select: { id: true, fileName: true, mimeType: true } } },
        },
        clientUser: { select: { passwordHash: true, inviteToken: true } },
        sequenceEnrollments: {
          orderBy: { enrolledAt: "desc" },
          include: { sequence: { select: { id: true, name: true } } },
        },
        testimonials: { orderBy: { createdAt: "desc" } },
      },
    }),
    db.emailAccount.findUnique({ where: { userId: currentUser.id }, select: { id: true } }).then(Boolean),
    db.whatsAppAccount.findUnique({ where: { id: "singleton" }, select: { id: true } }).then(Boolean),
    db.timeEntry.aggregate({ where: { task: { contactId: id } }, _sum: { minutes: true } }),
    getSiteOrigin(),
    getActiveSequences(),
    db.user.findMany({ where: { role: { not: "PARTNER" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.tag.findMany({ orderBy: { name: "asc" }, select: { name: true } }),
  ]);

  if (!contact) notFound();
  const totalMinutes = timeLogged._sum.minutes ?? 0;
  const layout = readSectionLayout(currentUser.sectionLayout, "contact", DEFAULT_LAYOUT);

  const contactName = fullName(contact.firstName, contact.lastName);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Contacts", href: "/system/contacts" }, { label: contactName }]}
        title={contactName}
        description={
          [contact.title, contact.company?.name].filter(Boolean).join(" at ") ||
          undefined
        }
        actions={
          <>
            <a href={withBasePath(`/api/contacts/${contact.id}/vcard`)} className={buttonClasses("secondary")}>
              <Smartphone className="h-4 w-4" />
              Save to phone
            </a>
            <Link
              href={`/system/contacts/${contact.id}/edit`}
              className={buttonClasses("secondary")}
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Link>
            <form action={deleteContact.bind(null, contact.id)}>
              <ConfirmSubmitButton confirmMessage="Delete this contact?">
                <Trash2 className="h-4 w-4" />
                Delete
              </ConfirmSubmitButton>
            </form>
          </>
        }
      />

      <SectionBoard
        pageType="contact"
        initialLayout={layout}
        pinnedMain={
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardBody>
              <div className="flex items-center gap-4 pb-4">
                <ContactAvatarZoom
                  photoUrl={contact.photoUrl}
                  name={contactName}
                  className="h-24 w-24 text-2xl"
                />
                <div>
                  <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {contactName}
                  </p>
                  {contact.company && (
                    <Link
                      href={`/system/companies/${contact.company.id}`}
                      className="text-sm text-indigo-600 hover:underline"
                    >
                      {contact.company.name}
                    </Link>
                  )}
                </div>
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <DetailRow
                  label="Email"
                  value={
                    contact.email && (
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 break-words">{contact.email}</span>
                        <MailLink email={contact.email} />
                        {hasEmailAccount && (
                          <SendEmailButton contactId={contact.id} contactName={contactName} />
                        )}
                      </span>
                    )
                  }
                />
                <DetailRow
                  label="Phone"
                  value={
                    contact.phone && (
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 break-words">{contact.phone}</span>
                        <WhatsAppLink phone={contact.phone} />
                        {hasWhatsAppAccount && (
                          <>
                            <SendWhatsAppButton contactId={contact.id} contactName={contactName} />
                            <Link
                              href={`/system/whatsapp/${contact.id}`}
                              title="View WhatsApp conversation"
                              aria-label="View WhatsApp conversation"
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-emerald-500 transition-colors hover:bg-emerald-50 hover:text-emerald-600 dark:text-emerald-400 dark:hover:bg-emerald-950 dark:hover:text-emerald-300"
                            >
                              <MessagesSquare className="h-4 w-4" />
                            </Link>
                          </>
                        )}
                      </span>
                    )
                  }
                />
                <DetailRow label="Title" value={contact.title} />
                <DetailRow
                  label="Stage"
                  value={<LifecycleStageSelect contactId={contact.id} value={contact.lifecycleStage} />}
                />
                <div className="sm:col-span-2">
                  <p className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">Tags</p>
                  <TagInput
                    contactId={contact.id}
                    tags={contact.tags.map((contactTag) => ({ id: contactTag.tag.id, name: contactTag.tag.name }))}
                    allTagNames={allTags.map((tag) => tag.name)}
                  />
                </div>
                {contact.email && (
                  <DetailRow
                    label="Newsletters"
                    value={
                      <form action={setContactEmailOptOut.bind(null, contact.id, !contact.emailOptOut)}>
                        <button
                          type="submit"
                          className={
                            contact.emailOptOut
                              ? "text-rose-600 hover:underline dark:text-rose-400"
                              : "text-slate-700 hover:underline dark:text-slate-300"
                          }
                        >
                          {contact.emailOptOut ? "Unsubscribed — resubscribe" : "Subscribed"}
                        </button>
                      </form>
                    }
                  />
                )}
              </div>
              {contact.notes && (
                <div className="mt-3 text-sm">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Notes
                  </p>
                  <Linkify text={contact.notes} className="mt-1 text-slate-700 dark:text-slate-300" />
                </div>
              )}
              {(contact.businessCardFrontUrl || contact.businessCardBackUrl) && (
                <div className="mt-3 text-sm">
                  <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    Business card
                  </p>
                  <BusinessCardPhotos
                    frontUrl={contact.businessCardFrontUrl}
                    backUrl={contact.businessCardBackUrl}
                    name={contactName}
                  />
                </div>
              )}
            </CardBody>
          </Card>
        }
        sections={{
          aiAssistant: <AiInsightsPanel entity={{ contactId: contact.id }} />,
          deals: (
            <Card>
              <CardHeader>
                <CardTitle>Deals ({contact.deals.length})</CardTitle>
                <Link
                  href={`/system/deals/new?contactId=${contact.id}`}
                  className={buttonClasses("secondary", "sm")}
                >
                  <Plus className="h-4 w-4" />
                  Add deal
                </Link>
              </CardHeader>
              <CardBody>
                {contact.deals.length === 0 ? (
                  <EmptyState title="No deals linked to this contact yet." />
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
                    {contact.deals.map((deal) => (
                      <li key={deal.id}>
                        <Link
                          href={`/system/deals/${deal.id}`}
                          className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-indigo-600"
                        >
                          <span className="min-w-0 truncate font-medium text-slate-800 dark:text-slate-200">
                            {deal.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-3">
                            <span className="text-slate-500 dark:text-slate-400">
                              {formatCurrency(deal.value.toString(), currency)}
                            </span>
                            <Badge className={stageBadgeClasses(deal.pipelineStage)}>
                              {deal.pipelineStage.name}
                            </Badge>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          ),
          tasks: (
            <Card>
              <CardHeader>
                <CardTitle>Tasks</CardTitle>
                {totalMinutes > 0 && <Badge>{formatMinutes(totalMinutes)} logged</Badge>}
              </CardHeader>
              <CardBody>
                <TaskList tasks={contact.tasks} users={users} emptyMessage="No tasks yet." />
                <TaskQuickForm contactId={contact.id} users={users} defaultAssigneeId={currentUser.id} />
              </CardBody>
            </Card>
          ),
          activity: (
            <Card>
              <CardHeader>
                <CardTitle>Activity</CardTitle>
              </CardHeader>
              <CardBody className="space-y-4">
                <ActivityForm contactId={contact.id} users={users} />
                <ActivityFeed activities={contact.activities} users={users} />
              </CardBody>
            </Card>
          ),
          sequences: (
            <Card>
              <CardHeader>
                <CardTitle>Sequences</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3 text-sm">
                {contact.sequenceEnrollments.length > 0 && (
                  <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
                    {contact.sequenceEnrollments.map((enrollment) => (
                      <li key={enrollment.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {enrollment.sequence.name}
                          </p>
                          {enrollment.status === "ACTIVE" && (
                            <p className="text-xs text-slate-400">
                              Next email {formatDate(enrollment.nextStepDueAt)}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge className={ENROLLMENT_STATUS_BADGE_CLASSES[enrollment.status]}>
                            {ENROLLMENT_STATUS_LABELS[enrollment.status]}
                          </Badge>
                          {enrollment.status === "ACTIVE" && (
                            <form action={stopEnrollment.bind(null, enrollment.id)}>
                              <ConfirmSubmitButton
                                confirmMessage="Stop this sequence for this contact?"
                                size="sm"
                              >
                                Stop
                              </ConfirmSubmitButton>
                            </form>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {hasEmailAccount && contact.email && activeSequences.length > 0 ? (
                  <form
                    action={enrollContact.bind(null, contact.id)}
                    className="flex items-end gap-2 border-t border-slate-100 pt-3 dark:border-neutral-800"
                  >
                    <Select name="sequenceId" required defaultValue="" className="flex-1">
                      <option value="" disabled>
                        Enroll in…
                      </option>
                      {activeSequences
                        .filter(
                          (s) =>
                            !contact.sequenceEnrollments.some(
                              (e) => e.sequenceId === s.id && e.status === "ACTIVE",
                            ),
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </Select>
                    <Button type="submit" size="sm">
                      Enroll
                    </Button>
                  </form>
                ) : (
                  contact.sequenceEnrollments.length === 0 && (
                    <p className="text-slate-500 dark:text-slate-400">
                      {!contact.email
                        ? "Add an email address to enroll this contact in a sequence."
                        : !hasEmailAccount
                          ? "Connect your email in Settings to enroll contacts in sequences."
                          : "No active sequences — create one in Settings."}
                    </p>
                  )
                )}
              </CardBody>
            </Card>
          ),
          clientPortal: (
            <Card>
              <CardHeader>
                <CardTitle>Client portal</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3 text-sm">
                {contact.clientUser ? (
                  <>
                    {contact.clientUser.passwordHash ? (
                      <p className="text-emerald-600 dark:text-emerald-400">Portal access is active.</p>
                    ) : (
                      <>
                        <p className="text-slate-600 dark:text-slate-400">
                          Invited — share this link so they can set a password:
                        </p>
                        <CopyLinkButton
                          text={`${siteOrigin}/portal/accept-invite/${contact.clientUser.inviteToken}`}
                        />
                      </>
                    )}
                    <form action={revokePortalAccess.bind(null, contact.id)}>
                      <ConfirmSubmitButton
                        confirmMessage="Revoke this contact's portal access? They'll be signed out immediately."
                        size="sm"
                      >
                        Revoke access
                      </ConfirmSubmitButton>
                    </form>
                  </>
                ) : contact.email && contact.company ? (
                  <form action={inviteToPortal.bind(null, contact.id)}>
                    <Button type="submit" variant="secondary" size="sm">
                      Invite to portal
                    </Button>
                  </form>
                ) : (
                  <p className="text-slate-500 dark:text-slate-400">
                    Add an email and link a company to invite this contact to the portal.
                  </p>
                )}
              </CardBody>
            </Card>
          ),
          testimonials: (
            <Card>
              <CardHeader>
                <CardTitle>Testimonials ({contact.testimonials.length})</CardTitle>
                <TestimonialRequestButton contactId={contact.id} />
              </CardHeader>
              <CardBody>
                {contact.testimonials.length === 0 ? (
                  <EmptyState
                    title="No testimonial requests yet."
                    description="Generates a unique link with an AI-drafted starting point based on what this client bought — they edit it before submitting."
                  />
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
                    {contact.testimonials.map((testimonial) => (
                      <TestimonialRequestRow key={testimonial.id} testimonial={testimonial} siteOrigin={siteOrigin} />
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          ),
        }}
      />
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      {/* A div, not a p — value can carry the SendEmailButton/SendWhatsAppButton
          modal (a <div role="dialog"> with its own <h2>/<form>/<p>), which
          isn't valid inside a <p> and breaks the DOM once that modal opens. */}
      <div className="mt-0.5 break-words text-slate-800 dark:text-slate-200">{value || "—"}</div>
    </div>
  );
}
