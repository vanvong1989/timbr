import { Timbo } from "@/components/timbo";
import colors from "@/constants/colors";
import { useCreateProject } from "@/hooks/mutations/use-project-mutations";
import {
  useMessagesQuery,
  useProjectQuery,
} from "@/hooks/queries/use-projects-query";
import { useAgent } from "@/hooks/use-agent";
import { usePlan } from "@/hooks/use-plan";
import { messageFor } from "@/lib/errors";
import { queryKeys } from "@/lib/query/keys";
import { estimateSeconds, wordBudget } from "@/lib/script-guards";
import { Message } from "@/lib/services/messages";
import { AGENT_MODELS, modelLabel } from "@/lib/services/openrouter";
import { type Project, titleFromBrief } from "@/lib/services/projects";
import { useStudioStore } from "@/store/studio-store";
import { useUser } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  ComponentRef,
  Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "react-native-screens/experimental";

const userBubble =
  "max-w-[86%] self-end overflow-hidden rounded-[18px] rounded-br-md bg-button px-[13px] py-2.5 text-[15px] leading-5 text-on-button";
const agentBubble =
  "max-w-[86%] self-start overflow-hidden rounded-[18px] rounded-bl-md border border-line bg-card px-[13px] py-2.5 text-[15px] leading-5 text-ink";
const tag =
  "overflow-hidden rounded-tag bg-accent-soft px-2 py-[3px] text-xs font-bold text-accent";
const okTag =
  "overflow-hidden rounded-tag bg-ok-soft px-2 py-[3px] text-xs font-bold text-ok";

function useElapsed(since: number, active: boolean) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return Math.max(0, Math.round((now - since) / 1000));
}

