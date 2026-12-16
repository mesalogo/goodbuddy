import { useEffect, useRef, useState, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { AppNotificationInput } from "./notifications";
import {
  describeSpeechRecognitionError,
  getSpeechRecognitionConstructor,
  prepareSpeechRecognition,
  startPcmRecording,
  type PcmRecording,
} from "./speech-recognition";
import { transcribeSpeechWithProgress, speechTranscriptionStore } from "./speech-transcription-store";

export type VoiceInputDependencies = {
  activeId: string;
  notify: (notification: AppNotificationInput) => void;
  /** Writes into the active conversation's draft. */
  setInput: (update: SetStateAction<string>) => void;
  setConversationInput: (conversationId: string, update: SetStateAction<string>) => void;
};

/**
 * Composer voice input: local recording plus GoodBuddy transcription, or the
 * browser's speech recognition when the speech service is unavailable. The
 * transcript goes to the conversation that started the recording.
 */
export function useVoiceInput({
  activeId,
  notify,
  setInput,
  setConversationInput,
}: VoiceInputDependencies): {
  voiceListening: boolean;
  voiceRecording: boolean;
  toggleVoiceInput: () => void;
} {
  const { t } = useTranslation("app");
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const voiceRecordingRef = useRef<PcmRecording | undefined>(undefined);
  const voiceRequestIdRef = useRef<string | undefined>(undefined);
  const voiceStartingRef = useRef(false);
  const voiceDisposedRef = useRef(false);

  useEffect(() => {
    voiceDisposedRef.current = false;
    return () => {
      voiceDisposedRef.current = true;
      voiceRecordingRef.current?.cancel();
      const requestId = voiceRequestIdRef.current;
      if (requestId) {
        speechTranscriptionStore.clear(requestId);
        voiceRequestIdRef.current = undefined;
        void window.goodbuddy.speech?.cancel(requestId);
      }
    };
  }, []);

  const startWebSpeechInput = async (): Promise<void> => {
    const SpeechRecognition = getSpeechRecognitionConstructor(window);
    if (!SpeechRecognition) {
      notify({
        tone: "info",
        message: t("composer.voice.unsupported"),
      });
      return;
    }
    setVoiceListening(true);
    setVoiceRecording(false);
    let started = false;
    try {
      const prepared = await prepareSpeechRecognition(
        SpeechRecognition,
        "zh-CN",
        () => {
          notify({
            tone: "info",
            message: t("composer.voice.downloadingPack"),
            dedupeKey: "speech-status",
          });
        },
      );
      const { recognition } = prepared;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((current) =>
            current ? `${current} ${transcript}` : transcript,
          );
          notify({
            tone: "success",
            message: t("composer.voice.transcribed"),
            dedupeKey: "speech-status",
          });
        }
      };
      recognition.onerror = (event) => {
        notify({
          tone: "error",
          message: describeSpeechRecognitionError(event),
          dedupeKey: "speech-status",
        });
        setVoiceListening(false);
        setVoiceRecording(false);
      };
      recognition.onend = () => {
        setVoiceListening(false);
        setVoiceRecording(false);
      };
      recognition.start();
      started = true;
      setVoiceRecording(true);
      notify({
        tone: "info",
        message: prepared.local
          ? t("composer.voice.localListening")
          : t("composer.voice.systemListening"),
        dedupeKey: "speech-status",
      });
    } catch (reason) {
      notify({
        tone: "error",
        message:
          reason instanceof Error
            ? reason.message
            : t("composer.voice.startFailed"),
        dedupeKey: "speech-status",
      });
    } finally {
      if (!started) {
        setVoiceListening(false);
        setVoiceRecording(false);
      }
    }
  };

  const startVoiceInput = async (): Promise<void> => {
    const conversationId = activeId;
    const speech = window.goodbuddy.speech;
    if (!speech) {
      await startWebSpeechInput();
      return;
    }
    const audioWindow = window as typeof window & {
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioContextType =
      audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !AudioContextType) {
      notify({
        tone: "error",
        message: t("composer.voice.microphoneUnavailable"),
        dedupeKey: "speech-status",
      });
      return;
    }
    setVoiceListening(true);
    setVoiceRecording(false);
    voiceStartingRef.current = true;
    try {
      const recording = await startPcmRecording(
        navigator.mediaDevices,
        AudioContextType,
      );
      voiceStartingRef.current = false;
      if (voiceDisposedRef.current) {
        void recording.result.catch(() => undefined);
        recording.cancel();
        return;
      }
      voiceRecordingRef.current = recording;
      setVoiceRecording(true);
      notify({
        tone: "info",
        message: t("composer.voice.recording"),
        dedupeKey: "speech-status",
      });
      void recording.result
        .then(async ({ audio, sampleRate }) => {
          if (voiceDisposedRef.current) return;
          voiceRecordingRef.current = undefined;
          setVoiceRecording(false);
          const requestId = crypto.randomUUID();
          voiceRequestIdRef.current = requestId;
          notify({
            tone: "info",
            message: t("composer.voice.localRecognizing"),
            dedupeKey: "speech-status",
          });
          const result = await transcribeSpeechWithProgress({
            requestId,
            sampleRate,
            audio,
          }, conversationId);
          if (voiceDisposedRef.current || voiceRequestIdRef.current !== requestId) {
            return;
          }
          const transcript = result.text.trim();
          if (!transcript) {
            notify({
              tone: "info",
              message: t("composer.voice.noSpeech"),
              dedupeKey: "speech-status",
            });
            return;
          }
          setConversationInput(conversationId, (current) =>
            current ? `${current} ${transcript}` : transcript,
          );
          notify({
            tone: "success",
            message: t("composer.voice.transcribed"),
            dedupeKey: "speech-status",
          });
        })
        .catch((reason: unknown) => {
          notify({
            tone:
              reason instanceof Error && reason.name === "AbortError"
                ? "info"
                : "error",
            message:
              reason instanceof Error && reason.name === "AbortError"
                ? t("composer.voice.cancelled")
                : reason instanceof Error
                  ? reason.message
                  : t("composer.voice.localFailed"),
            dedupeKey: "speech-status",
          });
        })
        .finally(() => {
          voiceStartingRef.current = false;
          voiceRequestIdRef.current = undefined;
          setVoiceListening(false);
          setVoiceRecording(false);
        });
    } catch (reason) {
      voiceStartingRef.current = false;
      setVoiceListening(false);
      setVoiceRecording(false);
      notify({
        tone: "error",
        message:
          reason instanceof Error && reason.name === "NotAllowedError"
            ? t("composer.voice.permissionDenied")
            : reason instanceof Error
              ? reason.message
              : t("composer.voice.recordingStartFailed"),
        dedupeKey: "speech-status",
      });
    }
  };

  const toggleVoiceInput = (): void => {
    if (voiceStartingRef.current) {
      return;
    }
    const recording = voiceRecordingRef.current;
    if (recording) {
      setVoiceRecording(false);
      recording.stop();
      notify({
        tone: "info",
        message: t("composer.voice.preparing"),
        dedupeKey: "speech-status",
      });
      return;
    }
    const requestId = voiceRequestIdRef.current;
    if (requestId) {
      speechTranscriptionStore.clear(requestId);
      voiceStartingRef.current = true;
      voiceRequestIdRef.current = undefined;
      void window.goodbuddy.speech?.cancel(requestId);
      notify({
        tone: "info",
        message: t("composer.voice.cancelled"),
        dedupeKey: "speech-status",
      });
      setVoiceListening(false);
      setVoiceRecording(false);
      return;
    }
    void startVoiceInput();
  };

  return { voiceListening, voiceRecording, toggleVoiceInput };
}
