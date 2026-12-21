import type { Priority } from '@/db/types';
import { nextPriority, PRIORITY_META } from '@/lib/grouping';

interface Props {
  priority: Priority;
  onChange?: (next: Priority) => void;
}

/** 顯示重要性（必帶／一般／備選）的小標籤；傳入 onChange 時可點擊循環切換 */
export function PriorityBadge({ priority, onChange }: Props) {
  const meta = PRIORITY_META[priority];
  const cls = `chip priority-badge priority-${priority}`;

  if (!onChange) {
    return (
      <span className={cls}>
        {meta.icon} {meta.label}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`${cls} priority-btn`}
      title={`重要性：${meta.label}（點擊切換）`}
      aria-label={`重要性：${meta.label}，點擊切換`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(nextPriority(priority));
      }}
    >
      {meta.icon} {meta.label}
    </button>
  );
}
