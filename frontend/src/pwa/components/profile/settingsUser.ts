import type { AIConfiguration } from '../../../shared/types';

/** Extract the global confidence threshold from AI configuration. */
export function getGlobalConfidenceThreshold(config: AIConfiguration | null): number {
  return config?.global_confidence_threshold ?? 0.3;
}

/** Extract per-incident-type thresholds from AI configuration. */
export function getTypeThresholds(config: AIConfiguration | null): Record<string, number> {
  if (!config) return {};
  return {
    fire: config.fire_threshold,
    smoke: config.smoke_threshold,
    accident: config.accident_threshold,
  };
}

/** Get the model name string from AI configuration. */
export function getModelName(config: AIConfiguration | null): string {
  return config?.model_name ?? 'yolo11n.pt';
}

/** Check if sound alerts are enabled in the AI configuration. */
export function enableSoundAlerts(config: AIConfiguration | null): boolean {
  return config?.enable_sound_alerts ?? false;
}

/** Check if push notifications are enabled in the AI configuration. */
export function enablePushNotifications(config: AIConfiguration | null): boolean {
  return config?.enable_push_notifications ?? false;
}

/** Check if auto-create incidents is enabled. */
export function autoCreateIncidents(config: AIConfiguration | null): boolean {
  return config?.auto_create_incidents ?? false;
}

/** Get the deduplication window in minutes. */
export function dedupWindowMinutes(config: AIConfiguration | null): number {
  return config?.dedup_window_minutes ?? 5;
}