import * as SecureStore from 'expo-secure-store';

export const QUIET_MODE_KEY = 'talkie_quiet_mode';

export type QuietModeConfig = {
  enabled: boolean;
  scheduled: boolean;
  startMinutes: number;
  endMinutes: number;
  days: number[];
  silenceChirp: boolean;
};

export const DEFAULT_QUIET_MODE: QuietModeConfig = {
  enabled: false,
  scheduled: true,
  startMinutes: 18 * 60,
  endMinutes: 7 * 60,
  days: [0, 1, 2, 3, 4, 5, 6],
  silenceChirp: true,
};

function clampMinutes(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value) % 1440;
  return rounded < 0 ? rounded + 1440 : rounded;
}

export function normalizeQuietMode(raw: Partial<QuietModeConfig> | null | undefined): QuietModeConfig {
  const days = Array.isArray(raw?.days)
    ? Array.from(new Set(raw.days.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6)))
    : DEFAULT_QUIET_MODE.days;
  return {
    enabled: Boolean(raw?.enabled),
    scheduled: raw?.scheduled !== undefined ? Boolean(raw.scheduled) : DEFAULT_QUIET_MODE.scheduled,
    startMinutes: clampMinutes(raw?.startMinutes, DEFAULT_QUIET_MODE.startMinutes),
    endMinutes: clampMinutes(raw?.endMinutes, DEFAULT_QUIET_MODE.endMinutes),
    days: days.length > 0 ? days : DEFAULT_QUIET_MODE.days,
    silenceChirp: raw?.silenceChirp !== undefined ? Boolean(raw.silenceChirp) : DEFAULT_QUIET_MODE.silenceChirp,
  };
}

export async function loadQuietMode(): Promise<QuietModeConfig> {
  try {
    const raw = await SecureStore.getItemAsync(QUIET_MODE_KEY);
    if (!raw) return DEFAULT_QUIET_MODE;
    return normalizeQuietMode(JSON.parse(raw) as Partial<QuietModeConfig>);
  } catch {
    return DEFAULT_QUIET_MODE;
  }
}

export async function saveQuietMode(config: QuietModeConfig): Promise<void> {
  await SecureStore.setItemAsync(QUIET_MODE_KEY, JSON.stringify(normalizeQuietMode(config)));
}

export function isQuietActiveNow(config: QuietModeConfig, now = new Date()): boolean {
  if (!config.enabled) return false;
  if (!config.scheduled) return true;
  if (config.days.length === 0) return false;

  const today = now.getDay();
  const yesterday = (today + 6) % 7;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const { startMinutes, endMinutes, days } = config;

  if (startMinutes === endMinutes) {
    return days.includes(today);
  }
  if (startMinutes < endMinutes) {
    return days.includes(today) && nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }
  return (days.includes(today) && nowMinutes >= startMinutes) ||
    (days.includes(yesterday) && nowMinutes < endMinutes);
}

export function formatMinutes12h(minutes: number): string {
  const normalized = clampMinutes(minutes, 0);
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function getQuietDurationSummary(startMinutes: number, endMinutes: number): {
  quietMinutes: number;
  liveMinutes: number;
  overnight: boolean;
  durationLabel: string;
  liveLabel: string;
} {
  const overnight = startMinutes >= endMinutes;
  const quietMinutes = startMinutes === endMinutes
    ? 1440
    : overnight
      ? (1440 - startMinutes) + endMinutes
      : endMinutes - startMinutes;
  const liveMinutes = Math.max(0, 1440 - quietMinutes);

  const fmtSpan = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return `${h} hour${h === 1 ? '' : 's'}`;
    return `${h}h ${m}m`;
  };
  const liveH = Math.floor(liveMinutes / 60);
  const liveM = liveMinutes % 60;
  const liveLabel = liveM === 0 ? `Live · ${liveH} h` : `Live · ${liveH}h ${liveM}m`;

  return {
    quietMinutes,
    liveMinutes,
    overnight,
    durationLabel: startMinutes === endMinutes
      ? '24 hours · all day'
      : `${fmtSpan(quietMinutes)} · ${overnight ? 'ends the next day' : 'same day'}`,
    liveLabel,
  };
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getDaysSummary(days: number[]): string {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  if (set.size === 5 && [1, 2, 3, 4, 5].every(d => set.has(d))) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  return [1, 2, 3, 4, 5, 6, 0].filter(d => set.has(d)).map(d => DAY_SHORT[d]).join(', ');
}

export function getQuietSubtitle(config: QuietModeConfig): string {
  if (!config.enabled) return 'Off · Auto-play follows your main setting';
  if (!config.scheduled) return 'Active now · Until turned off';
  const active = isQuietActiveNow(config);
  const windowText = `${formatMinutes12h(config.startMinutes)} – ${formatMinutes12h(config.endMinutes)}`;
  return active ? `Active now · Until ${formatMinutes12h(config.endMinutes)}` : `Scheduled · ${windowText}`;
}
