import { cachedAudio, saveAudio } from "@/lib/audio-cache";
import { useClipPlayer } from "./use-clip-player";
import { findLibraryVoice, previewLine, PREVIEW_LINE } from "@/lib/voices";
import { createSpeech } from "@/lib/services/openrouter";

export function useVoicePreview() {
  const clips = useClipPlayer();

  const load = async (voiceId: string) => {
    const voice = findLibraryVoice(voiceId);
    const input = voice ? previewLine(voice) : PREVIEW_LINE;

    // Mã ngắn tính từ câu nghe thử: đổi câu thì tạo file mới
    const hash = [...input].reduce(
      (h, c) => (h * 31 + c.charCodeAt(0)) >>> 0,
      0,
    );
    const key = `preview-${voiceId}-${hash}`;

    const cached = cachedAudio(key);
    if (cached) return cached;
    const { audio } = await createSpeech({ input, voice: voiceId });
    return saveAudio(key, audio);
  };

  return {
    ...clips,
    toggle: (voiceId: string) => clips.toggle(voiceId, () => load(voiceId)),
  };
}

// import { cachedAudio, saveAudio } from "@/lib/audio-cache";
// import { useClipPlayer } from "./use-clip-player";
// import { PREVIEW_LINE } from "@/lib/voices";
// import { createSpeech } from "@/lib/services/openrouter";

// export function useVoicePreview() {
//   const clips = useClipPlayer();

//   const load = async (voiceId: string) => {
//     const cached = cachedAudio(`preview-${voiceId}`);
//     if (cached) return cached;
//     const { audio } = await createSpeech({
//       input: PREVIEW_LINE,
//       voice: voiceId,
//     });
//     return saveAudio(`preview-${voiceId}`, audio);
//   };

//   return {
//     ...clips,
//     toggle: (voiceId: string) => clips.toggle(voiceId, () => load(voiceId)),
//   };
// }
