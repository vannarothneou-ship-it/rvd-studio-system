import { handleAiRequest } from "../src/ai/server";

export const config = {
  maxDuration: 30,
};

export async function POST(request: Request): Promise<Response> {
  return handleAiRequest(request, process.env);
}