// The script with its [delivery tags] in the accent colour
function ScriptText({ script }: { script: string }) {
  return (
    <Text className="text-[15px] leading-[22px] text-ink">
      {script.split(/(\[[^\]]+\])/g).map((part, index) =>
        part.startsWith("[") ? (
          <Text key={index} className="font-bold text-accent">
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}

function ScriptCard({ project }: { project: Project }) {
  const budget = wordBudget(project.target_seconds);
  // The bar runs to 15% over the budget; the marker is the budget itself
  const scale = budget * 1.15;
  const over = project.word_count > budget;

  return (
    <View className="gap-2.5 rounded-card border border-line bg-card p-3.5">
      <View className="flex-row items-center justify-between">
        <Text className="text-base font-bold text-ink">
          Draft v{project.revision}
        </Text>
        <Text className={project.status === "APPROVED" ? okTag : tag}>
          {project.status === "APPROVED" ? "Approved" : "Saved"}
        </Text>
      </View>
      <ScriptText script={project.script} />

      <View className="gap-1.5">
        <View className="flex-row justify-between">
          <Text className="text-[13px] text-muted">Length</Text>
          <Text className="text-[13px] text-muted">
            About {estimateSeconds(project.word_count)}s of{" "}
            {project.target_seconds}s · {project.word_count} words
          </Text>
        </View>
        <View className="h-[7px] rounded bg-line">
          <View
            className={`absolute inset-y-0 left-0 rounded ${over ? "bg-warn" : "bg-ok"}`}
            style={{
              width: `${Math.min(project.word_count / scale, 1) * 100}%`,
            }}
          />
          <View
            className="absolute -bottom-[3px] -top-[3px] w-0.5 bg-ink"
            style={{ left: `${(budget / scale) * 100}%` }}
          />
        </View>
      </View>
    </View>
  );
}

function StudioHeader({
  model,
  onNewChat,
}: {
  model?: string | null;
  onNewChat?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { pro } = usePlan();

  return (
    <View
      className="flex-row items-center justify-between px-5 pb-3"
      style={{ paddingTop: insets.top + 12 }}
    >
      <Text className="text-[26px] font-extrabold tracking-[-0.3px] text-ink">
        Studio
      </Text>
      <View className="flex-row items-center gap-3">
        {/* The plan and the model go here */}

        <Text className={tag}>
          {pro ? "Pro" : "Free"} · {modelLabel(model ?? AGENT_MODELS[0])}
        </Text>

        {onNewChat && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={onNewChat}
            hitSlop={8}
            className="items-center justify-center rounded-full h-9 w-9 bg-accent-soft active:opacity-80"
          >
            <SymbolView
              name={{ ios: "square.and.pencil", android: "edit_square" }}
              size={17}
              tintColor={colors.accent}
            />
          </Pressable>
        )}
      </View>
    </View>
  );
}

type ComposerProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  working: boolean;
  placeholder: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
};

function Composer({
  value,
  onChangeText,
  onSend,
  working,
  placeholder,
  inputRef,
}: ComposerProps) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    // iOS fires the "will" events in step with the keyboard animation; Android only has "did"
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    // The native safe area's bottom inset includes the tab bar, so the input sits right above it.
    // While the keyboard is open it covers the tab bar, so that inset is dropped.
    // This SafeAreaView defaults to flex: 1, which made it take half the screen, hence flex: 0.
    <SafeAreaView
      //edges={{ bottom: !keyboardOpen }}
      edges={{ bottom: Platform.OS === "ios" && !keyboardOpen }}
      style={{ flex: 0, paddingHorizontal: 16 }}
    >
      <View className="mb-2 min-h-[52px] flex-row items-center gap-2 rounded-card border border-line bg-card py-1.5 pl-4 pr-2">
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          editable={!working}
          className="max-h-[110px] flex-1 text-[15px] tracking-normal text-ink"
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={onSend}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          onPress={onSend}
          disabled={working}
          className="items-center justify-center h-9 w-9 rounded-xl bg-accent-soft active:opacity-80"
        >
          {working ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <SymbolView
              name={{ ios: "arrow.up", android: "arrow_upward" }}
              size={18}
              tintColor={colors.accent}
            />
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function secondsFrom(idea: string) {
  const match = idea.match(/(\d+)\s*(s|sec|secs|second|seconds)\b/i);
  const seconds = match ? parseInt(match[1], 10) : 30;
  return Math.min(Math.max(seconds, 10), 120);
}

function EmptyStudio() {
  const [idea, setIdea] = useState("");
  const createProject = useCreateProject();

  const start = () => {
    const brief = idea.trim();
    if (!brief || createProject.isPending) return;
    createProject.mutate(
      {
        title: titleFromBrief(brief),
        brief,
        format: "SHORT",
        target_seconds: secondsFrom(brief),
      },
      {
        // Opening the project starts the agent on it
        onSuccess: (project) => {
          setIdea("");
          useStudioStore.getState().setProjectId(project.id);
          useStudioStore.getState().markSeen();
        },
        onError: (error) =>
          Alert.alert("Couldn't start the voice-over", messageFor(error)),
      },
    );
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StudioHeader />
      <ScrollView
        contentContainerClassName="gap-3 px-4 pb-4"
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center gap-3">
          <Timbo state="idle" size={46} />
          <Text className={agentBubble}>
            Hi, I&apos;m Timbo. Tell me what to voice, like &quot;a 30s Short on
            why cats sleep so much&quot;, and I&apos;ll write the script.
          </Text>
        </View>
      </ScrollView>
      <Composer
        value={idea}
        onChangeText={setIdea}
        onSend={start}
        working={createProject.isPending}
        placeholder="Describe your video idea…"
      />
    </KeyboardAvoidingView>
  );
}

function StudioSession({
  project,
  messages,
}: {
  project: Project;
  messages: Message[];
}) {
  const agent = useAgent(project, messages);
  const [message, setMessage] = useState("");
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const send = () => {
    const text = message.trim();
    if (!text || agent.working) return;
    agent.send(text);
    setMessage("");
  };

  const lastReply = agent.bubbles
    .map((bubble) => bubble.role)
    .lastIndexOf("assistant");
  const answered = agent.bubbles.slice(0, lastReply + 1);
  const pending = agent.bubbles.slice(lastReply + 1);

  const elapsed = useElapsed(agent.startedAt, agent.working);
  const busy = agent.error && /busy|free requests/i.test(agent.error.message);

  const stepCount = agent.progress?.steps.length ?? 0;

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* The project stays saved (Home -> Drafts, Library); this just
    clears the Studio for a new idea */}
      <StudioHeader />

      <ScrollView
        ref={scroll}
        onContentSizeChange={() =>
          scroll.current?.scrollToEnd({ animated: true })
        }
        contentContainerClassName="gap-3 px-4 pb-4"
        keyboardShouldPersistTaps="handled"
      >
        <Text className={userBubble}>{project.brief}</Text>

        {answered.map((bubble) => (
          <Text
            key={bubble.id}
            className={bubble.role === "user" ? userBubble : agentBubble}
          >
            {bubble.text}
          </Text>
        ))}

        {/* The script card goes here */}
        {!!project.script && <ScriptCard project={project} />}

        {/* The chat, then Timbo's progress or an error */}
        {!!project.script && !agent.working && !agent.error && (
          <View className="flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              onPress={() => input.current?.focus()}
              className="h-[50px] flex-1 items-center justify-center rounded-button bg-accent-soft active:opacity-80"
            >
              <Text className="text-base font-bold text-accent">Revise</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/record",
                  params: { projectId: project.id },
                })
              }
              className="h-[50px] flex-[1.4] items-center justify-center rounded-button bg-button active:opacity-80"
            >
              <Text className="text-base font-bold text-on-button">
                Approve and record
              </Text>
            </Pressable>
          </View>
        )}
        {/* What you've sent since Timbo's last reply, then his progress or the error */}
        {pending.map((bubble) => (
          <Text key={bubble.id} className={userBubble}>
            {bubble.text}
          </Text>
        ))}
        {agent.working && (
          <>
            <View className="flex-row items-center gap-3">
              <Timbo state="thinking" size={46} />
              <View>
                <Text className="text-base font-bold text-ink">
                  Working on it
                </Text>
                <Text className="text-[13px] text-muted">
                  {stepCount
                    ? `${stepCount} ${stepCount === 1 ? "step" : "steps"} · `
                    : ""}
                  {elapsed}s
                </Text>
              </View>
            </View>
            <View className="ml-[22px] gap-2 border-l border-dashed border-line py-0.5 pl-2.5">
              {agent.progress?.steps.map((step, index) => (
                <View key={index} className="flex-row items-center gap-[9px]">
                  <View
                    className={`h-2 w-2 rounded-full ${step.state === "warn" ? "bg-warn" : "bg-ok"}`}
                  />
                  <Text className="text-sm text-muted">{step.label}</Text>
                </View>
              ))}
              {agent.progress?.running && (
                <View className="flex-row items-center gap-[9px]">
                  <View
                    className="w-2 h-2 rounded-full bg-accent"
                    style={{ boxShadow: `0 0 0 4px ${colors["accent-soft"]}` }}
                  />
                  <Text className="text-sm text-muted">
                    {agent.progress.running}
                  </Text>
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
      <Composer
        inputRef={input}
        value={message}
        onChangeText={setMessage}
        onSend={send}
        working={false}
        placeholder="Ask for changes..."
      />
    </KeyboardAvoidingView>
  );
}

export default function Studio() {
  // Opened from New voice-over, Home, the Library or the player, or started right here from the empty chat.
  // Kept in the studio store, so a draft is still open after visiting another tab.
  const projectId = useStudioStore((state) => state.projectId) ?? undefined;
  const { user } = useUser();
  const queryClient = useQueryClient();

  // Wait for the saved chat too, so it's on screen when the project opens

  // Coming back to the tab: a draft carries on, anything approved or recorded starts a new chat.
  // A project just opened from another screen is always shown, whatever its status.
  useFocusEffect(
    useCallback(() => {
      const studio = useStudioStore.getState();
      if (!studio.projectId) return;
      if (studio.justOpened) {
        studio.markSeen();
        return;
      }
      const open = queryClient.getQueryData<Project>(
        queryKeys.project(user?.id, studio.projectId),
      );
      if (open && open.status !== "DRAFT") studio.setProjectId(null);
    }, [queryClient, user?.id]),
  );

  const { data: project, isLoading } = useProjectQuery(projectId);
  const messages = useMessagesQuery(projectId);

  // Wait for the saved chat too, so it's on screen when the project opens
  if (project && !messages.isLoading) {
    // A new key resets the chat when another project opens
    return (
      <StudioSession
        key={project.id}
        project={project}
        messages={messages.data ?? []}
      />
    );
  }

  if (isLoading || messages.isLoading) {
    return (
      <View className="items-center justify-center flex-1 bg-background">
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  return <EmptyStudio />;
}
