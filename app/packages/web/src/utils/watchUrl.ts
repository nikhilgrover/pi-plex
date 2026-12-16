export function resolveWatchUrl(watchUrl?: string): string | undefined {
  if (!watchUrl) return undefined;
  if (watchUrl === 'auto') {
    if (typeof window !== 'undefined' && window.location.hostname) {
      return `${window.location.protocol}//${window.location.hostname}:8096`;
    }
    return 'http://raspberrypi.local:8096';
  }
  return watchUrl;
}
