import { useUser } from "@clerk/expo";
import { useSupabase } from "./use-supabase";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AgentProgress, runAgentTurn } from "@/lib/services/agent";
import { ChatMessage } from "@/lib/services/openrouter";
import { Project, saveScript } from "@/lib/services/projects";
import { addExchange, Message } from "@/lib/services/messages";
import { plainText } from "@/lib/script-guards";
import { queryKeys } from "@/lib/query/keys";
import { logUsage } from "@/lib/services/usage";

export type ChatBubble = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

// Enough recent chat for the model to follow along; the current script is always in its prompt
const HISTORY_LIMIT = 20;

// The brief is always shown at the top, so the first request (the brief itself) isn't repeated as a bubble
function toBubbles(messages: Message[], brief: string): ChatBubble[] {
  return (
    messages
      .filter(
        (message, index) =>
          !(
            index === 0 &&
            message.role === "user" &&
            message.content === brief
          ),
      )
      // Replies saved before Markdown was stripped still have it
      .map((message) => ({
        id: message.id,
        role: message.role,
        text:
          message.role === "assistant"
            ? plainText(message.content)
            : message.content,
      }))
  );
}

export function useAgent(project: Project, saved: Message[]) {
  const { user } = useUser();
  const supabase = useSupabase();
  const queryClient = useQueryClient();

  const [bubbles, setBubbles] = useState(() => toBubbles(saved, project.brief));
  const [history, setHistory] = useState<ChatMessage[]>(() =>
    saved.map((message) => ({
      role: message.role,
      content: message.content,
    })),
  );
  const [progress, setProgress] = useState<AgentProgress | null>(null);
  // When the current turn started; the first turn starts as soon as the screen opens
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [model, setModel] = useState<string | null>(null);

  const turn = useMutation({
    mutationFn: (message: string) =>
      runAgentTurn({
        project,
        history: history.slice(-HISTORY_LIMIT),
        message,
        onProgress: setProgress,
        saveDraft: async (draft) => {
          const updated = await saveScript(supabase, project.id, draft);
          // Show the new draft right away, and refresh the Library and Home's Recent
          queryClient.setQueryData(
            queryKeys.project(user?.id, project.id),
            updated,
          );
          queryClient.invalidateQueries({
            queryKey: queryKeys.library(user?.id),
          });
          return updated;
        },
      }),

    onSuccess: ({ reply, model: answeredBy, cost, saved }, message) => {
      // Only if you've moved on from this chat; the title may have just been set by the new draft

      setModel(answeredBy);
      setHistory((previous) => [
        ...previous,
        { role: "user", content: message },
        { role: "assistant", content: reply },
      ]);
      setBubbles((previous) => [
        ...previous,
        { id: `reply-${Date.now()}`, role: "assistant", text: reply },
      ]);
      if (!user) return;
      // Saved after the turn succeeds; the cache is updated too, so reopening shows it straight away
      addExchange(supabase, user.id, project.id, { request: message, reply })
        .then((rows) =>
          queryClient.setQueryData<Message[]>(
            queryKeys.messages(user.id, project.id),
            (old) => [...(old ?? []), ...rows],
          ),
        )
        .catch(() => {});
      // Agent calls are logged for the cost on screen; only recordings count toward the daily limit
      logUsage(supabase, user.id, {
        kind: "CHAT",
        model: answeredBy,
        cost_usd: cost,
      })
        .then(() =>
          queryClient.invalidateQueries({
            queryKey: queryKeys.usageMonth(user.id),
          }),
        )
        .catch(() => {});
    },

    onSettled: () => setProgress(null),
  });

  const { mutate } = turn;

  const send = (text: string, { showBubble = true } = {}) => {
    if (showBubble)
      setBubbles((previous) => [
        ...previous,
        { id: `request-${Date.now()}`, role: "user", text },
      ]);
    setStartedAt(Date.now());
    mutate(text);
  };

  // A new project: write the first draft from the brief. The ref stops a second start when React
  // runs effects twice in development.
  const started = useRef(false);
  const fresh = project.revision === 0 && !project.script && saved.length === 0;
  useEffect(() => {
    if (started.current || !fresh) return;
    started.current = true;
    mutate(project.brief);
  }, [fresh, mutate, project.brief]);

  return {
    bubbles,
    // The brief is already on screen, so it isn't repeated as a bubble
    send,
    retry: () => turn.variables && send(turn.variables, { showBubble: false }),
    dismissError: () => turn.reset(),
    working: turn.isPending,
    error: turn.error,
    progress,
    startedAt,
    model,
  };
}
