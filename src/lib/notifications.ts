import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";

// Local notifications only (no push server): the app itself posts one when Timbo finishes a script or a
// voice-over finishes recording. In Expo Go on Android, creating our own channel can fail, so
// notifications there use the fallback channel. Use a development build to test the real channel.
//
// The work runs on the phone, so iOS pauses it a few seconds after Timbr leaves the screen. In practice
// they tell you when something finishes while you're on another tab or screen of the app.

const CHANNEL_ID = "results";

// Shown as a banner even while the app is open: we only send one when you aren't looking at the result
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// What's on screen right now ("project:<id>" in Studio, "generation:<id>" in the player), so a result
// you're already watching doesn't also send a notification
let watching: string | null = null;

export function watch(key: string) {
  watching = key;
  return () => {
    if (watching === key) watching = null;
  };
}

// Android 13+ only shows the permission prompt once a channel exists
async function createChannel() {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Scripts and voice-overs",
      // Exported through a re-export the lint rule can't follow; TypeScript checks it
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
    });
  } catch (error) {
    // Don't let this block the permission request
    console.warn("Could not create the notification channel:", error);
  }
}

// Asks once, the first time Timbo starts writing or a recording starts. After a "no", the phone's
// Settings app is the only way to turn them on (Timbr's Settings links there).
export async function askForNotifications() {
  await createChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function notificationsEnabled() {
  return (await Notifications.getPermissionsAsync()).granted;
}

// `data` says where tapping it goes: a project's chat in Studio, or a voice-over's player
export type NotificationTarget = { projectId: string } | { generationId: string };

export async function notify({
  key,
  title,
  body,
  target,
}: {
  key: string;
  title: string;
  body: string;
  target: NotificationTarget;
}) {
  if (AppState.currentState === "active" && watching === key) return;
  if (!(await notificationsEnabled())) return;
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: target },
    // On Android, a trigger with only a channelId sends right away on that channel
    trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
  });
}