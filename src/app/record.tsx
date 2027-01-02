import { Chip } from "@/components/chip";
import { VoicePicker } from "@/components/voice-picker";
import { useProjectQuery } from "@/hooks/queries/use-projects-query";
import { useUsageQuery } from "@/hooks/queries/use-usage-query";
import { usePlan } from "@/hooks/use-plan";
import { useSupabase } from "@/hooks/use-supabase";
import { useUpgrade } from "@/hooks/use-upgrade";
import { messageFor } from "@/lib/errors";
import { PLAN_LIMITS } from "@/lib/plans";
import { queryKeys } from "@/lib/query/keys";
import { estimateSeconds } from "@/lib/script-guards";
import { startGeneration } from "@/lib/services/generations";
import { approveProject } from "@/lib/services/projects";
import { SPEEDS, useStudioStore } from "@/store/studio-store";
import { useUser } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

export default function Record() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const { user } = useUser();
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const { pro } = usePlan();
  const upgrade = useUpgrade();
  const { data: project } = useProjectQuery(projectId);
  const usage = useUsageQuery();
  const { voice, speed, setSpeed } = useStudioStore();

  const record = () => {
    if (!project || !user) return;
    if (usage.data && usage.data.left <= 0) {
      Alert.alert(
        "That's this month's limit",
        pro
          ? "You've used all of this month's voice-overs. More on the 1st."
          : `Free includes ${PLAN_LIMITS.free.monthlyVoiceOvers} voice-overs a month. Pro has ${PLAN_LIMITS.pro.monthlyVoiceOvers}.`,
        pro
          ? [{ text: "OK" }]
          : [
              { text: "Not now", style: "cancel" },
              { text: "See Pro", onPress: () => upgrade.mutate() },
            ],
      );
      return;
    }
    start.mutate();
  };

  // Approves the script, then adds the recording's row; the Generating screen records it
  const start = useMutation({
    mutationFn: async () => {
      const current = project!;
      await approveProject(supabase, current.id);
      // Each recording keeps its own copy of the script, so later edits don't change what this clip says
      return startGeneration(supabase, user!.id, {
        projectId: current.id,
        voice,
        script: current.script,
      });
    },
    onSuccess: (generation) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects(user?.id) });
      // Closes the sheet for now (the Generating screen comes in step 6)
           router.replace({
        pathname: "/generation/[id]",
        params: { id: generation.id, start: "1" },
      });
    },
    onError: (error) =>
      Alert.alert("Couldn't start recording", messageFor(error)),
  });

  if (!project) {
    return (
      <View className="items-center py-16 bg-card">
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View className="gap-4 px-5 pb-10 mb-10 bg-card pt-7 ">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[22px] font-extrabold text-ink">
          Record this script
        </Text>
        <Text className="text-[13px] text-muted">
          v{project.revision} · {project.word_count} words
        </Text>
      </View>

      <View className="gap-2">
        <Text className="text-[13px] text-muted">Voice</Text>
        {/* The voice picker goes here (next step) */}
        <VoicePicker />
      </View>

      <View className="gap-2">
        <Text className="text-[13px] text-muted">Speed</Text>
        <View className="flex-row flex-wrap gap-2">
          {SPEEDS.map((item) => (
            <Chip
              key={item}
              label={`${item}x`}
              selected={speed === item}
              onPress={() => setSpeed(item)}
            />
          ))}
        </View>
      </View>

      <View className="flex-row justify-between">
        <Text className="text-[13px] text-muted">
          About {Math.round(estimateSeconds(project.word_count) / speed)}s long
        </Text>
        <Text className="text-[13px] text-muted">
          {usage.data ? `Uses 1 of ${usage.data.left} left this month` : ""}
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={record}
        disabled={start.isPending}
        className="h-[54px] flex-row items-center justify-center gap-2.5 rounded-2xl bg-danger active:opacity-80"
      >
        {start.isPending ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <>
            <View className="w-3 h-3 bg-white rounded-full" />
            <Text className="text-base font-extrabold text-white">
              record voice-over
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
}
