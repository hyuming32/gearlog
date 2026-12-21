/**
 * 產生可依時間排序的短 ID（約 12 字元，base36）。
 * 用在 Drive 資料夾名稱 items/{id}_名稱，所以要短、URL 安全、不重複。
 */
export function newId(): string {
  const time = Date.now().toString(36); // 8 字元
  const rand = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(7, '0').slice(0, 4);
  return `${time}${rand}`;
}

export const nowIso = () => new Date().toISOString();
