export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms < 0) return '--:--';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSpeed(kmh: number, unit: 'kmh' | 'mph'): { value: number; label: string } {
  if (unit === 'mph') {
    return { value: Math.round(kmh * 0.621371), label: 'MPH' };
  }
  return { value: Math.round(kmh), label: 'KM/H' };
}
