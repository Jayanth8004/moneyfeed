import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";

function unavailable() {
  return Response.json(
    { error: "Authentication is not configured yet." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

async function handle(request: Request, method: "GET" | "POST") {
  try {
    const auth = getAuth();
    if (!auth) return unavailable();
    const handlers = toNextJsHandler(auth);
    return method === "GET" ? await handlers.GET(request) : await handlers.POST(request);
  } catch (error) {
    console.error("Moneyfeed authentication request failed", {
      method,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return Response.json(
      { error: "Authentication is temporarily unavailable." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export const GET = (request: Request) => handle(request, "GET");
export const POST = (request: Request) => handle(request, "POST");
