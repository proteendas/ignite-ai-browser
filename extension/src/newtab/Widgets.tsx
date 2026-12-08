import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { Icon } from '@/ui/icons';

/**
 * New-tab widgets and wallpaper (Customize). Stored per device in
 * chrome.storage.local — they're about this screen, not the account.
 */

export interface NtpPrefs {
  widgets: { clock: boolean; weather: boolean; note: boolean };
  /** 'none' = the plain theme background; 'image' = the user's picture. */
  wallpaper: 'none' | 'image';
  /** Darkens the wallpaper so text and glass stay readable (0–0.8). */
  dim: number;
}

const PREFS_KEY = 'ntp';
const WALLPAPER_KEY = 'ntpWallpaper';
const NOTE_KEY = 'ntpNote';
const WEATHER_KEY = 'ntpWeather';

export const DEFAULT_NTP: NtpPrefs = { widgets: { clock: true, weather: true, note: true }, wallpaper: 'none', dim: 0.35 };

export function useNtpPrefs(): [NtpPrefs, (patch: Partial<NtpPrefs>) => void] {
  const [prefs, setPrefs] = useState<NtpPrefs>(DEFAULT_NTP);
  useEffect(() => {
    void chrome.storage.local.get(PREFS_KEY).then((r) => setPrefs({ ...DEFAULT_NTP, ...(r[PREFS_KEY] as Partial<NtpPrefs> | undefined) }));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[PREFS_KEY]) setPrefs({ ...DEFAULT_NTP, ...(changes[PREFS_KEY].newValue as Partial<NtpPrefs>) });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
  const update = (patch: Partial<NtpPrefs>) => {
    const next = { ...prefs, ...patch, widgets: { ...prefs.widgets, ...(patch.widgets ?? {}) } };
    setPrefs(next);
    void chrome.storage.local.set({ [PREFS_KEY]: next });
  };
  return [prefs, update];
}

export function useWallpaper(enabled: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) {
      setUrl(null);
      return;
    }
    void chrome.storage.local.get(WALLPAPER_KEY).then((r) => setUrl((r[WALLPAPER_KEY] as string | undefined) ?? null));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && WALLPAPER_KEY in changes) setUrl((changes[WALLPAPER_KEY].newValue as string | undefined) ?? null);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [enabled]);
  return url;
}

/** Downscales a picked image to at most 2560px and stores it as JPEG. */
export async function saveWallpaper(file: File): Promise<void> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  await chrome.storage.local.set({ [WALLPAPER_KEY]: dataUrl });
}

