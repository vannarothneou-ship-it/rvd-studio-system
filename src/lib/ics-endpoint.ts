import { buildKhHolidaysSubscriptionIcs } from "@/lib/ics";

export function handleCalendarIcsRequest(request: Request): Response {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const kh = url.searchParams.get("kh") !== "0";
  const sel = url.searchParams.get("sel") !== "0";
  const popular = url.searchParams.get("popular") === "1";

  const ics = buildKhHolidaysSubscriptionIcs({
    includeKhHolidays: kh,
    includeThngaiSel: sel,
    includePopularDays: popular,
  });

  return new Response(request.method === "HEAD" ? null : ics, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="rothvan-cambodia-holidays.ics"',
      "cache-control": "public, max-age=3600",
    },
  });
}
