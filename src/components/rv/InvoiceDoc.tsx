import type { ReactNode } from "react";
import { splitDeposit } from "@/lib/money";
import {
  docTexts,
  documentKind,
  invoiceTotals,
  lineTotal,
  invoiceView,
  longDate,
  money,
  type DB,
  type Invoice,
} from "@/lib/store";
import { AgreementDoc } from "./AgreementDoc";
import { DocumentSignatures } from "./DocumentSignatures";
import { KHQRCard } from "./KHQRCard";

/**
 * Optional replacement regions so the editor can render inputs in place of
 * static text. Print / PDF / share never pass these, so output is unchanged.
 */
export interface InvoiceDocSlots {
  /** `<tr>` rows that replace the static item rows. */
  items?: ReactNode;
  /** Rendered right under the items table (add-line buttons). */
  afterItems?: ReactNode;
  /** Replaces the "Discount (x%)" label. */
  discountLabel?: ReactNode;
  /** Replaces the static notes paragraph. */
  notes?: ReactNode;
  /** Replace the static text blocks at the bottom of the document. */
  designTerms?: ReactNode;
  extraRates?: ReactNode;
  paymentTerms?: ReactNode;
  thankYou?: ReactNode;
  /** Replace the client name line and the two dates in the header. */
  clientName?: ReactNode;
  issueDate?: ReactNode;
  dueDate?: ReactNode;
  /** Replaces the reference photos grid on the paper when editing inline. */
  images?: ReactNode;
}

export const DOC_IMAGE_SIZE_CLASS: Record<
  NonNullable<Invoice["images"][number]["size"]>,
  string
> = {
  sm: "col-span-4",
  md: "col-span-6",
  lg: "col-span-9",
  full: "col-span-12",
};

export const DOC_IMAGE_MAX_HEIGHT_CLASS: Record<
  NonNullable<Invoice["images"][number]["size"]>,
  string
> = {
  sm: "max-h-[26mm]",
  md: "max-h-[42mm]",
  lg: "max-h-[64mm]",
  full: "max-h-[96mm]",
};

export const DOC_IMAGE_RATIO_CLASS: Record<
  NonNullable<Invoice["images"][number]["ratio"]>,
  string
> = {
  auto: "",
  "1:1": "aspect-square",
  "4:3": "aspect-[4/3]",
  "16:9": "aspect-video",
  "3:4": "aspect-[3/4]",
};

function DocImageGrid({ images }: { images: Invoice["images"] }) {
  if (images.length === 0) return null;
  return (
    <div className="mt-2.5 grid grid-cols-12 gap-2">
      {images.map((im, idx) => {
        const size = im.size ?? "md";
        const fit = im.fit ?? "contain";
        const ratio = im.ratio ?? "auto";
        return (
          <figure
            key={im.id}
            className={`${DOC_IMAGE_SIZE_CLASS[size]} min-w-0`}
          >
            <div
              className={`overflow-hidden rounded-sm bg-transparent ${
                ratio === "auto"
                  ? ""
                  : `relative w-full ${DOC_IMAGE_RATIO_CLASS[ratio]}`
              }`}
            >
              <img
                src={im.src}
                alt={im.caption || `Reference photo ${idx + 1}`}
                referrerPolicy="no-referrer"
                className={
                  ratio === "auto"
                    ? `block h-auto w-auto max-w-full rounded-sm object-contain ${DOC_IMAGE_MAX_HEIGHT_CLASS[size]}`
                    : `h-full w-full rounded-sm ${
                        fit === "cover" ? "object-cover" : "object-contain"
                      }`
                }
              />
            </div>
            {im.caption && (
              <figcaption className="mt-1 text-center text-[7.5pt] grey">
                {im.caption}
              </figcaption>
            )}
          </figure>
        );
      })}
    </div>
  );
}

