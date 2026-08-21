const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:3001";

export type LogMessage = {
  type: "info" | "success" | "error" | "warning" | "agent" | "complete";
  message?: string;
  timestamp?: string;
  error?: string;
  errorCode?: string;
  success?: boolean;
  testFiles?: string[];
};

type StartTestRequest = {
  url: string;
  schema?: string;
};

type CompletionMessage = LogMessage & {
  type: "complete";
  success: boolean;
};

export function startTestGeneration(
  request: StartTestRequest,
  onLog: (log: LogMessage) => void,
  onComplete: (result: CompletionMessage) => void,
  onError: (error: Error) => void,
): () => void {
  const controller = new AbortController();

  void (async () => {
    try {
      const response = await fetch(`${API_URL}/api/start-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || `Agent request failed with status ${response.status}.`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          const data = event
            .split("\n")
            .find(line => line.startsWith("data:"))
            ?.slice(5)
            .trim();
          if (!data) continue;

          const message = JSON.parse(data) as LogMessage;
          if (message.type === "complete") {
            onComplete(message as CompletionMessage);
          } else if (message.type === "error" && message.error) {
            onLog(message);
          } else {
            onLog(message);
          }
        }

        if (done) break;
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      onError(error instanceof Error ? error : new Error("Unexpected agent request error."));
    }
  })();

  return () => controller.abort();
}