export function Wallpaper({ url, dim }: { url: string; dim: number }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <img src={url} alt="" className="h-full w-full object-cover" />
      <div className="absolute inset-0" style={{ background: `rgb(0 0 0 / ${dim})` }} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */

export function Widgets({ prefs }: { prefs: NtpPrefs }) {
  const shown = (['clock', 'weather', 'note'] as const).filter((w) => prefs.widgets[w]);
  if (!shown.length) return null;
  return (
    <div className={`grid gap-3 ${shown.length === 1 ? 'grid-cols-1' : shown.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
      {prefs.widgets.clock && <ClockWidget />}
      {prefs.widgets.weather && <WeatherWidget />}
      {prefs.widgets.note && <NoteWidget />}
    </div>
  );
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  // IgniteAI Studio's Card: #0a0a0a with a #262626 hairline.
  return <div className={`panel relative h-[132px] overflow-hidden rounded-lg p-4 ${className}`}>{children}</div>;
}

function ClockWidget() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 15);
    return () => clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const [hm, ampm] = time.split(' ');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop()?.replace(/_/g, ' ');
  return (
    <Card>
      <div className="flex h-full flex-col justify-between">
        <div className="text-[12px] font-medium text-content-muted">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em] text-content tabular-nums">{hm}</span>
          {ampm && <span className="text-[13px] font-medium text-content-muted">{ampm}</span>}
        </div>
        <div className="truncate text-[12px] text-content-muted">{zone}</div>
      </div>
    </Card>
  );
}

interface WeatherData {
  at: number;
  temp: number;
  code: number;
  isDay: boolean;
  place: string;
  high: number;
  low: number;
}

/** WMO weather code → label + icon (open-meteo.com). */
function describe(code: number, isDay: boolean): { label: string; icon: LucideIcon } {
  if (code === 0) return { label: 'Clear', icon: isDay ? Sun : Moon };
  if (code <= 2) return { label: 'Partly cloudy', icon: isDay ? CloudSun : CloudMoon };
  if (code === 3) return { label: 'Overcast', icon: Cloud };
  if (code === 45 || code === 48) return { label: 'Fog', icon: CloudFog };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', icon: CloudDrizzle };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Rain', icon: CloudRain };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Snow', icon: CloudSnow };
  if (code >= 95) return { label: 'Thunderstorm', icon: CloudLightning };
  return { label: 'Cloudy', icon: Cloud };
}

async function position(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { maximumAge: 60 * 60 * 1000, timeout: 10_000 }
    )
  );
}

async function loadWeather(): Promise<WeatherData> {
  const cached = (await chrome.storage.local.get(WEATHER_KEY))[WEATHER_KEY] as WeatherData | undefined;
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached;
  const { lat, lon } = await position();
  const [wx, geo] = await Promise.all([
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`,
      { credentials: 'omit' }
    ).then((r) => r.json()),
    fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`, { credentials: 'omit' })
      .then((r) => r.json())
      .catch(() => ({})),
  ]);
  const data: WeatherData = {
    at: Date.now(),
    temp: Math.round(wx.current.temperature_2m),
    code: wx.current.weather_code,
    isDay: wx.current.is_day === 1,
    high: Math.round(wx.daily.temperature_2m_max[0]),
    low: Math.round(wx.daily.temperature_2m_min[0]),
    place: geo.city || geo.locality || geo.principalSubdivision || '',
  };
  await chrome.storage.local.set({ [WEATHER_KEY]: data });
  return data;
}

function WeatherWidget() {
  const [data, setData] = useState<WeatherData | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    loadWeather().then(setData, () => setError(true));
  }, []);
  if (!data) {
    return (
      <Card>
        <div className="flex h-full flex-col justify-between text-[12.5px] text-content-muted">
          <span className="font-medium">Weather</span>
          <span>{error ? 'Allow location to see the weather here.' : 'Loading…'}</span>
        </div>
      </Card>
    );
  }
  const { label, icon: WxIcon } = describe(data.code, data.isDay);
  return (
    <Card>
      <div className="flex h-full justify-between">
        <div className="flex flex-col justify-between">
          <div className="text-[12px] font-medium text-content-muted">{label}</div>
          <div className="font-display text-[40px] font-semibold leading-none tracking-[-0.03em] text-content">{data.temp}°</div>
          <div className="flex items-center gap-1 truncate text-[12px] text-content-muted">
            {data.place || 'Your location'} · H {data.high}° L {data.low}°
          </div>
        </div>
        <WxIcon className="h-9 w-9 text-content/80" strokeWidth={1.5} />
      </div>
    </Card>
  );
}

function NoteWidget() {
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    void chrome.storage.local.get(NOTE_KEY).then((r) => setText((r[NOTE_KEY] as string | undefined) ?? ''));
  }, []);
  return (
    <Card className="!p-0">
      <textarea
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void chrome.storage.local.set({ [NOTE_KEY]: v }), 300);
        }}
        placeholder="A quick note…"
        aria-label="Note"
        className="h-full w-full resize-none bg-transparent p-4 text-[13px] leading-relaxed text-content outline-none placeholder:text-content-muted"
      />
    </Card>
  );
}

/* -------------------------------------------------------------------------- */

export function CustomizePanel({ prefs, onChange, onClose }: { prefs: NtpPrefs; onChange: (p: Partial<NtpPrefs>) => void; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const row = (key: keyof NtpPrefs['widgets'], label: string, icon: string) => (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-content/[0.05]">
      <Icon name={icon} className="text-[15px] text-content-muted" />
      <span className="flex-1 text-[13px] text-content">{label}</span>
      <input
        type="checkbox"
        checked={prefs.widgets[key]}
        onChange={(e) => onChange({ widgets: { ...prefs.widgets, [key]: e.target.checked } })}
        className="h-4 w-4 accent-[rgb(var(--c-ignite))]"
      />
    </label>
  );
  return (
    <div
      className="popover absolute bottom-11 left-0 z-30 w-[300px] rounded-2xl p-3 animate-fade-up"
      role="dialog"
      aria-label="Customize new tab"
    >
      <div className="mb-1 flex items-center px-2 pt-1">
        <span className="flex-1 text-[13px] font-semibold text-content">Customize</span>
        <button onClick={onClose} aria-label="Close" className="focus-ignite rounded-md p-1 text-content-muted hover:text-content">
          <Icon name="x-lg" />
        </button>
      </div>
      <div className="px-2 pb-1 pt-2 text-[11.5px] font-medium text-content-muted">Widgets</div>
      {row('clock', 'Clock', 'hourglass-split')}
      {row('weather', 'Weather', 'sun')}
      {row('note', 'Note', 'pencil')}
      <div className="px-2 pb-1 pt-3 text-[11.5px] font-medium text-content-muted">Background</div>
      <div className="grid grid-cols-2 gap-2 px-1">
        <button
          onClick={() => onChange({ wallpaper: 'none' })}
          aria-pressed={prefs.wallpaper === 'none'}
          className={`press focus-ignite h-16 rounded-xl bg-base text-[12px] text-content-muted ${prefs.wallpaper === 'none' ? 'ring-2 ring-ignite' : 'ring-1 ring-content/10'}`}
        >
          Theme
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          aria-pressed={prefs.wallpaper === 'image'}
          className={`press focus-ignite flex h-16 items-center justify-center gap-1.5 rounded-xl bg-content/[0.05] text-[12px] text-content ${
            prefs.wallpaper === 'image' ? 'ring-2 ring-ignite' : 'ring-1 ring-content/10'
          }`}
        >
          <Icon name={busy ? 'spinner' : 'image'} className={busy ? 'animate-spin' : ''} /> Your photo
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          try {
            await saveWallpaper(f);
            onChange({ wallpaper: 'image' });
          } finally {
            setBusy(false);
            e.target.value = '';
          }
        }}
      />
      {prefs.wallpaper === 'image' && (
        <label className="mt-3 flex items-center gap-3 px-2 text-[12px] text-content-muted">
          Dim
          <input
            type="range"
            min={0}
            max={0.8}
            step={0.05}
            value={prefs.dim}
            onChange={(e) => onChange({ dim: Number(e.target.value) })}
            className="flex-1 accent-[rgb(var(--c-ignite))]"
          />
        </label>
      )}
    </div>
  );
}
