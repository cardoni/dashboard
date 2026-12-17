export const LightFeature = {
  BRIGHTNESS: 1,
  COLOR_TEMP: 2,
} as const;

export const MediaFeature = {
  PAUSE: 1,
  VOLUME_SET: 4,
  VOLUME_MUTE: 8,
  PREVIOUS_TRACK: 16,
  NEXT_TRACK: 32,
  TURN_ON: 128,
  TURN_OFF: 256,
  STOP: 4096,
  PLAY: 16384,
  GROUPING: 524288,
} as const;

export const ClimateFeature = {
  TARGET_TEMPERATURE: 1,
  PRESET_MODE: 16,
} as const;

export const CoverFeature = {
  OPEN: 1,
  CLOSE: 2,
  SET_POSITION: 4,
  STOP: 8,
} as const;

export const FanFeature = {
  SET_SPEED: 1,
} as const;

export const AlarmFeature = {
  ARM_HOME: 1,
  ARM_AWAY: 2,
} as const;

export function hasFeature(features: number | null, bit: number, whenAbsent: boolean): boolean {
  if (features === null) return whenAbsent;
  return (features & bit) === bit;
}

export function domainOf(entityId: string): string {
  const index = entityId.indexOf(".");
  return index === -1 ? "" : entityId.slice(0, index);
}

export function isEntityId(value: string): boolean {
  return /^[a-z0-9_]+\.[a-z0-9_]+$/.test(value);
}

export function isAreaId(value: string): boolean {
  return /^[a-z0-9_]+$/.test(value);
}
