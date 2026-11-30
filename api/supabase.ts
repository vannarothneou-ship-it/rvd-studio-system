import { handleSupabaseRequest } from "../src/lib/supabase-server";

export const config = {
  maxDuration: 30,
};

export async function GET(request: Request): Promise<Response> {
  return handleSupabaseRequest(request, process.env);
}

export async function POST(request: Request): Promise<Response> {
  return handleSupabaseRequest(request, process.env);
}
