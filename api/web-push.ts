import { handleWebPushRequest } from "../src/lib/web-push-server";

export const config = {
  maxDuration: 15,
};

export async function GET(request: Request): Promise<Response> {
  return handleWebPushRequest(request, process.env);
}

export async function POST(request: Request): Promise<Response> {
  return handleWebPushRequest(request, process.env);
}
