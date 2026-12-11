import { AssistantWorkspace } from "@frontend/components/assistant-workspace";

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string | string[]; mode?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialSymbol = typeof params.symbol === "string" ? params.symbol.trim().toUpperCase() : undefined;
  const initialMode = params.mode === "chat" ? "chat" : "agents";
  return <AssistantWorkspace initialSymbol={initialSymbol} initialMode={initialMode} />;
}
