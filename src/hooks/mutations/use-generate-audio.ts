import { createSpeech, speechModelFor } from "@/lib/services/openrouter";
import { useStudioStore } from "@/store/studio-store";
import { useUser } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePlan } from "../use-plan";
import { useSupabase } from "../use-supabase";
import {
  GenerationWithProject,
  updateGeneration,
  uploadAudio,
} from "@/lib/services/generations";
import { saveAudio } from "@/lib/audio-cache";
import { logUsage } from "@/lib/services/usage";
import { queryKeys } from "@/lib/query/keys";

// Fish returns 128 kbps MP3, so the file size gives the length without decoding it
const MP3_BYTES_PER_SECOND = 128_000 / 8;

// Fish's MP3s are bare frames with no header, so clips join by putting their bytes one after another
function joinMp3(parts: ArrayBuffer[]) {
  const joined = new Uint8Array(
    parts.reduce((total, part) => total + part.byteLength, 0),
  );
  let offset = 0;
  for (const part of parts) {
    joined.set(new Uint8Array(part), offset);
    offset += part.byteLength;
  }
  return joined.buffer;
}

// Fish picks its own pauses and its [break] tags barely lengthen them (0.4s with or without, measured
// 4 Dec), so a one-voice script is recorded a sentence at a time with real silence between sentences
const SENTENCE_PAUSE_SECONDS = 0.7;
// Between dialogue lines, so one speaker doesn't start the instant the other stops
const SPEAKER_PAUSE_SECONDS = 0.6;

// Silent MP3 frames in Fish's format (MPEG-1 Layer III, 128 kbps, 44.1 kHz, mono): a frame header
// followed by zeros decodes as 1152 samples of silence
function silence(seconds: number) {
  const frameBytes = 417;
  const frames = Math.round((seconds * 44_100) / 1152);
  const bytes = new Uint8Array(frameBytes * frames);
  for (let frame = 0; frame < frames; frame++)
    bytes.set([0xff, 0xfb, 0x90, 0xc4], frame * frameBytes);
  return bytes.buffer;
}

// "Hi there. [excited] Ready?" → ["Hi there.", "[excited] Ready?"]. Ends at . ! ? or the Hindi ।
export function splitSentences(script: string) {
  return (script.match(/[^.!?।]+(?:[.!?।]+["'”’)]*|$)/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function useGenerateAudio() {
  const { user } = useUser();
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const speed = useStudioStore((state) => state.speed);
  const { pro } = usePlan();
  const model = speechModelFor(pro);

  return useMutation({
    mutationFn: async (generation: GenerationWithProject) => {
      await updateGeneration(supabase, generation.id, {
        status: "RUNNING",
        error: null,
      });
      const parts = await Promise.all(
        splitSentences(generation.script).map((text) =>
          createSpeech({
            input: text,
            voice: generation.voice,
            speed,
            model,
          }),
        ),
      );
      const pause = silence(SENTENCE_PAUSE_SECONDS);
      const audio = joinMp3(
        parts.flatMap((part, index) =>
          index ? [pause, part.audio] : [part.audio],
        ),
      );
      await saveAudio(`generation-${generation.id}`, audio);
      const path = await uploadAudio(supabase, user!.id, generation.id, audio);

      await updateGeneration(supabase, generation.id, {
        status: "DONE",
        model,
        generation_id: parts[0]?.generationId ?? null,
        cost_usd: 0,
        seconds: Math.round(audio.byteLength / MP3_BYTES_PER_SECOND),
        audio_path: path,
      });
      await logUsage(supabase, user!.id, {
        kind: "TTS",
        model,
        cost_usd: 0,
      });
    },
    onError: (error, generation) =>
      updateGeneration(supabase, generation.id, {
        status: "FAILED",
        error: error instanceof Error ? error.message : String(error),
      }).catch(() => {}),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["generations", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["usage", user?.id] }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.projects(user?.id),
        }),
      ]),
  });
}
