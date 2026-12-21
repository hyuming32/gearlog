import type { LevelLight } from '@/db/types';

export const LEVELS: { value: LevelLight; label: string }[] = [
  { value: 'full', label: '滿' },
  { value: 'mid', label: '中' },
  { value: 'low', label: '低' },
  { value: 'empty', label: '空' },
  { value: 'unknown', label: '未知' },
];

export function LevelDot({ level = 'unknown' }: { level?: LevelLight }) {
  const label = LEVELS.find((l) => l.value === level)?.label;
  return <span className={`dot lvl-${level}`} title={label} aria-label={label} />;
}
