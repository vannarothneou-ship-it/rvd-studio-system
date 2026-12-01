import { handleCalendarIcsRequest } from "../src/lib/ics-endpoint";

export async function GET(request: Request): Promise<Response> {
  return handleCalendarIcsRequest(request);
}
