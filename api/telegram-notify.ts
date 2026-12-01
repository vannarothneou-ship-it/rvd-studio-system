import { handleTelegramNotifyRequest } from "../src/lib/telegram-notify";

export const config = {
  maxDuration: 15,
};

export async function GET(request: Request): Promise<Response> {
  return handleTelegramNotifyRequest(request, process.env);
}

export async function POST(request: Request): Promise<Response> {
  return handleTelegramNotifyRequest(request, process.env);
}
