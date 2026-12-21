import { useEffect, useState, type ReactNode } from 'react';
import { ItemIcon } from '@/components/ItemIcon';

interface Props {
  scope: string;
  domainId: string;
  category: string;
  summary?: ReactNode;
  iconSrc?: string;
  id?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

function readCollapsed(key: string, defaultOpen: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    if (saved === '1') return false;
    if (saved === '0') return true;
  } catch {
    // 忽略儲存空間讀取失敗
  }
  return defaultOpen;
}

/** 可收合的分類分組區塊，收合狀態以 localStorage 記住 */
export function CategorySection({
  scope,
  domainId,
  category,
  summary,
  iconSrc,
  id,
  defaultOpen = true,
  children,
}: Props) {
  const storageKey = `gearlog.collapse.${scope}.${domainId}.${category}`;
  const [open, setOpen] = useState<boolean>(() => readCollapsed(storageKey, defaultOpen));

  useEffect(() => {
    setOpen(readCollapsed(storageKey, defaultOpen));
  }, [storageKey, defaultOpen]);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? '0' : '1');
      } catch {
        // 忽略儲存空間寫入失敗
      }
      return next;
    });
  };

  return (
    <section id={id} className="category-section">
      <div className="category-header">
        <button
          type="button"
          className="collapse-btn category-toggle"
          aria-expanded={open}
          onClick={toggle}
        >
          <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          {iconSrc && <ItemIcon src={iconSrc} size={18} />}
          <strong>{category}</strong>
        </button>
        {summary && <div className="category-summary muted">{summary}</div>}
      </div>
      {open && <div className="category-body">{children}</div>}
    </section>
  );
}