export function InvoiceDoc({
  inv,
  db,
  slots,
}: {
  inv: Invoice;
  db: DB;
  slots?: InvoiceDocSlots | undefined;
}) {
  const s = db.settings;
  const c = db.clients.find((x) => x.id === inv.clientId);
  const p = db.projects.find((x) => x.id === inv.projectId);
  const t = invoiceTotals(inv);
  const v = invoiceView(inv, db);
  const cur = inv.currency;
  const kind = documentKind(inv);
  const delivery = kind === "Delivery note";
  const texts = docTexts(inv, s);
  if (kind === "Agreement") return <AgreementDoc inv={inv} db={db} />;
  const Kh = ({ k, e }: { k: string; e: string }) => (
    <div className="leading-snug">
      <div className="kh grey text-[8pt] leading-normal">{k}</div>
      <div className="text-[8.5pt] font-semibold">{e}</div>
    </div>
  );
  return (
    <>
      <div className="paper">
        <div className="flex items-start justify-between gap-6">
          <h1 className="text-[22pt] font-extrabold leading-snug tracking-tight">
            {kind === "Invoice" && (
              <span className="kh font-bold leading-normal">វិក្កយបត្រ / </span>
            )}
            {kind}
          </h1>
          <div className="text-right text-[8pt] grey">
            {s.logo ? (
              <img
                src={s.logo}
                alt=""
                className="mb-1 ml-auto h-12 object-contain"
              />
            ) : (
              <div className="mb-1 text-[16pt] font-extrabold tracking-tight text-[#1D1D1F]">
                RothVan<span className="text-[#007AFF]">.</span>
              </div>
            )}
            {s.phones && <div>{s.phones}</div>}
            <div>{s.email}</div>
            <div>{s.website}</div>
            <div className="max-w-[60mm]">{s.address}</div>
          </div>
        </div>
        <div className="mt-6 flex justify-between gap-6">
          <div>
            <div className="text-[8.5pt]">
              <span className="kh grey">ល.រ</span> / no.{" "}
              <b className="font-num text-[10pt]">{inv.no}</b>
              {p ? <span className="ml-2 grey">· {p.code}</span> : null}
            </div>
            <div className="mt-3 grey text-[8pt]">To</div>
            <div className="text-[11pt] font-bold">
              {slots?.clientName ?? c?.name ?? "—"}
            </div>
            {c?.contact && (
              <div>
                N: {c.contact}
                {c.position ? ` · ${c.position}` : ""}
              </div>
            )}
            {!c?.contact && c?.position && <div>{c.position}</div>}
            {c?.address && <div>{c.address}</div>}
            {c?.email && <div>E: {c.email}</div>}
            {c?.telegram && <div>TG: {c.telegram}</div>}
            {c?.phone && <div>T: {c.phone}</div>}
            {c?.website && <div>W: {c.website}</div>}
          </div>
          <div className="space-y-2 text-right">
            <div>
              <div className="kh grey text-[8pt]">កាលបរិច្ឆេទ / Issue Date</div>
              {slots?.issueDate ?? <b>{longDate(inv.issue)}</b>}
            </div>
            <div>
              <div className="grey text-[8pt]">
                {kind === "Quotation"
                  ? "Valid until"
                  : delivery
                    ? "Delivery date"
                    : "Due date"}
              </div>
              {slots?.dueDate ?? <b>{longDate(inv.due)}</b>}
            </div>
            {p && (
              <div>
                <div className="grey text-[8pt]">Project</div>
                <b>{p.name}</b>
              </div>
            )}
          </div>
        </div>
        <table className="mt-6 w-full border-collapse">
          <thead>
            <tr className="border-b border-[#bbb] text-left align-bottom">
              <th className="w-[10mm] pb-1.5">
                <Kh k="ល.រ" e="No." />
              </th>
              <th className="pb-1.5">
                <Kh k="បរិយាយ" e="Item Description" />
              </th>
              <th className="w-[14mm] pb-1.5 text-center">
                <Kh k="បរិមាណ" e="Qty" />
              </th>
              {!delivery && (
                <>
                  <th className="w-[24mm] pb-1.5 text-right">
                    <Kh k="តម្លៃ" e="Price" />
                  </th>
                  <th className="w-[26mm] pb-1.5 text-right">
                    <Kh k="សរុប" e="Amount" />
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {slots?.items ??
              inv.items.map((it, i) => {
                const itemImages = inv.images.filter(
                  (im) => im.itemId === it.id,
                );
                return (
                  <tr key={it.id} className="align-top border-b border-[#eee]">
                    <td className="font-num py-2.5">
                      {String(i + 1).padStart(2, "0")}
                    </td>
                    <td className="py-2.5 pr-3">
                      <b>{it.description || "—"}</b>
                      {it.scope.trim() && (
                        <>
                          <div className="mt-1 grey text-[8.5pt]">
                            Scope of work
                          </div>
                          <ul className="list-disc pl-4">
                            {it.scope
                              .split("\n")
                              .filter(Boolean)
                              .map((l, k) => (
                                <li key={k}>{l}</li>
                              ))}
                          </ul>
                        </>
                      )}
                      {it.timeline && (
                        <div className="mt-1">
                          <span className="grey">Timeline:</span> {it.timeline}
                        </div>
                      )}
                      <DocImageGrid images={itemImages} />
                    </td>
                    <td className="font-num py-2.5 text-center">{it.qty}</td>
                    {!delivery && (
                      <>
                        <td className="font-num py-2.5 text-right">
                          {money(it.price, cur)}
                        </td>
                        <td className="font-num py-2.5 text-right font-semibold">
                          {money(lineTotal(it, cur), cur)}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
          </tbody>
        </table>
        {slots?.afterItems}
        {(() => {
          if (slots?.images !== undefined) return slots.images;
          const itemIds = new Set(inv.items.map((it) => it.id));
          const generalImages = inv.images.filter(
            (im) => !im.itemId || !itemIds.has(im.itemId),
          );
          return generalImages.length > 0 ? (
            <div className="mt-3">
              <DocImageGrid images={generalImages} />
            </div>
          ) : null;
        })()}
        <div className="flex-1" />
        {delivery && (
          <div className="mt-4 space-y-1.5">
            <p>
              <b>Delivery method:</b> {inv.deliveryMethod || "—"}
            </p>
            <p className="break-all">
              <b>Files / reference:</b> {inv.deliveryLink || "—"}
            </p>
            <p>
              <b>Received by:</b>{" "}
              {inv.confirmedBy || c?.contact || c?.name || "________________"}
            </p>
            <p>
              <b>Received on:</b>{" "}
              {inv.confirmedOn ? longDate(inv.confirmedOn) : "________________"}
            </p>
          </div>
        )}
        <hr />
        <div className="flex gap-8">
          <div className="flex-1 text-[8pt]">
            {!delivery && inv.includeTerms && (
              <>
                <b className="text-[9pt]">Design Terms:</b>
                {slots?.designTerms ?? (
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {texts.designTerms.map((d, k) => (
                      <li key={k}>
                        <b>{d.label}:</b> {d.text}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {slots?.notes ??
              (inv.notes && (
                <p className="mt-2">
                  <b>Notes:</b> {inv.notes}
                </p>
              ))}
          </div>
          {!delivery && (
            <div className="w-[62mm] shrink-0 space-y-1">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-num">{money(t.subtotal, cur)}</span>
              </div>
              <div className="flex justify-between">
                {slots?.discountLabel ?? (
                  <span>Discount ({inv.discount || 0}%)</span>
                )}
                <span className="font-num">
                  {t.discountAmt
                    ? "−" + money(t.discountAmt, cur)
                    : money(0, cur)}
                </span>
              </div>
              <div className="border-t border-[#bbb] pt-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[9pt] font-semibold">Grand Total</div>
                  {kind === "Invoice" && (
                    <span className="rounded border border-[#bbb] px-1.5 py-0.5 text-[7pt] font-semibold uppercase tracking-wide text-[#444]">
                      {v.paymentStatusLabel}
                    </span>
                  )}
                </div>
                <div className="font-num text-[20pt] font-extrabold leading-tight">
                  {money(t.total, cur)}
                </div>
              </div>
              {kind === "Invoice" &&
                (v.totalPaid > 0.005 ||
                  inv.paymentMode === "pay-upon-completion") && (
                  <div className="mt-1 space-y-0.5 border-t border-[#ddd] pt-1.5 text-[8pt]">
                    {v.totalPaid > 0.005 && (
                      <>
                        <div className="flex justify-between text-[#248A3D]">
                          <span>Paid ({v.paidPct}%)</span>
                          <b className="font-num">−{money(v.totalPaid, cur)}</b>
                        </div>
                        <div className="flex justify-between font-semibold">
                          <span>Remaining balance</span>
                          <span className="font-num">
                            {money(v.remainingBalance, cur)}
                          </span>
                        </div>
                      </>
                    )}
                    {inv.paymentMode === "pay-upon-completion" &&
                      v.remainingBalance > 0.005 && (
                        <div className="text-[7.5pt] italic grey">
                          Payment due upon completion &amp; client approval.
                        </div>
                      )}
                  </div>
                )}
              {inv.showSchedule && v.totalPaid <= 0.005 && (
                <div className="text-[8pt] grey">
                  {(() => {
                    const split = splitDeposit(t.total, cur);
                    return (
                      <>
                        <div className="flex justify-between">
                          <span>50% deposit</span>
                          <span className="font-num">
                            {money(split.deposit, cur)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>50% balance</span>
                          <span className="font-num">
                            {money(split.balance, cur)}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
        {delivery && <DocumentSignatures inv={inv} db={db} />}
      </div>

      {!delivery && (
        <div className="paper">
          <div className="flex flex-1 gap-10">
            <div className="flex flex-1 flex-col">
              {inv.includeRates && (
                <>
                  <b className="text-[11pt]">Extra Service Rates</b>
                  <p className="grey text-[8pt]">
                    All extra services are subject to client pre-approval before
                    work proceeds.
                  </p>
                  {slots?.extraRates ?? (
                    <div className="mt-3 space-y-2.5">
                      {texts.extraRates.map((r, k) => (
                        <div key={k} className="flex justify-between gap-3">
                          <div>
                            <b>{r.label}</b>
                            <div className="grey text-[8pt]">{r.detail}</div>
                          </div>
                          <b className="font-num shrink-0">{r.price}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {slots?.thankYou ?? (
                <p className="mx-auto mt-12 max-w-[75mm] text-center italic">
                  {texts.thankYou}
                </p>
              )}
            </div>
            <div className="flex flex-1 flex-col">
              <b className="text-[11pt]">Payment Terms:</b>
              {slots?.paymentTerms ?? (
                <ul className="mt-1 list-disc pl-4">
                  {texts.paymentTerms.map((pt, k) => (
                    <li key={k}>{pt}</li>
                  ))}
                </ul>
              )}
              <b className="mt-6 text-[11pt]">Payment Info:</b>
              <div className="mt-1 flex justify-between gap-3">
                <div className="space-y-0.5">
                  <div>We accept payment by cash / KHQR</div>
                  <div>
                    Account ABA number: <b>{s.abaNumber || "—"}</b>
                  </div>
                  <div>
                    A/C Name: <b>{s.abaName}</b>
                  </div>
                </div>
                <div className="shrink-0 text-center">
                  <KHQRCard
                    paper
                    bakongAccountId={s.bakongAccountId}
                    merchantName={
                      s.bakongMerchantName || s.abaName || s.businessName
                    }
                    merchantCity={s.bakongCity || "Phnom Penh"}
                    currency={inv.currency}
                    amount={
                      kind === "Invoice"
                        ? v.balance > 0.005
                          ? v.balance
                          : v.total
                        : undefined
                    }
                    billNumber={kind === "Invoice" ? inv.no : undefined}
                    fallbackImage={s.khqr}
                  />
                  {s.bakongAccountId && (
                    <div className="mt-1 text-[7pt] grey">
                      {s.bakongAccountId}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex-1" />
            </div>
          </div>
          <DocumentSignatures inv={inv} db={db} />
        </div>
      )}
    </>
  );
}
