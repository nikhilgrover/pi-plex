import { statfs, access } from 'node:fs/promises';
import type { StorageInfo } from '@pi-plex/shared';

export async function getDiskStorageInfo(
  mountPath: string,
  moviesBytes: number,
  tvBytes: number
): Promise<StorageInfo> {
  try {
    await access(mountPath);
    const stats = await statfs(mountPath);
    const blockSize = Number(stats.bsize);
    const totalBytes = Number(stats.blocks) * blockSize;
    const freeBytes = Number(stats.bavail) * blockSize;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usedPercent =
      totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
    const mediaTotal = moviesBytes + tvBytes;
    const otherBytes = Math.max(0, usedBytes - mediaTotal);

    return {
      mountPath,
      isMounted: true,
      totalBytes,
      usedBytes,
      freeBytes,
      usedPercent,
      moviesBytes,
      tvBytes,
      otherBytes,
    };
  } catch {
    return {
      mountPath,
      isMounted: false,
      totalBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
      usedPercent: 0,
      moviesBytes,
      tvBytes,
      otherBytes: 0,
    };
  }
}
